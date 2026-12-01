import { Eye, EyeOff } from 'lucide-react'
import { useState } from 'react'
import { IconButton } from '../../components/ui/Button'
import { Select } from '../../components/ui/Select'
import type { CredentialTarget } from '../environments/CredentialControl'
import { CredentialControl } from '../environments/CredentialControl'
import type { AuthOrigin } from '../environments/native'
import type { VariableHint } from '../environments/template'
import { VariableInput } from '../environments/VariableInput'
import type { Authentication } from './request'

export const authLabels = {
  none: 'No authentication',
  inherit: 'Inherit authentication',
  basic: 'Basic authentication',
  bearer: 'Bearer token',
  api_key: 'API key',
}

export function authSecret(auth: Authentication) {
  if (auth.kind === 'basic')
    return { slot: 'basic_password' as const, value: auth.password, label: 'Password' }
  if (auth.kind === 'bearer')
    return { slot: 'bearer_token' as const, value: auth.token, label: 'Token' }
  if (auth.kind === 'api_key')
    return { slot: 'api_key' as const, value: auth.value, label: 'Key value' }
  return undefined
}

export function AuthEditor({
  value,
  onChange,
  durable,
  variables,
  inherited,
  credentials,
}: {
  value: Authentication
  onChange: (auth: Authentication) => void
  durable: boolean
  variables?: VariableHint[] | undefined
  inherited?: AuthOrigin | null | undefined
  credentials?: CredentialTarget | undefined
}) {
  const [revealed, setRevealed] = useState(false)
  const secret = authSecret(value)
  function select(kind: string) {
    setRevealed(false)
    switch (kind) {
      case 'none':
      case 'inherit':
        onChange({ kind })
        break
      case 'bearer':
        onChange({ kind, token: '' })
        break
      case 'basic':
        onChange({ kind, username: '', password: '' })
        break
      case 'api_key':
        onChange({ kind, name: '', value: '', placement: 'header' })
        break
    }
  }

  return (
    <div className="auth-editor">
      <label className="auth-field">
        Type
        <Select onChange={(event) => select(event.target.value)} value={value.kind}>
          {Object.entries(authLabels).map(([kind, label]) => (
            <option value={kind} key={kind}>
              {label}
            </option>
          ))}
        </Select>
      </label>
      {value.kind === 'inherit' && (
        <p className="storage-hint">
          {inherited
            ? `${authLabels[inherited.mode]} from ${inherited.kind} ${inherited.name}`
            : inherited === null
              ? 'No parent authentication configured.'
              : 'Use the nearest configured parent.'}
        </p>
      )}
      {value.kind === 'basic' && (
        <label className="auth-field">
          Username
          <VariableInput
            autoComplete="off"
            className="field"
            onChange={(username) => onChange({ ...value, username })}
            spellCheck={false}
            value={value.username}
            variables={variables}
          />
        </label>
      )}
      {value.kind === 'api_key' && (
        <>
          <label className="auth-field">
            Key name
            <VariableInput
              autoComplete="off"
              className="field"
              value={value.name}
              variables={variables}
              onChange={(name) => onChange({ ...value, name })}
            />
          </label>
          <label className="auth-field">
            Placement
            <Select
              value={value.placement}
              onChange={(event) => {
                const placement = event.target.value
                if (placement === 'header' || placement === 'query')
                  onChange({ ...value, placement })
              }}
            >
              <option value="header">Header</option>
              <option value="query">Query parameter</option>
            </Select>
          </label>
        </>
      )}
      {secret && (
        <div className="auth-secret-line">
          <label className="auth-field">
            {secret.label}
            <VariableInput
              autoComplete="off"
              className="field"
              value={secret.value}
              variables={variables}
              type={revealed ? 'text' : 'password'}
              placeholder={
                credentials?.slots.includes(secret.slot) ? 'Stored credential available' : undefined
              }
              onChange={(text) => {
                if (value.kind === 'basic') onChange({ ...value, password: text })
                if (value.kind === 'bearer') onChange({ ...value, token: text })
                if (value.kind === 'api_key') onChange({ ...value, value: text })
              }}
            />
          </label>
          <IconButton
            label={revealed ? 'Mask credential' : 'Reveal edited credential'}
            onClick={() => setRevealed(!revealed)}
          >
            {revealed ? <EyeOff size={14} /> : <Eye size={14} />}
          </IconButton>
          {credentials && (
            <CredentialControl
              target={credentials}
              value={secret.value}
              slot={secret.slot}
              field={{ kind: 'auth', mode: secret.slot }}
            />
          )}
        </div>
      )}
      {durable && secret && (
        <p className="storage-hint">
          Literal credentials stay in memory unless you store them in the OS vault. Use a variable
          reference to keep the value out of the request template.
        </p>
      )}
    </div>
  )
}
