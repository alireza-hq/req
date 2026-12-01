import { create } from 'zustand'
import { useLayout } from '../../stores/layout'
import { usePreferences } from '../../stores/preferences'
import { useWorkspace } from '../../stores/workspace'
import { useEnvironmentCatalog } from '../environments/store'
import { hasUnsavedChanges } from '../requests/editor-store'
import type { ApiRequest } from '../requests/request'
import { requestTabs } from '../requests/tabs-store'
import { forStorage, fromStorage, storage, storageError } from './api'
import type {
  Destination,
  Preferences,
  TreeChange,
  TreeUpdate,
  WorkspaceChange,
  WorkspaceState,
} from './api'

type LocalWorkspace = {
  data: WorkspaceState | null
  phase: 'idle' | 'loading' | 'ready' | 'failed'
  busy: boolean
  switching: boolean
  error: string
  initialize: () => Promise<void>
  changeWorkspace: (change: WorkspaceChange) => Promise<boolean>
  changeTree: (change: TreeChange, snapshot?: ApiRequest) => Promise<TreeUpdate | undefined>
  save: (draft: ApiRequest, destination: Destination | null) => Promise<boolean>
  open: (id: string) => Promise<void>
}

function currentPreferences(): Preferences {
  const { theme, execution } = usePreferences.getState()
  const { sidebarWidth, requestPercent } = useLayout.getState()
  return { theme, execution, sidebarWidth, requestPercent }
}

function resetWorkspace(data: WorkspaceState) {
  requestTabs.getState().resetWorkspace()
  useWorkspace.setState({
    expanded: Object.fromEntries(data.tree.collections.map(({ id }) => [id, true])),
    filter: '',
  })
}

export function hasActiveWorkspaceWork() {
  return requestTabs
    .getState()
    .tabs.some(
      (tab) =>
        tab.detached ||
        hasUnsavedChanges(tab.editor.getState()) ||
        tab.execution.getState().state.kind === 'sending',
    )
}

export const useLocalWorkspace = create<LocalWorkspace>((set, get) => {
  let generation = 0
  let openSequence = 0
  return {
    data: null,
    phase: 'idle',
    busy: false,
    switching: false,
    error: '',
    initialize: async () => {
      if (get().phase === 'loading' || get().phase === 'ready') return
      set({ phase: 'loading', error: '' })
      try {
        const data = await storage.initialize(currentPreferences())
        const { theme, execution, sidebarWidth, requestPercent } = data.preferences
        usePreferences.setState({ theme, execution })
        useLayout.setState({ sidebarWidth, requestPercent })
        generation += 1
        resetWorkspace(data)
        set({ phase: 'ready', data })
      } catch (error) {
        set({ phase: 'failed', error: storageError(error) })
      }
    },
    changeWorkspace: async (change) => {
      const { data, busy } = get()
      if (busy || !data) return false
      const switching =
        (change.kind === 'select' && change.id !== data.activeId) ||
        (change.kind === 'delete' && change.id === data.activeId)
      set({ busy: true, switching, error: '' })
      try {
        const next = await storage.workspace(change)
        if (next.activeId !== get().data?.activeId) {
          generation += 1
          resetWorkspace(next)
        }
        set({ data: next })
        return true
      } catch (error) {
        set({ error: storageError(error) })
        return false
      } finally {
        set({ busy: false, switching: false })
      }
    },
    changeTree: async (change, snapshot) => {
      const { data, busy } = get()
      if (!data || busy) return
      set({ busy: true, error: '' })
      try {
        const update = await storage.tree(data.activeId, change)
        requestTabs.getState().reconcileSaved(update.tree.requests, snapshot)
        set({ data: { ...data, tree: update.tree } })
        if (
          (change.kind === 'duplicate' || change.kind === 'delete') &&
          change.node.kind === 'collection' &&
          useEnvironmentCatalog.getState().workspaceId === data.activeId
        ) {
          void useEnvironmentCatalog.getState().load(data.activeId)
        }
        return update
      } catch (error) {
        set({ error: storageError(error) })
        return undefined
      } finally {
        set({ busy: false })
      }
    },
    save: async (draft, destination) => {
      const snapshot = { ...draft, name: draft.name.trim() }
      return Boolean(
        await get().changeTree(
          { kind: 'save_request', request: forStorage(snapshot), destination },
          snapshot,
        ),
      )
    },
    open: async (id) => {
      const current = get().data
      if (!current?.tree.requests.some((request) => request.id === id)) return
      const sequence = ++openSequence
      const started = generation
      const tabs = requestTabs.getState()
      if (Object.hasOwn(tabs.savedRequests, id) || tabs.tabs.some((tab) => tab.id === id)) {
        tabs.open(id)
        return
      }
      try {
        const request = await storage.request(current.activeId, id)
        if (
          sequence === openSequence &&
          started === generation &&
          get().data?.tree.requests.some((item) => item.id === id)
        ) {
          requestTabs.getState().openRecord(fromStorage(request))
        }
      } catch (error) {
        if (sequence === openSequence && started === generation) set({ error: storageError(error) })
      }
    },
  }
})

let preferenceWrite: Promise<void> | undefined
let pendingPreferences: Preferences | undefined

export function persistLocalPreferences() {
  pendingPreferences = currentPreferences()
  if (preferenceWrite) return
  preferenceWrite = (async () => {
    while (pendingPreferences) {
      const preferences = pendingPreferences
      pendingPreferences = undefined
      try {
        await storage.savePreferences(preferences)
      } catch (error) {
        useLocalWorkspace.setState({ error: storageError(error) })
      }
    }
  })().finally(() => {
    preferenceWrite = undefined
  })
}

export function observeLocalPreferences() {
  const stopTheme = usePreferences.subscribe(persistLocalPreferences)
  const stopLayout = useLayout.subscribe(persistLocalPreferences)
  return () => {
    stopTheme()
    stopLayout()
  }
}
