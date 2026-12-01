import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AuthEditor } from '../requests/AuthEditor'
import type { Authentication } from '../requests/request'
import { DEFAULT_EXECUTION } from '../requests/execution-settings'
import { useLocalWorkspace } from '../storage/store'
import { EnvironmentsPanel } from './EnvironmentsPanel'
import { EnvironmentSelector } from './EnvironmentSelector'
import type { EnvironmentState } from './native'
import { environmentNative, storeAuth } from './native'
import { useEnvironmentCatalog } from './store'
import { effectiveVariables } from './template'
import { VariableInput } from './VariableInput'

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

const empty: EnvironmentState = {
  activeId: null,
  environments: [],
  variables: [],
  cleanupPending: false,
}
const dev = { id: 'dev', name: 'Development', position: 0 }

beforeEach(() => {
  useLocalWorkspace.setState({
    data: {
      activeId: 'ws',
      workspaces: [],
      tree: { workspaceId: 'ws', collections: [], folders: [], requests: [] },
      preferences: {
        theme: 'dark',
        sidebarWidth: 252,
        requestPercent: 51,
        execution: DEFAULT_EXECUTION,
      },
    },
  })
  useEnvironmentCatalog.setState({ workspaceId: 'ws', data: empty, busy: false, error: '' })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  useLocalWorkspace.setState(useLocalWorkspace.getInitialState(), true)
  useEnvironmentCatalog.setState(useEnvironmentCatalog.getInitialState(), true)
})

it('creates an environment and selects it from the title bar', async () => {
  const command = vi
    .spyOn(environmentNative, 'environment')
    .mockResolvedValueOnce({ ...empty, environments: [dev] })
    .mockResolvedValueOnce({ ...empty, activeId: dev.id, environments: [dev] })
    .mockResolvedValueOnce({ ...empty, environments: [dev] })
  const user = userEvent.setup()
  render(
    <>
      <EnvironmentSelector />
      <EnvironmentsPanel />
    </>,
  )
  await user.click(screen.getByRole('button', { name: 'New environment' }))
  const dialog = within(screen.getByRole('dialog', { name: 'New environment' }))
  await user.type(dialog.getByRole('textbox', { name: 'Name' }), dev.name)
  await user.click(dialog.getByRole('button', { name: 'Save' }))
  expect(command).toHaveBeenNthCalledWith(1, 'ws', { kind: 'create', name: dev.name })
  const selector = screen.getByRole('combobox', { name: 'Environment' })
  await user.selectOptions(selector, dev.id)
  expect(command).toHaveBeenNthCalledWith(2, 'ws', { kind: 'select', id: dev.id })
  expect(selector).toHaveProperty('value', dev.id)
  await user.selectOptions(selector, '')
  expect(command).toHaveBeenNthCalledWith(3, 'ws', { kind: 'select', id: null })
})

it('masks private input and retains edits when credential persistence fails', async () => {
  const stored = {
    id: 'key',
    scope: { kind: 'global' as const },
    name: 'access_token',
    value: null,
    description: null,
    enabled: true,
    secret: true,
    persistent: true,
    hasValue: true,
    position: 0,
  }
  const command = vi
    .spyOn(environmentNative, 'variable')
    .mockRejectedValueOnce({ code: 'credential_unavailable' })
    .mockResolvedValueOnce({ ...empty, variables: [stored] })
  const reveal = vi.spyOn(environmentNative, 'reveal').mockResolvedValue('temporary-test-value')
  const user = userEvent.setup()
  render(<EnvironmentsPanel />)
  await user.click(screen.getByRole('button', { name: 'Add variable' }))
  const form = within(screen.getByRole('form', { name: 'New variable' }))
  await user.type(form.getByLabelText('Name', { exact: true }), stored.name)
  await user.click(form.getByLabelText('Secret', { exact: true }))
  const input = form.getByLabelText('Value', { exact: true })
  expect(input).toHaveProperty('type', 'password')
  await user.type(input, 'temporary-test-value')
  await user.click(form.getByLabelText('Store in OS credential manager'))
  await user.click(form.getByRole('button', { name: 'Save variable' }))
  expect(await screen.findByRole('alert')).toHaveProperty(
    'textContent',
    expect.stringContaining('locked'),
  )
  expect(input).toHaveProperty('value', 'temporary-test-value')
  await user.click(form.getByRole('button', { name: 'Save variable' }))
  expect(command).toHaveBeenLastCalledWith(
    'ws',
    expect.objectContaining({
      input: expect.objectContaining({ value: null, secret: true }),
      secret: { kind: 'persistent', value: 'temporary-test-value' },
    }),
  )
  expect(reveal).not.toHaveBeenCalled()
  await user.click(await screen.findByRole('button', { name: 'Reveal stored value' }))
  expect(await screen.findByLabelText('Revealed secret')).toHaveProperty(
    'value',
    'temporary-test-value',
  )
  await user.click(screen.getByRole('button', { name: 'Hide stored value' }))
  expect(screen.queryByLabelText('Revealed secret')).toBeNull()
})

it('completes variable names with the keyboard and flags unresolved references', async () => {
  const user = userEvent.setup()
  function Field() {
    const [value, setValue] = useState('')
    return (
      <VariableInput
        aria-label="URL template"
        value={value}
        onChange={setValue}
        variables={[{ name: 'base_url', source: 'Development', available: true }]}
      />
    )
  }
  render(<Field />)
  const input = screen.getByRole('textbox', { name: 'URL template' })
  await user.click(input)
  await user.paste('{{ba')
  expect(screen.getByRole('option', { name: /base_url/ }).textContent).toContain('Development')
  await user.keyboard('{Enter}')
  expect(input).toHaveProperty('value', '{{base_url}}')
  expect(screen.getByText('base_url from Development')).toBeDefined()
  await user.clear(input)
  await user.paste('{{missing}}')
  expect(screen.getByText('missing is unresolved')).toBeDefined()
})

it('indicates inherited auth and edits API-key placement without serializing literal values', async () => {
  const user = userEvent.setup()
  function Editor() {
    const [auth, setAuth] = useState<Authentication>({ kind: 'inherit' })
    return (
      <>
        <AuthEditor
          durable
          value={auth}
          onChange={setAuth}
          inherited={{ kind: 'folder', name: 'API', mode: 'bearer' }}
        />
        <output>{JSON.stringify(storeAuth(auth))}</output>
      </>
    )
  }
  render(<Editor />)
  expect(screen.getByText('Bearer token from folder API')).toBeDefined()
  await user.selectOptions(screen.getByLabelText('Type', { exact: true }), 'api_key')
  await user.type(screen.getByLabelText('Key name', { exact: true }), 'api_key')
  await user.selectOptions(screen.getByLabelText('Placement'), 'query')
  await user.type(screen.getByLabelText('Key value', { exact: true }), 'temporary-test-value')
  expect(screen.getByRole('status').textContent).toContain('"placement":"query"')
  expect(screen.getByRole('status').textContent).not.toContain('temporary-test-value')
})

it('uses the highest enabled scope and exposes only explanatory metadata', () => {
  const base = {
    name: 'server',
    description: null,
    enabled: true,
    secret: false,
    persistent: false,
    hasValue: true,
    position: 0,
  }
  const hints = effectiveVariables(
    {
      ...empty,
      activeId: dev.id,
      environments: [dev],
      variables: [
        { ...base, id: 'one', scope: { kind: 'global' }, value: 'global.example' },
        {
          ...base,
          id: 'two',
          scope: { kind: 'collection', id: 'collection' },
          value: 'collection.example',
        },
        {
          ...base,
          id: 'three',
          scope: { kind: 'environment', id: dev.id },
          enabled: false,
          value: 'disabled.example',
        },
      ],
    },
    'collection',
  )
  expect(hints).toEqual([{ name: 'server', source: 'Collection', available: true }])
})
