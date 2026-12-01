# Import, export, and portability

Choose **Import** in Collections or the workspace menu. File imports are detected by the contents of the JSON document. The preview identifies the format, destination, names, item counts, and warnings before a write. Collection and environment imports target the selected workspace. Conflicts can be skipped or renamed. Req checks the destination again before committing and assigns new identifiers to imported entities.

## cURL

Req accepts one pasted `curl` or `curl.exe` command and opens it as an unsaved draft. These options are supported within the subset described below. [cURL manual](https://curl.se/docs/manpage.html)

| Options                                          | Supported behavior                                                |
| ------------------------------------------------ | ----------------------------------------------------------------- |
| `-X`, `--request`                                | Explicit method, including custom method tokens                   |
| `-I`, `--head`                                   | HEAD when no conflicting method or body is supplied               |
| `-H`, `--header`                                 | Inline header rows, including duplicates                          |
| `-d`, `--data`, `--data-raw`, `--data-binary`    | Inline text or JSON with a JSON Content-Type                      |
| `--json`                                         | Inline JSON with JSON Content-Type and Accept defaults            |
| `-u`, `--user`                                   | Inline Basic username and password                                |
| `-L`, `--location`, `--max-redirs`               | Follow redirects and set a maximum of 0 to 30 hops                |
| `-m`, `--max-time`                               | Positive timeout from 0.001 to 600 seconds                        |
| `--url`, `--`                                    | One positional or explicit HTTP or HTTPS URL                      |
| `-g`, `--globoff`, `-q`, `--disable`, `--proto*` | Generated safety flags with the restricted values described below |

With no explicit method, URL-only requests use GET and a body generally implies POST. Req recognizes Bearer credentials supplied in an Authorization header. Query values in the URL stay in their original order, including duplicates. An omitted or unlimited cURL timeout uses Req's 30-second fallback after acknowledgment. Following redirects without an explicit maximum uses 30 hops after acknowledgment. A first-position `-q` suppresses cURL's personal config file. The only supported `--proto` and `--proto-redir` value is `=http,https`.

The parser handles Bash single and double quotes, escapes, and backslash continuations, plus common PowerShell quoting and backtick continuations for `curl.exe`. It rejects shell expansions, pipelines, redirects, file references, ambiguous option combinations, unsupported curl options, and switches that relax TLS verification. It never runs a shell or curl and sends no traffic.

**Copy as cURL** generates Bash or PowerShell commands. PowerShell output uses `curl.exe` and targets PowerShell 7.3 or later with Standard or Windows native argument passing. Commands include the method, URL and enabled parameters, enabled headers, supported body, auth, timeout, and redirect settings. cURL controls its own redirect behavior and can replay custom headers. Disable redirects before exporting for use with real credentials. Replace template expressions and `REDACTED` placeholders before running the result. [PowerShell native argument parsing](https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.core/about/about_Parsing)

## Postman

Req reads Postman Collection v2.0 and v2.1 and writes v2.1. The supported subset includes collection and folder hierarchies, item order, descriptions, methods, URL templates, query rows, header rows, raw JSON and plain-text bodies, collection variables, and Basic, Bearer, API key, and inherited authentication. Structured query rows take precedence when both structured and raw query data are supplied. Enabled and disabled flags and repeated row names are preserved. [Postman collection schemas](https://schema.postman.com/)

Preview warnings identify scripts and events, response examples, protocol and certificate settings, Postman path-variable bindings, unsupported auth, and unsupported bodies such as multipart, file, and URL-encoded bodies. If you accept the warnings, unsupported authentication becomes explicit No Auth and unsupported bodies become empty. Req exports recognized credentials and private fields with empty values. Postman export omits Req-specific request execution overrides and has limited secret classification for collection variables. The export preview lists these losses.

Use the **Environments** activity to export a selected environment as Postman JSON. Environment import and export preserve names, enabled flags, variable definitions, and secret flags supported by the format. Imported secret values are session-only by default. Choose the OS credential manager in the import preview to persist them. If the credential service cannot complete the write, Req rolls back the import. Exports omit secret values and credential references.

## Native Req format v1

Use UTF-8 JSON. Ordered arrays carry the display order of collections, environments, nested items, variables, headers, and query rows. A collection file uses `"format": "req.collection"` and a `collection` payload. A workspace uses `"format": "req.workspace"` and a `workspace` payload. Both carry `"version": 1`. Req rejects unknown formats and unsupported versions before writing. A minimal collection looks like this.

```json
{
  "format": "req.collection",
  "version": 1,
  "collection": {
    "metadata": { "name": "Example API", "description": null },
    "auth": { "kind": "inherit" },
    "variables": [],
    "items": []
  }
}
```

| Record       | Version 1 fields                                                                                                            |
| ------------ | --------------------------------------------------------------------------------------------------------------------------- |
| Workspace    | `metadata`, `collections`, `environments`, `globals`, optional zero-based `activeEnvironment`, optional `executionDefaults` |
| Collection   | `metadata`, `auth`, `variables`, `items`                                                                                    |
| Environment  | `name`, `variables`                                                                                                         |
| Folder item  | `kind: "folder"`, `metadata`, `auth`, `items`                                                                               |
| Request item | `kind: "request"`, `request`                                                                                                |
| Request      | `metadata`, `method`, `url`, `params`, `headers`, `body`, `auth`, optional `execution`                                      |
| Field row    | `name`, `value`, `enabled`, optional `private`                                                                              |
| Variable     | `name`, optional `value`, optional `description`, `enabled`, `secret`                                                       |
| Metadata     | `name`, optional `description`                                                                                              |
| Body         | `format` of `none`, `json`, or `text`, and `content`                                                                        |
| Execution    | `timeoutMs`, `followRedirects`, `maxRedirects`                                                                              |

Auth records use `kind` of `inherit`, `none`, `basic`, `bearer`, or `api_key`. Basic includes `username`. API key includes `name` and `placement` of `header` or `query`. Credential-bearing auth records may include a non-secret variable reference as `template`. A missing optional field or JSON `null` indicates an absent value. Req holds the portable schema independently of SQLite and preserves template expressions.

## Backup and restore

**Export portable backup…** includes workspace metadata, ordered collections and folders, saved requests, globals, environments, active environment selection, non-sensitive auth profiles, and execution defaults. It omits history, unsaved drafts, responses, cookies, credentials, secret values, and OS credential references. No database or machine-specific application metadata is copied.

Restore creates a new workspace in a single transaction. A failure rolls back the workspace and its contents. Select the restored workspace when ready. Backup execution defaults become overrides for restored requests that lack their own override, keeping other workspaces' settings intact. Appearance and window layout remain application-wide.

## Data limits and review

- Req accepts JSON files up to 8 MiB and pasted cURL commands up to 256 KiB. File imports are limited to 32 item levels, 2,000 folder and request items, and 256 collections or environments per workspace, variables per scope, and rows per request field list. Body content is limited to 4 MiB and general field values to 64 KiB. Existing Req entity limits also apply.
- Req removes recognized credential values and values explicitly marked private when creating file previews. Collection and workspace imports keep classified literal values in memory if the source contains them. Req excludes these values from SQLite, history, and later file exports. Empty credentials can require re-entry after reopening.
- cURL previews mask recognized credentials and private fields, including session-only bodies. Resolved previews reuse native variable resolution in a redacted mode without reading credential values from the OS vault. Copying actual resolved values requires a separate native confirmation. Clipboard history and other applications can read the command.
- Arbitrary URL paths, descriptions, variable values, and body text can contain secrets Req cannot identify. Inspect the preview before sharing. A real server may also echo credentials in its response.
- File access uses native open and save dialogs. Only the files the user selects are read or written. Export files are staged beside their destinations and committed atomically, with a separate confirmation for overwrites.
