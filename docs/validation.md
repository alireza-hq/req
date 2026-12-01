# Req 1.0.0 validation

## Windows performance

Phase 5 and Phase 6 were measured back-to-back on Windows 11 Enterprise x64 with an Intel Core i5-10400 and 16 GiB of RAM. Both were standalone release builds using isolated synthetic workspaces and WebView2 profiles. Startup measures process launch through a ready workspace selector, including automation attachment. The cold run used a fresh WebView2 profile. The warm run reused that profile. Windows filesystem caching was left in its normal state.

| Metric                                            |            Phase 5 |            Phase 6 |
| ------------------------------------------------- | -----------------: | -----------------: |
| Fresh-profile startup, median of three            |             773 ms |             732 ms |
| Reused-profile startup, median of three           |             706 ms |             754 ms |
| Working sets summed across Req and WebView2, idle |            368 MiB |            392 MiB |
| Working sets with 24 request tabs                 |            409 MiB |            429 MiB |
| Working sets after a 12 MiB JSON response         |            526 MiB |            494 MiB |
| Send to visible status for that loopback response |             469 ms |             461 ms |
| Standalone executable                             |   20,694,528 bytes |   20,692,992 bytes |
| Initial JS, minified / gzip                       | 350.55 / 107.60 kB | 369.58 / 112.80 kB |
| Initial CSS, minified / gzip                      |    32.78 / 7.67 kB |    34.31 / 7.95 kB |

Memory numbers are single process-tree snapshots and can count shared pages more than once. Setup and WebView2 state influence startup and memory. The response sample reduced the measured increase over 24 empty drafts from 117 MiB to 65 MiB. Phase 6 skips language workers for large response models and avoids an extra full-string read on editor initialization. Search, wrapping, and full-body copying remain available. Closing tabs disposes editor models and releases their retained responses.

Monaco remains lazy. The production build reports a 2.82 MB minified editor core and 841 kB JSON contribution in deferred chunks. The editor and JSON worker assets are 342 kB and 471 kB. Vite still reports the oversized lazy chunks. The workspace-local MSVC link reports missing debug symbols in SDK objects.

A separate Phase 6 sample imported an isolated 1,500-request collection in 302 ms, rendered a filter matching all requests in 894 ms, and narrowed it to one request in 138 ms. Restart with the collection loaded took 715 ms. The latter covers the entire startup, including SQLite and the frontend. The tree now reuses its filtered and flattened results during unrelated UI updates. A Phase 5 large-tree timing and a standalone SQLite query profile were unmeasured.

## Coverage

- Automated checks covered strict frontend types, formatting, lint, production build, Rust formatting, Clippy, and 90 tests. Native tests include trusted and untrusted local TLS, cancellation, concurrent executions, migration compatibility, and credential failure handling.
- Isolated Windows desktop tests covered themes, native resizing, a simulated 2× scale, shortcuts, save and restart, a confirmation for unsaved drafts on window close, workspaces, collection and folder creation, concurrent HTTP, cancellation, authentication, environment variables, Monaco completion and response search, credential-manager restart and cleanup, history, and cURL, Postman, native collection, and workspace backup transfers.
- The final Windows development app launched through the workspace-local wrapper and accepted the new request shortcut.
- The final desktop release opened a copy of the isolated Phase 3 test database, migrated it from schema 2 to schema 3, and preserved the entity names and IDs. The source fixture remained at schema 2.
- Windows NSIS installed and uninstalled a build with a separate app identity and preserved the database. The production standalone and NSIS packages include SHA-256 values in `release-artifacts/SHA256SUMS-windows-x64.txt`.
- WiX built an isolated MSI. Its per-machine install was blocked by Windows permissions, so MSI is excluded from distribution. The macOS and Linux runtime tests, hosted CI runs, production signing, and a trusted TLS connection from the installed UI remain unverified. The Windows desktop rejected an untrusted loopback certificate, and native Windows tests verified trusted and untrusted local TLS.

[Build and release guide](releasing.md) · [Security review](security-review.md)
