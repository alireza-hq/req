import {
  ChevronDown,
  ChevronRight,
  Ellipsis,
  Folder,
  FolderOpen,
  LibraryBig,
  Plus,
  Search,
  Upload,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import type { DragEvent, KeyboardEvent } from 'react'
import { Button, IconButton } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { ConfirmDialog, Modal, NameDialog } from '../../components/ui/Modal'
import { useWorkspace } from '../../stores/workspace'
import { AuthProfileDialog } from '../environments/AuthProfileDialog'
import { openTransfer } from '../portability/store'
import { createRequest } from '../requests/request'
import { useRequestTabs } from '../requests/tabs-store'
import type { Destination, Tree, TreeChange } from '../storage/api'
import { destinations, DestinationSelect } from '../storage/DestinationFields'
import { useLocalWorkspace } from '../storage/store'
import {
  canMove,
  dropTarget,
  filterNodes,
  flattenNodes,
  inside,
  siblingNodes,
  treeNodes,
} from './persistent-tree'
import type { DropPosition, TreeNode } from './persistent-tree'

type Action =
  | { kind: 'collection' }
  | { kind: 'folder' | 'request'; destination: Destination }
  | { kind: 'delete' | 'move' | 'auth'; node: TreeNode }

function reference({ id, kind }: TreeNode) {
  return { id, kind }
}

function MoveDialog({
  node,
  tree,
  roots,
  onClose,
  onMove,
}: {
  node: TreeNode
  tree: Tree
  roots: TreeNode[]
  onClose: () => void
  onMove: (destination: Destination, index: number) => void
}) {
  const { busy, error } = useLocalWorkspace()
  const options = destinations(tree).filter(({ destination }) => canMove(node, destination))
  const [selected, setSelected] = useState(
    node.destination?.folderId ?? node.destination?.collectionId ?? '',
  )
  const destination = options.find(({ id }) => id === selected)?.destination
  return (
    <Modal
      title={`Move ${node.name}`}
      onClose={() => {
        if (!busy) onClose()
      }}
    >
      <DestinationSelect id={selected} onChange={setSelected} options={options} />
      <p>The item moves to the end of the destination.</p>
      {error && <p role="alert">{error}</p>}
      <div className="dialog-actions">
        <Button disabled={busy} onClick={onClose}>
          Cancel
        </Button>
        <Button
          disabled={busy || !destination}
          onClick={() => {
            if (destination)
              onMove(
                destination,
                siblingNodes(roots, destination).filter(({ id }) => id !== node.id).length,
              )
          }}
          variant="primary"
        >
          Move
        </Button>
      </div>
    </Modal>
  )
}

export function PersistentCollections({ tree }: { tree: Tree }) {
  const { busy, error, changeTree, open } = useLocalWorkspace()
  const { expanded, filter, setFilter, toggleFolder } = useWorkspace()
  const activeId = useRequestTabs((state) => state.activeId)
  const roots = useMemo(() => treeNodes(tree), [tree])
  const visible = useMemo(() => filterNodes(roots, filter), [roots, filter])
  const displayed = useMemo(
    () => flattenNodes(visible, filter.trim() ? undefined : expanded),
    [visible, filter, expanded],
  )
  const [focused, setFocused] = useState<string | null>(null)
  const [menu, setMenu] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [action, setAction] = useState<Action | null>(null)
  const [dragged, setDragged] = useState<TreeNode | null>(null)
  const [drop, setDrop] = useState<{ id: string; position: DropPosition } | null>(null)
  const tabStop = displayed.find(({ id }) => id === focused) ?? displayed[0]

  function clearError() {
    useLocalWorkspace.setState({ error: '' })
  }
  function focus(id: string) {
    document.getElementById(`storage-tree-${id}`)?.focus()
  }
  function expand(id: string) {
    if (!useWorkspace.getState().expanded[id]) toggleFolder(id)
  }
  function showAction(next: Action) {
    clearError()
    setMenu(null)
    setAction(next)
  }
  function rename(node: TreeNode) {
    clearError()
    setMenu(null)
    setRenaming(node.id)
  }
  function finishRename(node: TreeNode) {
    setRenaming(null)
    requestAnimationFrame(() => focus(node.id))
  }
  function activate(node: TreeNode) {
    if (node.kind === 'request') void open(node.id)
    else toggleFolder(node.id)
  }
  function move(node: TreeNode, destination: Destination, index: number) {
    void changeTree({ kind: 'move', node: reference(node), destination, index }).then((update) => {
      if (update) {
        expand(destination.folderId ?? destination.collectionId)
        setAction(null)
      }
    })
  }
  function create(name: string) {
    if (!action) return
    let change: TreeChange
    const draft = { ...createRequest(), name, auth: { kind: 'inherit' as const } }
    if (action.kind === 'collection') change = { kind: 'create_collection', name }
    else if (action.kind === 'folder')
      change = { kind: 'create_folder', name, destination: action.destination }
    else if (action.kind === 'request') {
      void useLocalWorkspace
        .getState()
        .save(draft, action.destination)
        .then((saved) => {
          if (saved) {
            expand(action.destination.folderId ?? action.destination.collectionId)
            setAction(null)
            void open(draft.id)
          }
        })
      return
    } else return
    void changeTree(change).then((update) => {
      if (!update) return
      if ('destination' in action)
        expand(action.destination.folderId ?? action.destination.collectionId)
      if (update.id) expand(update.id)
      setAction(null)
    })
  }
  function keyboard(event: KeyboardEvent, node: TreeNode, isOpen: boolean) {
    const index = displayed.findIndex(({ id }) => id === node.id)
    const parent = node.destination?.folderId ?? node.destination?.collectionId
    let next: string | undefined
    switch (event.key) {
      case 'ArrowUp':
        next = displayed[index - 1]?.id
        break
      case 'ArrowDown':
        next = displayed[index + 1]?.id
        break
      case 'Home':
        next = displayed[0]?.id
        break
      case 'End':
        next = displayed.at(-1)?.id
        break
      case 'ArrowLeft':
        if (isOpen && !filter.trim()) toggleFolder(node.id)
        else next = parent
        break
      case 'ArrowRight':
        if (!isOpen && node.kind !== 'request') toggleFolder(node.id)
        else next = node.children[0]?.id
        break
      case ' ':
      case 'Enter':
        activate(node)
        break
      case 'F2':
        if (!busy) rename(node)
        break
      case 'Delete':
        if (!busy) showAction({ kind: 'delete', node })
        break
      case 'ContextMenu':
      case 'F10':
        if (event.key === 'F10' && !event.shiftKey) return
        if (!busy) openMenu(node.id)
        break
      default:
        return
    }
    event.preventDefault()
    if (next) focus(next)
  }
  function openMenu(id: string) {
    setMenu(id)
    requestAnimationFrame(() =>
      document.getElementById(`tree-menu-${id}`)?.querySelector('button')?.focus(),
    )
  }
  function hoverDrop(event: DragEvent, target: TreeNode) {
    if (!dragged || busy || filter.trim()) return
    const bounds = event.currentTarget.getBoundingClientRect()
    const relative = (event.clientY - bounds.top) / bounds.height
    const position =
      target.kind === 'collection'
        ? 'inside'
        : target.kind === 'folder' && relative > 0.25 && relative < 0.75
          ? 'inside'
          : relative < 0.5
            ? 'before'
            : 'after'
    const destination = dropTarget(roots, dragged, target, position)
    if (!destination) {
      setDrop(null)
      return
    }
    event.preventDefault()
    event.dataTransfer.dropEffect = 'move'
    setDrop({ id: target.id, position })
    if (event.type === 'drop') {
      move(dragged, destination.destination, destination.index)
      setDragged(null)
      setDrop(null)
    }
  }

  function render(nodes: TreeNode[], level: number) {
    return nodes.map((node) => {
      const container = node.kind !== 'request'
      const isOpen = container && (Boolean(filter.trim()) || Boolean(expanded[node.id]))
      const siblings = node.destination ? siblingNodes(roots, node.destination) : []
      const index = siblings.findIndex(({ id }) => id === node.id)
      return (
        <div className="persistent-tree-node" key={node.id}>
          <div
            className="persistent-tree-line"
            data-drop={drop?.id === node.id ? drop.position : undefined}
            onDragOver={(event) => hoverDrop(event, node)}
            onDrop={(event) => hoverDrop(event, node)}
            onDragLeave={(event) => {
              if (
                !(event.relatedTarget instanceof Node) ||
                !event.currentTarget.contains(event.relatedTarget)
              )
                setDrop(null)
            }}
          >
            {renaming === node.id ? (
              <form
                className="tree-rename"
                onSubmit={(event) => {
                  event.preventDefault()
                  const value = new FormData(event.currentTarget).get('name')
                  if (typeof value !== 'string' || !value.trim()) return
                  void changeTree({ kind: 'rename', node: reference(node), name: value }).then(
                    (update) => {
                      if (update) finishRename(node)
                    },
                  )
                }}
              >
                <input
                  aria-label={`Rename ${node.name}`}
                  className="field"
                  defaultValue={node.name}
                  name="name"
                  disabled={busy}
                  maxLength={80}
                  required
                  ref={(element) => {
                    if (element) {
                      element.focus()
                      element.select()
                    }
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape') finishRename(node)
                  }}
                />
                <Button type="submit" disabled={busy}>
                  Apply
                </Button>
              </form>
            ) : (
              <button
                type="button"
                className={`tree-row tree-${container ? 'folder' : 'request'}`}
                role="treeitem"
                id={`storage-tree-${node.id}`}
                aria-level={level}
                aria-expanded={container ? isOpen : undefined}
                aria-current={activeId === node.id || undefined}
                tabIndex={tabStop?.id === node.id ? 0 : -1}
                draggable={!busy && !filter.trim() && node.kind !== 'collection'}
                onClick={() => {
                  setMenu(null)
                  activate(node)
                }}
                onFocus={() => setFocused(node.id)}
                onKeyDown={(event) => keyboard(event, node, isOpen)}
                onContextMenu={(event) => {
                  event.preventDefault()
                  if (!busy) openMenu(node.id)
                }}
                onDragStart={(event) => {
                  setDragged(node)
                  setMenu(null)
                  event.dataTransfer.setData('text/plain', node.id)
                  event.dataTransfer.effectAllowed = 'move'
                }}
                onDragEnd={() => {
                  setDragged(null)
                  setDrop(null)
                }}
              >
                {container ? (
                  <>
                    {isOpen ? (
                      <ChevronDown aria-hidden="true" size={12} />
                    ) : (
                      <ChevronRight aria-hidden="true" size={12} />
                    )}
                    {node.kind === 'collection' ? (
                      <LibraryBig aria-hidden="true" size={14} />
                    ) : isOpen ? (
                      <FolderOpen aria-hidden="true" size={14} />
                    ) : (
                      <Folder aria-hidden="true" size={14} />
                    )}
                  </>
                ) : (
                  <span className="method tree-method" data-method={node.method}>
                    {node.method}
                  </span>
                )}
                <span className="truncate" title={node.name}>
                  {node.name}
                </span>
              </button>
            )}
            {renaming !== node.id && (
              <IconButton
                className="tree-actions"
                label={`Actions for ${node.name}`}
                aria-expanded={menu === node.id}
                tabIndex={tabStop?.id === node.id ? 0 : -1}
                disabled={busy}
                onClick={() => {
                  if (menu === node.id) setMenu(null)
                  else openMenu(node.id)
                }}
              >
                <Ellipsis size={14} aria-hidden="true" />
              </IconButton>
            )}
            {menu === node.id && (
              <div
                className="storage-menu"
                id={`tree-menu-${node.id}`}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    setMenu(null)
                    focus(node.id)
                  }
                }}
                onBlur={(event) => {
                  if (
                    !(event.relatedTarget instanceof Node) ||
                    !event.currentTarget.contains(event.relatedTarget)
                  )
                    setMenu(null)
                }}
              >
                {container && (
                  <>
                    <button
                      type="button"
                      onClick={() => showAction({ kind: 'folder', destination: inside(node) })}
                    >
                      New folder
                    </button>
                    <button
                      type="button"
                      onClick={() => showAction({ kind: 'request', destination: inside(node) })}
                    >
                      New request
                    </button>
                    <button type="button" onClick={() => showAction({ kind: 'auth', node })}>
                      Configure authentication…
                    </button>
                  </>
                )}
                {node.kind === 'collection' && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenu(null)
                      openTransfer({
                        kind: 'export',
                        title: 'Export collection',
                        workspaceId: tree.workspaceId,
                        entity: node.id,
                        formats: ['req_collection', 'postman_collection'],
                      })
                    }}
                  >
                    Export collection…
                  </button>
                )}
                <button type="button" onClick={() => rename(node)}>
                  Rename
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenu(null)
                    void changeTree({ kind: 'duplicate', node: reference(node) })
                  }}
                >
                  Duplicate
                </button>
                {node.destination && (
                  <>
                    <button type="button" onClick={() => showAction({ kind: 'move', node })}>
                      Move to…
                    </button>
                    <button
                      type="button"
                      disabled={index <= 0}
                      onClick={() => {
                        if (node.destination) move(node, node.destination, index - 1)
                        setMenu(null)
                      }}
                    >
                      Move up
                    </button>
                    <button
                      type="button"
                      disabled={index >= siblings.length - 1}
                      onClick={() => {
                        if (node.destination) move(node, node.destination, index + 1)
                        setMenu(null)
                      }}
                    >
                      Move down
                    </button>
                  </>
                )}
                <button type="button" onClick={() => showAction({ kind: 'delete', node })}>
                  Delete
                </button>
              </div>
            )}
          </div>
          {isOpen &&
            (node.children.length ? (
              <div className="tree-children" role="group">
                {render(node.children, level + 1)}
              </div>
            ) : (
              <p className="tree-empty">Empty {node.kind}</p>
            ))}
        </div>
      )
    })
  }

  return (
    <>
      <div className="sidebar-heading">
        <h2 id="sidebar-heading">Collections</h2>
        <div className="transfer-actions">
          <IconButton
            label="Import"
            disabled={busy}
            onClick={() => openTransfer({ kind: 'import' })}
          >
            <Upload aria-hidden="true" size={15} />
          </IconButton>
          <IconButton
            label="New collection"
            disabled={busy}
            onClick={() => showAction({ kind: 'collection' })}
          >
            <Plus aria-hidden="true" size={16} />
          </IconButton>
        </div>
      </div>
      <div className="field collection-search">
        <Search aria-hidden="true" size={14} />
        <input
          id="collection-search"
          aria-label="Filter collections"
          placeholder="Filter collections"
          value={filter}
          onChange={(event) => {
            setFilter(event.target.value)
            setMenu(null)
          }}
        />
      </div>
      {visible.length ? (
        <div className="collection-tree" role="tree" aria-label="Collection tree">
          {render(visible, 1)}
        </div>
      ) : (
        <EmptyState
          compact
          icon={LibraryBig}
          title={filter.trim() ? 'No matches' : 'No collections'}
          description={
            filter.trim()
              ? 'Try a different search.'
              : 'Create a collection to organize saved requests.'
          }
        />
      )}
      {action &&
        (action.kind === 'auth' ? (
          <AuthProfileDialog
            workspaceId={tree.workspaceId}
            name={action.node.name}
            node={reference(action.node)}
            collectionId={inside(action.node).collectionId}
            onClose={() => setAction(null)}
          />
        ) : action.kind === 'move' ? (
          <MoveDialog
            node={action.node}
            tree={tree}
            roots={roots}
            onClose={() => setAction(null)}
            onMove={(destination, index) => move(action.node, destination, index)}
          />
        ) : action.kind === 'delete' ? (
          <ConfirmDialog
            title={`Delete ${action.node.kind}?`}
            message={`Delete ${action.node.name}${action.node.kind === 'request' ? '' : ' and everything it contains'}? Open requests stay in their tabs as unsaved drafts.`}
            label="Delete"
            busy={busy}
            error={error}
            onClose={() => setAction(null)}
            onConfirm={() => {
              void changeTree({ kind: 'delete', node: reference(action.node) }).then((update) => {
                if (update) setAction(null)
              })
            }}
          />
        ) : (
          <NameDialog
            title={`New ${action.kind}`}
            busy={busy}
            error={error}
            onClose={() => setAction(null)}
            onSubmit={create}
          />
        ))}
    </>
  )
}
