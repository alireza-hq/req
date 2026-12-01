import { Circle, Plus, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useStore } from 'zustand'
import { IconButton } from '../../components/ui/Button'
import { moveTabFocus } from '../../components/ui/Tabs'
import { hasUnsavedChanges } from './editor-store'
import { methodLabel } from './request'
import type { RequestTab } from './tabs-store'
import { useRequestTabs } from './tabs-store'

function Tab({
  tab,
  active,
  onSelect,
  onClose,
}: {
  tab: RequestTab
  active: boolean
  onSelect: () => void
  onClose: () => void
}) {
  const button = useRef<HTMLButtonElement>(null)
  const method = useStore(tab.editor, (state) => methodLabel(state.draft.method) || 'CUSTOM')
  const edited = useStore(tab.editor, hasUnsavedChanges)
  const dirty = edited || tab.detached

  useEffect(() => {
    if (active) button.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [active])

  return (
    <div className="request-tab" data-active={active} role="presentation">
      <button
        aria-controls="request-workspace"
        aria-label={`${method} ${tab.name}${dirty ? ', unsaved changes' : ''}`}
        aria-selected={active}
        className="request-tab-select"
        id={`request-tab-${tab.id}`}
        onClick={onSelect}
        onKeyDown={(event) => moveTabFocus(event, event.currentTarget)}
        ref={button}
        role="tab"
        tabIndex={active ? 0 : -1}
        title={tab.name}
        type="button"
      >
        <span aria-hidden="true" className="method request-tab-method" data-method={method}>
          {method}
        </span>
        <span className="truncate">{tab.name}</span>
      </button>
      <IconButton
        className="request-tab-close"
        label={`Close ${tab.name}`}
        onClick={onClose}
        tabIndex={active ? 0 : -1}
      >
        <X
          aria-hidden="true"
          className={dirty ? 'close-icon has-unsaved' : 'close-icon'}
          size={14}
        />
        {dirty && (
          <Circle aria-hidden="true" className="unsaved-dot" fill="currentColor" size={7} />
        )}
      </IconButton>
    </div>
  )
}

export function RequestTabs({
  onClose,
  onNew,
}: {
  onClose: (id: string) => void
  onNew: () => void
}) {
  const tabs = useRequestTabs((state) => state.tabs)
  const activeId = useRequestTabs((state) => state.activeId)
  const select = useRequestTabs((state) => state.select)

  return (
    <div className="request-tabbar">
      <div aria-label="Open requests" className="request-tab-scroll" role="tablist">
        {tabs.map((tab) => (
          <Tab
            active={tab.id === activeId}
            key={tab.id}
            onClose={() => onClose(tab.id)}
            onSelect={() => select(tab.id)}
            tab={tab}
          />
        ))}
      </div>
      <IconButton
        className="new-request-button"
        id="new-request-tab"
        label="New request"
        onClick={onNew}
      >
        <Plus aria-hidden="true" size={17} />
      </IconButton>
    </div>
  )
}
