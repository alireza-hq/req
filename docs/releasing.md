# Building and releasing Req

## Platforms and artifacts

| Platform                      | Configured packaging                              | Runtime and validation                                                                                                                                                                                   |
| ----------------------------- | ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Windows x64                   | Standalone executable and per-user NSIS installer | Requires WebView2 Evergreen. Windows 11 desktop testing verified an isolated NSIS install, restart, and uninstall with data preservation. The standalone executable uses the normal local app data path. |
| macOS Apple Silicon and Intel | `.app.zip` and DMG                                | Builds on separate native runners. Local macOS runtime testing and signing are pending.                                                                                                                  |
| Linux x64                     | AppImage and Debian package                       | Uses GTK and WebKitGTK 4.1. AppImage requires the appropriate FUSE support. Local Linux runtime testing is pending.                                                                                      |

WiX produced an isolated MSI, but its per-machine installation requires administrator privileges and returned Windows Installer error 1925 on the test host. The release workflow ships NSIS on Windows. [Tauri Windows installer guidance](https://v2.tauri.app/distribute/windows-installer/)

Unsigned Windows artifacts may trigger SmartScreen or be blocked by local policy. macOS artifacts built without a Developer ID and notarization may be blocked by Gatekeeper. Use the signing options below for distribution. [Windows signing](https://v2.tauri.app/distribute/sign/windows/) · [macOS signing](https://v2.tauri.app/distribute/sign/macos/)

## Local packaging

Use the platform prerequisites in the README and run from the repository root.
The build script passes `--locked` directly to Cargo.

```sh
pnpm install --frozen-lockfile
node scripts/build-tauri.mjs
```

On Windows, the existing workspace-local fallback initializes Node, pnpm, Rust, and the MSVC linker and SDK paths for the current command.

```powershell
.\.local\native.cmd node scripts/build-tauri.mjs
.\.local\native.cmd node scripts/collect-release.mjs windows-x64
```

The Windows artifacts are in `src-tauri/target/release/` and `src-tauri/target/release/bundle/nsis/`. The collection script copies release files and writes `SHA256SUMS-windows-x64.txt` under `release-artifacts/`. Run the same script on macOS with `macos-arm64` or `macos-x64`, or Linux with `linux-x64`.

The installer puts the app under the current Windows user's profile. Keep the uninstaller's data deletion option unchecked to retain the database and settings. Back up workspaces through the app before a reinstall or migration. The uninstall test verified retention for the default behavior.

## GitHub preparation

1. Create or choose the actual GitHub repository and configure its remote in the checkout. Use the real repository URL. Enable Actions, allow the pinned actions, and enable private vulnerability reporting if available.
2. Set optional signing secrets. Use `REQ_WINDOWS_PFX` for the base64 certificate and `REQ_WINDOWS_PFX_PASSWORD` for its password. macOS uses `APPLE_CERTIFICATE`, `APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD`, and `APPLE_TEAM_ID`. These require genuine distribution credentials. [Tauri signing variables](https://v2.tauri.app/reference/environment-variables/)
3. Check that the release commit is clean, run `node scripts/verify-release.mjs v1.0.0`, and pass local tests and security checks. Push the release branch only when authorized. Verify hosted CI on that commit.

```sh
git push -u origin main
```

4. When authorized to start release packaging, create and push the annotated version tag.

```sh
git tag -a v1.0.0 -m "Req 1.0.0"
git push origin refs/tags/v1.0.0
```

5. In GitHub Actions, confirm that tag validation, CI, and all four packaging jobs succeed. Review the draft, compare the SHA-256 files, and verify the downloads and installers on each advertised platform. Apply the security-review disposition for Linux before including its artifacts.
6. Publish the draft from GitHub after approval. Keep the installer signing notices in the release notes for artifacts distributed without production signatures.

The workflow builds under read-only permissions. Only its draft job has permission to write release contents. It creates a draft for review and leaves publication to a maintainer.
