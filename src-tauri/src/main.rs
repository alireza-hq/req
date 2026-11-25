#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
#![forbid(unsafe_code)]

mod commands;
mod executions;

use req::http::HttpEngine;
use tauri::Manager;

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let engine =
                HttpEngine::new().map_err(|_| std::io::Error::other("HTTP client setup failed"))?;
            app.manage(commands::HttpState {
                engine,
                executions: Default::default(),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::start_request,
            commands::cancel_request
        ])
        .run(tauri::generate_context!())
        .expect("failed to run Req");
}

#[cfg(test)]
mod tests {
    #[test]
    fn desktop_shell_only_grants_the_local_http_capability() {
        use tauri::utils::config::CapabilityEntry;

        let context: tauri::Context<tauri::Wry> = tauri::generate_context!();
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
        let context: tauri::Context<tauri::Wry> = tauri::generate_context!();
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
