# Contributing to Req

Follow the platform setup, then run `pnpm install --frozen-lockfile`. The prepare script configures the repository-local hooks. If you installed in a CI environment, run `pnpm prepare` locally to configure them. [Platform prerequisites](README.md#develop)

## Development commands

| Command             | Purpose                                         |
| ------------------- | ----------------------------------------------- |
| `pnpm tauri dev`    | Launch the desktop development app              |
| `pnpm dev`          | Run the Vite frontend on loopback               |
| `pnpm build`        | Type-check and bundle the frontend              |
| `pnpm tauri build`  | Compile and package the desktop app             |
| `pnpm format`       | Format supported project files with Prettier    |
| `pnpm format:check` | Check Prettier formatting                       |
| `pnpm lint`         | Run ESLint                                      |
| `pnpm typecheck`    | Run the strict TypeScript checker               |
| `pnpm test`         | Run the Vitest suite once                       |
| `pnpm test:watch`   | Watch and rerun affected frontend tests         |
| `pnpm rust:format`  | Check Rust formatting                           |
| `pnpm rust:lint`    | Run Clippy with warnings treated as errors      |
| `pnpm rust:test`    | Run Rust tests with the locked dependency graph |

GitHub Actions runs the frontend checks and validates Rust on Linux, macOS, and Windows. Native HTTP tests use loopback servers and an in-memory TLS fixture. Storage tests create temporary databases and cover migrations, isolation, credential exclusion, and reopen behavior. Frontend tests mock the native IPC boundary and the browser-only editor.

For desktop storage testing, pass `--config` with a local Tauri config override that sets `app.appDirectoriesOverride` to a new absolute test directory. On Windows, use a separate `WEBVIEW2_USER_DATA_FOLDER` for the WebView profile. Use the same isolated directories for both launches of the test app to check restart behavior. For HTTP changes, use a loopback fixture and verify cancellation while a second tab runs. Check both themes and keyboard navigation.

Use the injectable credential provider in Rust tests. For an OS credential smoke test, create a temporary secret in the isolated database, restart with the same database, send against a loopback fixture, and delete the test owner. Verify that only the namespaced test credential was removed. Use `.\.local\native.cmd pnpm tauri dev` on Windows when the checkout has the workspace-local toolchain.

For portability smoke tests, keep synthetic source files and generated exports under `.local/`. Verify the native open and save dialogs with the isolated desktop app, send imported requests to a loopback fixture, and restore an exported backup after restarting with the isolated database. Use `pnpm tauri build --no-bundle --config <test-config>` to test the standalone build with the same isolation. Keep private backups and export fixtures out of Git.

Use a unique app identifier and installation directory for installer tests. Check that the installer can launch Req and that uninstallation keeps its isolated database by default. Share only synthetic screenshots in public docs. Maintain the editable SVGs in `public/brand` and regenerate desktop icons with `pnpm tauri icon`. [Packaging and release checks](docs/releasing.md)

## Commits

Use atomic Conventional Commits such as `feat: add request tab shortcuts` or `fix: keep sidebar resize bounds on reload`. Review staged changes with `git diff --cached`, run the checks relevant to each change, and include lockfile updates when dependency resolution changes. Leave credentials, SQLite files, local tools, and generated build output out of the index. Use the Git hooks for every commit. [Conventional Commits specification](https://www.conventionalcommits.org/en/v1.0.0/) · [Engineering conventions](AGENTS.md)
