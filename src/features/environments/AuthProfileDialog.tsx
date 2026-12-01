import { useEffect, useState } from 'react'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { AuthEditor, authSecret } from '../requests/AuthEditor'
import type { Authentication } from '../requests/request'
import type { NodeRef } from '../storage/api'
import { storageError } from '../storage/api'
import { environmentNative, loadAuth, singleTemplate, storeAuth } from './native'
import type { AuthProfile, SecretChange } from './native'
import { refreshRequestContext, useEnvironmentCatalog } from './store'
import { effectiveVariables } from './template'

export function AuthProfileDialog({
  workspaceId,
  node,
  name,
  collectionId,
  onClose,
}: {
  workspaceId: string
  node: NodeRef
  name: string
  collectionId: string
  onClose: () => void
}) {
  const catalog = useEnvironmentCatalog((state) =>
    state.workspaceId === workspaceId ? state.data : null,
  )
  const [profile, setProfile] = useState<AuthProfile | null>(null)
  const [auth, setAuth] = useState<Authentication>({ kind: 'inherit' })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [persistent, setPersistent] = useState(false)
  const secret = authSecret(auth)?.value ?? ''
  const usesTemplate = singleTemplate.test(secret)
  const { id, kind } = node
  useEffect(() => {
    let active = true
    void environmentNative.auth(workspaceId, { id, kind }).then(
      (value) => {
        if (!active) return
        setProfile(value)
        setAuth(loadAuth(value.auth))
        setPersistent(value.persistent)
      },
      (error: unknown) => {
        if (active) setError(storageError(error))
      },
    )
    return () => {
      active = false
    }
  }, [workspaceId, id, kind])

  function save(remove: boolean) {
    let change: SecretChange = { kind: 'keep' }
    if (remove) change = { kind: 'clear' }
    else if (secret && !usesTemplate)
      change = { kind: persistent ? 'persistent' : 'session', value: secret }
    setBusy(true)
    setError('')
    void environmentNative
      .saveAuth(workspaceId, node, storeAuth(auth), change)
      .then(
        () => {
          refreshRequestContext()
          onClose()
        },
        (error: unknown) => setError(storageError(error)),
      )
      .finally(() => setBusy(false))
  }

  return (
    <Modal
      title={`Authentication for ${name}`}
      onClose={() => {
        if (!busy) onClose()
      }}
    >
      {profile && (
        <>
          <AuthEditor
            value={auth}
            onChange={(value) => {
              if (value.kind !== auth.kind) setPersistent(false)
              setAuth(value)
            }}
            variables={effectiveVariables(catalog, collectionId)}
            durable={false}
          />
          {authSecret(auth) && !usesTemplate && (
            <label className="secret-opt-in">
              <input
                type="checkbox"
                className="row-checkbox"
                checked={persistent}
                disabled={!secret}
                onChange={(event) => setPersistent(event.target.checked)}
              />{' '}
              Store in OS credential manager
            </label>
          )}
          {auth.kind === profile.auth.kind && profile.hasValue && (
            <p className="storage-hint">
              A {profile.persistent ? 'stored' : 'session'} credential is configured. Leave the
              field blank to keep it.
            </p>
          )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {!profile && !error && <p role="status">Loading authentication…</p>}
      <div className="dialog-actions credential-actions">
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        {profile?.hasValue && auth.kind === profile.auth.kind && (
          <Button onClick={() => save(true)} disabled={busy}>
            Forget credential
          </Button>
        )}
        <Button onClick={() => save(false)} variant="primary" disabled={!profile || busy}>
          Save authentication
        </Button>
      </div>
    </Modal>
  )
}
