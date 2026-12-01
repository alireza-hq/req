import { Select } from '../../components/ui/Select'
import type { Authentication } from './request'

export function AuthEditor({
  value,
  onChange,
  durable,
}: {
  value: Authentication
  onChange: (auth: Authentication) => void
  durable: boolean
}) {
  function select(kind: string) {
    switch (kind) {
      case 'none':
        onChange({ kind })
        break
      case 'bearer':
        onChange({ kind, token: '' })
        break
      case 'basic':
        onChange({ kind, username: '', password: '' })
        break
    }
  }

  return (
    <div className="auth-editor">
      <label className="auth-field">
        Type
        <Select onChange={(event) => select(event.target.value)} value={value.kind}>
          <option value="none">No authentication</option>
          <option value="bearer">Bearer token</option>
          <option value="basic">Basic authentication</option>
        </Select>
      </label>
      {value.kind === 'bearer' && (
        <label className="auth-field">
          Token
          <input
            autoComplete="off"
            className="field"
            onChange={(event) => onChange({ ...value, token: event.target.value })}
            type="password"
            value={value.token}
          />
        </label>
      )}
      {value.kind === 'basic' && (
        <>
          <label className="auth-field">
            Username
            <input
              autoComplete="off"
              className="field"
              onChange={(event) => onChange({ ...value, username: event.target.value })}
              spellCheck={false}
              value={value.username}
            />
          </label>
          <label className="auth-field">
            Password
            <input
              autoComplete="off"
              className="field"
              onChange={(event) => onChange({ ...value, password: event.target.value })}
              type="password"
              value={value.password}
            />
          </label>
        </>
      )}
      {durable && value.kind !== 'none' && (
        <p className="storage-hint">
          Credentials stay in memory. Re-enter them after reopening this request.
        </p>
      )}
    </div>
  )
}
