import type { ExecutionSettings } from './execution-settings'

export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const
type StandardMethod = (typeof HTTP_METHODS)[number]
export type HttpMethod = StandardMethod | { custom: string }

export function isHttpMethod(value: string): value is StandardMethod {
  return HTTP_METHODS.some((method) => method === value)
}

export function methodLabel(method: HttpMethod) {
  return typeof method === 'string' ? method : method.custom
}

type KeyValueRow = {
  id: string
  name: string
  value: string
  enabled: boolean
  sessionOnly?: boolean
  needsValue?: boolean
}

export type Parameter = KeyValueRow
export type Header = KeyValueRow

export type RequestBody = {
  format: 'none' | 'json' | 'text'
  content: string
}

export type Authentication =
  | { kind: 'none' }
  | { kind: 'inherit' }
  | { kind: 'bearer'; token: string }
  | { kind: 'basic'; username: string; password: string }
  | { kind: 'api_key'; name: string; placement: 'header' | 'query'; value: string }

export type ApiRequest = {
  id: string
  name: string
  description?: string | null
  method: HttpMethod
  url: string
  params: Parameter[]
  headers: Header[]
  body: RequestBody
  auth: Authentication
  execution?: ExecutionSettings | undefined
  keepBody?: boolean | undefined
  urlSessionOnly?: boolean | undefined
}

export function createRequest(id: string = crypto.randomUUID()): ApiRequest {
  return {
    id,
    name: 'Untitled request',
    method: 'GET',
    url: '',
    params: [],
    headers: [],
    body: { format: 'none', content: '' },
    auth: { kind: 'none' },
  }
}
