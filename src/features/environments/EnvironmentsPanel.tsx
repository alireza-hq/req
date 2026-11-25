import { Check, Layers3 } from 'lucide-react'
import { useWorkspace } from '../../stores/workspace'
import { environments } from './environment'

export function EnvironmentsPanel() {
  const selected = useWorkspace((state) => state.environmentId)
  const select = useWorkspace((state) => state.selectEnvironment)
  const environment = environments.find(({ id }) => id === selected)

  return (
    <>
      <div className="sidebar-heading">
        <h2 id="sidebar-heading">Environments</h2>
      </div>
      <ul aria-label="Environments" className="environment-list">
        {environments.map(({ id, name }) => (
          <li key={id}>
            <button
              aria-pressed={selected === id}
              className="tree-row environment-row"
              onClick={() => select(selected === id ? '' : id)}
              type="button"
            >
              <Layers3 aria-hidden="true" size={15} />
              <span className="truncate">{name}</span>
              {selected === id && (
                <Check aria-hidden="true" className="environment-check" size={14} />
              )}
            </button>
          </li>
        ))}
      </ul>
      {environment && (
        <dl className="environment-variables">
          {environment.variables.map(({ name, value }) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </>
  )
}
