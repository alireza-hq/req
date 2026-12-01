# Using Req

## Organizing requests

- Use the workspace selector and its adjacent menu to create, rename, switch, or delete workspaces. Req restores the last selected workspace. Switching closes its request tabs. Req asks for confirmation if any drafts have unsaved changes or any requests are running.
- Use the collection tree to create collections, nested folders, and saved requests. Open an item's actions using its menu button, right-click, or **Shift+F10**. Use **F2** to rename and the arrow keys to navigate, expand, or collapse items.
- Drag folders and requests into a collection or folder, or between sibling items. **Move to…**, **Move up**, and **Move down** provide the same operations by keyboard. Collection and folder duplication copies their descendants with new identifiers. A request deleted while open stays in its tab as an unsaved draft.
- **Save** opens a destination dialog for a new draft and updates an existing saved request in place. The unsaved indicator clears only when the database confirms that snapshot. Edits made during the save remain unsaved.
- Closing Req asks for confirmation if drafts are unsaved or requests are running. Wait for in-progress storage changes to finish before closing the window.
- **History** groups executions by local date. Search by method, saved origin, or outcome, and use the method and outcome filters to narrow results. Open a row as a new draft or delete it. Clearing history affects the selected workspace. Req retains up to 1,000 entries per workspace, including failed and cancelled executions.

## Sending requests

Use **Send** or **Ctrl+Enter** on Windows and Linux, or **Command+Enter** on macOS. Tabs can send concurrently, up to eight active executions across the workspace. **Cancel** affects only the current tab's execution. Closing a tab cancels its active execution and releases its response. Edits during a request apply to the next send.

Req supports HTTP and HTTPS, including localhost and private networks. Use the **Custom** method option to send another valid method token. Enabled parameters are appended to the URL in row order, with duplicate names preserved. Disabled rows are omitted. Existing query parameters remain in the URL.

Choose **No body**, **JSON**, or **Plain text** in Body. Req sends JSON and text with variable substitutions applied. It preserves empty bodies and warns when GET or HEAD has a body. Their default content types are `application/json` and `text/plain; charset=utf-8`. An enabled Content-Type header takes precedence. Req rejects Transfer-Encoding and duplicate or mismatched Content-Length.

Req defaults to a 30-second timeout, enabled redirects, and a limit of 10 hops. The timeout covers the full redirect chain and body read. Change the application defaults in **Settings** or override them under **Options** on an individual request. Timeout accepts 0.001 to 600 seconds. The redirect limit accepts 0 to 30 hops.

## Environments and variables

Open **Environments** to create, rename, duplicate, or delete an environment and edit its variables. The **Variable scope** selector also opens workspace globals and collection variables. The title bar selects the active environment for the current workspace or **No environment**. Use **Enabled** to control which definitions participate.

Write variables as `{{base_url}}/api/{{api_version}}/users`. The active environment takes precedence over the request's collection, followed by workspace globals. Names are case-sensitive, use up to 80 letters, digits, underscores, dots, or hyphens, and must be unique within a scope. A disabled definition is skipped, so a lower-precedence definition can supply its value.

Rust resolves variables in URLs, header and parameter names and values, body contents, and auth fields before sending. Nested references may be up to 16 levels deep. Expansion is limited to 8 MiB of request fields and 4,096 references. Missing, invalid, and circular references stop the send. JSON substitution inserts the value as text, so include any required JSON quotes or escaping in the template. Saved requests keep their template expressions. Body templates use the existing body-content opt-in.

Type `{{` to see variable names and their effective scope. Monaco highlights references in request bodies and marks unresolved names. The resolved URL preview hides the entire URL if it includes a secret. The preview leaves authentication credentials out of the address.

## Authentication

Req supports **No authentication**, **Inherit authentication**, **Basic**, **Bearer**, and **API key**. Use **Configure authentication…** in a collection or folder's actions to set its profile. Inherited requests use the nearest explicitly configured folder, then the collection. **No authentication** overrides parents. Moving a saved request recalculates its inheritance.

API keys support header and query placement, and both key fields accept variables. Req rejects a selected API key when an enabled header uses the same name, case-insensitively, or a query parameter or URL query key uses the same name, case-sensitively. Basic and Bearer reject a conflicting Authorization header. Enter a standalone variable reference for a credential value to keep the value out of the saved request.

## Inspecting responses

- Status, protocol, final URL, redirect hops, and elapsed time come from the native execution. The response size counts decoded body bytes retained in the preview. Network transfer size is unavailable.
- Req streams gzip, Brotli, HTTP deflate, and Zstandard responses. It retains up to **25 MiB** of decoded data per response and marks truncated previews. The Headers tab preserves duplicate fields and their original content encodings.
- The read-only body viewer supports pretty and raw JSON, text, HTML source, and XML source. It includes Find, Copy, and Wrap controls. Invalid or very large JSON stays in raw view. Binary bodies and unreadable character encodings show an indication alongside the response metadata. HTML source is never loaded as a document.
- The Headers tab filters and copies visible rows. The Cookies tab parses final-response Set-Cookie fields, including Domain, Path, Expires, Max-Age, Secure, HttpOnly, and SameSite. Req keeps no cookie jar.

Open **Settings → Keyboard shortcuts** for platform bindings. **Ctrl+Tab** and **Ctrl+Shift+Tab** cycle through open requests. Use **Ctrl+Shift+F** or **Command+Shift+F** to search the current response.

## Importing, exporting, and backing up

Open **Import** in Collections or the workspace menu. Paste a cURL command to open a new draft, or choose a Postman collection, Postman environment, Req collection, or Req workspace JSON file. The preview shows the destination, item counts, and compatibility warnings. Rename or skip imports with conflicting names.

Use **Copy as cURL** in the request editor, **Export collection…** in a collection's actions, **Export environment** for a selected environment, or **Export portable backup…** in the workspace menu. Review the preview before copying or saving. A workspace restore creates a new workspace and keeps the existing one available.

The portability guide details the supported cURL options, Postman mappings, native JSON format, and secret handling. [Import and export guide](portability.md)

## Local database and credentials

The database is `req.sqlite3` in Tauri's app-local data directory. SQLite may create adjacent `-wal` and `-shm` files.

| Platform | Default file                                                                                 |
| -------- | -------------------------------------------------------------------------------------------- |
| Windows  | `%LOCALAPPDATA%\app.req.desktop\req.sqlite3`                                                 |
| macOS    | `~/Library/Application Support/app.req.desktop/req.sqlite3`                                  |
| Linux    | `$XDG_DATA_HOME/app.req.desktop/req.sqlite3` or `~/.local/share/app.req.desktop/req.sqlite3` |

Req creates a default workspace on first launch, runs forward-only migrations, and imports legacy appearance, layout, and execution preferences once. Migration 003 adds environments, active environment selections, scoped variables, inherited auth profiles, vault references, and a cleanup queue. It preserves existing workspaces and requests. If initialization fails, use **Retry** after checking disk access or free space. Req reports an unsupported schema version and leaves the database in place.

The database is unencrypted. Mark a variable **Secret** before entering its value. Secret values are session-only until you explicitly opt into the OS credential manager. Req uses Windows Credential Manager with local persistence, macOS Keychain, or Linux Secret Service in your desktop session. If the service is locked or unavailable, unlock it or use a session value. Restart Req if the service became available after startup. Platform stores impose their own length and access limits.

SQLite contains opaque credential references. Duplicating an environment or request copies its definitions and templates. Enter replacement values for duplicated literal secrets. Deletions and replacements retire vault entries through a durable cleanup queue. If cleanup is pending, retry it from **Environments** after unlocking the credential service.

For literal request credentials, save the request and its auth settings first, then use the key icon in **Auth**, next to a private parameter or header, or under **Options** for a private URL or body. When the request field is empty, Req uses the associated credential. SQLite excludes literal values from Authorization, Cookie, recognized API-key and credential fields, and private rows. It retains standalone variable references and standard `Bearer {{token}}` or `Basic {{value}}` header templates. Basic usernames and API key names are configuration metadata. Use secret variables for sensitive names.

Req removes literal recognized credential query values and URL fragments when saving. Use **Keep URL in session only** for sensitive paths, hosts, or unfamiliar query keys. Req saves body contents only when you opt in, up to 4 MiB per body.

History keeps a sanitized origin, method, execution time, outcome, and available HTTP metadata. It omits the origin for templated, session-only, or invalid URLs and excludes all paths and query strings. Raw responses remain in memory. Server responses may echo credentials in bodies, headers, or cookies, so review them before copying.
