import { lazy, Suspense } from 'react'
import { Select } from '../../components/ui/Select'
import type { RequestBody } from './request'

const MonacoBody = lazy(() => import('./MonacoBody'))

export function BodyEditor({
  body,
  onChange,
}: {
  body: RequestBody
  onChange: (body: RequestBody) => void
}) {
  return (
    <div className="body-editor">
      <div className="body-toolbar">
        <label>
          Format
          <Select
            onChange={(event) =>
              onChange({ ...body, format: event.target.value === 'text' ? 'text' : 'json' })
            }
            value={body.format}
          >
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
        <MonacoBody body={body} onChange={(content) => onChange({ ...body, content })} />
      </Suspense>
    </div>
  )
}
