import { create } from 'zustand'
import type { CurlTarget, ExportFormat } from './api'

export type TransferDialog =
  | { kind: 'import' }
  | { kind: 'curl'; target: CurlTarget }
  | {
      kind: 'export'
      title: string
      workspaceId: string
      entity: string | null
      formats: ExportFormat[]
    }

export const useTransferDialog = create<{ dialog: TransferDialog | null }>(() => ({ dialog: null }))

export function openTransfer(dialog: TransferDialog) {
  useTransferDialog.setState({ dialog })
}
