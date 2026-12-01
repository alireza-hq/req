import { createStore } from 'zustand'
import { normalizeError } from './execution'
import type { ExecutionResult, ExecutionTransport, RequestSnapshot } from './execution'
import type { ExecutionScope } from '../storage/api'

export type ExecutionState =
  | { kind: 'idle' }
  | { kind: 'sending'; id: string; cancelling: boolean; cancelFailed: boolean }
  | (ExecutionResult & { id: string })

type Execution = {
  state: ExecutionState
  send: (snapshot: RequestSnapshot, scope?: ExecutionScope) => void
  cancel: () => void
  dispose: () => void
}

export function createExecutionStore(transport: ExecutionTransport) {
  let registration: Promise<void> | undefined

  return createStore<Execution>()((set, get) => {
    function matches(id: string) {
      const { state } = get()
      return state.kind === 'sending' && state.id === id
    }

    function settle(id: string, result: ExecutionResult) {
      if (!matches(id)) return
      registration = undefined
      set({ state: { ...result, id } })
    }

    return {
      state: { kind: 'idle' },
      send: (snapshot, scope) => {
        if (get().state.kind === 'sending') return
        const id = crypto.randomUUID()
        set({ state: { kind: 'sending', id, cancelling: false, cancelFailed: false } })
        const receive = (result: ExecutionResult) => settle(id, result)
        registration = scope
          ? transport.start(id, snapshot, receive, scope)
          : transport.start(id, snapshot, receive)
        void registration.catch((error: unknown) => {
          settle(id, { kind: 'failed', error: normalizeError(error) })
        })
      },
      cancel: () => {
        const { state } = get()
        if (state.kind !== 'sending' || state.cancelling) return
        const { id } = state
        set({ state: { ...state, cancelling: true, cancelFailed: false } })
        void registration
          ?.then(() => transport.cancel(id))
          .catch(() => {
            if (matches(id)) set({ state: { ...state, cancelling: false, cancelFailed: true } })
          })
      },
      dispose: () => {
        const { state } = get()
        if (state.kind === 'sending' && !state.cancelling) {
          const { id } = state
          void registration?.then(() => transport.cancel(id)).catch(() => {})
        }
        registration = undefined
        set({ state: { kind: 'idle' } })
      },
    }
  })
}
