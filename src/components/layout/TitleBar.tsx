import { ChevronRight, PanelLeft } from 'lucide-react'
import { EnvironmentSelector } from '../../features/environments/EnvironmentSelector'
import { WorkspacePicker } from '../../features/storage/WorkspacePicker'
import { IconButton } from '../ui/Button'

export function TitleBar({
  sidebarOpen,
  toggleSidebar,
}: {
  sidebarOpen?: boolean
  toggleSidebar?: () => void
}) {
  return (
    <header className="title-bar">
      <div className="title-context">
        <span className="wordmark">
          <img alt="" className="wordmark-icon" src="/brand/req-mark.svg" width={26} height={26} />
          Req
        </span>
        <ChevronRight aria-hidden="true" className="title-divider" size={13} />
        <WorkspacePicker />
        {toggleSidebar && (
          <IconButton
            aria-expanded={sidebarOpen}
            label={sidebarOpen ? 'Hide sidebar' : 'Show sidebar'}
            onClick={toggleSidebar}
          >
            <PanelLeft aria-hidden="true" size={15} />
          </IconButton>
        )}
      </div>
      <EnvironmentSelector />
    </header>
  )
}
