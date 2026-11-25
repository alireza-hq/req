# Req

Req is an open-source, local-first desktop API client for Windows, macOS, and Linux. Version 0.1.0 builds the workspace for composing HTTP requests.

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

Use `pnpm dev` to open the frontend in a browser at `http://127.0.0.1:1420`. Run `pnpm tauri build` to produce the desktop executable and platform installers, or use `pnpm tauri build --no-bundle` to compile just the executable.

## What works in Phase 1

- Dark and light themes, keyboard and pointer resizing, and native window controls.
- Collections with filtering and collapsible folders, a history view, and selectable example environments.
- Independent tabs with HTTP method and URL editing, parameter and header rows, local Monaco JSON and text editing, and Basic or Bearer auth composition.
- Request and response sections, unsaved indicators, and a confirmation before discarding edited tabs.
- Session-only Save. New saved requests appear in Scratchpad and can be reopened until the app exits.

Use Ctrl on Windows and Linux or Command on macOS with **T** for a new request, **S** to save, and **K** to focus the collection filter. Close the active request with **Ctrl+W** on Windows and Linux or **Command+Shift+W** on macOS.

Send is disabled during this phase. Response fields remain unavailable until HTTP execution exists. Drafts, collections, and authentication inputs live in memory. Only the theme and panel dimensions are stored locally. Database persistence, HTTP execution and history, environment variable substitution, synchronization, accounts, telemetry, and collaboration are deferred.

## Architecture

| Path             | Responsibility                                                                                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app`        | Workspace composition and global shortcuts                                                                                                                          |
| `src/components` | Reusable controls, desktop chrome, and panel resizing                                                                                                               |
| `src/features`   | Collection, request, response, environment, history, and settings code. The requests feature owns the tab registry and creates a Zustand editor store for each tab. |
| `src/stores`     | Shared workspace navigation and persisted appearance and layout preferences                                                                                         |
| `src/styles`     | Tailwind CSS v4, semantic tokens, and feature layouts                                                                                                               |
| `src-tauri`      | Rust entry point, native window, bundling, and security configuration                                                                                               |

The WebView loads local production assets and bundled Monaco workers. Its CSP restricts scripts, workers, and connections to the application's origin. Inline style declarations support Monaco and adjustable panel dimensions. The desktop shell exposes no privileged commands or plugin capabilities. Native window chrome follows the operating system's appearance.

The contribution guide lists development checks and the commit workflow. Req is available under the MIT License. [Contribution guide](CONTRIBUTING.md) · [License](LICENSE)
