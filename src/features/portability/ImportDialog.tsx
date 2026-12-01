import { useEffect, useRef, useState } from 'react'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { Select } from '../../components/ui/Select'
import type { Entry } from '../storage/api'
import type { ImportOutcome, ImportPreview } from './api'
import { importLabels, transfer, transferError } from './api'
import { TransferWarnings } from './TransferWarnings'

export function ImportDialog({
  workspaces,
  activeId,
  close,
  onImport,
}: {
  workspaces: Entry[]
  activeId: string
  close: () => void
  onImport: (result: ImportOutcome) => Promise<void>
}) {
  const [mode, setMode] = useState<'file' | 'curl'>('file')
  const [destination, setDestination] = useState(activeId)
  const [input, setInput] = useState('')
  const [preview, setPreview] = useState<ImportPreview | null>(null)
  const [name, setName] = useState('')
  const [conflict, setConflict] = useState<'rename' | 'skip'>('rename')
  const [accepted, setAccepted] = useState(false)
  const [vault, setVault] = useState(false)
  const [busy, setBusy] = useState(false)
  const [success, setSuccess] = useState('')
  const [error, setError] = useState('')
  const activeTicket = useRef<string | null>(null)
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      if (activeTicket.current) void transfer.discard(activeTicket.current).catch(() => {})
    }
  }, [])

  function reset() {
    if (activeTicket.current) void transfer.discard(activeTicket.current).catch(() => {})
    activeTicket.current = null
    setPreview(null)
    setAccepted(false)
    setVault(false)
    setError('')
  }

  async function review() {
    reset()
    setBusy(true)
    try {
      const next =
        mode === 'file'
          ? await transfer.pickFile(destination)
          : await transfer.previewCurl(activeId, input)
      if (!next) return
      if (!mounted.current) {
        void transfer.discard(next.id).catch(() => {})
        return
      }
      activeTicket.current = next.id
      setName(next.summary.name)
      setConflict('rename')
      setPreview(next)
    } catch (error) {
      setError(transferError(error))
    } finally {
      setBusy(false)
    }
  }

  async function commit() {
    if (!preview) return
    setBusy(true)
    setError('')
    try {
      const result = await transfer.import({
        id: preview.id,
        rename: conflict === 'skip' || name.trim() === preview.summary.name ? null : name.trim(),
        conflict,
        acknowledgeWarnings: accepted,
        storeEnvironmentSecrets: vault,
      })
      activeTicket.current = null
      setPreview(null)
      if (result.kind === 'draft') {
        setInput('')
        await onImport(result)
        close()
      } else {
        setSuccess(
          result.kind === 'skipped'
            ? 'The conflicting import was skipped.'
            : preview.summary.format === 'req_workspace'
              ? `Restored ${result.name} as a new workspace.`
              : `Imported ${result.name}.`,
        )
        await onImport(result)
      }
    } catch (error) {
      setError(transferError(error))
    } finally {
      setBusy(false)
    }
  }

  const summary = preview?.summary
  const workspaceName =
    workspaces.find(({ id }) => id === (mode === 'curl' ? activeId : destination))?.name ??
    'Current workspace'
  const unchangedName = name.trim().toLowerCase() === summary?.name.trim().toLowerCase()
  const confirmed = Boolean(
    preview &&
    (accepted || !summary?.warnings.length) &&
    (conflict === 'skip' || (name.trim() && (!preview.conflict || !unchangedName))),
  )
  return (
    <Modal
      title="Import into Req"
      onClose={() => {
        if (!busy) close()
      }}
    >
      <div className="transfer-dialog">
        {!success && (
          <>
            <label className="storage-field">
              Source
              <Select
                value={mode}
                disabled={busy}
                onChange={(event) => {
                  const value = event.target.value
                  if (value === 'file' || value === 'curl') {
                    reset()
                    setMode(value)
                  }
                }}
              >
                <option value="file">File</option>
                <option value="curl">cURL command</option>
              </Select>
            </label>
            {mode === 'file' && summary?.format !== 'req_workspace' && (
              <label className="storage-field">
                Destination
                <Select
                  value={destination}
                  disabled={busy}
                  onChange={(event) => {
                    reset()
                    setDestination(event.target.value)
                  }}
                >
                  {workspaces.map(({ id, name }) => (
                    <option value={id} key={id}>
                      {name}
                    </option>
                  ))}
                </Select>
              </label>
            )}
            {mode === 'curl' && (
              <label className="storage-field">
                cURL command
                <textarea
                  className="field transfer-text"
                  rows={5}
                  value={input}
                  disabled={busy}
                  spellCheck={false}
                  autoComplete="off"
                  maxLength={256 * 1024}
                  onChange={(event) => {
                    reset()
                    setInput(event.target.value)
                  }}
                />
              </label>
            )}
            <div className="transfer-actions">
              <Button
                disabled={busy || (mode === 'curl' && !input.trim())}
                onClick={() => void review()}
              >
                {mode === 'file' ? 'Choose JSON file…' : 'Preview cURL'}
              </Button>
            </div>
            {summary && (
              <section className="transfer-review" aria-label="Import preview">
                <h3>{importLabels[summary.format]}</h3>
                <p>
                  {summary.format === 'req_workspace'
                    ? 'Destination is a new workspace.'
                    : summary.format === 'curl'
                      ? `Destination is an unsaved draft in ${workspaceName}.`
                      : `Destination is ${workspaceName}.`}
                </p>
                <ul aria-label="Import counts">
                  {Object.entries(summary.counts)
                    .filter(([, count]) => count)
                    .map(([label, count]) => (
                      <li key={label}>
                        {count} {label}
                      </li>
                    ))}
                </ul>
                {!!summary.collectionNames.length && (
                  <p>Collections · {summary.collectionNames.join(', ')}</p>
                )}
                {!!summary.environmentNames.length && (
                  <p>Environments · {summary.environmentNames.join(', ')}</p>
                )}
                {preview?.conflict && (
                  <label className="storage-field">
                    Name conflict
                    <Select
                      value={conflict}
                      onChange={(event) => {
                        if (event.target.value === 'rename' || event.target.value === 'skip')
                          setConflict(event.target.value)
                      }}
                      disabled={busy}
                    >
                      <option value="rename">Import under a different name</option>
                      <option value="skip">Skip this import</option>
                    </Select>
                  </label>
                )}
                {summary.format !== 'curl' && conflict === 'rename' && (
                  <label className="storage-field">
                    Import name
                    <input
                      className="field"
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      maxLength={80}
                      disabled={busy}
                    />
                  </label>
                )}
                <TransferWarnings codes={summary.warnings} />
                {!!summary.warnings.length && (
                  <label className="transfer-check">
                    <input
                      type="checkbox"
                      className="row-checkbox"
                      checked={accepted}
                      onChange={(event) => setAccepted(event.target.checked)}
                    />
                    I understand the compatibility and privacy warnings.
                  </label>
                )}
                {summary.canStoreEnvironmentSecrets && (
                  <label className="transfer-check">
                    <input
                      type="checkbox"
                      className="row-checkbox"
                      checked={vault}
                      onChange={(event) => setVault(event.target.checked)}
                    />
                    Store imported environment secrets in the OS credential manager.
                  </label>
                )}
                <p className="storage-hint">
                  Review the source for secrets in arbitrary URLs, descriptions, variables, and
                  bodies before importing.
                </p>
              </section>
            )}
          </>
        )}
        {error && <p role="alert">{error}</p>}
        {success && <p role="status">{success}</p>}
        <div className="dialog-actions">
          <Button onClick={close} disabled={busy}>
            {success ? 'Done' : 'Cancel'}
          </Button>
          {!success && (
            <Button variant="primary" disabled={!confirmed || busy} onClick={() => void commit()}>
              {conflict === 'skip' ? 'Skip import' : 'Import'}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  )
}
