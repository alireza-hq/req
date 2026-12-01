import { isTauri } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { useEffect, useState } from 'react'
import { ConfirmDialog } from '../components/ui/Modal'
import { hasActiveWorkspaceWork, useLocalWorkspace } from '../features/storage/store'

export function ExitGuard() {
  const [confirming, setConfirming] = useState(false)
  const [closing, setClosing] = useState(false)
  const [error, setError] = useState('')
  const busy = useLocalWorkspace((state) => state.busy || state.switching)

  useEffect(() => {
    if (!isTauri()) return
    let active = true
    let unlisten: (() => void) | undefined
    void getCurrentWindow()
      .onCloseRequested((event) => {
        if (!active) return
        const { busy, switching } = useLocalWorkspace.getState()
        if (!busy && !switching && !hasActiveWorkspaceWork()) return
        event.preventDefault()
        setConfirming(true)
      })
      .then((stop) => {
        if (active) unlisten = stop
        else stop()
      })
      .catch(() => {
        if (active)
          useLocalWorkspace.setState({ error: 'Could not enable window close protection.' })
      })
    return () => {
      active = false
      unlisten?.()
    }
  }, [])

  if (!confirming) return null
  return (
    <ConfirmDialog
      title="Close Req?"
      message={
        busy
          ? 'An operation is still saving to local storage. Wait for it to finish before closing Req.'
          : 'Closing Req discards unsaved drafts and stops running requests.'
      }
      label="Close Req"
      busy={closing}
      error={error}
      onClose={() => {
        setConfirming(false)
        setError('')
      }}
      onConfirm={() => {
        if (busy) return
        setClosing(true)
        void getCurrentWindow()
          .destroy()
          .catch(() => {
            setClosing(false)
            setError('Could not close Req. Try again.')
          })
      }}
      confirmDisabled={busy}
    />
  )
}
