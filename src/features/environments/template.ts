import type { EnvironmentState } from './native'

export type VariableHint = { name: string; source: string; available: boolean }

export const variableExpressions = (value: string) =>
  value.matchAll(/\{\{\s*([A-Za-z0-9_.-]{1,80})\s*\}\}/g)

export function variablePrefix(value: string) {
  return /\{\{\s*([A-Za-z0-9_.-]*)$/.exec(value)
}

export function effectiveVariables(
  data: EnvironmentState | null,
  collectionId?: string,
): VariableHint[] {
  if (!data) return []
  const definitions = new Map<
    string,
    { source: string; variable: EnvironmentState['variables'][number] }
  >()
  for (const kind of ['global', 'collection', 'environment']) {
    for (const variable of data.variables) {
      if (!variable.enabled || variable.scope.kind !== kind) continue
      if (variable.scope.kind === 'collection' && variable.scope.id !== collectionId) continue
      if (variable.scope.kind === 'environment' && variable.scope.id !== data.activeId) continue
      const source =
        variable.scope.kind === 'global'
          ? 'Workspace globals'
          : variable.scope.kind === 'collection'
            ? 'Collection'
            : (data.environments.find(({ id }) => id === data.activeId)?.name ?? 'Environment')
      definitions.set(variable.name, { source, variable })
    }
  }
  function available(name: string, stack: string[]): boolean {
    const entry = definitions.get(name)
    if (!entry?.variable.hasValue || stack.includes(name) || stack.length === 16) return false
    if (entry.variable.secret) return true
    return [...variableExpressions(entry.variable.value ?? '')].every((match) => {
      const nested = match[1]
      return nested !== undefined && available(nested, [...stack, name])
    })
  }
  return [...definitions]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([name, { source }]) => ({ name, source, available: available(name, []) }))
}
