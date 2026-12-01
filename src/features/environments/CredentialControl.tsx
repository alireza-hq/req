import { KeyRound } from 'lucide-react'
import { useState } from 'react'
import { Button, IconButton } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { storageError } from '../storage/api'
import type { RequestSecret, SecretChange } from './native'
import { environmentNative, singleTemplate } from './native'
import { refreshRequestContext } from './store'

export type CredentialTarget = { workspaceId: string; requestId: string; slots: string[] }

export function CredentialControl({
  target,
  field,
  slot,
  value,
  label = '',
}: {
  target: CredentialTarget
  field: RequestSecret
  slot: string
  value: string
  label?: string
}) {
  const [dialog, setDialog] = useState(false)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const stored = target.slots.includes(slot)
  function apply(secret: SecretChange) {
    setBusy(true)
    setError('')
    void environmentNative
      .saveSecret(target.workspaceId, target.requestId, field, secret)
      .then(
        () => {
          setDialog(false)
          setDraft('')
          refreshRequestContext()
        },
        (error: unknown) => setError(storageError(error)),
      )
      .finally(() => setBusy(false))
  }
  return (
    <>
      <IconButton
        label={`${stored ? 'Manage stored credential' : 'Store credential'}${label ? ` for ${label}` : ''}`}
        onClick={() => {
          setDraft(singleTemplate.test(value) ? '' : value)
          setError('')
          setDialog(true)
        }}
      >
        <KeyRound aria-hidden="true" size={13} />
      </IconButton>
      {dialog && (
        <Modal
          title="Manage request credential"
          onClose={() => {
            if (!busy) {
              setDialog(false)
              setDraft('')
            }
          }}
        >
          <label className="storage-field">
            Credential value
            <input
              className="field"
              type="password"
              autoComplete="off"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
          </label>
          <p>
            Save the request settings first. Leave the editor value blank to use its stored
            credential on the next send.
          </p>
          {error && <p role="alert">{error}</p>}
          <div className="dialog-actions credential-actions">
            <Button
              onClick={() => {
                setDialog(false)
                setDraft('')
              }}
              disabled={busy}
            >
              Cancel
            </Button>
            {stored && (
              <Button onClick={() => apply({ kind: 'clear' })} disabled={busy}>
                Forget credential
              </Button>
            )}
            <Button
              onClick={() => apply({ kind: 'session', value: draft })}
              disabled={busy || !draft}
            >
              Keep for session
            </Button>
            <Button
              onClick={() => apply({ kind: 'persistent', value: draft })}
              disabled={busy || !draft}
              variant="primary"
            >
              Store in OS vault
            </Button>
          </div>
        </Modal>
      )}
    </>
  )
}
