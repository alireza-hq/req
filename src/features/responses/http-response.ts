export type HttpHeader = { name: string; value: string }

export type HttpResponse = {
  status: number
  statusText: string | null
  version: string
  finalUrl: string
  headers: HttpHeader[]
  body:
    | { kind: 'empty' }
    | { kind: 'text'; text: string }
    | { kind: 'binary' }
    | { kind: 'invalid_text'; charset: string }
  contentType: string | null
  decodedBytes: number
  elapsedMs: number
  redirects: { status: number; fromUrl: string; toUrl: string }[]
  cookies: {
    name: string
    value: string
    domain: string | null
    path: string | null
    expiresAt: number | null
    maxAgeSeconds: number | null
    secure: boolean | null
    httpOnly: boolean | null
    sameSite: string | null
  }[]
  truncated: boolean
}
