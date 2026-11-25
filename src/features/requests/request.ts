export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const
export type HttpMethod = (typeof HTTP_METHODS)[number]

export function isHttpMethod(value: string): value is HttpMethod {
  return HTTP_METHODS.some((method) => method === value)
}

type KeyValueRow = {
  id: string
  name: string
  value: string
  enabled: boolean
}

export type Parameter = KeyValueRow
export type Header = KeyValueRow

export type RequestBody = {
  format: 'json' | 'text'
  content: string
}

export type Authentication =
  | { kind: 'none' }
  | { kind: 'bearer'; token: string }
  | { kind: 'basic'; username: string; password: string }

export type ApiRequest = {
  id: string
  name: string
  method: HttpMethod
  url: string
  params: Parameter[]
  headers: Header[]
  body: RequestBody
  auth: Authentication
}

export function createRequest(id: string = crypto.randomUUID()): ApiRequest {
  return {
    id,
    name: 'Untitled request',
    method: 'GET',
    url: '',
    params: [],
    headers: [],
    body: { format: 'json', content: '' },
    auth: { kind: 'none' },
  }
}
