import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ExecutionTransport } from '../features/requests/execution'
import { DEFAULT_EXECUTION } from '../features/requests/execution-settings'
import { requestTabs } from '../features/requests/tabs-store'
import type { HttpResponse } from '../features/responses/http-response'
import { isApplePlatform } from '../lib/platform'
import { usePreferences } from '../stores/preferences'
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

vi.mock('../components/ui/CodeEditor', () => ({
  default: ({ label, value }: { label: string; value: string }) => (
    <pre aria-label={label}>{value}</pre>
  ),
}))

beforeEach(() => {
  vi.stubGlobal('__REQ_VERSION__', '0.1.0')
  transport.start.mockReset().mockResolvedValue(undefined)
  transport.cancel.mockReset().mockResolvedValue(true)
  for (const tab of requestTabs.getInitialState().tabs) {
    tab.editor.setState(tab.editor.getInitialState(), true)
    tab.execution.getState().dispose()
  }
  requestTabs.setState(requestTabs.getInitialState(), true)
  useWorkspace.setState(useWorkspace.getInitialState(), true)
  usePreferences.getState().setExecution(DEFAULT_EXECUTION)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function started(index: number) {
  const call = transport.start.mock.calls[index]
  if (!call) throw new Error('Expected a native request')
  return call
}

function result(status: number, text: string): HttpResponse {
  return {
    status,
    statusText: status === 200 ? 'OK' : 'Unprocessable Content',
    version: 'HTTP/1.1',
    finalUrl: 'http://localhost:3000/',
    headers: [
      { name: 'x-test', value: 'one' },
      { name: 'x-test', value: 'two' },
      { name: 'content-type', value: 'application/json' },
    ],
    body: { kind: 'text', text },
    contentType: 'application/json',
    decodedBytes: text.length,
    elapsedMs: 12.4,
    redirects: [],
    cookies: [
      {
        name: 'fixture',
        value: 'value',
        domain: 'localhost',
        path: '/',
        expiresAt: null,
        maxAgeSeconds: 10,
        httpOnly: true,
        secure: false,
        sameSite: 'Strict',
      },
    ],
    truncated: false,
  }
}

describe('request and response integration', () => {
  it('sends immutable drafts, preserves independent responses, and cancels the selected tab', async () => {
    const user = userEvent.setup()
    render(<App />)
    const modifier = isApplePlatform ? 'Meta' : 'Control'
    const send = screen.getByRole('button', { name: 'Send' })
    expect(send).toHaveProperty('disabled', false)
    await user.keyboard(`{${modifier}>}{Enter}{/${modifier}}`)
    const [firstId, snapshot, receiveFirst] = started(0)
    expect(screen.getByText('Sending request…')).toBeDefined()
    act(() => {
      window.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          ctrlKey: !isApplePlatform,
          metaKey: isApplePlatform,
          repeat: true,
        }),
      )
    })
    expect(transport.start).toHaveBeenCalledTimes(1)
    await user.clear(screen.getByRole('textbox', { name: 'Request URL' }))
    await user.type(screen.getByRole('textbox', { name: 'Request URL' }), 'http://localhost/edited')
    expect(snapshot.url).toBe('https://api.example.com/v1/users')

    await user.click(screen.getByRole('button', { name: 'New request' }))
    await user.click(screen.getByRole('button', { name: 'Send' }))
    const [secondId, , receiveSecond] = started(1)
    expect(secondId).not.toBe(firstId)
    act(() => receiveSecond({ kind: 'completed', response: result(422, '{"tab":"second"}') }))
    expect(screen.getByText('422 Unprocessable Content')).toBeDefined()
    expect(screen.getByText('12.4 ms')).toBeDefined()
    await user.click(screen.getByRole('tab', { name: /GET List users/ }))
    await user.click(screen.getByRole('button', { name: 'Cancel request' }))
    await waitFor(() => expect(transport.cancel).toHaveBeenCalledExactlyOnceWith(firstId))
    act(() => receiveFirst({ kind: 'cancelled' }))
    expect(screen.getByText('Request cancelled')).toBeDefined()
    await user.click(screen.getByRole('tab', { name: /GET Untitled request/ }))
    expect(screen.getByText('422 Unprocessable Content')).toBeDefined()
    expect(await screen.findByLabelText('Response body')).toHaveProperty(
      'textContent',
      '{\n  "tab": "second"\n}',
    )
  })

  it('presents request errors and supports response copies, header filtering, and cookies', async () => {
    const user = userEvent.setup()
    render(<App />)
    const response = within(screen.getByRole('region', { name: 'Response' }))
    await user.click(screen.getByRole('button', { name: 'Send' }))
    act(() => started(0)[2]({ kind: 'failed', error: { code: 'invalid_header_value', row: 2 } }))
    expect(response.getByRole('alert').textContent).toContain('Enabled header 2')
    await user.click(screen.getByRole('button', { name: 'Send' }))
    const raw = '{"contents":[1,2]}'
    act(() => started(1)[2]({ kind: 'completed', response: result(200, raw) }))
    await user.click(response.getByRole('button', { name: 'Raw' }))
    await user.click(response.getByRole('button', { name: 'Copy body' }))
    expect(await navigator.clipboard.readText()).toBe(raw)
    await user.click(response.getByRole('tab', { name: 'Headers' }))
    await user.type(response.getByRole('textbox', { name: 'Filter response headers' }), 'x-test')
    expect(response.getAllByRole('rowheader', { name: 'x-test' })).toHaveLength(2)
    await user.click(response.getByRole('button', { name: 'Copy visible headers' }))
    expect(await navigator.clipboard.readText()).toBe('x-test: one\nx-test: two')
    await user.click(response.getByRole('tab', { name: 'Cookies' }))
    expect(response.getByRole('rowheader', { name: 'fixture' })).toBeDefined()
    expect(response.getByText('Strict')).toBeDefined()
  })

  it('sends per-request overrides without persisting them as workspace defaults', async () => {
    const user = userEvent.setup()
    render(<App />)
    await user.click(screen.getByRole('tab', { name: 'Options' }))
    await user.click(screen.getByRole('checkbox', { name: 'Override workspace defaults' }))
    const timeout = screen.getByRole('spinbutton', { name: 'Timeout (seconds)' })
    await user.clear(timeout)
    await user.type(timeout, '8')
    await user.click(screen.getByRole('checkbox', { name: 'Follow redirects' }))
    await user.click(screen.getByRole('button', { name: 'Send' }))
    expect(started(0)[1].settings).toEqual({
      ...DEFAULT_EXECUTION,
      timeoutMs: 8000,
      followRedirects: false,
    })
    expect(usePreferences.getState().execution).toEqual(DEFAULT_EXECUTION)
    expect(screen.getByRole('tab', { name: /unsaved changes/ })).toBeDefined()
  })
})
