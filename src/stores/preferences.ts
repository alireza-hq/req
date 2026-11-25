import { create } from 'zustand'
import { persist } from 'zustand/middleware'

export type Theme = 'dark' | 'light'

type Preferences = {
  theme: Theme
  setTheme: (theme: Theme) => void
}

export const usePreferences = create<Preferences>()(
  persist((set) => ({ theme: 'dark', setTheme: (theme) => set({ theme }) }), {
    name: 'req.preferences',
    partialize: ({ theme }) => ({ theme }),
    merge: (stored, current) => ({
      ...current,
      theme:
        typeof stored === 'object' &&
        stored !== null &&
        'theme' in stored &&
        stored.theme === 'light'
          ? 'light'
          : 'dark',
    }),
  }),
)
