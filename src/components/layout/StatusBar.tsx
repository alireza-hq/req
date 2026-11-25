import { Circle, Radio } from 'lucide-react'

export function StatusBar({ message }: { message: string }) {
  return (
    <footer className="status-bar">
      <span className="status-item">
        <Circle aria-hidden="true" className="status-dot" size={7} fill="currentColor" />
        Local workspace
      </span>
      <span aria-live="polite" className="status-message">
        {message}
      </span>
      <div className="status-right">
        <span className="status-item" id="execution-status">
          <Radio aria-hidden="true" size={12} /> Execution unavailable
        </span>
        <span className="status-version">v{__REQ_VERSION__}</span>
      </div>
    </footer>
  )
}
