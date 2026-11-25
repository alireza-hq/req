import { createStore, useStore } from 'zustand'
import { defaultRequest, exampleRequests } from '../collections/examples'
import { createEditorStore } from './editor-store'
import type { EditorStore } from './editor-store'
import { createExecutionStore } from './execution-store'
import { nativeExecution } from './native-execution'
import { createRequest } from './request'
import type { ApiRequest } from './request'

export type RequestTab = {
  id: string
  name: string
  editor: EditorStore
  execution: ReturnType<typeof createExecutionStore>
}

type RequestTabs = {
  tabs: RequestTab[]
  activeId: string | null
  savedRequests: Record<string, ApiRequest>
  newTab: () => void
  open: (id: string) => void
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
    newTab: () => {
      const tab = createTab(createRequest())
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
