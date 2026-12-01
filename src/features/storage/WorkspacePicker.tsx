import { Box, Ellipsis } from 'lucide-react'
import { useState } from 'react'
import { IconButton } from '../../components/ui/Button'
import { ConfirmDialog, NameDialog } from '../../components/ui/Modal'
import { Select } from '../../components/ui/Select'
import { openTransfer } from '../portability/store'
import type { WorkspaceChange } from './api'
import { hasActiveWorkspaceWork, useLocalWorkspace } from './store'

export function WorkspacePicker() {
  const { data, busy, error, changeWorkspace } = useLocalWorkspace()
  const [menu, setMenu] = useState(false)
  const [action, setAction] = useState<'create' | 'rename' | null>(null)
  const [pending, setPending] = useState<{ kind: 'select' | 'delete'; id: string } | null>(null)
  if (!data)
    return (
      <span className="workspace-name">
        <Box size={14} /> Personal workspace
      </span>
    )
  const current = data.workspaces.find(({ id }) => id === data.activeId)
  function run(change: WorkspaceChange) {
    void changeWorkspace(change).then((ok) => {
      if (ok) {
        setAction(null)
        setPending(null)
      }
    })
  }
  function openAction(kind: 'create' | 'rename' | 'delete') {
    setMenu(false)
    useLocalWorkspace.setState({ error: '' })
    if (kind === 'delete' && current) setPending({ kind, id: current.id })
    else if (kind !== 'delete') setAction(kind)
  }
  return (
    <div className="workspace-picker">
      <Select
        aria-label="Workspace"
        value={data.activeId}
        disabled={busy}
        leading={<Box aria-hidden="true" size={14} />}
        onChange={(event) => {
          const change = { kind: 'select' as const, id: event.target.value }
          useLocalWorkspace.setState({ error: '' })
          if (hasActiveWorkspaceWork()) setPending(change)
          else run(change)
        }}
      >
        {data.workspaces.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </Select>
      <IconButton
        label="Manage workspaces"
        aria-expanded={menu}
        onClick={() => setMenu(!menu)}
        disabled={busy}
      >
        <Ellipsis size={14} aria-hidden="true" />
      </IconButton>
      {menu && (
        <div
          className="storage-menu"
          onKeyDown={(event) => {
            if (event.key === 'Escape') setMenu(false)
          }}
        >
          <button type="button" onClick={() => openAction('create')}>
            New workspace
          </button>
          <button type="button" onClick={() => openAction('rename')}>
            Rename workspace
          </button>
          <button
            type="button"
            onClick={() => {
              setMenu(false)
              openTransfer({ kind: 'import' })
            }}
          >
            Import…
          </button>
          <button
            type="button"
            onClick={() => {
              setMenu(false)
              openTransfer({
                kind: 'export',
                title: 'Export portable backup',
                workspaceId: data.activeId,
                entity: null,
                formats: ['req_workspace'],
              })
            }}
          >
            Export portable backup…
          </button>
          <button
            type="button"
            disabled={data.workspaces.length <= 1}
            onClick={() => openAction('delete')}
          >
            Delete workspace
          </button>
        </div>
      )}
      {action && (
        <NameDialog
          title={action === 'create' ? 'New workspace' : 'Rename workspace'}
          name={action === 'rename' ? current?.name : undefined}
          busy={busy}
          error={error}
          onClose={() => setAction(null)}
          onSubmit={(name) => {
            if (action === 'create') run({ kind: action, name })
            else if (current) run({ kind: action, id: current.id, name })
          }}
        />
      )}
      {pending && (
        <ConfirmDialog
          title={pending.kind === 'delete' ? 'Delete workspace?' : 'Switch workspace?'}
          message={
            pending.kind === 'delete'
              ? `Delete ${current?.name ?? 'this workspace'} and all its collections, requests and history? Its open drafts will close and active requests will be cancelled.`
              : 'Unsaved drafts will close and active requests will be cancelled when you switch.'
          }
          label={pending.kind === 'delete' ? 'Delete workspace' : 'Switch workspace'}
          busy={busy}
          error={error}
          onClose={() => setPending(null)}
          onConfirm={() => run(pending)}
        />
      )}
    </div>
  )
}
