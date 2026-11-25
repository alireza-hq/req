import { Plus, Trash2 } from 'lucide-react'
import { useRef } from 'react'
import { IconButton } from '../../components/ui/Button'
import type { Header, Parameter } from './request'

type KeyValueEditorProps = {
  kind: 'param' | 'header'
  rows: Parameter[] | Header[]
  onChange: (rows: Parameter[]) => void
}

export function KeyValueEditor({ kind, rows, onChange }: KeyValueEditorProps) {
  const newRow = useRef<string>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const item = kind === 'param' ? 'parameter' : 'header'
  const name = kind === 'param' ? 'Key' : 'Header'

  function add() {
    const id = crypto.randomUUID()
    newRow.current = id
    onChange([...rows, { id, name: '', value: '', enabled: true }])
  }

  function change(id: string, patch: Partial<Omit<Parameter, 'id'>>) {
    onChange(rows.map((row) => (row.id === id ? { ...row, ...patch } : row)))
  }

  function remove(id: string) {
    onChange(rows.filter((row) => row.id !== id))
    addButton.current?.focus()
  }

  return (
    <div className="key-value-editor">
      <table
        aria-label={kind === 'param' ? 'Query parameters' : 'Request headers'}
        className="key-value-table"
      >
        <colgroup>
          <col className="row-check-column" />
          <col />
          <col />
          <col className="row-remove-column" />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">
              <span className="sr-only">Enabled</span>
            </th>
            <th scope="col">{name}</th>
            <th scope="col">Value</th>
            <th scope="col">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr data-enabled={row.enabled} key={row.id}>
              <td>
                <input
                  aria-label={`Enable ${item} ${index + 1}`}
                  checked={row.enabled}
                  className="row-checkbox"
                  onChange={(event) => change(row.id, { enabled: event.target.checked })}
                  type="checkbox"
                />
              </td>
              <td>
                <input
                  aria-label={`${name} ${index + 1}`}
                  autoComplete="off"
                  onChange={(event) => change(row.id, { name: event.target.value })}
                  placeholder={name}
                  ref={(input) => {
                    if (input && newRow.current === row.id) {
                      newRow.current = null
                      input.focus()
                    }
                  }}
                  spellCheck={false}
                  value={row.name}
                />
              </td>
              <td>
                <input
                  aria-label={`Value ${index + 1}`}
                  autoComplete="off"
                  onChange={(event) => change(row.id, { value: event.target.value })}
                  placeholder="Value"
                  spellCheck={false}
                  value={row.value}
                />
              </td>
              <td>
                <IconButton label={`Remove ${item} ${index + 1}`} onClick={() => remove(row.id)}>
                  <Trash2 aria-hidden="true" size={13} />
                </IconButton>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className="add-row" onClick={add} ref={addButton} type="button">
        <Plus aria-hidden="true" size={14} />
        Add {item}
      </button>
    </div>
  )
}
