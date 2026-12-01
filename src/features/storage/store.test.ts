import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useLayout } from '../../stores/layout'
import { usePreferences } from '../../stores/preferences'
import { hasUnsavedChanges } from '../requests/editor-store'
import { DEFAULT_EXECUTION } from '../requests/execution-settings'
import { snapshotRequest } from '../requests/execution'
import { createRequest } from '../requests/request'
import { requestTabs } from '../requests/tabs-store'
import type { Entry, WorkspaceState } from './api'
import { forStorage, fromStorage, storage } from './api'
import { hasActiveWorkspaceWork, useLocalWorkspace } from './store'

function entry(id: string): Entry {
  return { id, name: id, description: null, position: 0, createdAt: 0, modifiedAt: 0 }
}

const destination = { collectionId: 'collection', folderId: 'folder' }
const request = { ...createRequest('request'), name: 'Saved request', url: 'https://example.test/' }
const summary = { ...entry(request.id), ...destination, name: request.name, method: 'GET' }
const alpha: WorkspaceState = {
  activeId: 'alpha',
  workspaces: [entry('alpha'), entry('beta')],
  preferences: {
    theme: 'light',
    sidebarWidth: 320,
    requestPercent: 60,
    execution: DEFAULT_EXECUTION,
  },
  tree: {
    workspaceId: 'alpha',
    collections: [entry('collection')],
    folders: [{ ...entry('folder'), collectionId: 'collection', parentId: null }],
    requests: [summary],
  },
}
const beta: WorkspaceState = {
  ...alpha,
  activeId: 'beta',
  tree: { workspaceId: 'beta', collections: [], folders: [], requests: [] },
}

function controlled<Value>() {
  let resolve: (value: Value) => void = () => {
    throw new Error('Pending promise was not initialized')
  }
  const promise = new Promise<Value>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

const local = useLocalWorkspace.getState

beforeEach(() => {
  vi.restoreAllMocks()
  useLocalWorkspace.setState(useLocalWorkspace.getInitialState(), true)
  requestTabs.getState().resetWorkspace()
  usePreferences.setState({ theme: 'dark', execution: DEFAULT_EXECUTION })
  useLayout.setState({ sidebarWidth: 252, requestPercent: 51 })
})

describe('SQLite-backed workspace state', () => {
  it('hydrates once, restores preferences, and retries initialization safely', async () => {
    const pending = controlled<WorkspaceState>()
    const initialize = vi
      .spyOn(storage, 'initialize')
      .mockRejectedValueOnce({ code: 'migration' })
      .mockReturnValueOnce(pending.promise)
    await local().initialize()
    expect(local()).toMatchObject({ phase: 'failed', error: expect.stringContaining('upgrade') })

    const attempt = local().initialize()
    await local().initialize()
    expect(local().phase).toBe('loading')
    expect(initialize).toHaveBeenCalledTimes(2)
    expect(initialize).toHaveBeenLastCalledWith({
      theme: 'dark',
      sidebarWidth: 252,
      requestPercent: 51,
      execution: DEFAULT_EXECUTION,
    })
    pending.resolve(alpha)
    await attempt
    expect(local()).toMatchObject({ phase: 'ready', data: alpha, error: '' })
    expect(usePreferences.getState().theme).toBe('light')
    expect(useLayout.getState().sidebarWidth).toBe(320)
  })

  it('scopes tree changes and leaves an edited request detached after deletion', async () => {
    vi.spyOn(storage, 'initialize').mockResolvedValue(alpha)
    vi.spyOn(storage, 'request').mockResolvedValue(forStorage(request))
    const changeTree = vi.spyOn(storage, 'tree').mockResolvedValue({
      id: null,
      tree: { ...alpha.tree, folders: [], requests: [] },
    })
    await local().initialize()
    await local().open(request.id)
    const [tab] = requestTabs.getState().tabs
    if (!tab) throw new Error('Expected an open saved request')
    const edited = 'https://example.test/edited'
    tab.editor.getState().update({ url: edited })
    await local().changeTree({ kind: 'delete', node: { kind: 'folder', id: 'folder' } })
    expect(changeTree).toHaveBeenCalledWith('alpha', {
      kind: 'delete',
      node: { kind: 'folder', id: 'folder' },
    })
    expect(requestTabs.getState().tabs[0]?.detached).toBe(true)
    expect(tab.editor.getState().draft.url).toBe(edited)
    expect(hasActiveWorkspaceWork()).toBe(true)
  })

  it('advances the saved baseline after acknowledgement and retains edits on errors', async () => {
    vi.spyOn(storage, 'initialize').mockResolvedValue(alpha)
    vi.spyOn(storage, 'request').mockResolvedValue(forStorage(request))
    const pending = controlled<Awaited<ReturnType<typeof storage.tree>>>()
    vi.spyOn(storage, 'tree')
      .mockRejectedValueOnce({ code: 'busy' })
      .mockReturnValueOnce(pending.promise)
    await local().initialize()
    await local().open(request.id)
    const [tab] = requestTabs.getState().tabs
    if (!tab) throw new Error('Expected an open saved request')
    const original = 'https://example.test/first'
    const newer = 'https://example.test/newer'
    tab.editor.getState().update({ url: original })
    expect(await local().save(tab.editor.getState().draft, null)).toBe(false)
    expect(local().error).toContain('busy')
    expect(tab.editor.getState().baseline.url).toBe(request.url)
    expect(hasUnsavedChanges(tab.editor.getState())).toBe(true)

    const save = local().save(tab.editor.getState().draft, null)
    tab.editor.getState().update({ url: newer })
    pending.resolve({ id: request.id, tree: alpha.tree })
    expect(await save).toBe(true)
    expect(tab.editor.getState().baseline.url).toBe(original)
    expect(tab.editor.getState().draft.url).toBe(newer)
    expect(hasUnsavedChanges(tab.editor.getState())).toBe(true)
    tab.editor.getState().update({ url: original })
    expect(hasUnsavedChanges(tab.editor.getState())).toBe(false)
  })

  it('isolates workspaces and rejects stale opens across A → B → A switches', async () => {
    vi.spyOn(storage, 'initialize').mockResolvedValue(alpha)
    vi.spyOn(storage, 'workspace').mockResolvedValueOnce(beta).mockResolvedValueOnce(alpha)
    const record = controlled<ReturnType<typeof forStorage>>()
    vi.spyOn(storage, 'request').mockReturnValue(record.promise)
    await local().initialize()
    const load = local().open(request.id)
    requestTabs.getState().newTab()
    const [tab] = requestTabs.getState().tabs
    if (!tab) throw new Error('Expected a draft tab')
    const dispose = vi.spyOn(tab.execution.getState(), 'dispose')
    await local().changeWorkspace({ kind: 'select', id: 'beta' })
    expect(dispose).toHaveBeenCalledOnce()
    expect(local().data?.tree.workspaceId).toBe('beta')
    await local().changeWorkspace({ kind: 'select', id: 'alpha' })
    record.resolve(forStorage(request))
    await load
    expect(requestTabs.getState().tabs).toEqual([])
  })

  it('omits sensitive draft values from save IPC and does not send omitted rows on reopen', () => {
    const draft = {
      ...request,
      urlSessionOnly: true,
      auth: { kind: 'bearer' as const, token: 'ephemeral auth' },
      headers: [
        { id: '1', name: 'x-private', value: 'ephemeral header', enabled: true, sessionOnly: true },
      ],
      body: { format: 'text' as const, content: 'ephemeral body' },
    }
    const payload = forStorage(draft)
    expect(JSON.stringify(payload)).not.toContain('ephemeral')
    expect(payload.url).toBe('')
    const hydrated = fromStorage(payload)
    expect(hydrated.auth).toEqual({ kind: 'bearer', token: '' })
    expect(snapshotRequest(hydrated, DEFAULT_EXECUTION).headers).toEqual([])
  })
})
