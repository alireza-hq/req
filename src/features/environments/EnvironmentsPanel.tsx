import { Check, Layers3, Plus } from 'lucide-react'
import { useState } from 'react'
import { Button, IconButton } from '../../components/ui/Button'
import { ConfirmDialog, NameDialog } from '../../components/ui/Modal'
import { Select } from '../../components/ui/Select'
import { useWorkspace } from '../../stores/workspace'
import type { Tree } from '../storage/api'
import { openTransfer } from '../portability/store'
import { useLocalWorkspace } from '../storage/store'
import { environments } from './environment'
import type { EnvironmentChange, VariableScope } from './native'
import { useEnvironmentCatalog } from './store'
import { VariableEditor } from './VariableEditor'

export function EnvironmentsPanel() {
  const tree = useLocalWorkspace((state) => state.data?.tree)
  return tree ? <EnvironmentManager key={tree.workspaceId} tree={tree} /> : <SessionEnvironments />
}

function EnvironmentManager({ tree }: { tree: Tree }) {
  const { activeId, environments: catalog } = useEnvironmentCatalog((state) =>
    state.workspaceId === tree.workspaceId ? (state.data ?? emptyCatalog) : emptyCatalog,
  )
  const { busy, error, data, load, environment, retryCleanup } = useEnvironmentCatalog()
  const workspaceId = tree.workspaceId
  const [selected, setSelected] = useState('')
  const [dialog, setDialog] = useState<'new' | 'rename' | 'delete' | null>(null)
  const current = catalog.find(({ id }) => selected === `environment:${id}`)
  const collection = tree.collections.find(({ id }) => selected === `collection:${id}`)
  const scope: VariableScope = current
    ? { kind: 'environment', id: current.id }
    : collection
      ? { kind: 'collection', id: collection.id }
      : { kind: 'global' }

  function apply(change: EnvironmentChange) {
    void environment(workspaceId, change).then((result) => {
      if (!result) return
      if (change.kind === 'create' || change.kind === 'duplicate') {
        const id = result.environments.at(-1)?.id
        if (id) setSelected(`environment:${id}`)
      } else if (change.kind === 'delete') setSelected('')
      setDialog(null)
    })
  }

  return (
    <>
      <div className="sidebar-heading">
        <h2 id="sidebar-heading">Environments</h2>
        <IconButton
          label="New environment"
          disabled={!data || busy}
          onClick={() => setDialog('new')}
        >
          <Plus size={16} aria-hidden="true" />
        </IconButton>
      </div>
      {!data ? (
        <div className="environment-manager">
          {error ? (
            <>
              <p role="alert">{error}</p>
              <Button onClick={() => void load(workspaceId)}>Retry</Button>
            </>
          ) : (
            <p role="status">Loading variables…</p>
          )}
        </div>
      ) : (
        <div className="environment-manager">
          <label className="storage-field">
            Variable scope
            <Select
              value={current || collection ? selected : ''}
              onChange={(event) => setSelected(event.target.value)}
            >
              <option value="">Workspace globals</option>
              {!!catalog.length && (
                <optgroup label="Environments">
                  {catalog.map(({ id, name }) => (
                    <option key={id} value={`environment:${id}`}>
                      {name}
                      {activeId === id ? ' (active)' : ''}
                    </option>
                  ))}
                </optgroup>
              )}
              {!!tree.collections.length && (
                <optgroup label="Collections">
                  {tree.collections.map(({ id, name }) => (
                    <option key={id} value={`collection:${id}`}>
                      {name}
                    </option>
                  ))}
                </optgroup>
              )}
            </Select>
          </label>
          {current && (
            <div className="environment-actions">
              <Button
                onClick={() =>
                  apply({ kind: 'select', id: current.id === activeId ? null : current.id })
                }
                disabled={busy}
              >
                {current.id === activeId ? 'Deactivate' : 'Set active'}
              </Button>
              <Button onClick={() => setDialog('rename')} disabled={busy}>
                Rename
              </Button>
              <Button onClick={() => apply({ kind: 'duplicate', id: current.id })} disabled={busy}>
                Duplicate
              </Button>
              <Button onClick={() => setDialog('delete')} disabled={busy}>
                Delete
              </Button>
              <Button
                onClick={() =>
                  openTransfer({
                    kind: 'export',
                    title: 'Export environment',
                    workspaceId,
                    entity: current.id,
                    formats: ['postman_environment'],
                  })
                }
                disabled={busy}
              >
                Export…
              </Button>
            </div>
          )}
          {data.cleanupPending && (
            <div className="storage-hint">
              Credential cleanup is pending. Unlock your credential store and retry.
              <Button disabled={busy} onClick={() => void retryCleanup(workspaceId)}>
                Retry cleanup
              </Button>
            </div>
          )}
          <VariableEditor key={selected} scope={scope} workspaceId={workspaceId} />
        </div>
      )}
      {dialog === 'delete' && current && (
        <ConfirmDialog
          title="Delete environment?"
          message={`Delete ${current.name}, its variables and their stored credentials?`}
          label="Delete environment"
          busy={busy}
          error={error}
          onClose={() => setDialog(null)}
          onConfirm={() => apply({ kind: 'delete', id: current.id })}
        />
      )}
      {(dialog === 'new' || dialog === 'rename') && (
        <NameDialog
          title={dialog === 'new' ? 'New environment' : 'Rename environment'}
          name={dialog === 'rename' ? current?.name : undefined}
          busy={busy}
          error={error}
          onClose={() => setDialog(null)}
          onSubmit={(name) => {
            if (dialog === 'new') apply({ kind: 'create', name })
            else if (current) apply({ kind: 'rename', id: current.id, name })
          }}
        />
      )}
    </>
  )
}

const emptyCatalog = { activeId: null, environments: [] }

function SessionEnvironments() {
  const selected = useWorkspace((state) => state.environmentId)
  const select = useWorkspace((state) => state.selectEnvironment)
  const environment = environments.find(({ id }) => id === selected)

  return (
    <>
      <div className="sidebar-heading">
        <h2 id="sidebar-heading">Environments</h2>
      </div>
      <ul aria-label="Environments" className="environment-list">
        {environments.map(({ id, name }) => (
          <li key={id}>
            <button
              aria-pressed={selected === id}
              className="tree-row environment-row"
              onClick={() => select(selected === id ? '' : id)}
              type="button"
            >
              <Layers3 aria-hidden="true" size={15} />
              <span className="truncate">{name}</span>
              {selected === id && (
                <Check aria-hidden="true" className="environment-check" size={14} />
              )}
            </button>
          </li>
        ))}
      </ul>
      {environment && (
        <dl className="environment-variables">
          {environment.variables.map(({ name, value }) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </>
  )
}
