# Architecture

| Area              | Implementation                                                                                                                                                                                                            |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Desktop shell     | `src/app` composes the active workspace, request tabs, shortcuts, and dialogs. `src/components` provides shared keyboard-accessible controls and layout.                                                                  |
| Frontend features | `src/features` owns the editors, response inspection, collection tree, history, environments, transfers, and settings. Zustand stores hold workspace navigation, preferences, and one editor and execution store per tab. |
| HTTP              | `src-tauri/src/http` pools Rustls-backed reqwest connections, handles explicit redirects, and streams decoded responses. `executions.rs` bounds concurrent work and tracks cancellation.                                  |
| Storage           | `src-tauri/src/storage` uses a dedicated SQLite worker with a bounded queue. Repository writes use parameterized SQL and transactions. The database uses foreign keys, WAL, a busy timeout, and forward-only migrations.  |
| Credentials       | The native store owns variable resolution and credential lookup. SQLite keeps non-sensitive metadata and credential references. Session values remain in memory.                                                          |
| Portability       | `src-tauri/src/portable` owns cURL and JSON formats and bounds inputs. `transfer_commands.rs` keeps native file selection outside the webview and hands approved imports to transactional storage.                        |

Request execution captures a workspace-scoped draft and environment context, resolves template expressions in Rust, and sends the resolved request through the native HTTP engine. The UI applies results only to the matching execution and tab. Response editors mount on demand, dispose their models on unmount, and use plain text for large source previews. Closing a tab drops its stored response.

The database identifier remains `app.req.desktop`. Migrations run in order inside transactions and update SQLite's schema version with each successful migration. A database from a newer schema produces a recovery message and remains intact.

[Using Req](usage.md) · [Portable formats and limits](portability.md) · [Security review](security-review.md)
