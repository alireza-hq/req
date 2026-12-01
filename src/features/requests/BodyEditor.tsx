import { lazy, Suspense } from 'react'
import { Select } from '../../components/ui/Select'
import type { VariableHint } from '../environments/template'
import type { RequestBody } from './request'

const CodeEditor = lazy(() => import('../../components/ui/CodeEditor'))

export function BodyEditor({
  body,
  onChange,
  variables,
}: {
  body: RequestBody
  onChange: (body: RequestBody) => void
  variables?: VariableHint[] | undefined
}) {
  return (
    <div className="body-editor">
      <div className="body-toolbar">
        <label>
          Format
          <Select
            onChange={(event) => {
              const format = event.target.value
              if (format === 'none' || format === 'json' || format === 'text')
                onChange({ ...body, format })
            }}
            value={body.format}
          >
            <option value="none">No body</option>
            <option value="json">JSON</option>
            <option value="text">Plain text</option>
          </Select>
        </label>
      </div>
      <Suspense
        fallback={
          <p className="editor-loading" role="status">
            Loading editor…
          </p>
        }
      >
        {body.format === 'none' ? (
          <p className="editor-loading">This request has no body.</p>
        ) : (
          <CodeEditor
            label="Request body"
            language={body.format === 'json' ? 'json' : 'plaintext'}
            onChange={(content) => onChange({ ...body, content })}
            placeholder="Enter a request body"
            value={body.content}
            variables={variables}
          />
        )}
      </Suspense>
    </div>
  )
}
