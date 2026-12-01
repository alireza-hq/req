import { createStore, useStore } from 'zustand'
import { defaultRequest, exampleRequests } from '../collections/examples'
import { createEditorStore } from './editor-store'
import type { EditorStore } from './editor-store'
import { createExecutionStore } from './execution-store'
import { nativeExecution } from './native-execution'
import { createRequest } from './request'
import type { ApiRequest } from './request'
import type { RequestSummary } from '../storage/api'

export type RequestTab = {
  id: string
  name: string
  editor: EditorStore
  execution: ReturnType<typeof createExecutionStore>
  detached?: boolean
}

type RequestTabs = {
  tabs: RequestTab[]
  activeId: string | null
  savedRequests: Record<string, ApiRequest>
  newTab: (draft?: ApiRequest) => void
  open: (id: string) => void
  openRecord: (request: ApiRequest) => void
  resetWorkspace: () => void
  reconcileSaved: (summaries: RequestSummary[], snapshot?: ApiRequest) => void
  select: (id: string) => void
  close: (id: string) => void
  saveActive: () => { request: ApiRequest; firstSave: boolean } | undefined
}

function createTab(request: ApiRequest): RequestTab {
  return {
    id: request.id,
    name: request.name,
    editor: createEditorStore(request),
    execution: createExecutionStore(nativeExecution),
  }
}

export function createRequestTabsStore(initialRequests: ApiRequest[], initialTab?: ApiRequest) {
  return createStore<RequestTabs>()((set, get) => ({
    tabs: initialTab ? [createTab(initialTab)] : [],
    activeId: initialTab?.id ?? null,
    savedRequests: Object.fromEntries(initialRequests.map((request) => [request.id, request])),
    newTab: (draft = createRequest()) => {
      const tab = createTab(draft)
      set(({ tabs }) => ({ tabs: [...tabs, tab], activeId: tab.id }))
    },
    open: (id) => {
      const { tabs, savedRequests } = get()
      if (tabs.some((tab) => tab.id === id)) {
        set({ activeId: id })
        return
      }
      const request = Object.hasOwn(savedRequests, id) ? savedRequests[id] : undefined
      if (request) set({ tabs: [...tabs, createTab(request)], activeId: id })
    },
    openRecord: (request) => {
      const state = get()
      set({ savedRequests: { ...state.savedRequests, [request.id]: request } })
      state.open(request.id)
    },
    resetWorkspace: () => {
      for (const tab of get().tabs) tab.execution.getState().dispose()
      set({ tabs: [], activeId: null, savedRequests: {} })
    },
    reconcileSaved: (summaries, snapshot) => {
      const names = new Map(summaries.map(({ id, name }) => [id, name]))
      set(({ tabs, savedRequests }) => {
        const saved = Object.fromEntries(
          Object.entries(savedRequests).flatMap(([id, record]) => {
            const name = names.get(id)
            return name === undefined
              ? []
              : [[id, name === record.name ? record : { ...record, name }]]
          }),
        )
        if (snapshot) saved[snapshot.id] = snapshot
        return {
          savedRequests: saved,
          tabs: tabs.map((tab) => {
            const name = names.get(tab.id)
            if (name === undefined)
              return Object.hasOwn(savedRequests, tab.id) ? { ...tab, detached: true } : tab
            const editor = tab.editor.getState()
            if (snapshot?.id === tab.id) {
              if (editor.draft.name !== name) editor.update({ name })
              editor.markSaved(snapshot)
            } else if (name !== tab.name) editor.rename(name)
            return name !== tab.name || tab.detached ? { ...tab, name, detached: false } : tab
          }),
        }
      })
    },
    select: (id) => {
      if (get().tabs.some((tab) => tab.id === id)) set({ activeId: id })
    },
    close: (id) => {
      set(({ tabs, activeId }) => {
        const index = tabs.findIndex((tab) => tab.id === id)
        const tab = tabs[index]
        if (!tab) return {}
        tab.execution.getState().dispose()
        const remaining = tabs.filter((tab) => tab.id !== id)
        return {
          tabs: remaining,
          activeId:
            activeId === id ? ((remaining[index] ?? remaining[index - 1])?.id ?? null) : activeId,
        }
      })
    },
    saveActive: () => {
      const { tabs, activeId, savedRequests } = get()
      const tab = tabs.find(({ id }) => id === activeId)
      if (!tab) return

      const { draft, markSaved } = tab.editor.getState()
      const firstSave = !Object.hasOwn(savedRequests, draft.id)
      set({ savedRequests: { ...savedRequests, [draft.id]: draft } })
      markSaved()
      return { request: draft, firstSave }
    },
  }))
}

export const requestTabs = createRequestTabsStore(exampleRequests, defaultRequest)

export function useRequestTabs<Value>(selector: (state: RequestTabs) => Value) {
  return useStore(requestTabs, selector)
}
