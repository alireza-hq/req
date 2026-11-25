import { describe, expect, it } from 'vitest'
import { hasUnsavedChanges } from './editor-store'
import { createRequest } from './request'
import { createRequestTabsStore } from './tabs-store'

const first = createRequest('first')
const second = createRequest('second')

describe('request tabs', () => {
  it('opens saved requests once and keeps each draft and section independent', () => {
    const store = createRequestTabsStore([first, second], first)
    store
      .getState()
      .tabs[0]?.editor.getState()
      .update({ method: 'POST', url: 'https://example.com' })
    store.getState().tabs[0]?.editor.getState().selectSection('headers')
    store.getState().open(second.id)
    expect(store.getState().activeId).toBe(second.id)
    expect(store.getState().tabs[1]?.editor.getState()).toMatchObject({
      draft: second,
      section: 'params',
    })

    store.getState().open(first.id)
    expect(store.getState().tabs).toHaveLength(2)
    expect(store.getState().activeId).toBe(first.id)
    expect(store.getState().tabs[0]?.editor.getState()).toMatchObject({
      draft: { method: 'POST', url: 'https://example.com' },
      section: 'headers',
    })
  })

  it('selects an adjacent tab when closing the active tab and handles an empty workspace', () => {
    const store = createRequestTabsStore([first, second], first)
    store.getState().open(second.id)
    store.getState().newTab()
    const scratch = store.getState().activeId
    expect(scratch).toBeTruthy()

    store.getState().select(second.id)
    store.getState().close(second.id)
    expect(store.getState().activeId).toBe(scratch)
    store.getState().close(first.id)
    expect(store.getState().activeId).toBe(scratch)
    if (scratch === null) throw new Error('Expected a new request tab')
    store.getState().close(scratch)
    expect(store.getState().activeId).toBeNull()
    expect(store.getState().tabs).toEqual([])
  })

  it('clears the dirty flag after reversion or save and reopens the saved draft', () => {
    const store = createRequestTabsStore([], undefined)
    store.getState().newTab()
    const tab = store.getState().tabs[0]
    if (!tab) throw new Error('Expected a new request tab')
    const { update } = tab.editor.getState()
    const params = [{ id: 'test-param', name: 'limit', value: '5', enabled: true }]
    update({ params, auth: { kind: 'bearer', token: 'example-token' } })
    expect(hasUnsavedChanges(tab.editor.getState())).toBe(true)
    update({ params: [], auth: { kind: 'none' } })
    expect(hasUnsavedChanges(tab.editor.getState())).toBe(false)

    update({ params, body: { format: 'text', content: 'example' } })
    expect(store.getState().saveActive()?.firstSave).toBe(true)
    expect(hasUnsavedChanges(tab.editor.getState())).toBe(false)
    expect(store.getState().saveActive()?.firstSave).toBe(false)
    update({ params: params.map((row) => ({ ...row })) })
    expect(hasUnsavedChanges(tab.editor.getState())).toBe(false)

    store.getState().close(tab.id)
    store.getState().open(tab.id)
    expect(store.getState().tabs[0]?.editor.getState().draft).toMatchObject({
      params,
      body: { format: 'text', content: 'example' },
    })
  })
})
