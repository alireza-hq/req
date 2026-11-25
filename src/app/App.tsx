import { SquarePen } from 'lucide-react'
import { useEffect, useEffectEvent, useLayoutEffect, useState } from 'react'
import { ActivityBar } from '../components/layout/ActivityBar'
import { ResizeHandle } from '../components/layout/ResizeHandle'
import { Sidebar } from '../components/layout/Sidebar'
import { StatusBar } from '../components/layout/StatusBar'
import { TitleBar } from '../components/layout/TitleBar'
import { Button } from '../components/ui/Button'
import { EmptyState } from '../components/ui/EmptyState'
import { DiscardDialog } from '../features/requests/DiscardDialog'
import { hasUnsavedChanges } from '../features/requests/editor-store'
import { snapshotRequest } from '../features/requests/execution'
import { nativeHttpAvailable } from '../features/requests/native-execution'
import { RequestEditor } from '../features/requests/RequestEditor'
import { RequestTabs } from '../features/requests/RequestTabs'
import { requestTabs, useRequestTabs } from '../features/requests/tabs-store'
import { ResponsePanel } from '../features/responses/ResponsePanel'
import { isApplePlatform, shortcutUsesShift } from '../lib/platform'
import { REQUEST_PERCENT, SIDEBAR_WIDTH, useLayout } from '../stores/layout'
import { usePreferences } from '../stores/preferences'
import { useWorkspace } from '../stores/workspace'

function focusNextFrame(id: string) {
  requestAnimationFrame(() => document.getElementById(id)?.focus())
}

export function App() {
  const theme = usePreferences((state) => state.theme)
  const { sidebarWidth, requestPercent, setSidebarWidth, setRequestPercent } = useLayout()
  const active = useRequestTabs((state) => state.tabs.find(({ id }) => id === state.activeId))
  const [pending, setPending] = useState<{ id: string; name: string } | null>(null)
  const [message, setMessage] = useState('')
  const httpAvailable = nativeHttpAvailable()

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  function openNew() {
    requestTabs.getState().newTab()
    focusNextFrame('request-url')
  }

  function close(id: string) {
    requestTabs.getState().close(id)
    const next = requestTabs.getState().activeId
    focusNextFrame(next ? `request-tab-${next}` : 'new-request-tab')
  }

  function confirmClose(id: string) {
    const tab = requestTabs.getState().tabs.find((tab) => tab.id === id)
    if (!tab) return
    if (hasUnsavedChanges(tab.editor.getState())) {
      setPending({ id, name: tab.name })
    } else {
      close(id)
    }
  }

  function save() {
    const saved = requestTabs.getState().saveActive()
    if (!saved) return
    if (saved.firstSave) useWorkspace.getState().addSavedRequest(saved.request)
    setMessage(saved.firstSave ? 'Saved to Scratchpad for this session' : 'Saved for this session')
  }

  function send() {
    if (!active || !httpAvailable) return
    const { draft } = active.editor.getState()
    active.execution.getState().send(snapshotRequest(draft, usePreferences.getState().execution))
  }

  useEffect(() => {
    if (!message) return
    const timeout = window.setTimeout(() => setMessage(''), 3500)
    return () => window.clearTimeout(timeout)
  }, [message])

  const handleShortcut = useEffectEvent((event: KeyboardEvent) => {
    const modifier = isApplePlatform
      ? event.metaKey && !event.ctrlKey
      : event.ctrlKey && !event.metaKey
    const key = event.key.toLowerCase()
    if (
      !modifier ||
      event.altKey ||
      event.shiftKey !== shortcutUsesShift(key) ||
      event.isComposing ||
      pending
    )
      return
    if (key !== 't' && key !== 'w' && key !== 's' && key !== 'k' && key !== 'enter') return
    event.preventDefault()
    if (event.repeat) return

    switch (key) {
      case 't':
        openNew()
        break
      case 'w':
        if (active) confirmClose(active.id)
        break
      case 's':
        save()
        break
      case 'k':
        useWorkspace.getState().selectActivity('collections')
        focusNextFrame('collection-search')
        break
      case 'enter':
        send()
        break
    }
  })

  useEffect(() => {
    const listener = (event: KeyboardEvent) => handleShortcut(event)
    window.addEventListener('keydown', listener, true)
    return () => window.removeEventListener('keydown', listener, true)
  }, [])

  return (
    <div className="app-shell">
      <TitleBar />
      <div
        className="workspace-grid"
        style={{ gridTemplateColumns: `46px ${sidebarWidth}px 5px minmax(0, 1fr)` }}
      >
        <ActivityBar />
        <Sidebar />
        <ResizeHandle
          axis="x"
          controls="workspace-sidebar"
          label="Resize sidebar"
          max={SIDEBAR_WIDTH.max}
          min={SIDEBAR_WIDTH.min}
          onChange={setSidebarWidth}
          value={sidebarWidth}
        />
        <main aria-label="Request workspace" className="workspace-editor">
          <RequestTabs onClose={confirmClose} onNew={openNew} />
          {active ? (
            <div
              aria-labelledby={`request-tab-${active.id}`}
              className="request-workspace"
              id="request-workspace"
              role="tabpanel"
              style={{
                gridTemplateRows: `minmax(0, ${requestPercent}fr) 6px minmax(0, ${100 - requestPercent}fr)`,
              }}
            >
              <RequestEditor
                canSend={httpAvailable}
                key={active.id}
                onSave={save}
                onSend={send}
                tab={active}
              />
              <ResizeHandle
                axis="y"
                controls="request-editor"
                label="Resize request and response"
                max={REQUEST_PERCENT.max}
                min={REQUEST_PERCENT.min}
                onChange={setRequestPercent}
                value={requestPercent}
              />
              <ResponsePanel execution={active.execution} key={`response-${active.id}`} />
            </div>
          ) : (
            <div className="no-request">
              <EmptyState
                description="Open a request from a collection or create one."
                icon={SquarePen}
                title="No request open"
              />
              <Button onClick={openNew}>New request</Button>
            </div>
          )}
        </main>
      </div>
      <StatusBar httpAvailable={httpAvailable} message={message} />
      {pending && (
        <DiscardDialog
          name={pending.name}
          onCancel={() => setPending(null)}
          onDiscard={() => {
            close(pending.id)
            setPending(null)
          }}
        />
      )}
    </div>
  )
}
