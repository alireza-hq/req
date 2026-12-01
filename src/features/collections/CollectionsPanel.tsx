import { ChevronDown, ChevronRight, Folder, FolderOpen, Plus, Search, X } from 'lucide-react'
import { useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { Button, IconButton } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { modifierLabel } from '../../lib/platform'
import { useWorkspace } from '../../stores/workspace'
import { methodLabel } from '../requests/request'
import { useRequestTabs } from '../requests/tabs-store'
import { useLocalWorkspace } from '../storage/store'
import { filterCollections } from './collection'
import type { CollectionNode } from './collection'
import { PersistentCollections } from './PersistentCollections'

function TreeItem({ node, reveal }: { node: CollectionNode; reveal: boolean }) {
  const expanded = useWorkspace((state) => Boolean(state.expanded[node.id]))
  const toggle = useWorkspace((state) => state.toggleFolder)
  const active = useRequestTabs((state) => state.activeId === node.id)
  const method = useRequestTabs((state) => {
    const request = state.savedRequests[node.id]
    return request ? methodLabel(request.method) || 'CUSTOM' : undefined
  })
  const open = useRequestTabs((state) => state.open)

  if (node.kind === 'request') {
    return (
      <li>
        <button
          aria-current={active ? 'true' : undefined}
          className="tree-row tree-request"
          onClick={() => open(node.id)}
          title={node.name}
          type="button"
        >
          <span aria-hidden="true" className="method tree-method" data-method={method}>
            {method}
          </span>
          <span className="truncate">{node.name}</span>
        </button>
      </li>
    )
  }

  const showing = expanded || reveal
  const Caret = showing ? ChevronDown : ChevronRight
  const FolderIcon = showing ? FolderOpen : Folder

  return (
    <li>
      <button
        aria-expanded={showing}
        aria-disabled={reveal || undefined}
        className="tree-row tree-folder"
        onClick={() => {
          if (!reveal) toggle(node.id)
        }}
        title={node.name}
        type="button"
      >
        <Caret aria-hidden="true" size={13} />
        <FolderIcon aria-hidden="true" size={15} strokeWidth={1.65} />
        <span className="truncate">{node.name}</span>
      </button>
      {showing &&
        (node.children.length ? (
          <ul className="tree-children">
            {node.children.map((child) => (
              <TreeItem key={child.id} node={child} reveal={reveal} />
            ))}
          </ul>
        ) : (
          <p className="tree-empty">No requests</p>
        ))}
    </li>
  )
}

export function CollectionsPanel() {
  const tree = useLocalWorkspace((state) => state.data?.tree)
  return tree ? (
    <PersistentCollections key={tree.workspaceId} tree={tree} />
  ) : (
    <SessionCollections />
  )
}

function SessionCollections() {
  const collections = useWorkspace((state) => state.collections)
  const filter = useWorkspace((state) => state.filter)
  const setFilter = useWorkspace((state) => state.setFilter)
  const addCollection = useWorkspace((state) => state.addCollection)
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const newButton = useRef<HTMLButtonElement>(null)
  const visible = filterCollections(collections, filter)
  const filtering = Boolean(filter.trim())

  function closeForm() {
    setCreating(false)
    setName('')
    newButton.current?.focus()
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!name.trim()) return
    addCollection(name)
    closeForm()
  }

  return (
    <>
      <div className="sidebar-heading">
        <h2 id="sidebar-heading">Collections</h2>
        <IconButton
          aria-expanded={creating}
          label="New collection"
          onClick={() => (creating ? closeForm() : setCreating(true))}
          ref={newButton}
        >
          <Plus aria-hidden="true" size={16} />
        </IconButton>
      </div>
      <div className="collection-search field">
        <Search aria-hidden="true" size={14} />
        <input
          aria-label="Filter collections"
          id="collection-search"
          onChange={(event) => setFilter(event.target.value)}
          placeholder="Filter collections"
          value={filter}
        />
        <kbd aria-hidden="true" className="search-key">
          {modifierLabel} K
        </kbd>
      </div>
      {creating && (
        <form
          className="new-collection"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              closeForm()
            }
          }}
          onSubmit={submit}
        >
          <input
            aria-label="Collection name"
            autoFocus
            className="field"
            maxLength={80}
            onChange={(event) => setName(event.target.value)}
            placeholder="Collection name"
            value={name}
          />
          <div className="flex items-center justify-end gap-1">
            <IconButton label="Cancel collection" onClick={closeForm}>
              <X aria-hidden="true" size={15} />
            </IconButton>
            <Button disabled={!name.trim()} type="submit">
              Create
            </Button>
          </div>
        </form>
      )}
      {visible.length ? (
        <ul aria-label="Collection tree" className="collection-tree">
          {visible.map((collection) => (
            <TreeItem
              key={collection.id}
              node={{ kind: 'folder', ...collection }}
              reveal={filtering}
            />
          ))}
        </ul>
      ) : (
        <EmptyState
          compact
          description={
            filtering ? 'Try a different search.' : 'Create a collection to organize requests.'
          }
          icon={filtering ? Search : Folder}
          title={filtering ? 'No matches' : 'No collections'}
        />
      )}
    </>
  )
}
