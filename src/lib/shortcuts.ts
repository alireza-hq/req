import { isApplePlatform, modifierLabel } from './platform'

const shortcuts = {
  new: ['t', 'New request'],
  send: ['enter', 'Send request'],
  save: ['s', 'Save request'],
  close: ['w', 'Close active tab'],
  next: ['tab', 'Next request tab'],
  previous: ['tab', 'Previous request tab'],
  search: ['k', 'Search collections'],
  import: ['o', 'Open import'],
  sidebar: ['b', 'Toggle sidebar'],
  find: ['f', 'Find in response'],
  settings: [',', 'Open settings'],
} as const

type Shortcut = keyof typeof shortcuts

function usesShift(action: Shortcut) {
  return action === 'previous' || action === 'find' || (isApplePlatform && action === 'close')
}

function usesControl(action: Shortcut) {
  return action === 'next' || action === 'previous' || !isApplePlatform
}

export function shortcutFor(event: KeyboardEvent) {
  if (event.altKey || event.isComposing || event.defaultPrevented) return undefined
  const key = event.key.toLowerCase()
  return (Object.keys(shortcuts) as Shortcut[]).find(
    (action) =>
      shortcuts[action][0] === key &&
      event.ctrlKey === usesControl(action) &&
      event.metaKey !== usesControl(action) &&
      event.shiftKey === usesShift(action),
  )
}

export const shortcutReference = (Object.keys(shortcuts) as Shortcut[]).map((action) => {
  const [key, label] = shortcuts[action]
  const displayKey = key.charAt(0).toUpperCase() + key.slice(1)
  return {
    label,
    keys: [
      usesControl(action) ? 'Ctrl' : modifierLabel,
      usesShift(action) ? 'Shift' : '',
      displayKey,
    ]
      .filter(Boolean)
      .join(' + '),
  }
})
