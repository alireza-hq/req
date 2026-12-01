<img src="public/brand/req-wordmark.svg" alt="Req" width="172" />

**A fast, local-first, open-source API client.**

Req lets you build, organize, and inspect HTTP requests in a desktop workspace. It uses Rust for HTTP and SQLite for local storage. Your workspaces require no account or cloud service.

![Req in dark mode showing a saved request, query parameter, and successful JSON response](docs/screenshots/req-dark.png)

[Light theme screenshot](docs/screenshots/req-light.png)

## What you can do

- Send HTTP and HTTPS requests from independent tabs. Inspect JSON, headers, cookies, redirect paths, and elapsed time.
- Save requests in nested collections, organize workspaces, and revisit sanitized request history.
- Use scoped variables, inherited authentication, and opt-in OS-backed credential storage.
- Import cURL and Postman files, export collections and environments, or back up an entire workspace.
- Switch themes, resize panels, and find keyboard shortcuts in Settings.

## Install

| Platform                      | Packages                                         | Runtime                                                  |
| ----------------------------- | ------------------------------------------------ | -------------------------------------------------------- |
| Windows x64                   | Standalone executable or per-user NSIS installer | WebView2 Evergreen                                       |
| macOS Apple Silicon and Intel | App bundle archive or DMG                        | macOS with the system WebKit                             |
| Linux x64                     | AppImage or Debian package                       | GTK and WebKitGTK 4.1. AppImage also needs FUSE support. |

Use the artifact and SHA-256 file for your platform when a release is available. See the release guide for the current verification status, unsigned artifact limitations, and how to build a package locally. [Build and release guide](docs/releasing.md)

## Quick start

1. Open a new request and choose an HTTP method. Enter your API's URL and select **Send**.
2. Inspect the response and use **Save** to keep the request in a collection. Use the sidebar's **Import** action to start with a cURL command or collection file.
3. Use **Environments** to share base URLs or reusable values across requests. Values classified as secrets stay in the current session unless you opt into the OS credential store.

[Using Req](docs/usage.md) · [Import and export](docs/portability.md)

## Develop

Install Git, Node.js 24 LTS (24.15 or later), and Rust via rustup. The repository pins Rust and pnpm.

- **Windows:** Visual Studio Build Tools with **Desktop development with C++**, the Windows SDK, and WebView2 Evergreen. Use an MSVC Rust toolchain. [Tauri Windows prerequisites](https://v2.tauri.app/start/prerequisites/#windows)
- **macOS:** Xcode Command Line Tools via `xcode-select --install`, or full Xcode. [Tauri macOS prerequisites](https://v2.tauri.app/start/prerequisites/#macos)
- **Linux:** Install the platform C/C++ toolchain, GTK 3 and WebKitGTK 4.1 development libraries, and the dependencies listed by Tauri. Packaging additionally uses `patchelf` and AppImage tooling. [Tauri Linux prerequisites](https://v2.tauri.app/start/prerequisites/#linux)

```sh
npm install --global @pnpm/exe@12.23.0
pnpm install --frozen-lockfile
pnpm tauri dev
pnpm tauri build
```

In the Windows checkout with the workspace-local toolchain already present, the ignored wrapper supplies the toolchain environment for each command.

```powershell
.\.local\native.cmd pnpm tauri dev
```

## Architecture and privacy

Tauri hosts the React interface, Zustand holds per-tab state, and Monaco edits request and response source. Rust owns HTTP, SQLite, validation, and filesystem dialogs. The webview loads bundled assets. Req uses no telemetry.

SQLite is unencrypted. Secret controls keep classified values out of the database, and opt-in persistent secrets use Windows Credential Manager, macOS Keychain, or Linux Secret Service. History stores sanitized origins and execution metadata. Review exports and responses before sharing because arbitrary content can contain undisclosed secrets. [Architecture](docs/architecture.md) · [Data locations and credential behavior](docs/usage.md#local-database-and-credentials)

OAuth, GraphQL tooling, WebSockets, SSE, multipart uploads, scripts, automated runners, account sync, and team features are outside this release.

[Contributing](CONTRIBUTING.md) · [Changelog](CHANGELOG.md) · [Security](SECURITY.md) · [Validation](docs/validation.md) · [MIT License](LICENSE)
