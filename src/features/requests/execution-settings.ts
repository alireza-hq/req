export type ExecutionSettings = {
  timeoutMs: number
  followRedirects: boolean
  maxRedirects: number
}

export const DEFAULT_EXECUTION: ExecutionSettings = {
  timeoutMs: 30_000,
  followRedirects: true,
  maxRedirects: 10,
}

export const MAX_TIMEOUT_SECONDS = 600
export const MAX_REDIRECTS = 30

export function readExecutionSettings(value: unknown): ExecutionSettings {
  if (typeof value !== 'object' || value === null) return DEFAULT_EXECUTION
  const timeout = 'timeoutMs' in value ? value.timeoutMs : undefined
  const redirects = 'maxRedirects' in value ? value.maxRedirects : undefined
  return {
    timeoutMs:
      typeof timeout === 'number' &&
      Number.isInteger(timeout) &&
      timeout >= 1 &&
      timeout <= MAX_TIMEOUT_SECONDS * 1000
        ? timeout
        : DEFAULT_EXECUTION.timeoutMs,
    followRedirects:
      'followRedirects' in value && typeof value.followRedirects === 'boolean'
        ? value.followRedirects
        : DEFAULT_EXECUTION.followRedirects,
    maxRedirects:
      typeof redirects === 'number' &&
      Number.isInteger(redirects) &&
      redirects >= 0 &&
      redirects <= MAX_REDIRECTS
        ? redirects
        : DEFAULT_EXECUTION.maxRedirects,
  }
}
