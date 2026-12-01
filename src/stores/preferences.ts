import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { DEFAULT_EXECUTION, readExecutionSettings } from '../features/requests/execution-settings'
import type { ExecutionSettings } from '../features/requests/execution-settings'
import { legacyPreferences } from './legacy-preferences'

export type Theme = 'dark' | 'light'

type Preferences = {
  theme: Theme
  setTheme: (theme: Theme) => void
  execution: ExecutionSettings
  setExecution: (execution: ExecutionSettings) => void
}

export const usePreferences = create<Preferences>()(
  persist(
    (set) => ({
      theme: 'dark',
      setTheme: (theme) => set({ theme }),
      execution: DEFAULT_EXECUTION,
      setExecution: (execution) => set({ execution: readExecutionSettings(execution) }),
    }),
    {
      name: 'req.preferences',
      storage: legacyPreferences<Pick<Preferences, 'theme' | 'execution'>>(),
      partialize: ({ theme, execution }) => ({ theme, execution }),
      merge: (stored, current) => ({
        ...current,
        execution: readExecutionSettings(
          typeof stored === 'object' && stored !== null && 'execution' in stored
            ? stored.execution
            : undefined,
        ),
        theme:
          typeof stored === 'object' &&
          stored !== null &&
          'theme' in stored &&
          stored.theme === 'light'
            ? 'light'
            : 'dark',
      }),
    },
  ),
)
