import { useEffect, useRef, useState } from 'react'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { Select } from '../../components/ui/Select'
import type { ExportFormat, ExportPreview } from './api'
import { exportLabels, transfer, transferError } from './api'
import { TransferWarnings } from './TransferWarnings'

export function ExportDialog({
  title,
  workspaceId,
  entity,
  formats,
  close,
}: {
  title: string
  workspaceId: string
  entity: string | null
  formats: ExportFormat[]
  close: () => void
}) {
  const [format, setFormat] = useState(formats[0] ?? 'req_collection')
  const [preview, setPreview] = useState<ExportPreview | null>(null)
  const [reviewed, setReviewed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef<string | null>(null)
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      if (pending.current) void transfer.discard(pending.current).catch(() => {})
    }
  }, [])

  function reset() {
    if (pending.current) void transfer.discard(pending.current).catch(() => {})
    pending.current = null
    setPreview(null)
    setReviewed(false)
    setError('')
  }

  async function prepare() {
    reset()
    setBusy(true)
    try {
      const next = await transfer.previewFile(workspaceId, format, entity)
      if (!mounted.current) {
        void transfer.discard(next.id).catch(() => {})
        return
      }
      pending.current = next.id
      setPreview(next)
    } catch (error) {
      setError(transferError(error))
    } finally {
      setBusy(false)
    }
  }

  async function save() {
    if (!preview || !reviewed) return
    setBusy(true)
    setError('')
    try {
      if (await transfer.saveFile(preview.id)) {
        pending.current = null
        setPreview(null)
        setSaved(true)
      }
    } catch (error) {
      setError(transferError(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title={title}
      onClose={() => {
        if (!busy) close()
      }}
    >
      <div className="transfer-dialog">
        {saved ? (
          <p role="status">Export saved.</p>
        ) : (
          <>
            <label className="storage-field">
              Format
              <Select
                value={format}
                disabled={busy}
                onChange={(event) => {
                  const selected = formats.find((option) => option === event.target.value)
                  if (selected) {
                    reset()
                    setFormat(selected)
                  }
                }}
              >
                {formats.map((item) => (
                  <option value={item} key={item}>
                    {exportLabels[item]}
                  </option>
                ))}
              </Select>
            </label>
            {format === 'req_workspace' ? (
              <p>
                Includes collections, environments, globals, and execution defaults. Excludes
                history, drafts, saved credentials, and responses.
              </p>
            ) : (
              <p>
                Includes the selected definitions. Literal credentials, private fields, and OS
                credential references are excluded.
              </p>
            )}
            <p>
              URLs, descriptions, variable values, and body text can contain secrets Req cannot
              identify. Review the file before sharing it.
            </p>
            {!preview && (
              <Button onClick={() => void prepare()} disabled={busy}>
                Preview export
              </Button>
            )}
            {preview && (
              <section className="transfer-review" aria-label="Export preview">
                <TransferWarnings codes={preview.warnings} />
                <label className="storage-field">
                  File preview
                  <textarea
                    className="field transfer-text"
                    rows={10}
                    value={preview.text}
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
                  I reviewed this file and want to export it.
                </label>
              </section>
            )}
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="dialog-actions">
          <Button onClick={close} disabled={busy}>
            {saved ? 'Done' : 'Cancel'}
          </Button>
          {!saved && (
            <Button
              onClick={() => void save()}
              variant="primary"
              disabled={!preview || !reviewed || busy}
            >
              Choose save location…
            </Button>
          )}
        </div>
      </div>
    </Modal>
  )
}
