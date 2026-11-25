import { Clock3 } from 'lucide-react'
import { EmptyState } from '../../components/ui/EmptyState'

export function HistoryPanel() {
  return (
    <>
      <div className="sidebar-heading">
        <h2 id="sidebar-heading">History</h2>
      </div>
      <EmptyState
        compact
        description="Responses stay in their request tabs for this session."
        icon={Clock3}
        title="No request history"
      />
    </>
  )
}
