import { CollectionsPanel } from '../../features/collections/CollectionsPanel'
import { EnvironmentsPanel } from '../../features/environments/EnvironmentsPanel'
import { HistoryPanel } from '../../features/history/HistoryPanel'
import { SettingsPanel } from '../../features/settings/SettingsPanel'
import { useWorkspace } from '../../stores/workspace'

const panels = {
  collections: CollectionsPanel,
  history: HistoryPanel,
  environments: EnvironmentsPanel,
  settings: SettingsPanel,
}

export function Sidebar() {
  const activity = useWorkspace((state) => state.activity)
  const Panel = panels[activity]

  return (
    <aside aria-labelledby="sidebar-heading" className="workspace-sidebar" id="workspace-sidebar">
      <Panel />
    </aside>
  )
}
