import { createRequest } from '../requests/request'
import type { ApiRequest } from '../requests/request'
import type { Collection } from './collection'

export const exampleRequests: ApiRequest[] = [
  {
    ...createRequest('example-users'),
    name: 'List users',
    url: 'https://api.example.com/v1/users',
    params: [
      { id: 'limit', name: 'limit', value: '20', enabled: true },
      { id: 'include', name: 'include', value: 'profile', enabled: true },
    ],
    headers: [{ id: 'accept', name: 'Accept', value: 'application/json', enabled: true }],
  },
  {
    ...createRequest('example-create-user'),
    name: 'Create user',
    method: 'POST',
    url: 'https://api.example.com/v1/users',
    body: { format: 'json', content: '{\n  "name": "Ada"\n}' },
    headers: [
      { id: 'content-type', name: 'Content-Type', value: 'application/json', enabled: true },
    ],
  },
  {
    ...createRequest('example-health'),
    name: 'Health check',
    url: 'https://api.example.com/health',
  },
]

export const defaultRequest = exampleRequests.find((request) => request.id === 'example-users')

export const exampleCollections: Collection[] = [
  {
    id: 'example-collection',
    name: 'Example API',
    children: [
      {
        kind: 'folder',
        id: 'example-folder',
        name: 'Users',
        children: exampleRequests
          .slice(0, 2)
          .map(({ id, name }) => ({ kind: 'request', id, name })),
      },
      ...exampleRequests.slice(2).map(({ id, name }) => ({ kind: 'request' as const, id, name })),
    ],
  },
]
