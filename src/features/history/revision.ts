import { create } from 'zustand'

export const useHistoryRevision = create<number>(() => 0)

export function historyChanged() {
  useHistoryRevision.setState((revision) => revision + 1)
}
