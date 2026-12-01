import { invoke, isTauri } from '@tauri-apps/api/core'
import { loadAuth, storeAuth } from '../environments/native'
import type { ExecutionContext, StoredAuth } from '../environments/native'
import type { ExecutionSettings } from '../requests/execution-settings'
import type { ApiRequest, RequestBody } from '../requests/request'
import { createRequest, isHttpMethod, methodLabel } from '../requests/request'

export type Entry = {
  id: string
  name: string
  description: string | null
  position: number
  createdAt: number
  modifiedAt: number
}

export type NodeRef = { kind: 'collection' | 'folder' | 'request'; id: string }
export type Destination = { collectionId: string; folderId: string | null }
export type Folder = Entry & { collectionId: string; parentId: string | null }
export type RequestSummary = Entry & Destination & { method: string }
export type Tree = {
  workspaceId: string
  collections: Entry[]
  folders: Folder[]
  requests: RequestSummary[]
}

export type Preferences = {
  theme: 'dark' | 'light'
  sidebarWidth: number
  requestPercent: number
  execution: ExecutionSettings
}

export type WorkspaceState = {
  workspaces: Entry[]
  activeId: string
  preferences: Preferences
  tree: Tree
}

export type WorkspaceChange =
  | { kind: 'create'; name: string; description?: string }
  | { kind: 'rename'; id: string; name: string }
  | { kind: 'select' | 'delete'; id: string }

export type TreeChange =
  | { kind: 'create_collection'; name: string; description?: string }
  | { kind: 'create_folder'; name: string; destination: Destination; description?: string }
  | { kind: 'rename'; node: NodeRef; name: string }
  | { kind: 'duplicate' | 'delete'; node: NodeRef }
  | { kind: 'move'; node: NodeRef; destination: Destination; index: number }
  | { kind: 'save_request'; request: StoredRequest; destination: Destination | null }

export type TreeUpdate = { tree: Tree; id: string | null }

export type HistoryEntry = {
  id: string
  requestId: string | null
  method: string
  url: string
  executedAt: number
  outcome: 'completed' | 'failed' | 'cancelled'
  status: number | null
  durationMs: number
  decodedBytes: number | null
  errorCategory: string | null
}

export type ExecutionScope = {
  workspaceId: string
  requestId: string | null
  hideUrl?: boolean | undefined
  context?: ExecutionContext
}

type StoredRequest = {
  id: string
  name: string
  description: string | null
  method: string
  url: string
  configuration: {
    params: StoredField[]
    headers: StoredField[]
    body: RequestBody
    auth: StoredAuth
    execution: ExecutionSettings | null
    keepBody: boolean
    urlSessionOnly: boolean
  }
}

type StoredField = Omit<ApiRequest['params'][number], 'needsValue'>

export function forStorage(request: ApiRequest): StoredRequest {
  const rows = (input: ApiRequest['params']): StoredField[] =>
    input.map(({ id, name, value, enabled, sessionOnly }) => ({
      id,
      name,
      value: sessionOnly ? '' : value,
      enabled,
      sessionOnly: Boolean(sessionOnly),
    }))
  return {
    id: request.id,
    name: request.name,
    description: request.description ?? null,
    method: methodLabel(request.method),
    url: request.urlSessionOnly ? '' : request.url,
    configuration: {
      params: rows(request.params),
      headers: rows(request.headers),
      body: { ...request.body, content: request.keepBody ? request.body.content : '' },
      auth: storeAuth(request.auth),
      execution: request.execution ?? null,
      keepBody: request.keepBody ?? false,
      urlSessionOnly: request.urlSessionOnly ?? false,
    },
  }
}

export function fromStorage(request: StoredRequest): ApiRequest {
  const defaults = createRequest(request.id)
  const { configuration } = request
  const rows = (input: StoredField[]): ApiRequest['params'] =>
    input.map((row) => (row.sessionOnly ? { ...row, needsValue: true } : row))
  return {
    ...defaults,
    name: request.name,
    description: request.description,
    method: isHttpMethod(request.method) ? request.method : { custom: request.method },
    url: request.url,
    params: rows(configuration.params),
    headers: rows(configuration.headers),
    body: configuration.body,
    auth: loadAuth(configuration.auth),
    execution: configuration.execution ?? undefined,
    keepBody: configuration.keepBody,
    urlSessionOnly: configuration.urlSessionOnly,
  }
}

const errors = {
  unavailable:
    'Local storage is unavailable. Check that the app data folder is accessible and retry.',
  migration:
    'Req could not upgrade the local database. Retry after checking disk access and available space.',
  newer_schema: 'This database requires a newer version of Req.',
  busy: 'The local database is busy. Try again.',
  not_found: 'This item is no longer available in the selected workspace.',
  invalid_move:
    'Choose a valid destination and position. A folder cannot contain itself or one of its ancestors.',
  last_workspace: 'Create another workspace before deleting the last one.',
  conflict: 'The change conflicts with existing workspace data. Refresh and try again.',
  storage: 'Req could not complete the database operation. Try again.',
  credential_unavailable:
    'The operating system credential store is locked or unavailable. Unlock it and retry.',
  credential_missing: 'This credential is missing. Enter a replacement value.',
  credential_too_large:
    'This value exceeds the credential store limit. Use a shorter value or keep it in memory.',
}

function knownError(code: string): code is keyof typeof errors {
  return Object.hasOwn(errors, code)
}

export function storageError(error: unknown) {
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string'
  ) {
    if (knownError(error.code)) return errors[error.code]
    if (error.code === 'invalid_input') {
      const field = 'field' in error && typeof error.field === 'string' ? error.field : 'input'
      if (
        [
          'name',
          'description',
          'identifier',
          'URL',
          'HTTP method',
          'execution options',
          'preferences',
          'headers',
          'query parameters',
          'body content (4 MiB maximum)',
          'duration',
          'variable name',
          'variable value',
          'duplicate variable name',
          'authentication',
          'credential field',
        ].includes(field)
      )
        return `Check the ${field} and try again.`
    }
  }
  return errors.storage
}

export const persistentStorageAvailable = isTauri

export const storage = {
  initialize: (legacy: Preferences) => invoke<WorkspaceState>('initialize_storage', { legacy }),
  workspace: (change: WorkspaceChange) => invoke<WorkspaceState>('workspace_change', { change }),
  tree: (workspaceId: string, change: TreeChange) =>
    invoke<TreeUpdate>('tree_change', { workspaceId, change }),
  request: (workspaceId: string, id: string) =>
    invoke<StoredRequest>('load_saved_request', { workspaceId, id }),
  history: (workspaceId: string) => invoke<HistoryEntry[]>('list_history', { workspaceId }),
  removeHistory: (workspaceId: string, id: string | null) =>
    invoke<HistoryEntry[]>('remove_history', { workspaceId, id }),
  savePreferences: (preferences: Preferences) => invoke<void>('save_preferences', { preferences }),
}
