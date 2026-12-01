import { useState } from 'react'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { Select } from '../../components/ui/Select'
import type { CurlTarget, Shell } from './api'
import { transfer, transferError } from './api'

export function CurlDialog({ target, close }: { target: CurlTarget; close: () => void }) {
  const [shell, setShell] = useState<Shell>('bash')
  const [resolved, setResolved] = useState(false)
  const [preview, setPreview] = useState<{ command: string; redacted: boolean } | null>(null)
  const [reviewed, setReviewed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')

  function reset() {
    setPreview(null)
    setReviewed(false)
    setError('')
    setStatus('')
  }

  async function prepare() {
    reset()
    setBusy(true)
    try {
      setPreview(await transfer.previewCommand({ ...target, shell, resolved }))
    } catch (error) {
      setError(transferError(error))
    } finally {
      setBusy(false)
    }
  }

  async function copy(sensitive: boolean) {
    if (!preview || !reviewed) return
    setBusy(true)
    setError('')
    setStatus('')
    try {
      const command = sensitive
        ? await transfer.sensitiveCommand({ ...target, shell, resolved })
        : preview.command
      if (command === null) return
      try {
        await navigator.clipboard.writeText(command)
        setStatus(sensitive ? 'Command with credentials copied.' : 'cURL command copied.')
      } catch {
        setError('Req could not write to the clipboard.')
      }
    } catch (error) {
      setError(transferError(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title="Copy as cURL"
      onClose={() => {
        if (!busy) close()
      }}
    >
      <div className="transfer-dialog">
        <label className="storage-field">
          Shell
          <Select
            value={shell}
            disabled={busy}
            onChange={(event) => {
              if (event.target.value === 'bash' || event.target.value === 'powershell') {
                reset()
                setShell(event.target.value)
              }
            }}
          >
            <option value="bash">Bash</option>
            <option value="powershell">PowerShell (curl.exe)</option>
          </Select>
        </label>
        <label className="storage-field">
          Values
          <Select
            value={resolved ? 'resolved' : 'templates'}
            disabled={busy}
            onChange={(event) => {
              reset()
              setResolved(event.target.value === 'resolved')
            }}
          >
            <option value="templates">Keep templates</option>
            <option value="resolved">Resolve using the active environment</option>
          </Select>
        </label>
        <p>
          Req masks recognized credentials and session-only request bodies. Review URLs, header
          values, and bodies for other sensitive content. Replace unresolved templates and REDACTED
          placeholders before running the command.
        </p>
        {!preview && (
          <Button onClick={() => void prepare()} disabled={busy}>
            Preview command
          </Button>
        )}
        {preview && (
          <section className="transfer-review" aria-label="cURL preview">
            {preview.redacted && <p>Recognized secrets are shown as REDACTED.</p>}
            <label className="storage-field">
              Command preview
              <textarea
                className="field transfer-text"
                rows={8}
                value={preview.command}
                readOnly
                spellCheck={false}
              />
            </label>
            <label className="transfer-check">
              <input
                type="checkbox"
                className="row-checkbox"
                checked={reviewed}
                onChange={(event) => setReviewed(event.target.checked)}
              />
              I reviewed the preview.
            </label>
            {resolved && (
              <p>
                Copying real credentials requires a separate confirmation. The clipboard may retain
                sensitive values.
              </p>
            )}
          </section>
        )}
        {error && <p role="alert">{error}</p>}
        {status && <p role="status">{status}</p>}
        <div className="dialog-actions">
          <Button onClick={close} disabled={busy}>
            Done
          </Button>
          {preview && resolved && (
            <Button variant="danger" onClick={() => void copy(true)} disabled={!reviewed || busy}>
              Copy with credentials…
            </Button>
          )}
          <Button
            variant="primary"
            onClick={() => void copy(false)}
            disabled={!preview || !reviewed || busy}
          >
            Copy cURL
          </Button>
        </div>
      </div>
    </Modal>
  )
}
