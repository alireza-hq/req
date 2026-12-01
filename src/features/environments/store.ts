import { create } from 'zustand'
import { storageError } from '../storage/api'
import { environmentNative } from './native'
import type { EnvironmentChange, EnvironmentState, VariableChange } from './native'

type Catalog = {
  workspaceId: string | null
  data: EnvironmentState | null
  busy: boolean
  error: string
  revision: number
  load: (workspaceId: string) => Promise<void>
  environment: (
    workspaceId: string,
    change: EnvironmentChange,
  ) => Promise<EnvironmentState | undefined>
  variable: (workspaceId: string, change: VariableChange) => Promise<EnvironmentState | undefined>
  retryCleanup: (workspaceId: string) => Promise<void>
}

export const useEnvironmentCatalog = create<Catalog>((set, get) => {
  let generation = 0
  async function run(workspaceId: string, operation: () => Promise<EnvironmentState>) {
    if (get().workspaceId !== workspaceId || get().busy) return undefined
    const started = generation
    set({ busy: true, error: '' })
    try {
      const data = await operation()
      if (started !== generation) return undefined
      set((state) => ({ data, revision: state.revision + 1 }))
      return data
    } catch (error) {
      if (started === generation) set({ error: storageError(error) })
      return undefined
    } finally {
      if (started === generation) set({ busy: false })
    }
  }
  return {
    workspaceId: null,
    data: null,
    busy: false,
    error: '',
    revision: 0,
    load: async (workspaceId) => {
      generation += 1
      set({ workspaceId, data: null, busy: false, error: '' })
      await run(workspaceId, () => environmentNative.state(workspaceId))
    },
    environment: (workspaceId, change) =>
      run(workspaceId, () => environmentNative.environment(workspaceId, change)),
    variable: (workspaceId, change) =>
      run(workspaceId, () => environmentNative.variable(workspaceId, change)),
    retryCleanup: async (workspaceId) => {
      await run(workspaceId, async () => {
        await environmentNative.cleanup()
        return environmentNative.state(workspaceId)
      })
    },
  }
})

export function refreshRequestContext() {
  useEnvironmentCatalog.setState((state) => ({ revision: state.revision + 1 }))
}
