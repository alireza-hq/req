import { Channel, invoke, isTauri } from '@tauri-apps/api/core'
import type { ExecutionResult, ExecutionTransport } from './execution'
import { historyChanged } from '../history/revision'

export const nativeHttpAvailable = isTauri

export const nativeExecution: ExecutionTransport = {
  async start(executionId, request, receive, scope) {
    const onComplete = new Channel<ExecutionResult>((result) => {
      receive(result)
      if (scope) historyChanged()
    })
    const { context, ...historyScope } = scope ?? {}
    await invoke('start_request', {
      executionId,
      request,
      onComplete,
      scope: scope ? historyScope : undefined,
      context,
    })
  },
  cancel: (executionId) => invoke<boolean>('cancel_request', { executionId }),
}
