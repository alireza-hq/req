import { describe, expect, it } from 'vitest'
import { filterCollections } from './collection'
import { exampleCollections } from './examples'

describe('collection filtering', () => {
  it('retains matching requests and their ancestors', () => {
    expect(filterCollections(exampleCollections, '  list USERS  ')).toEqual([
      {
        id: 'example-collection',
        name: 'Example API',
        children: [
          {
            kind: 'folder',
            id: 'example-folder',
            name: 'Users',
            children: [{ kind: 'request', id: 'example-users', name: 'List users' }],
          },
        ],
      },
    ])
  })

  it('includes a matching collection intact and returns an empty result for no matches', () => {
    expect(filterCollections(exampleCollections, 'EXAMPLE API')).toEqual(exampleCollections)
    expect(filterCollections(exampleCollections, 'missing')).toEqual([])
  })
})
