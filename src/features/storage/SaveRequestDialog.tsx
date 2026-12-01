import { useState } from 'react'
import { useStore } from 'zustand'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import type { RequestTab } from '../requests/tabs-store'
import { destinations, DestinationSelect } from './DestinationFields'
import { useLocalWorkspace } from './store'

export function StorageControls({
  keepBody,
  urlSessionOnly,
  onChange,
}: {
  keepBody: boolean
  urlSessionOnly: boolean
  onChange: (patch: { keepBody?: boolean; urlSessionOnly?: boolean }) => void
}) {
  return (
    <div className="storage-controls">
      <label>
        <input
          checked={urlSessionOnly}
          type="checkbox"
          className="row-checkbox"
          onChange={(event) => onChange({ urlSessionOnly: event.target.checked })}
        />{' '}
        Keep URL in session only
      </label>
      <label>
        <input
          checked={keepBody}
          type="checkbox"
          className="row-checkbox"
          onChange={(event) => onChange({ keepBody: event.target.checked })}
        />{' '}
        Save body content to disk
      </label>
      <p>
        Local storage is unencrypted. URLs and bodies can contain secrets. Use Session only for
        sensitive header and parameter values. Auth credentials and recognized credential fields
        stay in memory.
      </p>
    </div>
  )
}

export function SaveRequestDialog({
  tab,
  onClose,
  onSaved,
}: {
  tab: RequestTab
  onClose: () => void
  onSaved: () => void
}) {
  const { data, busy, error, save } = useLocalWorkspace()
  const draft = useStore(tab.editor, (state) => state.draft)
  const options = data ? destinations(data.tree) : []
  const [selected, setSelected] = useState(options[0]?.id ?? '')
  const [name, setName] = useState(draft.name)
  const [keepBody, setKeepBody] = useState(draft.keepBody ?? false)
  const [urlSessionOnly, setUrlSessionOnly] = useState(draft.urlSessionOnly ?? false)
  const destination = options.find(({ id }) => id === selected)?.destination
  return (
    <Modal
      title="Save request"
      onClose={() => {
        if (!busy) onClose()
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (!destination || !name.trim()) return
          const { update } = tab.editor.getState()
          update({ name, keepBody, urlSessionOnly })
          void save(tab.editor.getState().draft, destination).then((ok) => {
            if (ok) onSaved()
          })
        }}
      >
        <label className="storage-field">
          Name
          <input
            className="field"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={80}
            required
          />
        </label>
        {options.length ? (
          <DestinationSelect id={selected} onChange={setSelected} options={options} />
        ) : (
          <p>Create a collection in this workspace before saving a request.</p>
        )}
        <StorageControls
          keepBody={keepBody}
          urlSessionOnly={urlSessionOnly}
          onChange={(patch) => {
            if (patch.keepBody !== undefined) setKeepBody(patch.keepBody)
            if (patch.urlSessionOnly !== undefined) setUrlSessionOnly(patch.urlSessionOnly)
          }}
        />
        {error && <p role="alert">{error}</p>}
        <div className="dialog-actions">
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={busy || !destination}>
            Save
          </Button>
        </div>
      </form>
    </Modal>
  )
}
