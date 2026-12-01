import { useEffect, useId, useRef } from 'react'
import type { ReactNode } from 'react'
import { Button } from './Button'

export function Modal({
  title,
  children,
  onClose,
}: {
  title: string
  children: ReactNode
  onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  return (
    <dialog
      ref={ref}
      className="discard-dialog storage-dialog"
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
    >
      <h2 id={id}>{title}</h2>
      {children}
    </dialog>
  )
}

export function ConfirmDialog({
  title,
  message,
  label,
  busy,
  confirmDisabled = false,
  error,
  onClose,
  onConfirm,
}: {
  title: string
  message: string
  label: string
  busy: boolean
  confirmDisabled?: boolean
  error?: string | undefined
  onClose: () => void
  onConfirm: () => void
}) {
  return (
    <Modal
      title={title}
      onClose={() => {
        if (!busy) onClose()
      }}
    >
      <p>{message}</p>
      {error && <p role="alert">{error}</p>}
      <div className="dialog-actions">
        <Button onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button onClick={onConfirm} variant="danger" disabled={busy || confirmDisabled}>
          {label}
        </Button>
      </div>
    </Modal>
  )
}

export function NameDialog({
  title,
  name = '',
  busy,
  error,
  onClose,
  onSubmit,
}: {
  title: string
  name?: string | undefined
  busy: boolean
  error: string
  onClose: () => void
  onSubmit: (name: string) => void
}) {
  return (
    <Modal
      title={title}
      onClose={() => {
        if (!busy) onClose()
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          const value = new FormData(event.currentTarget).get('name')
          if (typeof value === 'string' && value.trim()) onSubmit(value.trim())
        }}
      >
        <label className="storage-field">
          Name
          <input
            className="field"
            name="name"
            defaultValue={name}
            required
            maxLength={80}
            autoComplete="off"
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <div className="dialog-actions">
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={busy}>
            Save
          </Button>
        </div>
      </form>
    </Modal>
  )
}
