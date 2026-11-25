import { List } from 'lucide-react'
import { useState } from 'react'
import { EmptyState } from '../../components/ui/EmptyState'
import { CopyResponseButton } from './CopyResponseButton'
import type { HttpHeader } from './http-response'

export function ResponseHeaders({ headers }: { headers: HttpHeader[] }) {
  const [filter, setFilter] = useState('')
  const query = filter.trim().toLowerCase()
  const visible = headers.filter(({ name, value }) =>
    `${name}: ${value}`.toLowerCase().includes(query),
  )

  return (
    <div className="response-data">
      <div className="response-toolbar">
        <input
          aria-label="Filter response headers"
          className="field response-filter"
          onChange={(event) => setFilter(event.target.value)}
          placeholder="Filter headers"
          value={filter}
        />
        <CopyResponseButton
          label="Copy visible headers"
          text={visible.map(({ name, value }) => `${name}: ${value}`).join('\n')}
        />
      </div>
      {visible.length === 0 ? (
        <EmptyState
          compact
          description={
            query ? 'Try another header name or value.' : 'The server sent no response headers.'
          }
          icon={List}
          title={query ? 'No matching headers' : 'No response headers'}
        />
      ) : (
        <table aria-label="Response headers" className="response-table">
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Value</th>
            </tr>
          </thead>
          <tbody>
            {visible.map(({ name, value }, index) => (
              <tr key={index}>
                <th scope="row">{name}</th>
                <td>{value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
