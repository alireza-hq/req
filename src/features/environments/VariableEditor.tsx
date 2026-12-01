import { Eye, EyeOff, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Button, IconButton } from '../../components/ui/Button'
import { ConfirmDialog } from '../../components/ui/Modal'
import { storageError } from '../storage/api'
import type { SecretChange, Variable, VariableScope } from './native'
import { environmentNative } from './native'
import { useEnvironmentCatalog } from './store'

function sameScope(left: VariableScope, right: VariableScope) {
  if (left.kind === 'global') return right.kind === 'global'
  return right.kind === left.kind && right.id === left.id
}

function VariableRow({
  workspaceId,
  scope,
  variable,
  onCancel,
}: {
  workspaceId: string
  scope: VariableScope
  variable?: Variable | undefined
  onCancel: () => void
}) {
  const { busy, variable: changeVariable } = useEnvironmentCatalog()
  const [name, setName] = useState(variable?.name ?? '')
  const [value, setValue] = useState(variable?.value ?? '')
  const [description, setDescription] = useState(variable?.description ?? '')
  const [enabled, setEnabled] = useState(variable?.enabled ?? true)
  const [secret, setSecret] = useState(variable?.secret ?? false)
  const [persistent, setPersistent] = useState(variable?.persistent ?? false)
  const [show, setShow] = useState(false)
  const [revealed, setRevealed] = useState<string | null>(null)
  const [revealError, setRevealError] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [saved, setSaved] = useState(false)
  const [valueEdited, setValueEdited] = useState(false)

  function submit() {
    let update: SecretChange = { kind: 'keep' }
    if (secret && valueEdited) update = { kind: persistent ? 'persistent' : 'session', value }
    else if (secret && variable?.persistent && !persistent) {
      setRevealError('Enter the value again to switch it to session-only storage.')
      return
    }
    setRevealError('')
    setSaved(false)
    void changeVariable(workspaceId, {
      kind: 'save',
      input: {
        scope,
        id: variable?.id ?? null,
        name: name.trim(),
        value: secret ? null : value,
        description: description.trim() || null,
        enabled,
        secret,
      },
      secret: update,
    }).then((result) => {
      if (!result) return
      if (!variable) onCancel()
      if (secret) {
        setValue('')
        setValueEdited(false)
        setShow(false)
        setRevealed(null)
      }
      setSaved(true)
    })
  }

  function reveal() {
    setRevealError('')
    if (revealed !== null) {
      setRevealed(null)
      return
    }
    if (!variable) return
    void environmentNative
      .reveal(workspaceId, variable.id)
      .then(setRevealed, (error: unknown) => setRevealError(storageError(error)))
  }

  return (
    <form
      className="variable-row"
      aria-label={variable ? `Edit variable ${variable.name}` : 'New variable'}
      onSubmit={(event) => {
        event.preventDefault()
        submit()
      }}
    >
      <label>
        Name{' '}
        <input
          className="field"
          required
          maxLength={80}
          pattern="[A-Za-z0-9_.\-]+"
          value={name}
          onChange={(event) => {
            setName(event.target.value)
            setSaved(false)
          }}
        />
      </label>
      <label>
        Value{' '}
        <input
          className="field"
          autoComplete="off"
          spellCheck={false}
          type={secret && !show ? 'password' : 'text'}
          value={value}
          placeholder={secret && variable?.hasValue ? 'Enter a replacement' : undefined}
          onChange={(event) => {
            setValue(event.target.value)
            setValueEdited(true)
            setSaved(false)
          }}
        />
      </label>
      <label>
        Description{' '}
        <input
          className="field"
          value={description}
          maxLength={1024}
          onChange={(event) => {
            setDescription(event.target.value)
            setSaved(false)
          }}
        />
      </label>
      <div className="variable-toggles">
        <label>
          <input
            className="row-checkbox"
            type="checkbox"
            checked={enabled}
            onChange={(event) => {
              setEnabled(event.target.checked)
              setSaved(false)
            }}
          />{' '}
          Enabled
        </label>
        <label>
          <input
            className="row-checkbox"
            type="checkbox"
            checked={secret}
            onChange={(event) => {
              setSecret(event.target.checked)
              if (!event.target.checked) {
                setValue('')
                setValueEdited(false)
                setPersistent(false)
              }
              setRevealed(null)
              setShow(false)
              setSaved(false)
            }}
          />{' '}
          Secret
        </label>
      </div>
      {secret && (
        <>
          <label className="secret-opt-in">
            <input
              className="row-checkbox"
              type="checkbox"
              checked={persistent}
              disabled={!valueEdited && !variable?.persistent}
              onChange={(event) => {
                setPersistent(event.target.checked)
                setSaved(false)
              }}
            />{' '}
            Store in OS credential manager
          </label>
          <div className="variable-actions">
            {value && (
              <IconButton
                label={show ? 'Mask edited secret' : 'Reveal edited secret'}
                onClick={() => setShow(!show)}
              >
                {show ? <EyeOff size={14} /> : <Eye size={14} />}
              </IconButton>
            )}
            {variable?.hasValue && (
              <Button onClick={reveal}>
                {revealed === null ? 'Reveal stored value' : 'Hide stored value'}
              </Button>
            )}
            {variable?.hasValue && (
              <Button
                onClick={() => {
                  setRevealed(null)
                  void changeVariable(workspaceId, {
                    kind: 'save',
                    input: {
                      scope,
                      id: variable.id,
                      name: variable.name,
                      description: variable.description,
                      enabled: variable.enabled,
                      secret: true,
                      value: null,
                    },
                    secret: { kind: 'clear' },
                  })
                }}
                disabled={busy}
              >
                Forget value
              </Button>
            )}
          </div>
          {revealed !== null && (
            <input
              className="field"
              aria-label="Revealed secret"
              readOnly
              value={revealed}
              onBlur={() => setRevealed(null)}
            />
          )}
        </>
      )}
      {revealError && <p role="alert">{revealError}</p>}
      <div className="variable-actions">
        <Button type="submit" disabled={busy}>
          Save variable
        </Button>
        {variable ? (
          <IconButton
            label={`Delete variable ${variable.name}`}
            disabled={busy}
            onClick={() => setConfirm(true)}
          >
            <Trash2 size={13} aria-hidden="true" />
          </IconButton>
        ) : (
          <Button onClick={onCancel}>Cancel</Button>
        )}
        {saved && <span role="status">Saved</span>}
      </div>
      {confirm && variable && (
        <ConfirmDialog
          title="Delete variable?"
          message={`Delete ${variable.name} and its saved credential?`}
          label="Delete variable"
          busy={busy}
          onClose={() => setConfirm(false)}
          onConfirm={() => {
            void changeVariable(workspaceId, { kind: 'delete', id: variable.id }).then((result) => {
              if (result) setConfirm(false)
            })
          }}
        />
      )}
    </form>
  )
}

export function VariableEditor({
  scope,
  workspaceId,
}: {
  scope: VariableScope
  workspaceId: string
}) {
  const { data, busy, error } = useEnvironmentCatalog()
  const [query, setQuery] = useState('')
  const [adding, setAdding] = useState(false)
  const entries = (data?.variables ?? []).filter((row) => sameScope(row.scope, scope))
  const filtered = entries.filter((row) =>
    `${row.name} ${row.description ?? ''}`.toLowerCase().includes(query.trim().toLowerCase()),
  )
  return (
    <section className="variable-editor" aria-label="Variables">
      <div className="variable-search">
        <input
          className="field"
          aria-label="Search variables"
          placeholder="Search variables"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <IconButton label="Add variable" disabled={adding || busy} onClick={() => setAdding(true)}>
          <Plus size={15} aria-hidden="true" />
        </IconButton>
      </div>
      {error && (
        <p role="alert" className="storage-hint">
          {error}
        </p>
      )}
      {adding && (
        <VariableRow scope={scope} workspaceId={workspaceId} onCancel={() => setAdding(false)} />
      )}
      {filtered.map((variable) => (
        <VariableRow
          key={variable.id}
          workspaceId={workspaceId}
          scope={scope}
          variable={variable}
          onCancel={() => {}}
        />
      ))}
      {!filtered.length && !adding && (
        <p className="storage-hint">
          {entries.length ? 'No matching variables.' : 'No variables in this scope.'}
        </p>
      )}
    </section>
  )
}
