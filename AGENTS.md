# Working on Req

Req is a local-first desktop API client. Phase 1 covers the desktop shell and in-memory request editing. HTTP execution, durable request storage, synchronization, account authentication, telemetry, and collaboration are outside this phase.

- Keep the architecture feature-based. Put app composition in `src/app`, shared controls in `src/components`, feature behavior next to its UI, and native functionality in `src-tauri`.
- Keep TypeScript strict. Use explicit domain types, small functional components, and Zustand selectors. Avoid `any`, unsafe assertions, redundant state, and speculative abstractions.
- Use semantic CSS tokens and custom controls. Preserve keyboard access and visible focus when changing the UI.
- Persist only explicitly selected lightweight preferences. Keep request URLs, bodies, headers, authentication, and environment values in memory. Never log secrets.
- Implement privileged operations in Rust and grant only the capabilities the feature needs. Maintain a restrictive CSP and bundle application assets locally.
- Use pnpm and commit both dependency lockfiles when affected. Validate changes with the project scripts and add coverage for behavior or regressions that existing tests miss.

## Git workflow

- Make meaningful, atomic Conventional Commits throughout implementation.
- Review the staged diff and run relevant checks before each commit. Stage only related changes. Keep credentials, build output, and local tools out of Git.
- Keep hooks enabled. Never bypass them, create empty commits, amend or rewrite history, or push to a remote from a Codex session.
