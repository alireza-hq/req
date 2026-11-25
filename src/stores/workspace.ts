import { create } from 'zustand'
import type { Collection } from '../features/collections/collection'
import { exampleCollections } from '../features/collections/examples'
import { environments } from '../features/environments/environment'
import type { ApiRequest } from '../features/requests/request'

export const activities = ['collections', 'history', 'environments', 'settings'] as const
export type Activity = (typeof activities)[number]

const scratchpadId = 'scratchpad'

type Workspace = {
  activity: Activity
  environmentId: string
  collections: Collection[]
  expanded: Record<string, boolean>
  filter: string
  selectActivity: (activity: Activity) => void
  selectEnvironment: (id: string) => void
  toggleFolder: (id: string) => void
  setFilter: (filter: string) => void
  addCollection: (name: string) => void
  addSavedRequest: (request: ApiRequest) => void
}

export const useWorkspace = create<Workspace>()((set) => ({
  activity: 'collections',
  environmentId: '',
  collections: exampleCollections,
  expanded: { 'example-collection': true, 'example-folder': true },
  filter: '',
  selectActivity: (activity) => set({ activity }),
  selectEnvironment: (id) => {
    if (id === '' || environments.some((environment) => environment.id === id))
      set({ environmentId: id })
  },
  toggleFolder: (id) => set(({ expanded }) => ({ expanded: { ...expanded, [id]: !expanded[id] } })),
  setFilter: (filter) => set({ filter }),
  addCollection: (name) => {
    const trimmed = name.trim()
    if (!trimmed) return
    const id = crypto.randomUUID()
    set(({ collections, expanded }) => ({
      collections: [...collections, { id, name: trimmed, children: [] }],
      expanded: { ...expanded, [id]: true },
      filter: '',
    }))
  },
  addSavedRequest: ({ id, name }) => {
    set(({ collections, expanded }) => {
      const scratchpad = collections.find((collection) => collection.id === scratchpadId)
      if (scratchpad?.children.some((request) => request.id === id)) return {}
      const updated: Collection = {
        id: scratchpadId,
        name: 'Scratchpad',
        children: [...(scratchpad?.children ?? []), { kind: 'request', id, name }],
      }
      return {
        collections: scratchpad
          ? collections.map((collection) => (collection.id === scratchpadId ? updated : collection))
          : [...collections, updated],
        expanded: { ...expanded, [scratchpadId]: true },
      }
    })
  },
}))
