import { Layers3 } from 'lucide-react'
import { Select } from '../../components/ui/Select'
import { useWorkspace } from '../../stores/workspace'
import { useLocalWorkspace } from '../storage/store'
import { environments } from './environment'
import { useEnvironmentCatalog } from './store'

export function EnvironmentSelector() {
  const workspaceId = useLocalWorkspace((state) => state.data?.activeId)
  const environmentId = useWorkspace((state) => state.environmentId)
  const selectEnvironment = useWorkspace((state) => state.selectEnvironment)
  const catalog = useEnvironmentCatalog()
  const data = catalog.workspaceId === workspaceId ? catalog.data : null
  const options = workspaceId ? (data?.environments ?? []) : environments
  return (
    <Select
      aria-label="Environment"
      className="environment-select"
      leading={<Layers3 aria-hidden="true" size={14} />}
      disabled={Boolean(workspaceId && (!data || catalog.busy))}
      title={workspaceId && catalog.error ? catalog.error : undefined}
      onChange={(event) => {
        const id = event.target.value
        if (workspaceId) void catalog.environment(workspaceId, { kind: 'select', id: id || null })
        else selectEnvironment(id)
      }}
      value={workspaceId ? (data?.activeId ?? '') : environmentId}
    >
      <option value="">No environment</option>
      {options.map(({ id, name }) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </Select>
  )
}
