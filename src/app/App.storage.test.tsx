import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { environmentNative } from '../features/environments/native'
import { useEnvironmentCatalog } from '../features/environments/store'
import type { ExecutionTransport } from '../features/requests/execution'
import { DEFAULT_EXECUTION } from '../features/requests/execution-settings'
import { requestTabs } from '../features/requests/tabs-store'
import type { Entry, WorkspaceState } from '../features/storage/api'
import { storage } from '../features/storage/api'
import { useLocalWorkspace } from '../features/storage/store'
import { useWorkspace } from '../stores/workspace'
import { App } from './App'

const transport = vi.hoisted(() => ({
  start: vi.fn<ExecutionTransport['start']>(),
  cancel: vi.fn<ExecutionTransport['cancel']>(),
}))

vi.mock('../features/requests/native-execution', () => ({
  nativeHttpAvailable: () => true,
  nativeExecution: transport,
}))

vi.mock('../features/storage/api', async (original) => ({
  ...(await original<typeof import('../features/storage/api')>()),
  persistentStorageAvailable: () => true,
}))

function entry(id: string, name: string): Entry {
  return { id, name, description: null, position: 0, createdAt: 0, modifiedAt: 0 }
}

const initial: WorkspaceState = {
  workspaces: [entry('home', 'Home'), entry('other', 'Other')],
  activeId: 'home',
  preferences: {
    theme: 'dark',
    sidebarWidth: 252,
    requestPercent: 51,
    execution: DEFAULT_EXECUTION,
  },
  tree: { workspaceId: 'home', collections: [], folders: [], requests: [] },
}

Object.defineProperties(HTMLDialogElement.prototype, {
  showModal: {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.open = true
    },
  },
  close: {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.open = false
    },
  },
})

beforeEach(() => {
  vi.stubGlobal('__REQ_VERSION__', '0.1.0')
  useLocalWorkspace.setState(useLocalWorkspace.getInitialState(), true)
  useWorkspace.setState(useWorkspace.getInitialState(), true)
  transport.start.mockReset().mockResolvedValue(undefined)
  transport.cancel.mockReset().mockResolvedValue(true)
  vi.spyOn(storage, 'initialize').mockResolvedValue(initial)
})

afterEach(() => {
  cleanup()
  requestTabs.getState().resetWorkspace()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  useEnvironmentCatalog.setState(useEnvironmentCatalog.getInitialState(), true)
})

it('captures independent environment selections for concurrently sending tabs', async () => {
  const user = userEvent.setup()
  const environments = [
    { id: 'dev', name: 'Development', position: 0 },
    { id: 'stage', name: 'Staging', position: 1 },
  ]
  const catalog = { activeId: 'dev', environments, variables: [], cleanupPending: false }
  vi.spyOn(environmentNative, 'state').mockResolvedValue(catalog)
  vi.spyOn(environmentNative, 'environment').mockResolvedValue({ ...catalog, activeId: 'stage' })
  render(<App />)
  await screen.findByRole('option', { name: 'Development' })
  await user.click(screen.getByRole('button', { name: 'New request', description: 'New request' }))
  await user.click(screen.getByRole('button', { name: 'Send' }))
  await user.selectOptions(screen.getByRole('combobox', { name: 'Environment' }), 'stage')
  await user.click(screen.getByRole('button', { name: 'New request', description: 'New request' }))
  await user.click(screen.getByRole('button', { name: 'Send' }))
  const [first, second] = transport.start.mock.calls
  if (!first || !second) throw new Error('Expected two independently registered requests')
  expect(first[0]).not.toBe(second[0])
  expect(first[3]?.context?.environmentId).toBe('dev')
  expect(second[3]?.context?.environmentId).toBe('stage')
  act(() => first[2]({ kind: 'failed', error: { code: 'missing_variable' } }))
  expect(screen.getByRole('button', { name: 'Cancel request' })).toBeDefined()
  expect(screen.queryByText(/required variable is missing/)).toBeNull()
})

it('creates a collection and nested folder and renames a child from the keyboard', async () => {
  const user = userEvent.setup()
  const collection = entry('collection', 'My collection')
  const folder = { ...entry('folder', 'My folder'), collectionId: collection.id, parentId: null }
  const nested = { ...entry('nested', 'Nested'), collectionId: collection.id, parentId: folder.id }
  const collectionTree = { ...initial.tree, collections: [collection] }
  const folderTree = { ...collectionTree, folders: [folder] }
  const nestedTree = { ...folderTree, folders: [folder, nested] }
  const commands = vi
    .spyOn(storage, 'tree')
    .mockResolvedValueOnce({ tree: collectionTree, id: collection.id })
    .mockResolvedValueOnce({ tree: folderTree, id: folder.id })
    .mockResolvedValueOnce({ tree: nestedTree, id: nested.id })
    .mockResolvedValueOnce({
      tree: { ...nestedTree, folders: [folder, { ...nested, name: 'Renamed' }] },
      id: nested.id,
    })

  render(<App />)
  async function submit(title: string, name: string) {
    const dialog = within(screen.getByRole('dialog', { name: title }))
    await user.type(dialog.getByRole('textbox', { name: 'Name' }), name)
    await user.click(dialog.getByRole('button', { name: 'Save' }))
  }
  await user.click(await screen.findByRole('button', { name: 'New collection' }))
  await submit('New collection', collection.name)
  await user.click(screen.getByRole('button', { name: 'Actions for My collection' }))
  await user.click(screen.getByRole('button', { name: 'New folder' }))
  await submit('New folder', folder.name)
  await user.click(screen.getByRole('button', { name: 'Actions for My folder' }))
  await user.click(screen.getByRole('button', { name: 'New folder' }))
  await submit('New folder', nested.name)
  const child = screen.getByRole('treeitem', { name: nested.name })
  child.focus()
  await user.keyboard('{F2}')
  const rename = screen.getByRole('textbox', { name: 'Rename Nested' })
  await user.clear(rename)
  await user.type(rename, 'Renamed{Enter}')
  expect(await screen.findByRole('treeitem', { name: 'Renamed' })).toBeDefined()
  expect(commands).toHaveBeenNthCalledWith(3, 'home', {
    kind: 'create_folder',
    name: nested.name,
    destination: { collectionId: collection.id, folderId: folder.id },
  })
})

it('confirms workspace switching, cancels the old request and ignores its late result', async () => {
  const user = userEvent.setup()
  const select = vi.spyOn(storage, 'workspace').mockResolvedValue({
    ...initial,
    activeId: 'other',
    tree: { ...initial.tree, workspaceId: 'other' },
  })
  render(<App />)
  await screen.findByRole('combobox', { name: 'Workspace' })
  await user.click(screen.getByRole('button', { name: 'New request', description: 'New request' }))
  await user.type(screen.getByRole('textbox', { name: 'Request URL' }), 'http://localhost/old')
  await user.click(screen.getByRole('button', { name: 'Send' }))
  const call = transport.start.mock.calls[0]
  if (!call) throw new Error('Expected the old workspace execution to start')
  expect(call[3]).toMatchObject({ workspaceId: 'home', requestId: null })
  await user.selectOptions(screen.getByRole('combobox', { name: 'Workspace' }), 'other')
  expect(select).not.toHaveBeenCalled()
  const confirm = screen.getByRole('dialog', { name: 'Switch workspace?' })
  await user.click(within(confirm).getByRole('button', { name: 'Switch workspace' }))
  await waitFor(() => expect(transport.cancel).toHaveBeenCalledWith(call[0]))
  expect(screen.queryByRole('textbox', { name: 'Request URL' })).toBeNull()
  await user.click(screen.getByRole('button', { name: 'New request', description: 'New request' }))
  act(() => call[2]({ kind: 'failed', error: { code: 'timeout' } }))
  expect(screen.queryByText(/exceeded its timeout/)).toBeNull()
  expect(screen.getByRole('textbox', { name: 'Request URL' })).toHaveProperty('value', '')
})
