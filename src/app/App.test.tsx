import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { requestTabs } from '../features/requests/tabs-store'
import { isApplePlatform } from '../lib/platform'
import { REQUEST_PERCENT, SIDEBAR_WIDTH, useLayout } from '../stores/layout'
import { usePreferences } from '../stores/preferences'
import { useWorkspace } from '../stores/workspace'
import { App } from './App'

const command = isApplePlatform ? 'Meta' : 'Control'
const shortcut = (key: string) =>
  isApplePlatform && key === 'w'
    ? `{${command}>}{Shift>}${key}{/Shift}{/${command}}`
    : `{${command}>}${key}{/${command}}`

// jsdom exposes the dialog element but does not implement its modal methods.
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
  localStorage.clear()
  vi.stubGlobal('__REQ_VERSION__', '0.1.0')
  for (const tab of requestTabs.getInitialState().tabs) {
    tab.editor.setState(tab.editor.getInitialState(), true)
  }
  requestTabs.setState(requestTabs.getInitialState(), true)
  useWorkspace.setState(useWorkspace.getInitialState(), true)
  usePreferences.getState().setTheme('dark')
  useLayout.getState().setRequestPercent(REQUEST_PERCENT.default)
  useLayout.getState().setSidebarWidth(SIDEBAR_WIDTH.default)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('desktop workspace', () => {
  it('cycles tabs without losing the draft and restores the sidebar from a shortcut', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.keyboard(shortcut('t'))
    const url = screen.getByRole('textbox', { name: 'Request URL' })
    await user.type(url, 'https://example.test/unsaved')
    await user.keyboard('{Control>}{Tab}{/Control}')
    expect(screen.getByRole('tab', { name: 'GET List users' })).toHaveProperty(
      'ariaSelected',
      'true',
    )
    await user.keyboard('{Control>}{Shift>}{Tab}{/Shift}{/Control}')
    expect(screen.getByRole('textbox', { name: 'Request URL' })).toHaveProperty(
      'value',
      'https://example.test/unsaved',
    )

    await user.keyboard(shortcut('b'))
    expect(screen.queryByRole('complementary')).toBeNull()
    await user.keyboard(shortcut(','))
    expect(screen.getByRole('heading', { name: 'About Req' })).toBeDefined()
    expect(screen.getByRole('heading', { name: 'Keyboard shortcuts' })).toBeDefined()
    await user.keyboard(shortcut('k'))
    expect(screen.getByRole('textbox', { name: 'Filter collections' })).toBeDefined()
  })

  it('switches sidebar views, selects environments and persists the theme', async () => {
    const user = userEvent.setup()
    render(<App />)
    expect(document.documentElement.dataset.theme).toBe('dark')
    await user.click(screen.getByRole('button', { name: 'Settings' }))
    await user.click(screen.getByRole('button', { name: 'Light' }))
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(JSON.parse(localStorage.getItem('req.preferences') ?? '{}').state).toMatchObject({
      theme: 'light',
    })
    await user.click(screen.getByRole('button', { name: 'Environments' }))
    await user.click(screen.getByRole('button', { name: 'Development' }))
    expect(screen.getByRole('combobox', { name: 'Environment' })).toHaveProperty(
      'value',
      'development',
    )
    await user.click(screen.getByRole('button', { name: 'History' }))
    expect(screen.getByText('No request history')).toBeDefined()

    await user.keyboard(shortcut('k'))
    const search = screen.getByRole('textbox', { name: 'Filter collections' })
    await waitFor(() => expect(document.activeElement).toBe(search))
    await user.type(search, 'missing')
    expect(screen.getByText('No matches')).toBeDefined()
    await user.click(screen.getByRole('button', { name: 'New collection' }))
    await user.type(screen.getByRole('textbox', { name: 'Collection name' }), 'Team API{Enter}')
    expect(screen.getByRole('button', { name: 'Team API' })).toBeDefined()
    expect(search).toHaveProperty('value', '')
  })

  it('edits parameters and headers, switches tabs, and confirms discarding unsaved changes', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'Add parameter' }))
    const key = screen.getByRole('textbox', { name: 'Key 3' })
    expect(document.activeElement).toBe(key)
    await user.type(key, 'q')
    await user.type(screen.getByRole('textbox', { name: 'Value 3' }), 'req')
    await user.click(screen.getByRole('checkbox', { name: 'Enable parameter 3' }))
    expect(screen.getByRole('checkbox', { name: 'Enable parameter 3' })).toHaveProperty(
      'checked',
      false,
    )
    await user.click(screen.getByRole('button', { name: 'Remove parameter 3' }))
    expect(screen.queryByRole('textbox', { name: 'Key 3' })).toBeNull()

    const sections = screen.getByRole('tablist', { name: 'Request sections' })
    const params = within(sections).getByRole('tab', { name: /^Params/ })
    params.focus()
    await user.keyboard('{ArrowRight}')
    expect(
      within(sections)
        .getByRole('tab', { name: /^Headers/ })
        .getAttribute('aria-selected'),
    ).toBe('true')
    await user.click(screen.getByRole('button', { name: 'Add header' }))
    await user.type(screen.getByRole('textbox', { name: 'Header 2' }), 'X-Example')

    await user.keyboard(shortcut('t'))
    const url = screen.getByRole('textbox', { name: 'Request URL' })
    await waitFor(() => expect(document.activeElement).toBe(url))
    await user.type(url, 'https://example.com/one-off')
    await user.selectOptions(screen.getByRole('combobox', { name: 'HTTP method' }), 'PATCH')
    expect(
      screen.getByRole('tab', { name: 'PATCH Untitled request, unsaved changes' }),
    ).toBeDefined()
    await user.click(screen.getByRole('tab', { name: 'GET List users, unsaved changes' }))
    expect(screen.getByRole('textbox', { name: 'Header 2' })).toHaveProperty('value', 'X-Example')
    await user.click(screen.getByRole('tab', { name: 'PATCH Untitled request, unsaved changes' }))
    expect(screen.getByRole('textbox', { name: 'Request URL' })).toHaveProperty(
      'value',
      'https://example.com/one-off',
    )

    await user.keyboard(shortcut('w'))
    const dialog = screen.getByRole('dialog', { name: 'Discard unsaved changes?' })
    await user.click(within(dialog).getByRole('button', { name: 'Keep editing' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Close Untitled request' }))
    await user.click(screen.getByRole('button', { name: 'Discard and close' }))
    expect(screen.queryByRole('tab', { name: /Untitled request/ })).toBeNull()
  })

  it('saves requests for the session and keeps sensitive values out of persisted settings', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('button', { name: 'New request' }))
    const url = screen.getByRole('textbox', { name: 'Request URL' })
    await waitFor(() => expect(document.activeElement).toBe(url))
    await user.type(url, 'https://example.com/session-only')
    await user.click(screen.getByRole('tab', { name: 'Auth' }))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Type' }), 'bearer')
    await user.type(screen.getByLabelText('Token'), 'example-test-secret')
    await user.keyboard(shortcut('s'))
    expect(screen.getByText('Saved to Scratchpad for this session')).toBeDefined()
    expect(Object.keys(localStorage).sort()).toEqual(['req.layout', 'req.preferences'])
    expect(JSON.stringify(localStorage)).not.toContain('example-test-secret')
    expect(JSON.stringify(localStorage)).not.toContain('session-only')

    await user.click(screen.getByRole('button', { name: 'Close Untitled request' }))
    await user.click(screen.getByRole('button', { name: 'Untitled request' }))
    expect(screen.getByRole('textbox', { name: 'Request URL' })).toHaveProperty(
      'value',
      'https://example.com/session-only',
    )
    expect(screen.getByRole('button', { name: 'Send' })).toHaveProperty('disabled', true)
  })

  it('resizes both separators with the keyboard and leaves response metrics empty', async () => {
    const user = userEvent.setup()
    render(<App />)
    const sidebar = screen.getByRole('separator', { name: 'Resize sidebar' })
    const split = screen.getByRole('separator', { name: 'Resize request and response' })
    sidebar.focus()
    await user.keyboard('{ArrowRight}')
    expect(sidebar.getAttribute('aria-valuenow')).toBe(String(SIDEBAR_WIDTH.default + 12))
    split.focus()
    await user.keyboard('{End}')
    expect(split.getAttribute('aria-valuenow')).toBe(String(REQUEST_PERCENT.max))
    expect(JSON.parse(localStorage.getItem('req.layout') ?? '{}').state).toEqual({
      sidebarWidth: SIDEBAR_WIDTH.default + 12,
      requestPercent: REQUEST_PERCENT.max,
    })
    const response = screen.getByRole('region', { name: 'Response' })
    await user.click(within(response).getByRole('tab', { name: 'Cookies' }))
    expect(within(response).getByText('No response cookies')).toBeDefined()
    expect(within(response).getAllByText('Unavailable')).toHaveLength(3)
  })
})
