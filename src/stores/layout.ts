import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { legacyPreferences } from './legacy-preferences'

export const SIDEBAR_WIDTH = { min: 180, max: 390, default: 252 }
export const REQUEST_PERCENT = { min: 30, max: 70, default: 51 }

export function clamp(value: unknown, bounds: { min: number; max: number; default: number }) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return bounds.default
  return Math.min(bounds.max, Math.max(bounds.min, Math.round(value)))
}

type Layout = {
  sidebarWidth: number
  requestPercent: number
  setSidebarWidth: (value: number) => void
  setRequestPercent: (value: number) => void
}

export const useLayout = create<Layout>()(
  persist(
    (set) => ({
      sidebarWidth: SIDEBAR_WIDTH.default,
      requestPercent: REQUEST_PERCENT.default,
      setSidebarWidth: (value) => set({ sidebarWidth: clamp(value, SIDEBAR_WIDTH) }),
      setRequestPercent: (value) => set({ requestPercent: clamp(value, REQUEST_PERCENT) }),
    }),
    {
      name: 'req.layout',
      storage: legacyPreferences<Pick<Layout, 'sidebarWidth' | 'requestPercent'>>(),
      partialize: ({ sidebarWidth, requestPercent }) => ({ sidebarWidth, requestPercent }),
      merge: (stored, current) => {
        if (typeof stored !== 'object' || stored === null) return current
        return {
          ...current,
          sidebarWidth: clamp(
            'sidebarWidth' in stored ? stored.sidebarWidth : undefined,
            SIDEBAR_WIDTH,
          ),
          requestPercent: clamp(
            'requestPercent' in stored ? stored.requestPercent : undefined,
            REQUEST_PERCENT,
          ),
        }
      },
    },
  ),
)
