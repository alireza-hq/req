import { describe, expect, it, vi } from 'vitest'
import { errorMessage, normalizeError, snapshotRequest } from './execution'
import type { ExecutionTransport } from './execution'
import { DEFAULT_EXECUTION } from './execution-settings'
import { createExecutionStore } from './execution-store'
import { createRequest } from './request'

function transportFixture() {
  const registrations: {
    id: string
    receive: Parameters<ExecutionTransport['start']>[2]
    ready: () => void
  }[] = []
  const transport: ExecutionTransport = {
    start: vi.fn(
      (id, _snapshot, receive) =>
        new Promise<void>((ready) => {
          registrations.push({ id, receive, ready })
        }),
    ),
    cancel: vi.fn(async () => true),
  }
  const registration = (index: number) => {
    const entry = registrations[index]
    if (!entry) throw new Error('Expected native registration')
    return entry
  }
  return { transport, registrations, registration }
}

const snapshot = snapshotRequest(createRequest('draft'), DEFAULT_EXECUTION)

describe('per-tab execution store', () => {
  it('rejects duplicate Send events and ignores stale results after another run starts', () => {
    const { transport, registrations, registration } = transportFixture()
    const store = createExecutionStore(transport)
    expect(store.getState().state.kind).toBe('idle')
    store.getState().send(snapshot)
    const first = registration(0)
    store.getState().send(snapshot)
    expect(registrations).toHaveLength(1)
    expect(store.getState().state).toMatchObject({ kind: 'sending', id: first.id })
    first.ready()
    first.receive({ kind: 'failed', error: { code: 'timeout' } })
    expect(store.getState().state).toMatchObject({ kind: 'failed', error: { code: 'timeout' } })

    store.getState().send(snapshot)
    const second = registration(1)
    expect(second.id).not.toBe(first.id)
    first.receive({ kind: 'cancelled' })
    expect(store.getState().state).toMatchObject({ kind: 'sending', id: second.id })
    second.ready()
    second.receive({ kind: 'cancelled' })
    expect(store.getState().state).toEqual({ kind: 'cancelled', id: second.id })
  })

  it('waits for native registration and cancels just one tab', async () => {
    const { transport, registration } = transportFixture()
    const first = createExecutionStore(transport)
    const second = createExecutionStore(transport)
    first.getState().send(snapshot)
    second.getState().send(snapshot)
    first.getState().cancel()
    expect(first.getState().state).toMatchObject({ kind: 'sending', cancelling: true })
    expect(transport.cancel).not.toHaveBeenCalled()
    registration(0).ready()
    await Promise.resolve()
    expect(transport.cancel).toHaveBeenCalledExactlyOnceWith(registration(0).id)
    registration(0).receive({ kind: 'cancelled' })
    expect(first.getState().state.kind).toBe('cancelled')
    expect(second.getState().state).toMatchObject({ kind: 'sending', id: registration(1).id })
    registration(1).ready()
    registration(1).receive({ kind: 'failed', error: { code: 'dns' } })
    expect(second.getState().state.kind).toBe('failed')
  })

  it('cancels when a tab closes during registration and drops its result', async () => {
    const { transport, registration } = transportFixture()
    const store = createExecutionStore(transport)
    store.getState().send(snapshot)
    store.getState().cancel()
    store.getState().dispose()
    const first = registration(0)
    first.ready()
    await Promise.resolve()
    first.receive({ kind: 'cancelled' })
    expect(transport.cancel).toHaveBeenCalledExactlyOnceWith(first.id)
    expect(store.getState().state.kind).toBe('idle')
  })

  it('exposes safe native failures and allows retrying a failed cancellation', async () => {
    const transport: ExecutionTransport = {
      start: vi.fn(async () => {}),
      cancel: vi
        .fn<ExecutionTransport['cancel']>()
        .mockRejectedValueOnce('unexpected')
        .mockResolvedValue(true),
    }
    const store = createExecutionStore(transport)
    store.getState().send(snapshot)
    store.getState().cancel()
    await vi.waitFor(() =>
      expect(store.getState().state).toMatchObject({ cancelling: false, cancelFailed: true }),
    )
    store.getState().cancel()
    await vi.waitFor(() => expect(transport.cancel).toHaveBeenCalledTimes(2))
  })
})

describe('request IPC snapshots', () => {
  it('preserves selected values, filters disabled rows, and captures independent request settings', () => {
    const request = createRequest('draft')
    request.method = { custom: 'PROPFIND' }
    request.url = 'http://example.test/café?q=original%20query'
    request.params = [
      { id: '1', name: 'q', value: '雪 &+', enabled: true },
      { id: '2', name: 'q', value: ' repeated ', enabled: true },
      { id: '3', name: 'q', value: 'ignored', enabled: false },
    ]
    request.headers = [{ id: '4', name: 'x-test', value: ' Hello ', enabled: true }]
    request.body = { format: 'text', content: '' }
    request.auth = { kind: 'basic', username: 'name', password: 'fixture' }
    const defaults = { ...DEFAULT_EXECUTION }
    request.execution = { timeoutMs: 1000, maxRedirects: 0, followRedirects: false }
    const serialized = snapshotRequest(request, defaults)
    const row = request.params[0]
    if (!row) throw new Error('Expected a request parameter')
    row.value = 'later update'
    request.execution.timeoutMs = 5000
    request.auth.password = 'later update'
    expect(serialized).toEqual({
      method: 'PROPFIND',
      url: 'http://example.test/café?q=original%20query',
      params: [
        { name: 'q', value: '雪 &+' },
        { name: 'q', value: ' repeated ' },
      ],
      headers: [{ name: 'x-test', value: ' Hello ' }],
      auth: { kind: 'basic', username: 'name', password: 'fixture' },
      body: { kind: 'text', content: '' },
      settings: { timeoutMs: 1000, maxRedirects: 0, followRedirects: false },
    })
    expect(snapshot.body).toEqual({ kind: 'none' })
    expect(snapshot.settings).toEqual(DEFAULT_EXECUTION)
  })

  it('does not display raw IPC errors or unexpected fields', () => {
    expect(
      errorMessage(normalizeError({ code: 'invalid_header_name', row: 2, description: 'fixture' })),
    ).toContain('Enabled header 2')
    expect(
      errorMessage(normalizeError({ code: 'unexpected', description: 'fixture secret' })),
    ).not.toContain('fixture secret')
  })
})
