# Working on Req

Req is a local-first desktop API client. Phase 3 covers the desktop shell, native HTTP execution, response inspection, and local SQLite persistence. Accounts, synchronization, telemetry, and collaboration remain deferred.

- Keep the architecture feature-based. Put app composition in `src/app`, shared controls in `src/components`, feature behavior next to its UI, and native functionality in `src-tauri`.
- Keep TypeScript strict. Use explicit domain types, small functional components, and Zustand selectors. Avoid `any`, unsafe assertions, redundant state, and speculative abstractions.
- Use semantic CSS tokens and custom controls. Preserve keyboard access and visible focus when changing the UI.
- Keep SQLite inside Rust. Use forward-only migrations, parameterized SQL, transactions for related writes, and workspace-scoped queries. Use isolated temporary databases and desktop data directories for tests.
- Persist saved request configuration through the native credential filters. Keep authentication secrets, session-only fields, unsaved drafts, environment values, and response contents in memory. Record origin-only history and safe error categories. Never log secrets or surface raw native errors.
- Implement privileged operations in Rust and grant only the capabilities the feature needs. Maintain a restrictive CSP and bundle application assets locally.
- Route API requests through the Rust HTTP engine. Keep TLS verification enabled, enforce the decoded body limit while streaming, and protect headers on cross-origin redirects. Test networking with deterministic local servers.
- Use pnpm and commit both dependency lockfiles when affected. Validate changes with the project scripts and add coverage for behavior or regressions that existing tests miss.

## Git workflow

- Make meaningful, atomic Conventional Commits throughout implementation.
- Review the staged diff and run relevant checks before each commit. Stage only related changes. Keep credentials, build output, and local tools out of Git.
- Keep hooks enabled. Never bypass them, create empty commits, amend or rewrite history, or push to a remote from a Codex session.
