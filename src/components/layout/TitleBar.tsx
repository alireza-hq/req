import { ChevronRight } from 'lucide-react'
import { EnvironmentSelector } from '../../features/environments/EnvironmentSelector'
import { WorkspacePicker } from '../../features/storage/WorkspacePicker'

export function TitleBar() {
  return (
    <header className="title-bar">
      <div className="title-context">
        <span className="wordmark">
          <img alt="" className="wordmark-icon" src="/brand/req-mark.svg" width={26} height={26} />
          Req
        </span>
        <ChevronRight aria-hidden="true" className="title-divider" size={13} />
        <WorkspacePicker />
      </div>
      <EnvironmentSelector />
    </header>
  )
}
