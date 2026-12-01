import { describe, expect, it } from 'vitest'
import type { Entry, Tree } from '../storage/api'
import { canMove, dropTarget, filterNodes, flattenNodes, treeNodes } from './persistent-tree'

function entry(id: string, name: string, position: number): Entry {
  return { id, name, position, description: null, createdAt: 0, modifiedAt: 0 }
}

const tree: Tree = {
  workspaceId: 'workspace',
  collections: [entry('a', 'First', 0), entry('b', 'Second', 1)],
  folders: [
    { ...entry('parent', 'Users', 1), collectionId: 'a', parentId: null },
    { ...entry('child', 'Subfolder', 0), collectionId: 'a', parentId: 'parent' },
  ],
  requests: [
    { ...entry('list', 'List', 0), collectionId: 'a', folderId: null, method: 'GET' },
    { ...entry('create', 'Create', 0), collectionId: 'a', folderId: 'child', method: 'POST' },
  ],
}
const nodes = treeNodes(tree)
const flat = flattenNodes(nodes)

function node(id: string) {
  const match = flat.find((candidate) => candidate.id === id)
  if (!match) throw new Error('Fixture node is missing')
  return match
}

describe('persistent collection tree', () => {
  it('filters by method or name while preserving ancestors and mixed order', () => {
    expect(flat.map(({ id }) => id)).toEqual(['a', 'list', 'parent', 'child', 'create', 'b'])
    expect(flattenNodes(filterNodes(nodes, ' POST ')).map(({ id }) => id)).toEqual([
      'a',
      'parent',
      'child',
      'create',
    ])
    expect(flattenNodes(filterNodes(nodes, 'users')).map(({ id }) => id)).toEqual([
      'a',
      'parent',
      'child',
      'create',
    ])
    expect(flattenNodes(nodes, { a: true }).map(({ id }) => id)).toEqual([
      'a',
      'list',
      'parent',
      'b',
    ])
  })

  it('builds mixed-sibling drop indexes and rejects recursive moves', () => {
    expect(dropTarget(nodes, node('list'), node('parent'), 'after')).toEqual({
      destination: { collectionId: 'a', folderId: null },
      index: 1,
    })
    expect(dropTarget(nodes, node('parent'), node('b'), 'inside')).toEqual({
      destination: { collectionId: 'b', folderId: null },
      index: 0,
    })
    expect(dropTarget(nodes, node('parent'), node('child'), 'inside')).toBeUndefined()
    expect(canMove(node('parent'), { collectionId: 'a', folderId: 'parent' })).toBe(false)
  })
})
