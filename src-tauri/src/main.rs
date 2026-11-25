#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
#![forbid(unsafe_code)]

fn main() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("failed to run Req");
}

#[cfg(test)]
mod tests {
    #[test]
    fn desktop_shell_has_no_privileged_frontend_permissions() {
        let context: tauri::Context<tauri::Wry> = tauri::generate_context!();
        let app = &context.config().app;
        assert!(app.security.capabilities.is_empty());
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
            "connect-src 'self'",
        ] {
            assert!(directives.contains(&directive), "missing {directive}");
        }
    }
}
