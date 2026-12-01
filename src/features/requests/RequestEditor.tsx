import { ArrowUpRight, Save, Square } from 'lucide-react'
import { useStore } from 'zustand'
import { Button } from '../../components/ui/Button'
import { Select } from '../../components/ui/Select'
import { Tabs } from '../../components/ui/Tabs'
import { modifierLabel } from '../../lib/platform'
import { usePreferences } from '../../stores/preferences'
import { StorageControls } from '../storage/SaveRequestDialog'
import { AuthEditor } from './AuthEditor'
import { BodyEditor } from './BodyEditor'
import type { EditorSection } from './editor-store'
import { ExecutionFields } from './ExecutionFields'
import { KeyValueEditor } from './KeyValueEditor'
import { HTTP_METHODS, isHttpMethod, methodLabel } from './request'
import type { RequestTab } from './tabs-store'

function RowCount({ count }: { count: number }) {
  return count > 0 ? <span className="section-count">{count}</span> : null
}

export function RequestEditor({
  tab,
  onSave,
  onSend,
  canSend,
  durable = false,
  saving = false,
}: {
  tab: RequestTab
  onSave: () => void
  onSend: () => void
  canSend: boolean
  durable?: boolean
  saving?: boolean
}) {
  const draft = useStore(tab.editor, (state) => state.draft)
  const section = useStore(tab.editor, (state) => state.section)
  const update = useStore(tab.editor, (state) => state.update)
  const selectSection = useStore(tab.editor, (state) => state.selectSection)
  const execution = useStore(tab.execution, ({ state }) => state)
  const cancel = useStore(tab.execution, (state) => state.cancel)
  const defaults = usePreferences((state) => state.execution)

  return (
    <section aria-label="Request editor" className="request-editor" id="request-editor">
      <div className="request-address">
        <div className="request-url-field">
          <Select
            aria-label="HTTP method"
            className="method method-select"
            data-method={methodLabel(draft.method)}
            onChange={(event) => {
              if (isHttpMethod(event.target.value)) update({ method: event.target.value })
              else if (event.target.value === 'custom') update({ method: { custom: '' } })
            }}
            value={typeof draft.method === 'string' ? draft.method : 'custom'}
          >
            {HTTP_METHODS.map((method) => (
              <option key={method} value={method}>
                {method}
              </option>
            ))}
            <option value="custom">Custom</option>
          </Select>
          {typeof draft.method !== 'string' && (
            <input
              aria-label="Custom HTTP method"
              autoComplete="off"
              className="field custom-method"
              onChange={(event) => update({ method: { custom: event.target.value } })}
              placeholder="Method"
              spellCheck={false}
              value={draft.method.custom}
            />
          )}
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
          {execution.kind === 'sending' ? (
            <Button
              aria-label="Cancel request"
              disabled={execution.cancelling}
              onClick={cancel}
              variant="danger"
            >
              {execution.cancelling ? 'Cancelling…' : 'Cancel'}{' '}
              <Square aria-hidden="true" size={13} />
            </Button>
          ) : (
            <span
              title={
                canSend
                  ? `Send request (${modifierLabel}+Enter)`
                  : 'Open Req in the desktop app to send'
              }
            >
              <Button
                aria-describedby={canSend ? undefined : 'execution-status'}
                className="request-send"
                disabled={!canSend}
                onClick={onSend}
                variant="primary"
              >
                Send <ArrowUpRight aria-hidden="true" size={15} />
              </Button>
            </span>
          )}
          <Button
            className="request-save"
            onClick={onSave}
            disabled={saving}
            title={durable ? 'Save locally' : 'Save in this session'}
          >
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
            { id: 'options', label: 'Options' },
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
            durable={durable}
            onChange={(params) => update({ params })}
            rows={draft.params}
          />
        )}
        {section === 'headers' && (
          <KeyValueEditor
            kind="header"
            durable={durable}
            onChange={(headers) => update({ headers })}
            rows={draft.headers}
          />
        )}
        {section === 'body' && (
          <BodyEditor body={draft.body} onChange={(body) => update({ body })} />
        )}
        {section === 'auth' && (
          <AuthEditor onChange={(auth) => update({ auth })} value={draft.auth} durable={durable} />
        )}
        {section === 'options' && (
          <div className="request-options">
            <label className="execution-toggle">
              <input
                checked={draft.execution !== undefined}
                className="row-checkbox"
                onChange={(event) =>
                  update({ execution: event.target.checked ? { ...defaults } : undefined })
                }
                type="checkbox"
              />
              Override workspace defaults
            </label>
            {draft.execution && (
              <ExecutionFields
                onChange={(execution) => update({ execution })}
                settings={draft.execution}
              />
            )}
            {durable && (
              <StorageControls
                keepBody={draft.keepBody ?? false}
                urlSessionOnly={draft.urlSessionOnly ?? false}
                onChange={update}
              />
            )}
          </div>
        )}
      </div>
    </section>
  )
}
