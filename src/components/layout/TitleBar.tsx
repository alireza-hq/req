import { ChevronRight, Layers3, Terminal } from 'lucide-react'
import { environments } from '../../features/environments/environment'
import { useWorkspace } from '../../stores/workspace'
import { Select } from '../ui/Select'
import { WorkspacePicker } from '../../features/storage/WorkspacePicker'

export function TitleBar() {
  const environmentId = useWorkspace((state) => state.environmentId)
  const selectEnvironment = useWorkspace((state) => state.selectEnvironment)

  return (
    <header className="title-bar">
      <div className="title-context">
        <span className="wordmark">
          <span className="wordmark-icon">
            <Terminal aria-hidden="true" size={15} strokeWidth={2.2} />
          </span>
          Req
        </span>
        <ChevronRight aria-hidden="true" className="title-divider" size={13} />
        <WorkspacePicker />
      </div>
      <Select
        aria-label="Environment"
        className="environment-select"
        leading={<Layers3 aria-hidden="true" size={14} />}
        onChange={(event) => selectEnvironment(event.target.value)}
        value={environmentId}
      >
        <option value="">No environment</option>
        {environments.map(({ id, name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </Select>
    </header>
  )
}
