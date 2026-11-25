import { useEffect, useRef } from 'react'
import { Button } from '../../components/ui/Button'

export function DiscardDialog({
  name,
  onCancel,
  onDiscard,
}: {
  name: string
  onCancel: () => void
  onDiscard: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const keep = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    element.showModal()
    keep.current?.focus()
    return () => element.close()
  }, [])

  return (
    <dialog
      aria-describedby="discard-description"
      aria-labelledby="discard-title"
      className="discard-dialog"
      onCancel={(event) => {
        event.preventDefault()
        onCancel()
      }}
      ref={dialog}
    >
      <h2 id="discard-title">Discard unsaved changes?</h2>
      <p id="discard-description">Changes to {name} will be lost when you close the tab.</p>
      <div className="dialog-actions">
        <Button onClick={onCancel} ref={keep}>
          Keep editing
        </Button>
        <Button onClick={onDiscard} variant="danger">
          Discard and close
        </Button>
      </div>
    </dialog>
  )
}
