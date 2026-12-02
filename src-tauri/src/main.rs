#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
#![forbid(unsafe_code)]

mod commands;
mod environment_commands;
mod executions;
mod storage_commands;
mod transfer_commands;

use req::http::HttpEngine;
use req::storage::Database;
use tauri::Manager;

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(transfer_commands::Transfers::default())
        .setup(|app| {
            let engine =
                HttpEngine::new().map_err(|_| std::io::Error::other("HTTP client setup failed"))?;
            app.manage(commands::HttpState {
                engine,
                executions: Default::default(),
            });
            let database = app
                .path()
                .app_local_data_dir()
                .ok()
                .map(|path| path.join("req.sqlite3"));
            app.manage(Database::new(database));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::start_request,
            commands::cancel_request,
            storage_commands::initialize_storage,
            storage_commands::workspace_change,
            storage_commands::tree_change,
            storage_commands::load_saved_request,
            storage_commands::list_history,
            storage_commands::remove_history,
            storage_commands::save_preferences,
            environment_commands::environment_state,
            environment_commands::change_environment,
            environment_commands::change_variable,
            environment_commands::reveal_variable,
            environment_commands::retry_credential_cleanup,
            environment_commands::request_preview,
            environment_commands::auth_profile,
            environment_commands::save_auth_profile,
            environment_commands::save_request_secret,
            transfer_commands::preview_curl_import,
            transfer_commands::pick_portable_import,
            transfer_commands::commit_portable_import,
            transfer_commands::discard_portable_preview,
            transfer_commands::preview_portable_export,
            transfer_commands::save_portable_export,
            transfer_commands::preview_curl_export,
            transfer_commands::confirm_sensitive_curl_export
        ])
        .run(tauri::generate_context!())
        .expect("failed to run Req");
}

#[cfg(test)]
mod tests {
    #[test]
    fn desktop_shell_only_grants_the_local_workspace_capability() {
        use tauri::utils::config::CapabilityEntry;

        let context: tauri::Context<tauri::Wry> = tauri::generate_context!(test = true);
        let app = &context.config().app;
        assert!(matches!(
            app.security.capabilities.as_slice(),
            [CapabilityEntry::Reference(id)] if id == "main-http"
        ));
        assert!(!app.with_global_tauri);
        assert_eq!(app.windows.len(), 1);
        assert!(app.windows[0].decorations);
    }

    #[test]
    fn production_policy_requires_local_scripts_workers_and_connections() {
        let context: tauri::Context<tauri::Wry> = tauri::generate_context!(test = true);
        let policy = context
            .config()
            .app
            .security
            .csp
            .as_ref()
            .expect("expected a production CSP")
            .to_string();
        let directives: Vec<_> = policy.split(';').map(str::trim).collect();
        for directive in [
            "default-src 'none'",
            "script-src 'self'",
            "worker-src 'self'",
            "connect-src 'self' ipc: http://ipc.localhost",
        ] {
            assert!(directives.contains(&directive), "missing {directive}");
        }
    }
}
