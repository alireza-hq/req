import { ChevronRight, Terminal } from 'lucide-react'
import { EnvironmentSelector } from '../../features/environments/EnvironmentSelector'
import { WorkspacePicker } from '../../features/storage/WorkspacePicker'

export function TitleBar() {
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
      <EnvironmentSelector />
    </header>
  )
}
