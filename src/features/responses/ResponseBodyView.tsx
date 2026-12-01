import { Braces, FileWarning, Search, WrapText } from 'lucide-react'
import { lazy, Suspense, useMemo, useState } from 'react'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { CopyResponseButton } from './CopyResponseButton'
import { bodyLanguage, prettyJson, responseEditorLanguage } from './format-response'
import type { HttpResponse } from './http-response'

const CodeEditor = lazy(() => import('../../components/ui/CodeEditor'))

function TextBody({
  text,
  contentType,
  truncated,
  findFromShortcut,
}: {
  text: string
  contentType: string | null
  truncated: boolean
  findFromShortcut: number
}) {
  const [raw, setRaw] = useState(false)
  const [wrap, setWrap] = useState(text.length <= 1024 ** 2)
  const [findRequest, find] = useState(0)
  const language = bodyLanguage(contentType)
  const format = useMemo(
    () => (language === 'json' && !truncated ? prettyJson(text) : undefined),
    [language, text, truncated],
  )
  const pretty = format?.kind === 'formatted' && !raw
  const displayed = pretty ? format.text : text
  const note = truncated
    ? 'The preview is limited to the first 25 MiB of decoded data.'
    : format?.kind === 'invalid'
      ? 'Invalid JSON. Showing raw source.'
      : format?.kind === 'large'
        ? 'This JSON is too large or nested to format. Showing raw source.'
        : null

  return (
    <div className="response-body">
      <div className="response-toolbar">
        {language === 'json' && (
          <div aria-label="JSON view" className="response-view-mode" role="group">
            <Button
              aria-pressed={pretty}
              disabled={format?.kind !== 'formatted'}
              onClick={() => setRaw(false)}
            >
              Pretty
            </Button>
            <Button aria-pressed={!pretty} onClick={() => setRaw(true)}>
              Raw
            </Button>
          </div>
        )}
        <Button aria-pressed={wrap} onClick={() => setWrap(!wrap)}>
          <WrapText aria-hidden="true" size={14} /> Wrap
        </Button>
        <Button onClick={() => find((count) => count + 1)}>
          <Search aria-hidden="true" size={14} /> Find
        </Button>
        <CopyResponseButton label="Copy body" text={displayed} />
      </div>
      {note && (
        <p className="response-note" role="status">
          {note}
        </p>
      )}
      <Suspense
        fallback={
          <p className="editor-loading" role="status">
            Loading response editor…
          </p>
        }
      >
        <CodeEditor
          findRequest={findRequest + findFromShortcut}
          label="Response body"
          language={responseEditorLanguage(contentType, displayed.length)}
          readOnly
          value={displayed}
          wrap={wrap}
        />
      </Suspense>
    </div>
  )
}

export function ResponseBodyView({
  response,
  findFromShortcut,
}: {
  response: HttpResponse
  findFromShortcut: number
}) {
  switch (response.body.kind) {
    case 'empty':
      return (
        <EmptyState
          description="Inspect the response headers for more information."
          icon={Braces}
          title="Empty response body"
        />
      )
    case 'binary':
      return (
        <EmptyState
          description={
            response.truncated
              ? 'The first 25 MiB were read. This content type has no text preview.'
              : 'This content type has no text preview.'
          }
          icon={FileWarning}
          title="Binary or unsupported response"
        />
      )
    case 'invalid_text':
      return (
        <EmptyState
          description={`The body could not be decoded as ${response.body.charset}.`}
          icon={FileWarning}
          title="Response text is unreadable"
        />
      )
    case 'text':
      return (
        <TextBody
          contentType={response.contentType}
          findFromShortcut={findFromShortcut}
          text={response.body.text}
          truncated={response.truncated}
        />
      )
  }
}
