export type CollectionNode =
  | { kind: 'request'; id: string; name: string }
  | { kind: 'folder'; id: string; name: string; children: CollectionNode[] }

export type Collection = {
  id: string
  name: string
  children: CollectionNode[]
}

export function filterCollections(collections: Collection[], search: string): Collection[] {
  const query = search.trim().toLowerCase()
  if (!query) return collections

  function filterNodes(nodes: CollectionNode[]): CollectionNode[] {
    return nodes.flatMap((node) => {
      if (node.name.toLowerCase().includes(query)) return [node]
      if (node.kind === 'request') return []
      const children = filterNodes(node.children)
      return children.length ? [{ ...node, children }] : []
    })
  }

  return collections.flatMap((collection) => {
    if (collection.name.toLowerCase().includes(query)) return [collection]
    const children = filterNodes(collection.children)
    return children.length ? [{ ...collection, children }] : []
  })
}
