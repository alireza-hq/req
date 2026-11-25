# Req

Req is an open-source, local-first desktop API client for Windows, macOS, and Linux. It composes and sends HTTP requests through Rust and keeps drafts and responses in memory.

## Getting started

Install Git, Node.js 24 LTS (24.15 or newer), and Rust via rustup. The repository pins Rust and pnpm. [Node.js downloads](https://nodejs.org/en/download) · [Rust installation](https://rustup.rs/)

### Windows

Install Visual Studio Build Tools with **Desktop development with C++**, including the MSVC toolset and Windows SDK. Install the WebView2 Evergreen Runtime if it is missing. Use the MSVC Rust host for your architecture. Open a new terminal after installation. [Tauri Windows prerequisites](https://v2.tauri.app/start/prerequisites/#windows)

### macOS

Install the Xcode Command Line Tools, or install full Xcode and complete its first launch.

```sh
xcode-select --install
```

[Tauri macOS prerequisites](https://v2.tauri.app/start/prerequisites/#macos)

### Linux

Install WebKitGTK 4.1 and the native build tools for your distribution. For Debian and Ubuntu, use these packages.

```sh
sudo apt-get update
sudo apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev build-essential \
  curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev
```

[Tauri Linux prerequisites](https://v2.tauri.app/start/prerequisites/#linux)

### Launch and build

Run these commands from the repository root on any supported platform.

```sh
npm install --global @pnpm/exe@12.23.0
pnpm install --frozen-lockfile
pnpm tauri dev
```

Use `pnpm dev` to open the frontend in a browser at `http://127.0.0.1:1420`. Sending requests requires the Tauri desktop app. Run `pnpm tauri build` to produce the desktop executable and platform installers, or use `pnpm tauri build --no-bundle` to compile just the executable.

## Sending requests

Use **Send** or **Ctrl+Enter** on Windows and Linux, or **Command+Enter** on macOS. Tabs can send concurrently, up to eight active executions across the workspace. **Cancel** affects only the current tab's execution. Closing a tab cancels its active execution and releases its response. Edits during a request apply to the next send.

Req supports HTTP and HTTPS, including localhost and private networks. Use the **Custom** method option to send another valid method token. Enabled parameters are appended to the URL in row order, with duplicate names preserved. Disabled rows are omitted. Existing query parameters remain in the URL.

Choose **No body**, **JSON**, or **Plain text** in Body. JSON and text are sent as entered, including empty content. Their default content types are `application/json` and `text/plain; charset=utf-8`. An enabled Content-Type header takes precedence. Req rejects Transfer-Encoding, duplicate or mismatched Content-Length, and a request that combines an enabled Authorization header with configured Basic or Bearer auth. Enter credentials through **Auth** or an explicit header.

Req defaults to a 30-second timeout, enabled redirects, and a limit of 10 hops. The timeout covers the full redirect chain and body read. Change the workspace defaults in **Settings** or override them under **Options** on an individual request. Timeout accepts 0.001 to 600 seconds. The redirect limit accepts 0 to 30 hops.

## Inspecting responses

- Status, protocol, final URL, redirect hops, and elapsed time come from the native execution. The response size counts decoded body bytes retained in the preview. Network transfer size is unavailable.
- Req streams gzip, Brotli, HTTP deflate, and Zstandard responses. It retains up to **25 MiB** of decoded data per response and marks truncated previews. The Headers tab preserves duplicate fields and their original content encodings.
- The read-only body viewer supports pretty and raw JSON, text, HTML source, and XML source. It includes Find, Copy, and Wrap controls. Invalid or very large JSON stays in raw view. Binary bodies and unreadable character encodings show an indication alongside the response metadata. HTML source is never loaded as a document.
- The Headers tab filters and copies visible rows. The Cookies tab parses final-response Set-Cookie fields, including Domain, Path, Expires, Max-Age, Secure, HttpOnly, and SameSite. Req keeps no cookie jar.

Use Ctrl on Windows and Linux or Command on macOS with **T** for a new tab, **S** to save for the session, and **K** to focus the collection filter. Close the active request with **Ctrl+W** on Windows and Linux or **Command+Shift+W** on macOS. New saved requests appear in Scratchpad.

## Architecture

| Path             | Responsibility                                                                                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app`        | Workspace composition and global shortcuts                                                                                                                          |
| `src/components` | Reusable controls, desktop chrome, and panel resizing                                                                                                               |
| `src/features`   | Collection, request, response, environment, history, and settings code. The requests feature owns the tab registry and creates a Zustand editor store for each tab. |
| `src/stores`     | Shared workspace navigation and persisted appearance and layout preferences                                                                                         |
| `src/styles`     | Tailwind CSS v4, semantic tokens, and feature layouts                                                                                                               |
| `src-tauri`      | Native window, scoped IPC commands, and the pooled reqwest engine with Rustls, cancellation, and streaming response decoding                                        |

The main WebView has permission to start and cancel requests through Tauri IPC. The CSP allows the app's local assets, bundled Monaco workers, and Tauri's local IPC transport. API traffic goes through Rust. TLS certificates and hostnames are verified against platform trust. Connections are direct. Proxy configuration is deferred.

Redirects accept HTTP and HTTPS destinations. When the scheme, host, or effective port changes, Req removes user headers and authentication to avoid forwarding credentials, including custom API-key headers. It sends no automatic Referer. A 301 or 302 changes POST to GET, a 303 changes methods other than HEAD to GET, and 307 or 308 preserves the method and body.

Drafts, request contents, responses, and per-request overrides stay in memory. Only theme, panel dimensions, and global execution defaults persist. SQLite, request history, environment substitution, sync, accounts, collaboration, GraphQL tooling, WebSockets and SSE, multipart, file transfer, scripting, test runners, persistent cookies, and client certificates are deferred.

The contribution guide lists development checks and the commit workflow. Req is available under the MIT License. [Contribution guide](CONTRIBUTING.md) · [License](LICENSE)
