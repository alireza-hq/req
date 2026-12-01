use std::collections::HashMap;

use rusqlite::{Connection, TransactionBehavior, params};
use serde::{Deserialize, Serialize};

use crate::portable::{
    self as p, ExportFormat, Format, Payload, PortableError as E, Result, Warnings,
};

use super::{
    BodyFormat, Destination, NodeKind, NodeRef, RequestConfiguration, RequestData, RequestField,
    SecretOwner, Store, StoreError, StoreResult, VariableInput, VariableScope,
    auth::profile,
    credentials::link_credential,
    environments::{check_scope, insert_environment, write_variable},
    new_id, now_ms, require_workspace, sensitive_name,
    tree::{insert_collection, insert_folder, locate, save},
};

impl From<StoreError> for E {
    fn from(error: StoreError) -> Self {
        match error {
            StoreError::Conflict => Self::Conflict,
            StoreError::InvalidInput { .. } | StoreError::InvalidMove => Self::InvalidDocument,
            StoreError::CredentialUnavailable | StoreError::CredentialTooLarge => {
                Self::CredentialUnavailable
            }
            StoreError::NotFound => Self::NotFound,
            _ => Self::Storage,
        }
    }
}

impl From<rusqlite::Error> for E {
    fn from(error: rusqlite::Error) -> Self {
        StoreError::from(error).into()
    }
}

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ConflictChoice {
    Rename,
    Skip,
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ImportOutcome {
    Imported {
        name: String,
    },
    Skipped,
    Draft {
        request: Box<crate::http::RequestInput>,
    },
}

fn name_conflict(
    db: &Connection,
    workspace: &str,
    format: Format,
    name: &str,
) -> StoreResult<bool> {
    let (sql, args): (&str, &[&str]) = match format {
        Format::ReqWorkspace => (
            "SELECT EXISTS (SELECT 1 FROM workspaces WHERE name = ?1 COLLATE NOCASE)",
            &[name],
        ),
        Format::PostmanEnvironment => (
            "SELECT EXISTS (SELECT 1 FROM environments WHERE name = ?1 COLLATE NOCASE AND workspace_id = ?2)",
            &[name, workspace],
        ),
        Format::ReqCollection | Format::Postman20 | Format::Postman21 => (
            "SELECT EXISTS (SELECT 1 FROM collections WHERE name = ?1 COLLATE NOCASE AND workspace_id = ?2)",
            &[name, workspace],
        ),
        Format::Curl => return Ok(false),
    };
    Ok(
        db.query_row(sql, rusqlite::params_from_iter(args.iter()), |row| {
            row.get(0)
        })?,
    )
}

type SessionValues = Vec<(SecretOwner, String)>;

fn save_auth(
    db: &Connection,
    workspace: &str,
    kind: &'static str,
    id: &str,
    auth: &super::SavedAuth,
    secret: Option<String>,
    session: &mut SessionValues,
) -> Result<()> {
    if !matches!(auth, super::SavedAuth::Inherit) {
        let data = serde_json::to_string(auth).map_err(|_| E::InvalidDocument)?;
        db.execute(
            "INSERT INTO auth_profiles VALUES (?1, ?2, ?3)",
            params![kind, id, data],
        )?;
        if let (Some(slot), Some(value)) = (auth.credential_slot(), secret) {
            session.push((SecretOwner::new(workspace, kind, id, slot), value));
        }
    }
    Ok(())
}

fn variable(
    db: &Connection,
    workspace: &str,
    scope: VariableScope,
    id: &str,
    value: p::Variable,
) -> Result<Option<String>> {
    write_variable(
        db,
        workspace,
        id,
        &VariableInput {
            scope,
            id: None,
            name: value.name,
            description: value.description,
            enabled: value.enabled,
            value: value.value,
            secret: value.secret,
        },
    )?;
    Ok(value.session_value)
}

fn variables(
    db: &Connection,
    workspace: &str,
    scope: VariableScope,
    input: Vec<p::Variable>,
    session: &mut SessionValues,
) -> Result<()> {
    for row in input {
        let id = new_id();
        if let Some(value) = variable(db, workspace, scope.clone(), &id, row)? {
            session.push((SecretOwner::new(workspace, "variable", &id, "value"), value));
        }
    }
    Ok(())
}

fn request_rows(
    rows: Vec<p::Row>,
    workspace: &str,
    id: &str,
    label: &str,
    session: &mut SessionValues,
) -> Vec<RequestField> {
    rows.into_iter()
        .map(|row| {
            let row_id = new_id();
            if let Some(value) = row.session_value {
                session.push((
                    SecretOwner::new(workspace, "request", id, &format!("{label}:{row_id}")),
                    value,
                ));
            }
            RequestField {
                id: row_id,
                name: row.name,
                value: row.value,
                enabled: row.enabled,
                session_only: row.private,
            }
        })
        .collect()
}

fn collection(
    db: &Connection,
    workspace: &str,
    value: p::Collection,
    defaults: Option<super::ExecutionOptions>,
    session: &mut SessionValues,
) -> Result<()> {
    fn items(
        db: &Connection,
        workspace: &str,
        destination: &Destination,
        input: Vec<p::Item>,
        defaults: Option<super::ExecutionOptions>,
        session: &mut SessionValues,
    ) -> Result<()> {
        for item in input {
            match item {
                p::Item::Folder {
                    metadata,
                    auth,
                    auth_secret,
                    items: children,
                } => {
                    let id = insert_folder(
                        db,
                        destination,
                        p::name(&metadata.name)?,
                        metadata.description.as_deref(),
                    )?;
                    save_auth(db, workspace, "folder", &id, &auth, auth_secret, session)?;
                    items(
                        db,
                        workspace,
                        &Destination {
                            collection_id: destination.collection_id.clone(),
                            folder_id: Some(id),
                        },
                        children,
                        defaults,
                        session,
                    )?;
                }
                p::Item::Request { request } => {
                    let request = *request;
                    let id = new_id();
                    if let (Some(slot), Some(value)) =
                        (request.auth.credential_slot(), request.auth_secret)
                    {
                        session.push((SecretOwner::new(workspace, "request", &id, slot), value));
                    }
                    let keep_body = request.body_secret.is_none()
                        && !matches!(request.body.format, BodyFormat::None);
                    if let Some(value) = request.body_secret {
                        session.push((SecretOwner::new(workspace, "request", &id, "body"), value));
                    }
                    let configuration = RequestConfiguration {
                        params: request_rows(request.params, workspace, &id, "param", session),
                        headers: request_rows(request.headers, workspace, &id, "header", session),
                        auth: request.auth,
                        keep_body,
                        body: request.body,
                        execution: request.execution.or(defaults),
                        url_session_only: false,
                    };
                    save(
                        db,
                        workspace,
                        RequestData {
                            id,
                            name: request.metadata.name,
                            description: request.metadata.description,
                            method: request.method,
                            url: request.url,
                            configuration,
                        },
                        Some(destination.clone()),
                    )?;
                }
            }
        }
        Ok(())
    }
    let id = insert_collection(
        db,
        workspace,
        p::name(&value.metadata.name)?,
        value.metadata.description.as_deref(),
    )?;
    save_auth(
        db,
        workspace,
        "collection",
        &id,
        &value.auth,
        value.auth_secret,
        session,
    )?;
    variables(
        db,
        workspace,
        VariableScope::Collection { id: id.clone() },
        value.variables,
        session,
    )?;
    items(
        db,
        workspace,
        &Destination {
            collection_id: id,
            folder_id: None,
        },
        value.items,
        defaults,
        session,
    )
}

fn restore(db: &Connection, value: p::Workspace, session: &mut SessionValues) -> Result<()> {
    let id = new_id();
    db.execute(
        "INSERT INTO workspaces
         SELECT ?1, ?2, ?3, COALESCE(MAX(position) + 1, 0), ?4, ?4 FROM workspaces",
        params![
            id,
            p::name(&value.metadata.name)?,
            value.metadata.description,
            now_ms()
        ],
    )?;
    variables(db, &id, VariableScope::Global, value.globals, session)?;
    for (index, environment) in value.environments.into_iter().enumerate() {
        let environment_id = insert_environment(db, &id, p::name(&environment.name)?)?;
        if value.active_environment == Some(index) {
            db.execute(
                "INSERT INTO active_environments VALUES (?1, ?2)",
                params![id, environment_id],
            )?;
        }
        variables(
            db,
            &id,
            VariableScope::Environment { id: environment_id },
            environment.variables,
            session,
        )?;
    }
    for item in value.collections {
        collection(db, &id, item, value.execution_defaults, session)?;
    }
    Ok(())
}

impl Store {
    pub fn import_conflict(&self, workspace: &str, format: Format, name: &str) -> Result<bool> {
        require_workspace(&self.connection, workspace)?;
        Ok(name_conflict(&self.connection, workspace, format, name)?)
    }

    pub fn import_payload(
        &mut self,
        workspace: &str,
        parsed: p::Parsed,
        rename: Option<String>,
        choice: ConflictChoice,
        vault: bool,
    ) -> Result<ImportOutcome> {
        require_workspace(&self.connection, workspace)?;
        let p::Parsed {
            format,
            mut payload,
            ..
        } = parsed;
        if let Payload::Curl(curl) = payload {
            return Ok(ImportOutcome::Draft {
                request: Box::new(curl.request),
            });
        }
        let name = p::name(rename.as_deref().unwrap_or_else(|| payload.name()))?.to_owned();
        payload.rename(name.clone());
        if self.import_conflict(workspace, format, &name)? {
            return conflict(choice);
        }
        if vault {
            let Payload::Environment(value) = payload else {
                return Err(E::InvalidDocument);
            };
            return self.import_vault_environment(workspace, value, choice);
        }
        let db = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        if name_conflict(&db, workspace, format, &name)? {
            return conflict(choice);
        }
        let mut session = Vec::new();
        match payload {
            Payload::Collection(value) => collection(&db, workspace, value, None, &mut session)?,
            Payload::Environment(value) => {
                let id = insert_environment(&db, workspace, &value.name)?;
                variables(
                    &db,
                    workspace,
                    VariableScope::Environment { id },
                    value.variables,
                    &mut session,
                )?;
            }
            Payload::Workspace(value) => restore(&db, value, &mut session)?,
            Payload::Curl(_) => return Err(E::InvalidDocument),
        }
        db.commit()?;
        self.session_values.extend(session);
        Ok(ImportOutcome::Imported { name })
    }

    fn import_vault_environment(
        &mut self,
        workspace: &str,
        environment: p::Environment,
        choice: ConflictChoice,
    ) -> Result<ImportOutcome> {
        let mut targets = Vec::new();
        let result = (|| {
            let mut rows = Vec::new();
            for variable in environment.variables {
                let owner = SecretOwner::new(workspace, "variable", &new_id(), "value");
                let target = if variable.session_value.is_some() {
                    let target = self.stage_credential(&owner)?;
                    targets.push(target.clone());
                    Some(target)
                } else {
                    None
                };
                rows.push((owner, target, variable));
            }
            let db = self
                .connection
                .transaction_with_behavior(TransactionBehavior::Immediate)?;
            if name_conflict(
                &db,
                workspace,
                Format::PostmanEnvironment,
                &environment.name,
            )? {
                return conflict(choice);
            }
            let id = insert_environment(&db, workspace, &environment.name)?;
            for (owner, target, row) in rows {
                if let Some(value) = variable(
                    &db,
                    workspace,
                    VariableScope::Environment { id: id.clone() },
                    &owner.id,
                    row,
                )? && let Some(target) = target
                {
                    link_credential(&db, self.credentials.as_ref(), &owner, &target, &value)?;
                }
            }
            db.commit()?;
            Ok(ImportOutcome::Imported {
                name: environment.name,
            })
        })();
        if !matches!(result, Ok(ImportOutcome::Imported { .. })) {
            self.expedite_credential_cleanup(&targets);
        }
        result
    }

    pub fn export_portable(
        &self,
        workspace: &str,
        format: ExportFormat,
        entity: Option<&str>,
    ) -> Result<(Vec<u8>, Warnings, String)> {
        require_workspace(&self.connection, workspace)?;
        let db = self.connection.unchecked_transaction()?;
        let mut warnings = Warnings::new();
        let environment_catalog = self.environments(workspace)?;
        let mut scoped = HashMap::<_, Vec<_>>::new();
        for variable in environment_catalog.variables {
            let group = match variable.scope {
                VariableScope::Global => String::new(),
                VariableScope::Collection { id } | VariableScope::Environment { id } => id,
            };
            let secret = variable.secret || sensitive_name(&variable.name);
            scoped.entry(group).or_default().push(p::Variable {
                name: variable.name,
                description: variable.description,
                enabled: variable.enabled,
                value: if secret { None } else { variable.value },
                secret,
                session_value: None,
            });
        }
        let payload = match (format, entity) {
            (ExportFormat::PostmanEnvironment, Some(entity)) => {
                check_scope(
                    &db,
                    workspace,
                    &VariableScope::Environment { id: entity.into() },
                )?;
                let name = environment_catalog
                    .environments
                    .iter()
                    .find(|row| row.id == entity)
                    .ok_or(E::NotFound)?
                    .name
                    .clone();
                Payload::Environment(p::Environment {
                    name,
                    variables: scoped.remove(entity).unwrap_or_default(),
                })
            }
            (ExportFormat::ReqCollection | ExportFormat::PostmanCollection, Some(id)) => {
                let node = NodeRef {
                    kind: NodeKind::Collection,
                    id: id.into(),
                };
                locate(&db, workspace, &node)?;
                Payload::Collection(self.export_collection(
                    workspace,
                    &self.tree_for(workspace)?,
                    id,
                    scoped.remove(id).unwrap_or_default(),
                    &mut warnings,
                )?)
            }
            (ExportFormat::ReqWorkspace, None) => {
                let metadata = db.query_row(
                    "SELECT name, description FROM workspaces WHERE id = ?1",
                    [workspace],
                    |row| {
                        Ok(p::Metadata {
                            name: row.get(0)?,
                            description: row.get(1)?,
                        })
                    },
                )?;
                let tree = self.tree_for(workspace)?;
                let collections = tree
                    .collections
                    .iter()
                    .map(|entry| {
                        self.export_collection(
                            workspace,
                            &tree,
                            &entry.id,
                            scoped.remove(&entry.id).unwrap_or_default(),
                            &mut warnings,
                        )
                    })
                    .collect::<Result<Vec<_>>>()?;
                let active_environment = environment_catalog.environments.iter().position(|row| {
                    environment_catalog.active_id.as_deref() == Some(row.id.as_str())
                });
                let environments = environment_catalog
                    .environments
                    .into_iter()
                    .map(|row| p::Environment {
                        name: row.name,
                        variables: scoped.remove(&row.id).unwrap_or_default(),
                    })
                    .collect();
                let execution_defaults = db.query_row("SELECT timeout_ms, follow_redirects, max_redirects FROM preferences WHERE singleton = 1", [],
                    |row| Ok(super::ExecutionOptions { timeout_ms: row.get(0)?, follow_redirects: row.get(1)?, max_redirects: row.get(2)? }))?;
                Payload::Workspace(p::Workspace {
                    metadata,
                    collections,
                    environments,
                    active_environment,
                    globals: scoped.remove("").unwrap_or_default(),
                    execution_defaults: Some(execution_defaults),
                })
            }
            _ => return Err(E::UnsupportedFormat),
        };
        let name = payload.name().to_owned();
        let bytes = p::serialize(payload, format, &mut warnings)?;
        db.commit()?;
        Ok((bytes, warnings, name))
    }

    fn export_collection(
        &self,
        workspace: &str,
        tree: &super::Tree,
        id: &str,
        variables: Vec<p::Variable>,
        warnings: &mut Warnings,
    ) -> Result<p::Collection> {
        let entry = tree
            .collections
            .iter()
            .find(|entry| entry.id == id)
            .ok_or(E::NotFound)?;
        let node = NodeRef {
            kind: NodeKind::Collection,
            id: id.into(),
        };
        let children = ExportTree::new(tree, id);
        Ok(p::Collection {
            metadata: metadata(entry),
            auth: profile(&self.connection, &node)?,
            auth_secret: None,
            variables,
            items: children.items(self, workspace, None, warnings)?,
        })
    }
}

fn conflict(choice: ConflictChoice) -> Result<ImportOutcome> {
    match choice {
        ConflictChoice::Rename => Err(E::Conflict),
        ConflictChoice::Skip => Ok(ImportOutcome::Skipped),
    }
}

fn metadata(entry: &super::Entry) -> p::Metadata {
    p::Metadata {
        name: entry.name.clone(),
        description: entry.description.clone(),
    }
}

enum Child<'a> {
    Folder(&'a super::Folder),
    Request(&'a super::SavedRequest),
}

impl Child<'_> {
    fn entry(&self) -> &super::Entry {
        match self {
            Self::Folder(item) => &item.entry,
            Self::Request(item) => &item.entry,
        }
    }
}

struct ExportTree<'a>(HashMap<Option<&'a str>, Vec<Child<'a>>>);

impl<'a> ExportTree<'a> {
    fn new(tree: &'a super::Tree, collection: &str) -> Self {
        let mut nodes = HashMap::<_, Vec<_>>::new();
        for row in tree
            .folders
            .iter()
            .filter(|row| row.collection_id == collection)
        {
            nodes
                .entry(row.parent_id.as_deref())
                .or_default()
                .push(Child::Folder(row));
        }
        for row in tree
            .requests
            .iter()
            .filter(|row| row.destination.collection_id == collection)
        {
            nodes
                .entry(row.destination.folder_id.as_deref())
                .or_default()
                .push(Child::Request(row));
        }
        for siblings in nodes.values_mut() {
            siblings.sort_by(|left, right| {
                let (left, right) = (left.entry(), right.entry());
                left.position
                    .cmp(&right.position)
                    .then_with(|| left.id.cmp(&right.id))
            });
        }
        Self(nodes)
    }

    fn items(
        &self,
        store: &Store,
        workspace: &str,
        parent: Option<&str>,
        warnings: &mut Warnings,
    ) -> Result<Vec<p::Item>> {
        self.0
            .get(&parent)
            .into_iter()
            .flatten()
            .map(|child| match child {
                Child::Folder(folder) => {
                    let node = NodeRef {
                        kind: NodeKind::Folder,
                        id: folder.entry.id.clone(),
                    };
                    Ok(p::Item::Folder {
                        metadata: metadata(&folder.entry),
                        auth: profile(&store.connection, &node)?,
                        auth_secret: None,
                        items: self.items(store, workspace, Some(&folder.entry.id), warnings)?,
                    })
                }
                Child::Request(request) => {
                    let data = store.load_request(workspace, &request.entry.id)?;
                    let config = data.configuration;
                    let mut body = config.body;
                    if !config.keep_body && !matches!(body.format, BodyFormat::None) {
                        body.format = BodyFormat::None;
                        warnings.insert("private_fields_omitted");
                    }
                    if config.url_session_only {
                        warnings.insert("private_fields_omitted");
                    }
                    if config.auth.credential_slot().is_some() {
                        warnings.insert("private_fields_omitted");
                    }
                    fn rows(input: Vec<RequestField>, warnings: &mut Warnings) -> Vec<p::Row> {
                        input
                            .into_iter()
                            .filter_map(|row| {
                                if row.session_only {
                                    warnings.insert("private_fields_omitted");
                                    None
                                } else {
                                    Some(p::Row {
                                        name: row.name,
                                        value: row.value,
                                        enabled: row.enabled,
                                        private: false,
                                        session_value: None,
                                    })
                                }
                            })
                            .collect()
                    }
                    Ok(p::Item::Request {
                        request: Box::new(p::Request {
                            metadata: metadata(&request.entry),
                            method: data.method,
                            url: data.url,
                            auth: config.auth,
                            auth_secret: None,
                            body,
                            body_secret: None,
                            execution: config.execution,
                            params: rows(config.params, warnings),
                            headers: rows(config.headers, warnings),
                        }),
                    })
                }
            })
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::storage::{CredentialStore, WorkspaceChange};
    use std::sync::{Arc, Mutex};

    fn fixture() -> p::Parsed {
        p::parse_json(br#"{
          "info":{"name":"Example import","schema":"https://schema.postman.com/json/collection/v2.1.0/collection.json"},
          "auth":{"type":"bearer","bearer":[{"key":"token","value":"synthetic-auth"}]},
          "variable":[{"key":"base_url","value":"https://example.test"},{"key":"api_key","value":"synthetic-key"}],
          "item":[{"name":"Nested","item":[{"name":"First","request":{"method":"POST","url":"{{base_url}}/one?a=1&a=2",
              "header":[{"key":"Cookie","value":"synthetic-cookie"}],
              "body":{"mode":"raw","raw":"{\"password\":\"synthetic-password\"}","options":{"raw":{"language":"json"}}}}},
          {"name":"Second","request":{"method":"GET","url":"https://example.test/two"}}]}]
        }"#).unwrap()
    }

    #[test]
    fn backup_restore_keeps_order_templates_and_workspace_isolation() {
        let temporary = tempfile::tempdir().unwrap();
        let file = temporary.path().join("portable.sqlite3");
        let mut store = Store::open(&file).unwrap();
        let workspace = store.initialize(None).unwrap().active_id;
        store
            .import_payload(&workspace, fixture(), None, ConflictChoice::Rename, false)
            .unwrap();
        assert!(matches!(
            store
                .import_payload(&workspace, fixture(), None, ConflictChoice::Skip, false)
                .unwrap(),
            ImportOutcome::Skipped
        ));
        let tree = store.tree_for(&workspace).unwrap();
        let collection = tree.collections.last().unwrap().id.clone();
        let saved = tree
            .requests
            .iter()
            .find(|row| row.entry.name == "First")
            .unwrap();
        let request = store.load_request(&workspace, &saved.entry.id).unwrap();
        assert!(!request.configuration.keep_body);
        assert!(request.configuration.body.content.is_empty());
        assert!(
            store
                .session_values
                .values()
                .any(|value| value == r#"{"password":"synthetic-password"}"#)
        );
        let (bytes, _, _) = store
            .export_portable(&workspace, ExportFormat::ReqWorkspace, None)
            .unwrap();
        let (again, _, _) = store
            .export_portable(&workspace, ExportFormat::ReqWorkspace, None)
            .unwrap();
        assert_eq!(bytes, again);
        assert!(!String::from_utf8_lossy(&bytes).contains("synthetic-"));
        assert!(!String::from_utf8_lossy(&bytes).contains(&collection));
        let payload = p::parse_json(&bytes).unwrap();
        assert_eq!(payload.summary().counts.folders, 2);
        store
            .import_payload(
                &workspace,
                payload,
                Some("Restored fixture".into()),
                ConflictChoice::Rename,
                false,
            )
            .unwrap();
        drop(store);
        let mut store = Store::open(&file).unwrap();
        let state = store.initialize(None).unwrap();
        let restored = &state
            .workspaces
            .iter()
            .find(|entry| entry.name == "Restored fixture")
            .unwrap()
            .id;
        let tree = store.tree_for(restored).unwrap();
        let cloned = tree
            .collections
            .iter()
            .find(|entry| entry.name == "Example import")
            .unwrap();
        assert_ne!(cloned.id, collection);
        let mut related: Vec<_> = tree
            .requests
            .iter()
            .filter(|row| row.destination.collection_id == cloned.id)
            .collect();
        related.sort_by_key(|row| row.entry.position);
        assert_eq!(
            related
                .iter()
                .map(|row| row.entry.name.as_str())
                .collect::<Vec<_>>(),
            ["First", "Second"]
        );
        assert!(
            store
                .export_portable(restored, ExportFormat::ReqCollection, Some(&collection))
                .is_err()
        );
        assert!(store.session_values.is_empty());
        let (file, _, _) = store
            .export_portable(restored, ExportFormat::ReqCollection, Some(&cloned.id))
            .unwrap();
        assert_eq!(p::parse_json(&file).unwrap().summary().counts.requests, 2);
    }

    #[test]
    fn failure_after_partial_insertion_rolls_back_the_database_and_session() {
        let temporary = tempfile::tempdir().unwrap();
        let mut store = Store::open(&temporary.path().join("rollback.sqlite3")).unwrap();
        let workspace = store.initialize(None).unwrap().active_id;
        let before = store.tree_for(&workspace).unwrap();
        let mut parsed = fixture();
        let Payload::Collection(collection) = &mut parsed.payload else {
            panic!("expected collection");
        };
        let p::Item::Folder { items, .. } = &mut collection.items[0] else {
            panic!("expected folder");
        };
        let p::Item::Request { request } = &mut items[1] else {
            panic!("expected request");
        };
        request.url = "file:///ignored".into();
        assert!(
            store
                .import_payload(&workspace, parsed, None, ConflictChoice::Rename, false)
                .is_err()
        );
        let after = store.tree_for(&workspace).unwrap();
        assert_eq!(before.collections.len(), after.collections.len());
        assert_eq!(before.folders.len(), after.folders.len());
        assert_eq!(before.requests.len(), after.requests.len());
        assert!(store.session_values.is_empty());
    }

    #[derive(Clone, Default)]
    struct RejectSecond(Arc<Mutex<HashMap<String, String>>>);

    impl CredentialStore for RejectSecond {
        fn write(&self, target: &str, value: &str) -> StoreResult<()> {
            let mut entries = self.0.lock().unwrap();
            if !entries.is_empty() {
                return Err(StoreError::CredentialUnavailable);
            }
            entries.insert(target.into(), value.into());
            Ok(())
        }
        fn read(&self, target: &str) -> StoreResult<String> {
            self.0
                .lock()
                .unwrap()
                .get(target)
                .cloned()
                .ok_or(StoreError::CredentialMissing)
        }
        fn delete(&self, target: &str) -> StoreResult<()> {
            self.0.lock().unwrap().remove(target);
            Ok(())
        }
    }

    #[test]
    fn vault_import_failure_cleans_earlier_secrets_and_rolls_back() {
        let temporary = tempfile::tempdir().unwrap();
        let vault = RejectSecond::default();
        let mut store = Store::open_with_credentials(
            &temporary.path().join("vault.sqlite3"),
            Box::new(vault.clone()),
        )
        .unwrap();
        let workspace = store.initialize(None).unwrap().active_id;
        let fixture = br#"{"name":"Private","values":[{"key":"first","value":"fixture-a","type":"secret"},{"key":"second","value":"fixture-b","type":"secret"}]}"#;
        assert!(matches!(
            store.import_payload(
                &workspace,
                p::parse_json(fixture).unwrap(),
                None,
                ConflictChoice::Rename,
                true
            ),
            Err(E::CredentialUnavailable)
        ));
        assert!(vault.0.lock().unwrap().is_empty());
        assert!(
            store
                .environments(&workspace)
                .unwrap()
                .environments
                .is_empty()
        );
        assert!(matches!(
            store.import_payload(
                &workspace,
                p::parse_json(fixture).unwrap(),
                None,
                ConflictChoice::Rename,
                false
            ),
            Ok(ImportOutcome::Imported { .. })
        ));
        let state = store.environments(&workspace).unwrap();
        assert!(
            state
                .variables
                .iter()
                .all(|row| row.has_value && !row.persistent && row.value.is_none())
        );
    }
}
