import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ExitGuard } from './ExitGuard'
import { requestTabs } from '../features/requests/tabs-store'
import { useLocalWorkspace } from '../features/storage/store'

const windowApi = vi.hoisted(() => ({
  onCloseRequested:
    vi.fn<(handler: (event: { preventDefault(): void }) => void) => Promise<() => void>>(),
  destroy: vi.fn<() => Promise<void>>(),
}))
vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tauri-apps/api/core')>()),
  isTauri: () => true,
}))
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => windowApi }))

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
  windowApi.onCloseRequested.mockResolvedValue(vi.fn())
  windowApi.destroy.mockResolvedValue(undefined)
  requestTabs.setState({ tabs: [], activeId: null })
  useLocalWorkspace.setState({ busy: false, switching: false })
})
afterEach(() => {
  cleanup()
  requestTabs.setState(requestTabs.getInitialState(), true)
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

function requestClose() {
  const preventDefault = vi.fn()
  act(() => windowApi.onCloseRequested.mock.calls[0]?.[0]({ preventDefault }))
  return preventDefault
}

it('allows a clean workspace to close and protects a dirty draft until confirmation', async () => {
  render(<ExitGuard />)
  expect(requestClose()).not.toHaveBeenCalled()
  requestTabs.getState().newTab()
  requestTabs.getState().tabs[0]?.editor.getState().update({ url: 'https://example.test/unsaved' })
  expect(requestClose()).toHaveBeenCalledOnce()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(windowApi.destroy).not.toHaveBeenCalled()
  expect(requestClose()).toHaveBeenCalledOnce()
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Close Req' })))
  expect(windowApi.destroy).toHaveBeenCalledOnce()
})

it('holds the close action until an in-progress storage mutation finishes', () => {
  useLocalWorkspace.setState({ busy: true })
  render(<ExitGuard />)
  expect(requestClose()).toHaveBeenCalledOnce()
  const close = screen.getByRole('button', { name: 'Close Req' })
  expect(close).toHaveProperty('disabled', true)
  act(() => useLocalWorkspace.setState({ busy: false }))
  expect(close).toHaveProperty('disabled', false)
})
