import { describe, expect, it } from 'vitest'
import { bodyLanguage, formatBodySize, prettyJson, responseEditorLanguage } from './format-response'

describe('response formatting', () => {
  it('formats JSON without changing numbers, duplicate keys, or escaped strings', () => {
    const literal = String.raw`{"z":9007199254740993,"z":["a,b",{"text":"a\"b"}],"empty":{}}`
    expect(prettyJson(literal)).toEqual({
      kind: 'formatted',
      text: [
        '{',
        '  "z": 9007199254740993,',
        '  "z": [',
        '    "a,b",',
        '    {',
        String.raw`      "text": "a\"b"`,
        '    }',
        '  ],',
        '  "empty": {}',
        '}',
      ].join('\n'),
    })
  })

  it('leaves invalid or expensive JSON for the raw viewer', () => {
    expect(prettyJson('{"missing":}')).toEqual({ kind: 'invalid' })
    expect(prettyJson('['.repeat(129) + '0' + ']'.repeat(129))).toEqual({ kind: 'large' })
    expect(prettyJson(JSON.stringify('x'.repeat(512 * 1024)))).toEqual({ kind: 'large' })
  })

  it('uses MIME type for syntax and formats the actual decoded size', () => {
    expect(bodyLanguage('APPLICATION/problem+JSON; charset=utf-8')).toBe('json')
    expect(bodyLanguage('application/soap+xml')).toBe('xml')
    expect(bodyLanguage('text/html')).toBe('html')
    expect(bodyLanguage(null)).toBe('plaintext')
    expect(formatBodySize(1_536)).toBe('1.5 KiB')
    expect(formatBodySize(25 * 1024 ** 2)).toBe('25.0 MiB')
  })

  it('uses a plain-text model for large response bodies', () => {
    expect(responseEditorLanguage('application/json', 1024 ** 2)).toBe('json')
    expect(responseEditorLanguage('application/json', 1024 ** 2 + 1)).toBe('plaintext')
    expect(responseEditorLanguage('text/html', 12 * 1024 ** 2)).toBe('plaintext')
  })
})
