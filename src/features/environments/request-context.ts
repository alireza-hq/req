import { useEffect, useMemo, useState } from 'react'
import { useLocalWorkspace } from '../storage/store'
import { environmentNative } from './native'
import type { RequestPreview } from './native'
import { useEnvironmentCatalog } from './store'
import { effectiveVariables } from './template'

export function useRequestEnvironment(id: string, url: string, hideUrl: boolean) {
  const tree = useLocalWorkspace((state) => state.data?.tree)
  const catalog = useEnvironmentCatalog()
  const workspaceId = tree?.workspaceId
  const summary = tree?.requests.find((request) => request.id === id)
  const collectionId = summary?.collectionId
  const folderId = summary?.folderId
  const requestId = summary?.id ?? null
  const data = catalog.workspaceId === workspaceId ? catalog.data : null
  const environmentId = data?.activeId ?? null
  const revision = catalog.revision
  const [preview, setPreview] = useState<{ key: string; value: RequestPreview } | null>(null)
  const key = JSON.stringify([
    workspaceId,
    requestId,
    collectionId,
    folderId,
    environmentId,
    revision,
    url,
    hideUrl,
  ])
  const variables = useMemo(() => effectiveVariables(data, collectionId), [data, collectionId])

  useEffect(() => {
    if (!workspaceId) return
    let active = true
    const timer = window.setTimeout(() => {
      void environmentNative
        .preview(
          { workspaceId, requestId, hideUrl },
          { environmentId, useActiveEnvironment: !data },
          url,
        )
        .then(
          (value) => {
            if (active) setPreview({ key, value })
          },
          () => {},
        )
    }, 100)
    return () => {
      active = false
      window.clearTimeout(timer)
    }
  }, [workspaceId, requestId, environmentId, key, hideUrl, url, data, tree])

  return { workspaceId, requestId, variables, preview: preview?.key === key ? preview.value : null }
}
