use std::{
    fs::{self, File},
    io::{Read, Write},
    path::Path,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use req::{
    http::RequestInput,
    portable::{
        self, ExportFormat, JSON_LIMIT, PortableError as E, Result, Summary, Warnings, curl::Shell,
    },
    storage::{
        ConflictChoice, CurlExport, CurlExportOptions, Database, ExecutionContext, ExecutionScope,
        ImportOutcome,
    },
};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, State};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use uuid::Uuid;

const TICKET_AGE: Duration = Duration::from_secs(30 * 60);

struct Ticket<T> {
    id: String,
    issued: Instant,
    data: T,
}

struct Pending<T>(Mutex<Option<Ticket<T>>>);

impl<T> Default for Pending<T> {
    fn default() -> Self {
        Self(Mutex::new(None))
    }
}

impl<T> Pending<T> {
    fn create(&self, data: T) -> Result<String> {
        let id = Uuid::new_v4().to_string();
        *self.0.lock().map_err(|_| E::Storage)? = Some(Ticket {
            id: id.clone(),
            issued: Instant::now(),
            data,
        });
        Ok(id)
    }

    fn claim(&self, id: &str) -> Result<Ticket<T>> {
        let mut slot = self.0.lock().map_err(|_| E::Storage)?;
        if slot
            .as_ref()
            .is_some_and(|ticket| ticket.issued.elapsed() > TICKET_AGE)
        {
            *slot = None;
        }
        if slot.as_ref().is_some_and(|ticket| ticket.id == id) {
            slot.take().ok_or(E::Expired)
        } else {
            Err(E::Expired)
        }
    }

    fn retry(&self, ticket: Ticket<T>) {
        if let Ok(mut slot) = self.0.lock()
            && slot.is_none()
        {
            *slot = Some(ticket);
        }
    }
}

enum Source {
    Curl(String),
    File(Vec<u8>),
}

impl Source {
    fn parse(&self) -> Result<portable::Parsed> {
        match self {
            Self::Curl(input) => portable::parse_curl(input),
            Self::File(bytes) => portable::parse_json(bytes),
        }
    }
}

struct ImportPlan {
    workspace: String,
    source: Source,
}

struct ExportPlan {
    name: String,
    bytes: Vec<u8>,
}

#[derive(Default)]
pub struct Transfers {
    import: Pending<ImportPlan>,
    export: Pending<ExportPlan>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportPreview {
    id: String,
    summary: Summary,
    conflict: bool,
}

#[derive(Serialize)]
pub struct ExportPreview {
    id: String,
    text: String,
    warnings: Warnings,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CommitOptions {
    id: String,
    rename: Option<String>,
    conflict: ConflictChoice,
    acknowledge_warnings: bool,
    store_environment_secrets: bool,
}

fn approve(app: &AppHandle, title: &str, message: &str) -> bool {
    app.dialog()
        .message(message)
        .title(title)
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::YesNo)
        .blocking_show()
}

fn file_bytes(path: &Path) -> Result<Vec<u8>> {
    let metadata = fs::metadata(path).map_err(|_| E::FileAccess)?;
    if !metadata.is_file() {
        return Err(E::FileAccess);
    }
    if metadata.len() > JSON_LIMIT as u64 {
        return Err(E::TooLarge);
    }
    let mut buffer = Vec::new();
    File::open(path)
        .map_err(|_| E::FileAccess)?
        .take((JSON_LIMIT + 1) as u64)
        .read_to_end(&mut buffer)
        .map_err(|_| E::FileAccess)?;
    if buffer.len() > JSON_LIMIT {
        return Err(E::TooLarge);
    }
    Ok(buffer)
}

fn pick_file(app: &AppHandle) -> Result<Option<Vec<u8>>> {
    let dialog = app
        .dialog()
        .file()
        .set_title("Import into Req")
        .add_filter("JSON documents", &["json"]);
    let dialog = if let Some(window) = app.get_webview_window("main") {
        dialog.set_parent(&window)
    } else {
        dialog
    };
    dialog
        .blocking_pick_file()
        .map(|selected| {
            let path = selected.into_path().map_err(|_| E::FileAccess)?;
            file_bytes(&path)
        })
        .transpose()
}

fn save_file(app: &AppHandle, plan: &ExportPlan) -> Result<bool> {
    let dialog = app
        .dialog()
        .file()
        .set_title("Export from Req")
        .set_file_name(&plan.name)
        .add_filter("JSON document", &["json"]);
    let dialog = if let Some(window) = app.get_webview_window("main") {
        dialog.set_parent(&window)
    } else {
        dialog
    };
    let Some(selected) = dialog.blocking_save_file() else {
        return Ok(false);
    };
    let path = selected.into_path().map_err(|_| E::FileAccess)?;
    let overwrite = match fs::symlink_metadata(&path) {
        Ok(info) if info.is_file() => {
            if !approve(
                app,
                "Replace existing file?",
                "Replace the selected file with this Req export?",
            ) {
                return Ok(false);
            }
            true
        }
        Ok(_) => return Err(E::FileAccess),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => false,
        Err(_) => return Err(E::FileAccess),
    };
    write_file(&path, &plan.bytes, overwrite)?;
    Ok(true)
}

fn write_file(path: &Path, bytes: &[u8], overwrite: bool) -> Result<()> {
    let parent = path.parent().ok_or(E::FileAccess)?;
    let mut file = tempfile::NamedTempFile::new_in(parent).map_err(|_| E::FileAccess)?;
    file.write_all(bytes).map_err(|_| E::FileAccess)?;
    file.as_file().sync_all().map_err(|_| E::FileAccess)?;
    if overwrite {
        file.persist(path)
    } else {
        file.persist_noclobber(path)
    }
    .map_err(|_| E::FileAccess)?;
    Ok(())
}

async fn preview_import(
    db: &Database,
    transfers: &Transfers,
    workspace: String,
    source: Source,
) -> Result<ImportPreview> {
    let scope = workspace.clone();
    let (source, summary, conflict) = db
        .execute(move |store| {
            Ok((|| {
                let summary = source.parse()?.summary();
                let conflict = store.import_conflict(&scope, summary.format, &summary.name)?;
                Ok::<_, E>((source, summary, conflict))
            })())
        })
        .await
        .map_err(E::from)??;
    let id = transfers.import.create(ImportPlan { workspace, source })?;
    Ok(ImportPreview {
        id,
        summary,
        conflict,
    })
}

#[tauri::command]
pub async fn preview_curl_import(
    database: State<'_, Database>,
    transfers: State<'_, Transfers>,
    workspace_id: String,
    input: String,
) -> Result<ImportPreview> {
    preview_import(&database, &transfers, workspace_id, Source::Curl(input)).await
}

#[tauri::command]
pub async fn pick_portable_import(
    app: AppHandle,
    database: State<'_, Database>,
    transfers: State<'_, Transfers>,
    workspace_id: String,
) -> Result<Option<ImportPreview>> {
    let bytes = tauri::async_runtime::spawn_blocking(move || pick_file(&app))
        .await
        .map_err(|_| E::FileAccess)??;
    let Some(bytes) = bytes else {
        return Ok(None);
    };
    preview_import(&database, &transfers, workspace_id, Source::File(bytes))
        .await
        .map(Some)
}

#[tauri::command]
pub async fn commit_portable_import(
    database: State<'_, Database>,
    transfers: State<'_, Transfers>,
    options: CommitOptions,
) -> Result<ImportOutcome> {
    let ticket = transfers.import.claim(&options.id)?;
    let result = database
        .execute(move |store| {
            let result = (|| {
                let ImportPlan { source, workspace } = &ticket.data;
                let parsed = source.parse()?;
                if !parsed.warnings.is_empty() && !options.acknowledge_warnings {
                    return Err(E::ApprovalRequired);
                }
                store.import_payload(
                    workspace,
                    parsed,
                    options.rename,
                    options.conflict,
                    options.store_environment_secrets,
                )
            })();
            Ok((ticket, result))
        })
        .await
        .map_err(E::from)?;
    if result.1.is_err() {
        transfers.import.retry(result.0);
    }
    result.1
}

#[tauri::command]
pub fn discard_portable_preview(transfers: State<'_, Transfers>, id: String) {
    let _ = transfers.import.claim(&id);
    let _ = transfers.export.claim(&id);
}

fn suggested_name(name: &str, format: ExportFormat) -> String {
    let safe: String = name
        .chars()
        .take(60)
        .map(|character| {
            if character.is_ascii_alphanumeric() || matches!(character, '-' | '_' | ' ') {
                character
            } else {
                '_'
            }
        })
        .collect();
    let suffix = match format {
        ExportFormat::ReqWorkspace => ".req.workspace.json",
        ExportFormat::ReqCollection => ".req.collection.json",
        ExportFormat::PostmanCollection => ".postman_collection.json",
        ExportFormat::PostmanEnvironment => ".postman_environment.json",
    };
    format!("{}{}", safe.trim(), suffix)
}

#[tauri::command]
pub async fn preview_portable_export(
    database: State<'_, Database>,
    transfers: State<'_, Transfers>,
    workspace_id: String,
    format: ExportFormat,
    entity: Option<String>,
) -> Result<ExportPreview> {
    let (bytes, warnings, name) = database
        .execute(move |store| Ok(store.export_portable(&workspace_id, format, entity.as_deref())))
        .await
        .map_err(E::from)??;
    let text = String::from_utf8(bytes.clone()).map_err(|_| E::InvalidDocument)?;
    let id = transfers.export.create(ExportPlan {
        name: suggested_name(&name, format),
        bytes,
    })?;
    Ok(ExportPreview { id, text, warnings })
}

#[tauri::command]
pub async fn save_portable_export(
    app: AppHandle,
    transfers: State<'_, Transfers>,
    id: String,
) -> Result<bool> {
    let ticket = transfers.export.claim(&id)?;
    let ticket = Arc::new(ticket);
    let plan = Arc::clone(&ticket);
    let result = tauri::async_runtime::spawn_blocking(move || save_file(&app, &plan.data))
        .await
        .map_err(|_| E::FileAccess)?;
    if !matches!(result, Ok(true))
        && let Ok(ticket) = Arc::try_unwrap(ticket)
    {
        transfers.export.retry(ticket);
    }
    result
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct CurlSelection {
    request: RequestInput,
    scope: ExecutionScope,
    context: ExecutionContext,
    shell: Shell,
    resolved: bool,
    hide_body: bool,
}

async fn curl_export(
    database: &Database,
    selection: CurlSelection,
    include_sensitive: bool,
) -> Result<CurlExport> {
    database
        .execute(move |store| {
            Ok(store.export_curl(
                selection.request,
                &selection.scope,
                &selection.context,
                CurlExportOptions {
                    shell: selection.shell,
                    resolved: selection.resolved,
                    include_sensitive,
                    hide_body: selection.hide_body,
                },
            ))
        })
        .await
        .map_err(E::from)?
}

#[tauri::command]
pub async fn preview_curl_export(
    database: State<'_, Database>,
    selection: CurlSelection,
) -> Result<CurlExport> {
    curl_export(&database, selection, false).await
}

#[tauri::command]
pub async fn confirm_sensitive_curl_export(
    app: AppHandle,
    database: State<'_, Database>,
    selection: CurlSelection,
) -> Result<Option<String>> {
    if !selection.resolved {
        return Err(E::ApprovalRequired);
    }
    if selection.request.settings.follow_redirects {
        return Err(E::SensitiveRedirect);
    }
    let accepted = tauri::async_runtime::spawn_blocking(move || approve(&app, "Copy real credentials?",
        "The generated command can contain tokens, passwords, private URLs, and values from your OS credential store. Clipboard history and other applications can read it. Copy it now?"))
        .await.map_err(|_| E::FileAccess)?;
    if !accepted {
        return Ok(None);
    }
    Ok(Some(curl_export(&database, selection, true).await?.command))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tickets_are_single_use_and_retries_cannot_replace_newer_previews() {
        let pending = Pending::default();
        let old = pending.create("old").unwrap();
        let ticket = pending.claim(&old).unwrap();
        assert!(pending.claim(&old).is_err());
        let new = pending.create("new").unwrap();
        pending.retry(ticket);
        assert_eq!(pending.claim(&new).unwrap().data, "new");
    }

    #[test]
    fn no_overwrite_is_atomic_and_oversized_input_is_rejected() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("export.json");
        write_file(&path, b"one", false).unwrap();
        assert_eq!(write_file(&path, b"two", false), Err(E::FileAccess));
        assert_eq!(file_bytes(&path).unwrap(), b"one");
        write_file(&path, b"two", true).unwrap();
        assert_eq!(file_bytes(&path).unwrap(), b"two");
        File::create(&path)
            .unwrap()
            .set_len((JSON_LIMIT + 1) as u64)
            .unwrap();
        assert_eq!(file_bytes(&path), Err(E::TooLarge));
    }
}
