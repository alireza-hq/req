import { useEnvironmentCatalog } from '../environments/store'
import { createRequest } from '../requests/request'
import { requestTabs } from '../requests/tabs-store'
import { storage, storageError } from '../storage/api'
import { useLocalWorkspace } from '../storage/store'
import { useWorkspace } from '../../stores/workspace'
import { importedDraft } from './api'
import type { ImportOutcome } from './api'
import { CurlDialog } from './CurlDialog'
import { ExportDialog } from './ExportDialog'
import { ImportDialog } from './ImportDialog'
import { useTransferDialog } from './store'

export function TransferDialogs() {
  const dialog = useTransferDialog((state) => state.dialog)
  const data = useLocalWorkspace((state) => state.data)
  if (!dialog || !data) return null
  const preferences = data.preferences
  const close = () => useTransferDialog.setState({ dialog: null })
  async function imported(result: ImportOutcome) {
    if (result.kind === 'draft') {
      const draft = importedDraft(result.request)
      requestTabs.getState().newTab(draft)
      const tab = requestTabs.getState().tabs.find(({ id }) => id === draft.id)
      tab?.editor.getState().markSaved(createRequest(draft.id))
      return
    }
    if (result.kind === 'skipped') return
    const previous = useLocalWorkspace.getState().data
    try {
      const next = await storage.initialize(previous?.preferences ?? preferences)
      if (useLocalWorkspace.getState().data?.activeId !== next.activeId) return
      useLocalWorkspace.setState({ data: next })
      const expanded = { ...useWorkspace.getState().expanded }
      for (const collection of next.tree.collections) {
        if (!previous?.tree.collections.some(({ id }) => id === collection.id))
          expanded[collection.id] = true
      }
      useWorkspace.setState({ expanded })
      await useEnvironmentCatalog.getState().load(next.activeId)
    } catch (error) {
      useLocalWorkspace.setState({ error: storageError(error) })
    }
  }
  switch (dialog.kind) {
    case 'import':
      return (
        <ImportDialog
          workspaces={data.workspaces}
          activeId={data.activeId}
          close={close}
          onImport={imported}
        />
      )
    case 'export':
      return <ExportDialog {...dialog} close={close} />
    case 'curl':
      return <CurlDialog target={dialog.target} close={close} />
  }
}
