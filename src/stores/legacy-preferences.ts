import { isTauri } from '@tauri-apps/api/core'
import { createJSONStorage } from 'zustand/middleware'

export function legacyPreferences<State>() {
  return createJSONStorage<State>(() => ({
    getItem: (name) => localStorage.getItem(name),
    setItem: (name, value) => {
      if (!isTauri()) localStorage.setItem(name, value)
    },
    removeItem: (name) => localStorage.removeItem(name),
  }))
}
