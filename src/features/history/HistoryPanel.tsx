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
        description="Sent requests will appear here once request execution is available."
        icon={Clock3}
        title="No request history"
      />
    </>
  )
}
