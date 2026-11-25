import { Braces, CircleAlert, Cookie, List, Radio, Square } from 'lucide-react'
import { useState } from 'react'
import { useStore } from 'zustand'
import { EmptyState } from '../../components/ui/EmptyState'
import { Tabs } from '../../components/ui/Tabs'
import { errorMessage } from '../requests/execution'
import type { createExecutionStore } from '../requests/execution-store'

export function formatBodySize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KiB`
  return `${(bytes / 1024 ** 2).toFixed(1)} MiB`
}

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
                    : undefined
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
      </div>
      <div
        aria-labelledby={`response-tab-${section}`}
        className="response-content"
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
        {response &&
          section === 'body' &&
          (response.body.kind === 'text' ? (
            <pre className="response-preview">{response.body.text}</pre>
          ) : (
            <EmptyState
              description="The response includes headers and status information."
              icon={Braces}
              title={
                response.body.kind === 'empty' ? 'Empty response body' : 'Unsupported response body'
              }
            />
          ))}
        {response && section === 'headers' && (
          <div className="response-preview">
            {response.headers.map(({ name, value }, index) => (
              <p key={index}>
                {name} {value}
              </p>
            ))}
          </div>
        )}
        {response &&
          section === 'cookies' &&
          (response.cookies.length > 0 ? (
            <div className="response-preview">
              {response.cookies.map(({ name, value }, index) => (
                <p key={index}>
                  {name}={value}
                </p>
              ))}
            </div>
          ) : (
            <EmptyState
              description="The response has no readable Set-Cookie headers."
              icon={Cookie}
              title="No response cookies"
            />
          ))}
      </div>
    </section>
  )
}
