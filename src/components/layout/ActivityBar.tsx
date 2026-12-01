import { Clock3, FolderTree, Layers3, Settings2 } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { activities, useWorkspace } from '../../stores/workspace'
import type { Activity } from '../../stores/workspace'

export const activityDetails = {
  collections: { label: 'Collections', icon: FolderTree },
  history: { label: 'History', icon: Clock3 },
  environments: { label: 'Environments', icon: Layers3 },
  settings: { label: 'Settings', icon: Settings2 },
} satisfies Record<Activity, { label: string; icon: LucideIcon }>

export function ActivityBar({ openSidebar }: { openSidebar: () => void }) {
  const activity = useWorkspace((state) => state.activity)
  const selectActivity = useWorkspace((state) => state.selectActivity)

  return (
    <nav aria-label="Workspace views" className="activity-bar">
      {activities.map((id) => {
        const { label, icon: Icon } = activityDetails[id]
        return (
          <button
            aria-controls="workspace-sidebar"
            aria-current={activity === id ? 'page' : undefined}
            aria-label={label}
            className="activity-button"
            data-activity={id}
            key={id}
            onClick={() => {
              selectActivity(id)
              openSidebar()
            }}
            title={label}
            type="button"
          >
            <Icon aria-hidden="true" size={19} strokeWidth={1.7} />
            <span aria-hidden="true" className="activity-tooltip">
              {label}
            </span>
          </button>
        )
      })}
    </nav>
  )
}
