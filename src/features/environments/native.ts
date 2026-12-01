import { invoke } from '@tauri-apps/api/core'
import type { Authentication } from '../requests/request'
import type { ExecutionError } from '../requests/execution'
import type { ExecutionScope, NodeRef } from '../storage/api'

export type VariableScope = { kind: 'global' } | { kind: 'collection' | 'environment'; id: string }
export type Variable = {
  id: string
  scope: VariableScope
  name: string
  value: string | null
  description: string | null
  enabled: boolean
  secret: boolean
  persistent: boolean
  hasValue: boolean
  position: number
}
export type EnvironmentState = {
  activeId: string | null
  environments: { id: string; name: string; position: number }[]
  variables: Variable[]
  cleanupPending: boolean
}
export type EnvironmentChange =
  | { kind: 'create'; name: string }
  | { kind: 'rename'; id: string; name: string }
  | { kind: 'duplicate' | 'delete'; id: string }
  | { kind: 'select'; id: string | null }
export type SecretChange =
  { kind: 'keep' | 'clear' } | { kind: 'session' | 'persistent'; value: string }
export type VariableChange =
  | {
      kind: 'save'
      input: Pick<Variable, 'scope' | 'name' | 'value' | 'description' | 'enabled' | 'secret'> & {
        id: string | null
      }
      secret: SecretChange
    }
  | { kind: 'delete'; id: string }
export type RowContext = { id: string; secret: boolean; missing: boolean }
export type ExecutionContext = {
  environmentId?: string | null
  useActiveEnvironment?: boolean
  collectionId?: string
  params?: RowContext[]
  headers?: RowContext[]
}
export type StoredAuth =
  | { kind: 'none' | 'inherit' }
  | { kind: 'basic'; username?: string; template?: string | null }
  | { kind: 'bearer'; template?: string | null }
  | { kind: 'api_key'; name: string; placement: 'header' | 'query'; template?: string | null }
export type AuthProfile = { auth: StoredAuth; hasValue: boolean; persistent: boolean }
export type AuthOrigin = { name: string; kind: NodeRef['kind']; mode: Authentication['kind'] }
export type RequestPreview = {
  url: string | null
  error: ExecutionError | null
  auth: AuthOrigin | null
  slots: string[]
}
export type RequestSecret =
  | { kind: 'auth'; mode: 'basic_password' | 'bearer_token' | 'api_key' }
  | { kind: 'parameter' | 'header'; id: string }
  | { kind: 'url' | 'body' }

export const environmentNative = {
  state: (workspaceId: string) => invoke<EnvironmentState>('environment_state', { workspaceId }),
  environment: (workspaceId: string, change: EnvironmentChange) =>
    invoke<EnvironmentState>('change_environment', { workspaceId, change }),
  variable: (workspaceId: string, change: VariableChange) =>
    invoke<EnvironmentState>('change_variable', { workspaceId, change }),
  reveal: (workspaceId: string, id: string) =>
    invoke<string>('reveal_variable', { workspaceId, id }),
  cleanup: () => invoke<boolean>('retry_credential_cleanup'),
  preview: (scope: ExecutionScope, context: ExecutionContext, url: string) =>
    invoke<RequestPreview>('request_preview', { scope, context, url }),
  auth: (workspaceId: string, node: NodeRef) =>
    invoke<AuthProfile>('auth_profile', { workspaceId, node }),
  saveAuth: (workspaceId: string, node: NodeRef, auth: StoredAuth, secret: SecretChange) =>
    invoke<AuthProfile>('save_auth_profile', { workspaceId, node, auth, secret }),
  saveSecret: (workspaceId: string, id: string, field: RequestSecret, secret: SecretChange) =>
    invoke<string[]>('save_request_secret', { workspaceId, id, field, secret }),
}

export const singleTemplate = /^\{\{\s*[A-Za-z0-9_.-]{1,80}\s*\}\}$/
const template = (value: string) => (singleTemplate.test(value) ? value : null)

export function storeAuth(auth: Authentication): StoredAuth {
  switch (auth.kind) {
    case 'basic':
      return { kind: auth.kind, username: auth.username, template: template(auth.password) }
    case 'bearer':
      return { kind: auth.kind, template: template(auth.token) }
    case 'api_key':
      return {
        kind: auth.kind,
        name: auth.name,
        placement: auth.placement,
        template: template(auth.value),
      }
    default:
      return { kind: auth.kind }
  }
}

export function loadAuth(auth: StoredAuth): Authentication {
  switch (auth.kind) {
    case 'basic':
      return { kind: auth.kind, username: auth.username ?? '', password: auth.template ?? '' }
    case 'bearer':
      return { kind: auth.kind, token: auth.template ?? '' }
    case 'api_key':
      return {
        kind: auth.kind,
        name: auth.name,
        placement: auth.placement,
        value: auth.template ?? '',
      }
    default:
      return { kind: auth.kind }
  }
}
