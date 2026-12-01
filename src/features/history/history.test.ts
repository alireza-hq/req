import { expect, it } from 'vitest'
import type { HistoryEntry } from '../storage/api'
import { filterHistory, groupHistory } from './history'

const success: HistoryEntry = {
  id: 'first',
  requestId: null,
  method: 'GET',
  url: 'https://example.test',
  executedAt: Date.UTC(2026, 8, 24, 12),
  outcome: 'completed',
  status: 200,
  durationMs: 54,
  decodedBytes: 27,
  errorCategory: null,
}
const failure: HistoryEntry = {
  ...success,
  id: 'second',
  method: 'POST',
  url: '',
  executedAt: success.executedAt + 48 * 60 * 60 * 1000,
  outcome: 'failed',
  status: null,
  decodedBytes: null,
  errorCategory: 'timeout',
}

it('filters history by method, outcome and query and groups it by execution date', () => {
  expect(filterHistory([success, failure], ' example ', '', '')).toEqual([success])
  expect(filterHistory([success, failure], '', 'POST', 'failed')).toEqual([failure])
  expect(filterHistory([success, failure], '', 'POST', 'completed')).toEqual([])
  expect([...groupHistory([failure, success]).values()]).toEqual([[failure], [success]])
})
