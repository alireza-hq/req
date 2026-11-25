import { ArrowUpRight, Save } from 'lucide-react'
import { useStore } from 'zustand'
import { Button } from '../../components/ui/Button'
import { Select } from '../../components/ui/Select'
import { Tabs } from '../../components/ui/Tabs'
import { AuthEditor } from './AuthEditor'
import { BodyEditor } from './BodyEditor'
import type { EditorSection } from './editor-store'
import { KeyValueEditor } from './KeyValueEditor'
import { HTTP_METHODS, isHttpMethod } from './request'
import type { RequestTab } from './tabs-store'

function RowCount({ count }: { count: number }) {
  return count > 0 ? <span className="section-count">{count}</span> : null
}

export function RequestEditor({ tab, onSave }: { tab: RequestTab; onSave: () => void }) {
  const draft = useStore(tab.editor, (state) => state.draft)
  const section = useStore(tab.editor, (state) => state.section)
  const update = useStore(tab.editor, (state) => state.update)
  const selectSection = useStore(tab.editor, (state) => state.selectSection)

  return (
    <section aria-label="Request editor" className="request-editor" id="request-editor">
      <div className="request-address">
        <div className="request-url-field">
          <Select
            aria-label="HTTP method"
            className="method method-select"
            data-method={draft.method}
            onChange={(event) => {
              if (isHttpMethod(event.target.value)) update({ method: event.target.value })
            }}
            value={draft.method}
          >
            {HTTP_METHODS.map((method) => (
              <option key={method} value={method}>
                {method}
              </option>
            ))}
          </Select>
          <input
            aria-label="Request URL"
            autoComplete="off"
            className="field request-url"
            id="request-url"
            inputMode="url"
            onChange={(event) => update({ url: event.target.value })}
            placeholder="https://api.example.com"
            spellCheck={false}
            value={draft.url}
          />
        </div>
        <div className="request-actions">
          <span title="HTTP execution is unavailable in Phase 1">
            <Button
              aria-describedby="execution-status"
              className="request-send"
              disabled
              variant="primary"
            >
              Send <ArrowUpRight aria-hidden="true" size={15} />
            </Button>
          </span>
          <Button className="request-save" onClick={onSave} title="Save in this session">
            <Save aria-hidden="true" size={14} /> Save
          </Button>
        </div>
      </div>
      <div className="request-sections">
        <Tabs<EditorSection>
          id="editor"
          label="Request sections"
          onChange={selectSection}
          options={[
            {
              id: 'params',
              label: 'Params',
              suffix: <RowCount count={draft.params.filter((row) => row.enabled).length} />,
            },
            {
              id: 'headers',
              label: 'Headers',
              suffix: <RowCount count={draft.headers.filter((row) => row.enabled).length} />,
            },
            { id: 'body', label: 'Body' },
            { id: 'auth', label: 'Auth' },
          ]}
          value={section}
        />
      </div>
      <div
        aria-labelledby={`editor-tab-${section}`}
        className="request-section-panel"
        data-section={section}
        id="editor-panel"
        role="tabpanel"
        tabIndex={0}
      >
        {section === 'params' && (
          <KeyValueEditor
            kind="param"
            onChange={(params) => update({ params })}
            rows={draft.params}
          />
        )}
        {section === 'headers' && (
          <KeyValueEditor
            kind="header"
            onChange={(headers) => update({ headers })}
            rows={draft.headers}
          />
        )}
        {section === 'body' && (
          <BodyEditor body={draft.body} onChange={(body) => update({ body })} />
        )}
        {section === 'auth' && (
          <AuthEditor onChange={(auth) => update({ auth })} value={draft.auth} />
        )}
      </div>
    </section>
  )
}
