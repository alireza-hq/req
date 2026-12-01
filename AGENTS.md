# Working on Req

Req is a local-first desktop API client with native HTTP execution, SQLite workspaces, scoped variables, OS-backed credentials, and portable workspace backups. The initial release scope excludes accounts, synchronization, telemetry, and collaboration.

- Keep the architecture feature-based. Put app composition in `src/app`, shared controls in `src/components`, feature behavior next to its UI, and native functionality in `src-tauri`.
- Keep TypeScript strict. Use explicit domain types, small functional components, and Zustand selectors. Avoid `any`, unsafe assertions, redundant state, and speculative abstractions.
- Use semantic CSS tokens and custom controls. Preserve keyboard access and visible focus when changing the UI.
- Keep SQLite inside Rust. Use forward-only migrations, parameterized SQL, transactions for related writes, and workspace-scoped queries. Use isolated temporary databases and desktop data directories for tests.
- Persist saved request templates through the native credential filters. Resolve variables and load credentials in Rust. Keep session-only values, drafts, and response contents in memory. Store opted-in secret values only through a native credential service. Keep opaque, workspace-scoped references in SQLite and queue cleanup when owners or references are removed.
- Exclude resolved secrets from history, ordinary IPC, and previews. Use safe error categories and template-based origin sanitization. Never log secrets or surface raw backend errors.
- Parse imports in Rust with bounded input and no shell, scripts, or network activity. Require native user-selected paths for file transfers. Apply imports transactionally with new identifiers and sanitize secrets before constructing file previews.
- Implement privileged operations in Rust and grant only the capabilities the feature needs. Maintain a restrictive CSP and bundle application assets locally.
- Route API requests through the Rust HTTP engine. Keep TLS verification enabled, enforce the decoded body limit while streaming, and protect headers on cross-origin redirects. Test networking with deterministic local servers.
- Use pnpm and commit both dependency lockfiles when affected. Validate changes with the project scripts and add coverage for behavior or regressions that existing tests miss.
- Preserve `app.req.desktop` and forward migration compatibility. Verify version consistency with `node scripts/verify-release.mjs`. Build installers with native tools and use a separate app identifier for install and uninstall tests. Record which platforms, signatures, and installers were verified.

## Git workflow

- Make meaningful, atomic Conventional Commits throughout implementation.
- Review the staged diff and run relevant checks before each commit. Stage only related changes. Keep credentials, build output, and local tools out of Git.
- Keep hooks enabled. Never bypass them, create empty commits, amend or rewrite history, or push to a remote from a Codex session.
- Create tags or publish release artifacts only with explicit authorization. Keep local packaging outputs, isolated databases, and credentials out of Git.
