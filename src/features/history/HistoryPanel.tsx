import { Clock3, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { IconButton } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { ConfirmDialog } from '../../components/ui/Modal'
import { Select } from '../../components/ui/Select'
import { createRequest, isHttpMethod } from '../requests/request'
import { requestTabs } from '../requests/tabs-store'
import type { HistoryEntry } from '../storage/api'
import { storage, storageError } from '../storage/api'
import { useLocalWorkspace } from '../storage/store'
import { filterHistory, groupHistory } from './history'
import { historyChanged, useHistoryRevision } from './revision'

export function HistoryPanel() {
  const workspace = useLocalWorkspace((state) => state.data?.activeId)
  if (workspace) return <WorkspaceHistory key={workspace} workspace={workspace} />
  return (
    <>
      <div className="sidebar-heading">
        <h2 id="sidebar-heading">History</h2>
      </div>
      <EmptyState
        compact
        description="Responses stay in their request tabs for this session."
        icon={Clock3}
        title="No request history"
      />
    </>
  )
}

function WorkspaceHistory({ workspace }: { workspace: string }) {
  const revision = useHistoryRevision()
  const [result, setResult] = useState<{ entries: HistoryEntry[]; error: string } | null>(null)
  const [query, setQuery] = useState('')
  const [method, setMethod] = useState('')
  const [outcome, setOutcome] = useState('')
  const [clear, setClear] = useState(false)
  const [busy, setBusy] = useState(false)
  const [mutationError, setMutationError] = useState('')
  useEffect(() => {
    let current = true
    void storage.history(workspace).then(
      (entries) => {
        if (current) setResult({ entries, error: '' })
      },
      (error: unknown) => {
        if (current) setResult({ entries: [], error: storageError(error) })
      },
    )
    return () => {
      current = false
    }
  }, [workspace, revision])

  const entries = result?.entries ?? []
  const groups = groupHistory(filterHistory(entries, query, method, outcome))
  const methods = [...new Set(entries.map((entry) => entry.method))].sort()
  const time = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' })

  async function remove(id: string | null) {
    setBusy(true)
    setMutationError('')
    try {
      await storage.removeHistory(workspace, id)
      historyChanged()
      setClear(false)
    } catch (error) {
      setMutationError(storageError(error))
    } finally {
      setBusy(false)
    }
  }

  function reopen(entry: HistoryEntry) {
    const method = isHttpMethod(entry.method)
      ? entry.method
      : entry.method === 'UNKNOWN'
        ? 'GET'
        : { custom: entry.method }
    requestTabs
      .getState()
      .newTab({ ...createRequest(), method, url: entry.url, name: 'History draft' })
  }

  return (
    <>
      <div className="sidebar-heading">
        <h2 id="sidebar-heading">History</h2>
        <IconButton
          label="Clear workspace history"
          disabled={busy || !entries.length}
          onClick={() => {
            setMutationError('')
            setClear(true)
          }}
        >
          <Trash2 aria-hidden="true" size={15} />
        </IconButton>
      </div>
      <div className="history-filters">
        <input
          aria-label="Search history"
          className="field"
          placeholder="Search history"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <div>
          <Select
            aria-label="Filter history by method"
            value={method}
            onChange={(event) => setMethod(event.target.value)}
          >
            <option value="">All methods</option>
            {methods.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </Select>
          <Select
            aria-label="Filter history by outcome"
            value={outcome}
            onChange={(event) => setOutcome(event.target.value)}
          >
            <option value="">All outcomes</option>
            <option value="completed">Completed</option>
            <option value="failed">Failed</option>
            <option value="cancelled">Cancelled</option>
          </Select>
        </div>
      </div>
      <p className="history-hint">
        Opening a history entry uses its saved origin. Paths, query values, headers, bodies and
        credentials are omitted.
      </p>
      {result?.error && (
        <p className="history-hint" role="alert">
          {result.error}
        </p>
      )}
      {mutationError && !clear && (
        <p className="history-hint" role="alert">
          {mutationError}
        </p>
      )}
      {!result ? (
        <p className="history-hint" role="status">
          Loading history…
        </p>
      ) : !groups.size && !result.error ? (
        <EmptyState
          compact
          icon={Clock3}
          title={entries.length ? 'No matches' : 'No request history'}
          description={
            entries.length
              ? 'Change your filters to find more entries.'
              : 'Executions in this workspace will appear here.'
          }
        />
      ) : (
        <div className="history-list">
          {[...groups].map(([date, group]) => (
            <section key={date}>
              <h3>{date}</h3>
              <ul>
                {group.map((entry) => (
                  <li key={entry.id}>
                    <button
                      type="button"
                      className="history-entry"
                      onClick={() => reopen(entry)}
                      title="Open as a new draft"
                    >
                      <span className="method" data-method={entry.method}>
                        {entry.method}
                      </span>
                      <span className="truncate">{entry.url || 'URL omitted'}</span>
                      <small>
                        {time.format(entry.executedAt)} · {entry.status ?? entry.outcome} ·{' '}
                        {Math.round(entry.durationMs)} ms
                      </small>
                    </button>
                    <IconButton
                      label={`Delete history entry for ${entry.method} ${entry.url || 'omitted URL'}`}
                      disabled={busy}
                      onClick={() => void remove(entry.id)}
                    >
                      <Trash2 aria-hidden="true" size={13} />
                    </IconButton>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      {clear && (
        <ConfirmDialog
          title="Clear workspace history?"
          message="This permanently deletes the execution history for this workspace."
          label="Clear history"
          busy={busy}
          error={mutationError}
          onClose={() => setClear(false)}
          onConfirm={() => void remove(null)}
        />
      )}
    </>
  )
}
