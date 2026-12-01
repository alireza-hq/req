import type { HistoryEntry } from '../storage/api'

export function filterHistory(
  entries: HistoryEntry[],
  query: string,
  method: string,
  outcome: string,
) {
  const normalized = query.trim().toLowerCase()
  return entries.filter(
    (entry) =>
      (!method || entry.method === method) &&
      (!outcome || entry.outcome === outcome) &&
      `${entry.method} ${entry.url} ${entry.status ?? entry.outcome}`
        .toLowerCase()
        .includes(normalized),
  )
}

export function groupHistory(entries: HistoryEntry[]) {
  const formatter = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
  const grouped = new Map<string, HistoryEntry[]>()
  for (const entry of entries) {
    const date = formatter.format(entry.executedAt)
    const group = grouped.get(date) ?? []
    group.push(entry)
    grouped.set(date, group)
  }
  return grouped
}
