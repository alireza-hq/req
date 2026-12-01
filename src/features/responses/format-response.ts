export function bodyLanguage(contentType: string | null) {
  const type = contentType?.split(';', 1)[0]?.trim().toLowerCase()
  if (type?.endsWith('/json') || type?.endsWith('+json')) return 'json'
  if (type?.endsWith('/xml') || type?.endsWith('+xml')) return 'xml'
  return type === 'text/html' ? 'html' : 'plaintext'
}

export function responseEditorLanguage(contentType: string | null, length: number) {
  // Keep the full source searchable while avoiding language workers on large responses.
  return length > 1024 ** 2 ? 'plaintext' : bodyLanguage(contentType)
}

export function formatBodySize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KiB`
  return `${(bytes / 1024 ** 2).toFixed(1)} MiB`
}

type FormattedJson = { kind: 'formatted'; text: string } | { kind: 'invalid' | 'large' }

export function prettyJson(text: string): FormattedJson {
  // Bound formatting work and indentation growth independently of the network preview.
  if (text.length > 512 * 1024) return { kind: 'large' }
  try {
    JSON.parse(text)
  } catch {
    return { kind: 'invalid' }
  }

  // Preserve literal number spelling, escapes, duplicate keys, and key order.
  const tokens = text.match(/"(?:[^"\\]|\\.)*"|[{}[\],:]|[^{}[\],:"\s]+/g) ?? []
  let formatted = ''
  let depth = 0
  for (const [index, token] of tokens.entries()) {
    switch (token) {
      case '{':
      case '[': {
        depth += 1
        if (depth > 128) return { kind: 'large' }
        formatted += token
        const next = tokens[index + 1]
        if (next !== '}' && next !== ']') formatted += `\n${'  '.repeat(depth)}`
        break
      }
      case '}':
      case ']': {
        depth -= 1
        const previous = tokens[index - 1]
        if (previous !== '{' && previous !== '[') formatted += `\n${'  '.repeat(depth)}`
        formatted += token
        break
      }
      case ',':
        formatted += `,\n${'  '.repeat(depth)}`
        break
      case ':':
        formatted += ': '
        break
      default:
        formatted += token
    }
    if (formatted.length > 2 * 1024 ** 2) return { kind: 'large' }
  }
  return { kind: 'formatted', text: formatted }
}
