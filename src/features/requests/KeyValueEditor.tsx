import { Eye, EyeOff, Plus, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { IconButton } from '../../components/ui/Button'
import { CredentialControl } from '../environments/CredentialControl'
import type { CredentialTarget } from '../environments/CredentialControl'
import type { VariableHint } from '../environments/template'
import { VariableInput } from '../environments/VariableInput'
import type { Header, Parameter } from './request'

type KeyValueEditorProps = {
  kind: 'param' | 'header'
  rows: Parameter[] | Header[]
  onChange: (rows: Parameter[]) => void
  durable?: boolean
  variables?: VariableHint[] | undefined
  credentials?: CredentialTarget | undefined
}

export function KeyValueEditor({
  kind,
  rows,
  onChange,
  durable,
  variables,
  credentials,
}: KeyValueEditorProps) {
  const newRow = useRef<string>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const [revealed, setRevealed] = useState<string | null>(null)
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
          {durable && <col className="row-privacy-column" />}
          <col className="row-remove-column" />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">
              <span className="sr-only">Enabled</span>
            </th>
            <th scope="col">{name}</th>
            <th scope="col">Value</th>
            {durable && <th scope="col">Private</th>}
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
                <VariableInput
                  aria-label={`${name} ${index + 1}`}
                  autoComplete="off"
                  onChange={(name) => change(row.id, { name })}
                  placeholder={name}
                  ref={(input) => {
                    if (input && newRow.current === row.id) {
                      newRow.current = null
                      input.focus()
                    }
                  }}
                  spellCheck={false}
                  value={row.name}
                  variables={variables}
                />
              </td>
              <td>
                <VariableInput
                  aria-label={`Value ${index + 1}`}
                  autoComplete="off"
                  onChange={(value) => change(row.id, { value, needsValue: false })}
                  placeholder={
                    credentials?.slots.includes(`${kind}:${row.id}`)
                      ? 'Stored credential available'
                      : row.needsValue
                        ? 'Re-enter session value'
                        : 'Value'
                  }
                  spellCheck={false}
                  type={row.sessionOnly && revealed !== row.id ? 'password' : 'text'}
                  value={row.value}
                  variables={variables}
                />
              </td>
              {durable && (
                <td className="storage-row-privacy">
                  <div className="private-row-actions">
                    <input
                      aria-label={`Keep ${item} ${index + 1} in session only`}
                      checked={row.sessionOnly ?? false}
                      className="row-checkbox"
                      onChange={(event) => change(row.id, { sessionOnly: event.target.checked })}
                      type="checkbox"
                    />
                    {row.sessionOnly && (
                      <IconButton
                        label={revealed === row.id ? 'Mask field value' : 'Reveal field value'}
                        onClick={() => setRevealed(revealed === row.id ? null : row.id)}
                      >
                        {revealed === row.id ? <EyeOff size={12} /> : <Eye size={12} />}
                      </IconButton>
                    )}
                    {row.sessionOnly && credentials && (
                      <CredentialControl
                        target={credentials}
                        field={{ kind: item, id: row.id }}
                        slot={`${kind}:${row.id}`}
                        value={row.value}
                      />
                    )}
                  </div>
                </td>
              )}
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
