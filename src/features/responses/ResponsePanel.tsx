import { Braces, CircleAlert, Cookie, List, Radio, Square } from 'lucide-react'
import { useEffect, useEffectEvent, useState } from 'react'
import { useStore } from 'zustand'
import { EmptyState } from '../../components/ui/EmptyState'
import { Tabs } from '../../components/ui/Tabs'
import { shortcutFor } from '../../lib/shortcuts'
import { errorMessage } from '../requests/execution'
import type { createExecutionStore } from '../requests/execution-store'
import { formatBodySize } from './format-response'
import { ResponseBodyView } from './ResponseBodyView'
import { ResponseCookies } from './ResponseCookies'
import { ResponseHeaders } from './ResponseHeaders'
import { ResponseRoute } from './ResponseRoute'

const sections = [
  { id: 'body', label: 'Body', icon: Braces, empty: 'No response yet' },
  { id: 'headers', label: 'Headers', icon: List, empty: 'No response headers' },
  { id: 'cookies', label: 'Cookies', icon: Cookie, empty: 'No response cookies' },
] as const

type ResponseSection = (typeof sections)[number]['id']

export function ResponsePanel({
  execution,
}: {
  execution: ReturnType<typeof createExecutionStore>
}) {
  const [section, selectSection] = useState<ResponseSection>('body')
  const state = useStore(execution, ({ state }) => state)
  const current = sections.find((item) => item.id === section) ?? sections[0]
  const response = state.kind === 'completed' ? state.response : undefined
  const [find, setFind] = useState<{ responseId: string; count: number }>()

  const findShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (
      shortcutFor(event) !== 'find' ||
      state.kind !== 'completed' ||
      state.response.body.kind !== 'text' ||
      document.querySelector('dialog[open], .workspace-grid[inert]')
    )
      return
    event.preventDefault()
    if (event.repeat) return
    const responseId = state.id
    selectSection('body')
    setFind((previous) => ({
      responseId,
      count: previous?.responseId === responseId ? previous.count + 1 : 1,
    }))
  })

  useEffect(() => {
    const listener = (event: KeyboardEvent) => findShortcut(event)
    window.addEventListener('keydown', listener, true)
    return () => window.removeEventListener('keydown', listener, true)
  }, [])

  return (
    <section aria-labelledby="response-heading" className="response-panel">
      <div className="response-heading">
        <h2 id="response-heading">
          <Radio aria-hidden="true" size={15} /> Response
        </h2>
        <dl aria-label="Response metrics" className="response-metrics">
          {[
            {
              label: 'Status',
              value: response && [response.status, response.statusText].filter(Boolean).join(' '),
            },
            { label: 'Time', value: response && `${response.elapsedMs.toFixed(1)} ms` },
            {
              label: 'Size',
              value:
                response &&
                `${formatBodySize(response.decodedBytes)}${response.truncated ? ' preview' : ''}`,
            },
          ].map(({ label, value }) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd
                data-category={
                  label === 'Status' && response ? Math.floor(response.status / 100) : undefined
                }
                title={
                  label === 'Size'
                    ? 'Decoded body size. Network transfer size is unavailable.'
                    : value
                }
              >
                {value ?? (
                  <>
                    <span aria-hidden="true">—</span>
                    <span className="sr-only">Unavailable</span>
                  </>
                )}
              </dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="response-tabs">
        <Tabs<ResponseSection>
          id="response"
          label="Response sections"
          onChange={selectSection}
          options={sections}
          value={section}
        />
        {state.kind === 'completed' && <ResponseRoute key={state.id} response={state.response} />}
      </div>
      <div
        aria-labelledby={`response-tab-${section}`}
        className="response-content"
        data-completed={state.kind === 'completed'}
        id="response-panel"
        role="tabpanel"
        tabIndex={0}
      >
        {state.kind === 'idle' && (
          <EmptyState
            description="Send a request to inspect its response."
            icon={current.icon}
            title={current.empty}
          />
        )}
        {state.kind === 'sending' && (
          <div role="status">
            <EmptyState
              description={
                state.cancelFailed
                  ? 'Cancellation failed. You can try again.'
                  : 'You can keep working in other tabs.'
              }
              icon={Radio}
              title={state.cancelling ? 'Cancelling request…' : 'Sending request…'}
            />
          </div>
        )}
        {state.kind === 'cancelled' && (
          <div role="status">
            <EmptyState
              description="Send the request again to retry."
              icon={Square}
              title="Request cancelled"
            />
          </div>
        )}
        {state.kind === 'failed' && (
          <div role="alert">
            <EmptyState
              description={errorMessage(state.error)}
              icon={CircleAlert}
              title="Request failed"
            />
          </div>
        )}
        {state.kind === 'completed' && section === 'body' && (
          <ResponseBodyView
            key={state.id}
            findFromShortcut={find?.responseId === state.id ? find.count : 0}
            response={state.response}
          />
        )}
        {state.kind === 'completed' && section === 'headers' && (
          <ResponseHeaders headers={state.response.headers} key={state.id} />
        )}
        {state.kind === 'completed' && section === 'cookies' && (
          <ResponseCookies cookies={state.response.cookies} key={state.id} />
        )}
      </div>
    </section>
  )
}
