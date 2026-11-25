import type { KeyboardEvent, ReactNode } from 'react'

export function moveTabFocus(event: KeyboardEvent, current: HTMLButtonElement) {
  const tabList = current.closest('[role="tablist"]')
  const buttons = Array.from(tabList?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? [])
  const index = buttons.indexOf(current)
  if (index < 0) return

  let next: number
  switch (event.key) {
    case 'ArrowLeft':
      next = (index - 1 + buttons.length) % buttons.length
      break
    case 'ArrowRight':
      next = (index + 1) % buttons.length
      break
    case 'Home':
      next = 0
      break
    case 'End':
      next = buttons.length - 1
      break
    default:
      return
  }

  event.preventDefault()
  const button = buttons[next]
  button?.focus()
  button?.click()
}

type TabsProps<Id extends string> = {
  label: string
  id: string
  options: readonly { id: Id; label: string; suffix?: ReactNode }[]
  value: Id
  onChange: (value: Id) => void
}

export function Tabs<Id extends string>({ label, id, options, value, onChange }: TabsProps<Id>) {
  return (
    <div aria-label={label} className="section-tabs" role="tablist">
      {options.map((option) => (
        <button
          aria-controls={`${id}-panel`}
          aria-selected={value === option.id}
          className="section-tab"
          id={`${id}-tab-${option.id}`}
          key={option.id}
          onClick={() => onChange(option.id)}
          onKeyDown={(event) => moveTabFocus(event, event.currentTarget)}
          role="tab"
          tabIndex={value === option.id ? 0 : -1}
          type="button"
        >
          {option.label}
          {option.suffix}
        </button>
      ))}
    </div>
  )
}
