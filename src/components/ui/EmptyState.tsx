import type { LucideIcon } from 'lucide-react'

type EmptyStateProps = {
  icon: LucideIcon
  title: string
  description: string
  compact?: boolean
}

export function EmptyState({ icon: Icon, title, description, compact }: EmptyStateProps) {
  return (
    <div className="empty-state" data-compact={compact}>
      <span className="empty-state-icon">
        <Icon aria-hidden="true" size={compact ? 16 : 22} strokeWidth={1.6} />
      </span>
      <p>{title}</p>
      <span className="empty-state-copy">{description}</span>
    </div>
  )
}
