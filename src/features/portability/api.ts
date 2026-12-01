import { invoke } from '@tauri-apps/api/core'
import type { ExecutionContext } from '../environments/native'
import type { RequestSnapshot } from '../requests/execution'
import type { ApiRequest, HttpMethod } from '../requests/request'
import { createRequest, isHttpMethod } from '../requests/request'
import type { ExecutionScope } from '../storage/api'

export type Format =
  'curl' | 'postman20' | 'postman21' | 'postman_environment' | 'req_collection' | 'req_workspace'
export type ExportFormat =
  'postman_collection' | 'postman_environment' | 'req_collection' | 'req_workspace'
export type Shell = 'bash' | 'powershell'
export type Summary = {
  format: Format
  name: string
  collectionNames: string[]
  environmentNames: string[]
  counts: {
    collections: number
    environments: number
    folders: number
    requests: number
    variables: number
  }
  warnings: string[]
  canStoreEnvironmentSecrets: boolean
}
export type ImportPreview = { id: string; summary: Summary; conflict: boolean }
export type ExportPreview = { id: string; text: string; warnings: string[] }
export type CommitOptions = {
  id: string
  rename: string | null
  conflict: 'rename' | 'skip'
  acknowledgeWarnings: boolean
  storeEnvironmentSecrets: boolean
}
export type ImportOutcome =
  | { kind: 'imported'; name: string }
  | { kind: 'skipped' }
  | { kind: 'draft'; request: RequestSnapshot }
export type CurlTarget = {
  request: RequestSnapshot
  scope: Omit<ExecutionScope, 'context'>
  context: ExecutionContext
  hideBody: boolean
}
export type CurlSelection = CurlTarget & { shell: Shell; resolved: boolean }

export const transfer = {
  previewCurl: (workspaceId: string, input: string) =>
    invoke<ImportPreview>('preview_curl_import', { workspaceId, input }),
  pickFile: (workspaceId: string) =>
    invoke<ImportPreview | null>('pick_portable_import', { workspaceId }),
  import: (options: CommitOptions) => invoke<ImportOutcome>('commit_portable_import', { options }),
  discard: (id: string) => invoke<void>('discard_portable_preview', { id }),
  previewFile: (workspaceId: string, format: ExportFormat, entity: string | null) =>
    invoke<ExportPreview>('preview_portable_export', { workspaceId, format, entity }),
  saveFile: (id: string) => invoke<boolean>('save_portable_export', { id }),
  previewCommand: (selection: CurlSelection) =>
    invoke<{ command: string; redacted: boolean }>('preview_curl_export', { selection }),
  sensitiveCommand: (selection: CurlSelection) =>
    invoke<string | null>('confirm_sensitive_curl_export', { selection }),
}

export function importedDraft(request: RequestSnapshot): ApiRequest {
  const method: HttpMethod = isHttpMethod(request.method)
    ? request.method
    : { custom: request.method }
  const rows = (items: RequestSnapshot['params']) =>
    items.map((item) => ({ ...item, id: crypto.randomUUID(), enabled: true }))
  return {
    ...createRequest(),
    name: 'Imported cURL request',
    method,
    url: request.url,
    headers: rows(request.headers),
    params: rows(request.params),
    body:
      request.body.kind === 'none'
        ? { format: 'none', content: '' }
        : { format: request.body.kind, content: request.body.content },
    auth: request.auth,
    execution: request.settings,
  }
}

export const importLabels: Record<Format, string> = {
  curl: 'cURL command',
  postman20: 'Postman collection v2.0',
  postman21: 'Postman collection v2.1',
  postman_environment: 'Postman environment',
  req_collection: 'Req collection v1',
  req_workspace: 'Req workspace backup v1',
}

export const exportLabels: Record<ExportFormat, string> = {
  postman_collection: 'Postman collection v2.1',
  postman_environment: 'Postman environment',
  req_collection: 'Req collection v1',
  req_workspace: 'Req workspace backup v1',
}

const errors = {
  too_large:
    'The input exceeds the size limit. Use a JSON file up to 8 MiB or a cURL command up to 256 KiB.',
  invalid_curl: 'Enter one complete cURL command with an HTTP or HTTPS URL.',
  unsafe_syntax:
    'Remove shell operators or expansions. Quote literal values and use a line continuation for multiline commands.',
  unsupported_option:
    'The command uses an unsupported cURL option or value. Check the supported options and try again.',
  ambiguous_curl:
    'The command combines conflicting options or multiple URLs. Import one request at a time.',
  file_reference:
    'This option refers to a file or stdin. Paste the supported body or header text inline.',
  unsafe_tls: 'Remove -k or --insecure. Req verifies TLS certificates.',
  invalid_request:
    'A request contains an invalid URL, header, method, or incompatible authentication setting.',
  invalid_json: 'This file is not valid UTF-8 JSON.',
  invalid_document:
    'Check the document structure, names, and field limits. A variable name must be unique within its scope.',
  unsupported_format:
    'Choose a supported Postman collection or environment, Req collection, or Req workspace backup.',
  unsupported_version:
    'This document uses an unsupported schema version. Export it in a supported version and try again.',
  limit_exceeded:
    'The document exceeds the folder, item, or field limits. Split it into smaller imports.',
  conflict:
    'This name already exists in the destination. Enter a different name or skip the import.',
  approval_required: 'Review and acknowledge the warnings before continuing.',
  file_access: 'Req could not read or write the selected file. Check its location and permissions.',
  credential_unavailable:
    'A credential could not be accessed. Unlock the OS credential store or use session-only credentials.',
  not_found: 'The selected workspace or item is no longer available.',
  sensitive_redirect:
    'Turn off Follow redirects in request Options before copying real credentials.',
  unresolved_variable:
    'A variable could not be resolved. Check the active environment or export templates.',
  expired: 'This preview expired or was replaced. Generate a new preview.',
}

export function transferError(error: unknown) {
  if (typeof error === 'object' && error && 'code' in error && typeof error.code === 'string') {
    const key = error.code
    if (knownError(key)) return errors[key]
  }
  return 'Req could not complete the transfer. Try again.'
}

function knownError(key: string): key is keyof typeof errors {
  return Object.hasOwn(errors, key)
}

const warnings: Record<string, string> = {
  curl_timeout_default: 'cURL’s unlimited default timeout becomes 30 seconds in Req.',
  curl_redirect_limit: 'cURL’s default redirect limit becomes 30 in Req.',
  curl_private_draft:
    'The imported draft contains authentication or private fields. Review them before sharing.',
  classified_values_session: 'Recognized credentials are kept in memory by default.',
  classified_values_removed: 'Recognized sensitive values were removed.',
  classified_body_omitted:
    'Bodies with recognizable credential values are excluded from files and kept in memory on import.',
  postman_unsupported_auth:
    'Unsupported authentication is replaced with explicit No Auth. Configure those requests before sending.',
  postman_unsupported_body:
    'Unsupported body formats become No body. Review those requests before sending.',
  postman_file_body:
    'Multipart and file bodies are omitted. Configure those requests before sending.',
  postman_scripts: 'Scripts and collection events are omitted.',
  postman_examples: 'Saved Postman responses and examples are omitted.',
  postman_protocol: 'Postman protocol, proxy, and certificate overrides are omitted.',
  postman_path_variables:
    'Postman path-variable bindings are omitted. Review the affected URL paths.',
  postman_url_auth: 'Postman URL authentication metadata is omitted.',
  postman_execution: 'Postman collection export omits request timeout and redirect overrides.',
  postman_secret_classification:
    'Postman collection variables have limited secret metadata. Secret values are blank.',
  private_fields_omitted: 'Private request fields and literal credentials are excluded.',
}

export function warningText(code: string) {
  return warnings[code] ?? 'Some file content could not be represented in the selected format.'
}
