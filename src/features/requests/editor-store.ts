import { createStore } from 'zustand'
import { methodLabel } from './request'
import type { ApiRequest, Authentication, Parameter } from './request'

export type EditorSection = 'params' | 'headers' | 'body' | 'auth' | 'options'
type RequestChanges = Partial<Omit<ApiRequest, 'id'>>

type Editor = {
  draft: ApiRequest
  baseline: ApiRequest
  section: EditorSection
  update: (changes: RequestChanges) => void
  selectSection: (section: EditorSection) => void
  markSaved: (snapshot?: ApiRequest) => void
  rename: (name: string) => void
}

function sameRows(left: Parameter[], right: Parameter[]) {
  return (
    left === right ||
    (left.length === right.length &&
      left.every((row, index) => {
        const other = right[index]
        return (
          other &&
          row.id === other.id &&
          row.name === other.name &&
          row.value === other.value &&
          row.enabled === other.enabled &&
          Boolean(row.sessionOnly) === Boolean(other.sessionOnly) &&
          Boolean(row.needsValue) === Boolean(other.needsValue)
        )
      }))
  )
}

function sameAuth(left: Authentication, right: Authentication) {
  switch (left.kind) {
    case 'none':
    case 'inherit':
      return right.kind === left.kind
    case 'bearer':
      return right.kind === 'bearer' && left.token === right.token
    case 'basic':
      return (
        right.kind === 'basic' &&
        left.username === right.username &&
        left.password === right.password
      )
    case 'api_key':
      return (
        right.kind === 'api_key' &&
        left.name === right.name &&
        left.value === right.value &&
        left.placement === right.placement
      )
  }
}

export function hasUnsavedChanges({ baseline, draft }: Editor) {
  return (
    draft !== baseline &&
    (draft.name !== baseline.name ||
      draft.description !== baseline.description ||
      Boolean(draft.keepBody) !== Boolean(baseline.keepBody) ||
      Boolean(draft.urlSessionOnly) !== Boolean(baseline.urlSessionOnly) ||
      methodLabel(draft.method) !== methodLabel(baseline.method) ||
      draft.url !== baseline.url ||
      draft.body.format !== baseline.body.format ||
      draft.body.content !== baseline.body.content ||
      draft.execution?.timeoutMs !== baseline.execution?.timeoutMs ||
      draft.execution?.followRedirects !== baseline.execution?.followRedirects ||
      draft.execution?.maxRedirects !== baseline.execution?.maxRedirects ||
      !sameRows(draft.params, baseline.params) ||
      !sameRows(draft.headers, baseline.headers) ||
      !sameAuth(draft.auth, baseline.auth))
  )
}

export function createEditorStore(request: ApiRequest) {
  return createStore<Editor>()((set) => ({
    draft: request,
    baseline: request,
    section: 'params',
    update: (changes) => set(({ draft }) => ({ draft: { ...draft, ...changes } })),
    selectSection: (section) => set({ section }),
    markSaved: (snapshot) => set(({ draft }) => ({ baseline: snapshot ?? draft })),
    rename: (name) =>
      set(({ draft, baseline }) => ({
        draft: { ...draft, name },
        baseline: { ...baseline, name },
      })),
  }))
}

export type EditorStore = ReturnType<typeof createEditorStore>
