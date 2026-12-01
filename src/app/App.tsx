import { SquarePen } from 'lucide-react'
import { useEffect, useEffectEvent, useLayoutEffect, useState } from 'react'
import { ActivityBar } from '../components/layout/ActivityBar'
import { ResizeHandle } from '../components/layout/ResizeHandle'
import { Sidebar } from '../components/layout/Sidebar'
import { StatusBar } from '../components/layout/StatusBar'
import { TitleBar } from '../components/layout/TitleBar'
import { Button } from '../components/ui/Button'
import { EmptyState } from '../components/ui/EmptyState'
import { useEnvironmentCatalog } from '../features/environments/store'
import { openTransfer } from '../features/portability/store'
import { TransferDialogs } from '../features/portability/TransferDialogs'
import { DiscardDialog } from '../features/requests/DiscardDialog'
import { hasUnsavedChanges } from '../features/requests/editor-store'
import { enabledRows, snapshotRequest } from '../features/requests/execution'
import { nativeHttpAvailable } from '../features/requests/native-execution'
import { RequestEditor } from '../features/requests/RequestEditor'
import { RequestTabs } from '../features/requests/RequestTabs'
import { createRequest } from '../features/requests/request'
import type { ApiRequest } from '../features/requests/request'
import { requestTabs, useRequestTabs } from '../features/requests/tabs-store'
import { ResponsePanel } from '../features/responses/ResponsePanel'
import { persistentStorageAvailable } from '../features/storage/api'
import { SaveRequestDialog } from '../features/storage/SaveRequestDialog'
import { observeLocalPreferences, useLocalWorkspace } from '../features/storage/store'
import { shortcutFor } from '../lib/shortcuts'
import { REQUEST_PERCENT, SIDEBAR_WIDTH, useLayout } from '../stores/layout'
import { usePreferences } from '../stores/preferences'
import { useWorkspace } from '../stores/workspace'
import { ExitGuard } from './ExitGuard'

function focusNextFrame(id: string) {
  requestAnimationFrame(() => document.getElementById(id)?.focus())
}

export function App() {
  const native = persistentStorageAvailable()
  const phase = useLocalWorkspace((state) => state.phase)
  const error = useLocalWorkspace((state) => state.error)
  const initialize = useLocalWorkspace((state) => state.initialize)
  useEffect(() => {
    if (native) void initialize()
  }, [native, initialize])
  useEffect(() => {
    if (native && phase === 'ready') return observeLocalPreferences()
    return undefined
  }, [native, phase])

  if (native && phase !== 'ready')
    return (
      <div className="app-shell">
        <TitleBar />
        <div className="storage-startup">
          {phase === 'failed' ? (
            <>
              <h2>Could not open local storage</h2>
              <p role="alert">{error}</p>
              <Button onClick={() => void initialize()}>Retry</Button>
            </>
          ) : (
            <p role="status">Opening local workspace…</p>
          )}
        </div>
      </div>
    )
  return <WorkspaceApp />
}

function WorkspaceApp() {
  const theme = usePreferences((state) => state.theme)
  const { sidebarWidth, requestPercent, setSidebarWidth, setRequestPercent } = useLayout()
  const active = useRequestTabs((state) => state.tabs.find(({ id }) => id === state.activeId))
  const [pending, setPending] = useState<{ id: string; name: string } | null>(null)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [message, setMessage] = useState('')
  const [saveTarget, setSaveTarget] = useState<typeof active>(undefined)
  const { data, busy, switching, error } = useLocalWorkspace()
  const workspaceId = data?.activeId
  const loadEnvironments = useEnvironmentCatalog((state) => state.load)
  const httpAvailable = nativeHttpAvailable()

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  useEffect(() => {
    if (workspaceId) void loadEnvironments(workspaceId)
  }, [workspaceId, loadEnvironments])

  function openNew() {
    requestTabs
      .getState()
      .newTab(data ? { ...createRequest(), auth: { kind: 'inherit' } } : undefined)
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
    if (tab.detached || hasUnsavedChanges(tab.editor.getState())) {
      setPending({ id, name: tab.name })
    } else {
      close(id)
    }
  }

  function save() {
    if (data) {
      if (!active || busy) return
      useLocalWorkspace.setState({ error: '' })
      if (data.tree.requests.some(({ id }) => id === active.id)) {
        void useLocalWorkspace
          .getState()
          .save(active.editor.getState().draft, null)
          .then((ok) => {
            if (ok) setMessage('Saved locally')
          })
      } else setSaveTarget(active)
      return
    }
    const saved = requestTabs.getState().saveActive()
    if (!saved) return
    if (saved.firstSave) useWorkspace.getState().addSavedRequest(saved.request)
    setMessage(saved.firstSave ? 'Saved to Scratchpad for this session' : 'Saved for this session')
  }

  function executionScope(draft: ApiRequest) {
    if (!data) return undefined
    const catalog = useEnvironmentCatalog.getState()
    const environment = catalog.workspaceId === data.activeId ? catalog.data : null
    const rows = (items: typeof draft.params) =>
      enabledRows(items, true).map((row) => ({
        id: row.id,
        secret: Boolean(row.sessionOnly),
        missing: Boolean(row.needsValue),
      }))
    return {
      workspaceId: data.activeId,
      requestId: data.tree.requests.some(({ id }) => id === draft.id) ? draft.id : null,
      hideUrl: draft.urlSessionOnly,
      context: {
        environmentId: environment?.activeId ?? null,
        useActiveEnvironment: environment === null,
        params: rows(draft.params),
        headers: rows(draft.headers),
      },
    }
  }

  function exportActive() {
    if (!active) return
    const { draft } = active.editor.getState()
    const captured = executionScope(draft)
    if (!captured) return
    const { context, ...scope } = captured
    openTransfer({
      kind: 'curl',
      target: {
        request: snapshotRequest(draft, usePreferences.getState().execution, true),
        scope,
        context,
        hideBody: !draft.keepBody,
      },
    })
  }

  function send() {
    if (!active || !httpAvailable) return
    const { draft } = active.editor.getState()
    const scope = executionScope(draft)
    active.execution
      .getState()
      .send(snapshotRequest(draft, usePreferences.getState().execution, Boolean(scope)), scope)
  }

  useEffect(() => {
    if (!message) return
    const timeout = window.setTimeout(() => setMessage(''), 3500)
    return () => window.clearTimeout(timeout)
  }, [message])

  const handleShortcut = useEffectEvent((event: KeyboardEvent) => {
    const action = shortcutFor(event)
    if (!action || pending || switching || document.querySelector('dialog[open]')) return
    if (action === 'find' || (action === 'import' && !data)) return
    event.preventDefault()
    if (event.repeat) return

    switch (action) {
      case 'new':
        openNew()
        break
      case 'close':
        if (active) confirmClose(active.id)
        break
      case 'save':
        save()
        break
      case 'search':
        setSidebarOpen(true)
        useWorkspace.getState().selectActivity('collections')
        focusNextFrame('collection-search')
        break
      case 'send':
        send()
        break
      case 'next':
      case 'previous': {
        const { tabs, activeId, select } = requestTabs.getState()
        if (tabs.length < 2) break
        const index = tabs.findIndex(({ id }) => id === activeId)
        const offset = action === 'next' ? 1 : -1
        const target = tabs[(index + offset + tabs.length) % tabs.length]
        if (target) {
          select(target.id)
          focusNextFrame(`request-tab-${target.id}`)
        }
        break
      }
      case 'import':
        openTransfer({ kind: 'import' })
        break
      case 'sidebar':
        setSidebarOpen((open) => !open)
        if (sidebarOpen && document.activeElement?.closest('#workspace-sidebar')) {
          focusNextFrame(active ? `request-tab-${active.id}` : 'new-request-tab')
        }
        break
      case 'settings':
        setSidebarOpen(true)
        useWorkspace.getState().selectActivity('settings')
        focusNextFrame('sidebar-heading')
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
      <TitleBar sidebarOpen={sidebarOpen} toggleSidebar={() => setSidebarOpen(!sidebarOpen)} />
      <div
        className="workspace-grid"
        data-sidebar={sidebarOpen ? 'shown' : 'hidden'}
        inert={switching}
        style={{
          gridTemplateColumns: sidebarOpen
            ? `46px min(${sidebarWidth}px, 43vw) 5px minmax(0, 1fr)`
            : '46px minmax(0, 1fr)',
        }}
      >
        <ActivityBar openSidebar={() => setSidebarOpen(true)} />
        {sidebarOpen && (
          <>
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
          </>
        )}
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
                durable={Boolean(data)}
                saving={busy}
                key={active.id}
                onSave={save}
                onSend={send}
                onExport={data ? exportActive : undefined}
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
      <ExitGuard />
      <TransferDialogs />
      {error && !saveTarget && (
        <div className="storage-notice" role="alert">
          {error}
          <Button onClick={() => useLocalWorkspace.setState({ error: '' })}>Dismiss</Button>
        </div>
      )}
      {saveTarget && (
        <SaveRequestDialog
          tab={saveTarget}
          onClose={() => setSaveTarget(undefined)}
          onSaved={() => {
            setSaveTarget(undefined)
            setMessage('Saved locally')
          }}
        />
      )}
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
