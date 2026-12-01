import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { DEFAULT_EXECUTION } from '../requests/execution-settings'
import type { CurlTarget, ImportPreview } from './api'
import { transfer } from './api'
import { CurlDialog } from './CurlDialog'
import { ExportDialog } from './ExportDialog'
import { ImportDialog } from './ImportDialog'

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

const workspaces = [
  {
    id: 'initial',
    name: 'Initial workspace',
    description: null,
    position: 0,
    createdAt: 0,
    modifiedAt: 0,
  },
  {
    id: 'destination',
    name: 'Destination workspace',
    description: null,
    position: 1,
    createdAt: 0,
    modifiedAt: 0,
  },
]
const preview: ImportPreview = {
  id: 'ticket',
  conflict: true,
  summary: {
    format: 'postman21',
    name: 'Collection fixture',
    collectionNames: ['Collection fixture'],
    environmentNames: [],
    counts: { collections: 1, environments: 0, folders: 1, requests: 2, variables: 1 },
    warnings: ['postman_unsupported_auth', 'postman_file_body'],
    canStoreEnvironmentSecrets: false,
  },
}
const target: CurlTarget = {
  scope: { workspaceId: 'initial', requestId: null },
  context: {},
  hideBody: false,
  request: {
    method: 'GET',
    url: 'https://example.test',
    headers: [],
    params: [],
    body: { kind: 'none' },
    auth: { kind: 'none' },
    settings: DEFAULT_EXECUTION,
  },
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

it('shows the detected file format, destination, unsupported features and conflict resolution', async () => {
  const pick = vi.spyOn(transfer, 'pickFile').mockResolvedValue(preview)
  const apply = vi
    .spyOn(transfer, 'import')
    .mockResolvedValue({ kind: 'imported', name: 'Renamed fixture' })
  const onImport = vi.fn().mockResolvedValue(undefined)
  const user = userEvent.setup()
  render(
    <ImportDialog workspaces={workspaces} activeId="initial" close={vi.fn()} onImport={onImport} />,
  )
  await user.selectOptions(screen.getByLabelText('Destination'), 'destination')
  await user.click(screen.getByRole('button', { name: 'Choose JSON file…' }))
  expect(pick).toHaveBeenCalledWith('destination')
  expect(screen.getByText('Postman collection v2.1')).toBeDefined()
  expect(screen.getByText('Destination is Destination workspace.')).toBeDefined()
  expect(screen.getByText('2 requests')).toBeDefined()
  expect(screen.getByText(/Unsupported authentication is replaced/)).toBeDefined()
  expect(screen.getByText(/Multipart and file bodies are omitted/)).toBeDefined()
  const confirm = screen.getByRole('button', { name: 'Import' })
  await user.click(screen.getByLabelText(/I understand the compatibility/))
  expect(confirm).toHaveProperty('disabled', true)
  const name = screen.getByLabelText('Import name')
  await user.clear(name)
  await user.type(name, 'Renamed fixture')
  await user.click(confirm)
  expect(apply).toHaveBeenCalledWith({
    id: 'ticket',
    rename: 'Renamed fixture',
    conflict: 'rename',
    acknowledgeWarnings: true,
    storeEnvironmentSecrets: false,
  })
  expect(await screen.findByRole('status')).toHaveProperty(
    'textContent',
    'Imported Renamed fixture.',
  )
})

it('skips a conflict and discards a cancelled cURL preview without committing', async () => {
  vi.spyOn(transfer, 'pickFile').mockResolvedValue({
    ...preview,
    summary: { ...preview.summary, warnings: [] },
  })
  const apply = vi.spyOn(transfer, 'import').mockResolvedValue({ kind: 'skipped' })
  const discard = vi.spyOn(transfer, 'discard').mockResolvedValue(undefined)
  const curl = vi.spyOn(transfer, 'previewCurl').mockResolvedValue({
    id: 'curl-ticket',
    conflict: false,
    summary: { ...preview.summary, format: 'curl', warnings: [], name: 'Draft' },
  })
  const user = userEvent.setup()
  const onImport = vi.fn().mockResolvedValue(undefined)
  const first = render(
    <ImportDialog workspaces={workspaces} activeId="initial" close={vi.fn()} onImport={onImport} />,
  )
  await user.click(screen.getByRole('button', { name: 'Choose JSON file…' }))
  await user.selectOptions(screen.getByLabelText('Name conflict'), 'skip')
  await user.click(screen.getByRole('button', { name: 'Skip import' }))
  expect(apply).toHaveBeenCalledWith(expect.objectContaining({ conflict: 'skip', rename: null }))
  first.unmount()
  const second = render(
    <ImportDialog workspaces={workspaces} activeId="initial" close={vi.fn()} onImport={onImport} />,
  )
  await user.selectOptions(screen.getByLabelText('Source'), 'curl')
  await user.type(screen.getByLabelText('cURL command'), 'curl https://example.test')
  await user.click(screen.getByRole('button', { name: 'Preview cURL' }))
  expect(curl).toHaveBeenCalledWith('initial', 'curl https://example.test')
  expect(screen.getByText('Destination is an unsaved draft in Initial workspace.')).toBeDefined()
  second.unmount()
  expect(discard).toHaveBeenCalledWith('curl-ticket')
  expect(apply).toHaveBeenCalledTimes(1)
})

it('reviews the selected export format and recovers from native save failures', async () => {
  const previewFile = vi
    .spyOn(transfer, 'previewFile')
    .mockResolvedValue({ id: 'save-ticket', text: '{"item":[]}', warnings: ['postman_execution'] })
  const save = vi
    .spyOn(transfer, 'saveFile')
    .mockRejectedValueOnce({ code: 'file_access' })
    .mockResolvedValueOnce(true)
  const user = userEvent.setup()
  render(
    <ExportDialog
      title="Export collection"
      formats={['req_collection', 'postman_collection']}
      workspaceId="initial"
      entity="collection"
      close={vi.fn()}
    />,
  )
  await user.selectOptions(screen.getByLabelText('Format'), 'postman_collection')
  await user.click(screen.getByRole('button', { name: 'Preview export' }))
  expect(previewFile).toHaveBeenCalledWith('initial', 'postman_collection', 'collection')
  expect(screen.getByText(/omits request timeout/)).toBeDefined()
  const location = screen.getByRole('button', { name: 'Choose save location…' })
  expect(location).toHaveProperty('disabled', true)
  await user.click(screen.getByLabelText(/I reviewed this file/))
  await user.click(location)
  expect(await screen.findByRole('alert')).toHaveProperty(
    'textContent',
    expect.stringContaining('permissions'),
  )
  await user.click(location)
  expect(save).toHaveBeenCalledTimes(2)
  expect(await screen.findByRole('status')).toHaveProperty('textContent', 'Export saved.')
})

it('copies a masked command and requires the native confirmation before copying credentials', async () => {
  const generate = vi
    .spyOn(transfer, 'previewCommand')
    .mockResolvedValue({ command: 'curl.exe REDACTED', redacted: true })
  const sensitive = vi
    .spyOn(transfer, 'sensitiveCommand')
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce('curl.exe synthetic-fixture')
  const user = userEvent.setup()
  render(<CurlDialog target={target} close={vi.fn()} />)
  await user.selectOptions(screen.getByLabelText('Shell'), 'powershell')
  await user.selectOptions(screen.getByLabelText('Values'), 'resolved')
  await user.click(screen.getByRole('button', { name: 'Preview command' }))
  expect(generate).toHaveBeenCalledWith({ ...target, shell: 'powershell', resolved: true })
  const button = screen.getByRole('button', { name: 'Copy with credentials…' })
  expect(button).toHaveProperty('disabled', true)
  await user.click(screen.getByLabelText('I reviewed the preview.'))
  await user.click(screen.getByRole('button', { name: 'Copy cURL' }))
  expect(await navigator.clipboard.readText()).toBe('curl.exe REDACTED')
  await user.click(button)
  expect(sensitive).toHaveBeenCalledTimes(1)
  expect(await navigator.clipboard.readText()).toBe('curl.exe REDACTED')
  await user.click(button)
  await waitFor(async () =>
    expect(await navigator.clipboard.readText()).toBe('curl.exe synthetic-fixture'),
  )
  expect(screen.getByLabelText('Command preview')).toHaveProperty('value', 'curl.exe REDACTED')
})
