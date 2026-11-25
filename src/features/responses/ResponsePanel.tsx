import { Braces, Cookie, List, Radio } from 'lucide-react'
import { useState } from 'react'
import { EmptyState } from '../../components/ui/EmptyState'
import { Tabs } from '../../components/ui/Tabs'

const sections = [
  { id: 'body', label: 'Body', icon: Braces, empty: 'No response yet' },
  { id: 'headers', label: 'Headers', icon: List, empty: 'No response headers' },
  { id: 'cookies', label: 'Cookies', icon: Cookie, empty: 'No response cookies' },
] as const

type ResponseSection = (typeof sections)[number]['id']

export function ResponsePanel() {
  const [section, selectSection] = useState<ResponseSection>('body')
  const current = sections.find((item) => item.id === section) ?? sections[0]

  return (
    <section aria-labelledby="response-heading" className="response-panel">
      <div className="response-heading">
        <h2 id="response-heading">
          <Radio aria-hidden="true" size={15} /> Response
        </h2>
        <dl aria-label="Response metrics" className="response-metrics">
          {['Status', 'Time', 'Size'].map((label) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                <span aria-hidden="true">—</span>
                <span className="sr-only">Unavailable</span>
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
        <EmptyState
          description="Sending requests is unavailable in Phase 1."
          icon={current.icon}
          title={current.empty}
        />
      </div>
    </section>
  )
}
