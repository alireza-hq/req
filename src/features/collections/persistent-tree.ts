import type { Destination, NodeRef, Tree } from '../storage/api'

export type TreeNode = NodeRef & {
  name: string
  position: number
  method?: string
  destination: Destination | null
  children: TreeNode[]
}

export function treeNodes(tree: Tree): TreeNode[] {
  const children = new Map<string, TreeNode[]>()
  function add(node: TreeNode, parent: string) {
    const siblings = children.get(parent) ?? []
    siblings.push(node)
    children.set(parent, siblings)
  }
  for (const folder of tree.folders) {
    add(
      {
        id: folder.id,
        name: folder.name,
        position: folder.position,
        kind: 'folder',
        children: [],
        destination: { collectionId: folder.collectionId, folderId: folder.parentId },
      },
      folder.parentId ?? folder.collectionId,
    )
  }
  for (const request of tree.requests) {
    add(
      {
        id: request.id,
        name: request.name,
        position: request.position,
        kind: 'request',
        method: request.method,
        children: [],
        destination: { collectionId: request.collectionId, folderId: request.folderId },
      },
      request.folderId ?? request.collectionId,
    )
  }
  function attach(node: TreeNode): TreeNode {
    return {
      ...node,
      children: (children.get(node.id) ?? []).sort((a, b) => a.position - b.position).map(attach),
    }
  }
  return tree.collections.map(({ id, name, position }) =>
    attach({ id, name, position, kind: 'collection', destination: null, children: [] }),
  )
}

export function filterNodes(nodes: TreeNode[], query: string): TreeNode[] {
  const value = query.trim().toLowerCase()
  if (!value) return nodes
  return nodes.flatMap((node) => {
    if (`${node.method ?? ''} ${node.name}`.toLowerCase().includes(value)) return [node]
    const children = filterNodes(node.children, value)
    return children.length ? [{ ...node, children }] : []
  })
}

export function flattenNodes(nodes: TreeNode[], expanded?: Record<string, boolean>): TreeNode[] {
  return nodes.flatMap((node) => [
    node,
    ...(!expanded || expanded[node.id] ? flattenNodes(node.children, expanded) : []),
  ])
}

export function inside(node: TreeNode): Destination {
  return node.kind === 'collection'
    ? { collectionId: node.id, folderId: null }
    : { collectionId: node.destination?.collectionId ?? '', folderId: node.id }
}

export function canMove(node: TreeNode, destination: Destination) {
  return (
    node.kind !== 'collection' &&
    Boolean(destination.collectionId) &&
    destination.folderId !== node.id &&
    !flattenNodes(node.children).some(({ id }) => id === destination.folderId)
  )
}

export function siblingNodes(nodes: TreeNode[], destination: Destination) {
  const parent = flattenNodes(nodes).find(
    ({ id }) => id === (destination.folderId ?? destination.collectionId),
  )
  return parent?.children ?? []
}

export type DropPosition = 'before' | 'inside' | 'after'

export function dropTarget(
  nodes: TreeNode[],
  source: TreeNode,
  target: TreeNode,
  position: DropPosition,
) {
  if (source.id === target.id || (position === 'inside' && target.kind === 'request'))
    return undefined
  const destination = position === 'inside' ? inside(target) : target.destination
  if (!destination || !canMove(source, destination)) return undefined
  const siblings = siblingNodes(nodes, destination).filter(({ id }) => id !== source.id)
  const targetIndex = siblings.findIndex(({ id }) => id === target.id)
  if (position !== 'inside' && targetIndex < 0) return undefined
  return {
    destination,
    index: position === 'inside' ? siblings.length : targetIndex + Number(position === 'after'),
  }
}
