import type { HttpHeader, HttpResponse } from '../responses/http-response'
import type { ExecutionScope } from '../storage/api'
import type { ExecutionSettings } from './execution-settings'
import { methodLabel } from './request'
import type { ApiRequest, Authentication } from './request'

const messages = {
  invalid_url: 'Enter a complete URL, such as https://example.com/path.',
  unsupported_scheme: 'Use an HTTP or HTTPS URL.',
  url_credentials: 'Remove credentials from the URL and enter them in Auth.',
  invalid_method: 'Enter a valid HTTP method without spaces.',
  invalid_framing:
    'Remove Transfer-Encoding and any duplicate or mismatched Content-Length header.',
  invalid_auth: 'Check the authentication fields and key placement in Auth.',
  conflicting_auth:
    'An enabled header or query parameter conflicts with configured authentication. Remove the duplicate before sending.',
  invalid_settings: 'Check the timeout and redirect limit in Options.',
  dns: 'The hostname could not be resolved. Check the address or DNS settings.',
  connection: 'Could not connect. Check that the server is reachable and accepting requests.',
  connection_reset:
    'The connection closed before the response finished. Check the server and retry.',
  tls: 'TLS verification failed. Check the server certificate and hostname.',
  timeout: 'The request exceeded its timeout. Check the server or increase the timeout.',
  redirect_limit:
    'The request reached its redirect limit. Check for a redirect loop or increase the limit.',
  invalid_redirect: 'The server returned an invalid or unsupported redirect URL.',
  unsafe_redirect:
    'Req blocked a redirect to another origin because the request URL or body contains credentials.',
  invalid_variable: 'Check the variable syntax. Use {{variable_name}}.',
  missing_variable:
    'A required variable is missing or disabled. Check the selected environment and variable scopes.',
  circular_variable:
    'Variables refer to each other in a cycle. Edit the referenced definitions before sending.',
  variable_limit:
    'Variable expansion exceeded its size or nesting limit. Simplify the expressions.',
  credential_missing: 'A required secret is missing. Enter a value in Variables or Auth and retry.',
  credential_unavailable:
    'Req could not read the operating system credential store. Unlock it and retry.',
  decode: 'The response compression could not be decoded. Check the server’s Content-Encoding.',
  cancelled: 'The request was cancelled.',
  busy: 'Eight requests are running. Wait for one to finish or cancel it.',
  native: 'Req could not complete the native command. Retry the request.',
}

type ErrorCode = keyof typeof messages
export type ExecutionError =
  { code: ErrorCode } | { code: 'invalid_header_name' | 'invalid_header_value'; row: number }

export function normalizeError(error: unknown): ExecutionError {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const { code } = error
    if (
      (code === 'invalid_header_name' || code === 'invalid_header_value') &&
      'row' in error &&
      typeof error.row === 'number' &&
      Number.isSafeInteger(error.row) &&
      error.row > 0
    ) {
      return { code, row: error.row }
    }
    if (typeof code === 'string' && isErrorCode(code)) return { code }
  }
  return { code: 'native' }
}

function isErrorCode(value: string): value is ErrorCode {
  return Object.hasOwn(messages, value)
}

export function errorMessage(error: ExecutionError) {
  if ('row' in error) {
    const field = error.code === 'invalid_header_name' ? 'name' : 'value'
    return `Enabled header ${error.row} has an invalid ${field}. Check it in Headers.`
  }
  return messages[error.code]
}

export type ExecutionResult =
  | { kind: 'completed'; response: HttpResponse }
  | { kind: 'failed'; error: ExecutionError }
  | { kind: 'cancelled' }

export type RequestSnapshot = {
  method: string
  url: string
  headers: HttpHeader[]
  params: HttpHeader[]
  body: { kind: 'none' } | { kind: 'json' | 'text'; content: string }
  auth: Authentication
  settings: ExecutionSettings
}

export function enabledRows(rows: ApiRequest['params'], includeMissing: boolean) {
  return rows.filter(({ enabled, needsValue }) => enabled && (includeMissing || !needsValue))
}

export function snapshotRequest(
  request: ApiRequest,
  defaults: ExecutionSettings,
  includeMissing = false,
): RequestSnapshot {
  const fields = (rows: ApiRequest['params']) =>
    enabledRows(rows, includeMissing).map(({ name, value }) => ({ name, value }))
  return {
    method: methodLabel(request.method),
    url: request.url,
    params: fields(request.params),
    headers: fields(request.headers),
    body:
      request.body.format === 'none'
        ? { kind: 'none' }
        : { kind: request.body.format, content: request.body.content },
    auth: { ...request.auth },
    settings: { ...(request.execution ?? defaults) },
  }
}

export type ExecutionTransport = {
  start: (
    id: string,
    snapshot: RequestSnapshot,
    receive: (result: ExecutionResult) => void,
    scope?: ExecutionScope,
  ) => Promise<void>
  cancel: (id: string) => Promise<boolean>
}
