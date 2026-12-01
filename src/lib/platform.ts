export const isApplePlatform = /Mac|iPhone|iPad/i.test(navigator.platform)
export const modifierLabel = isApplePlatform ? '⌘' : 'Ctrl'
