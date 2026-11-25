import { Channel, invoke, isTauri } from '@tauri-apps/api/core'
import type { ExecutionResult, ExecutionTransport } from './execution'

export const nativeHttpAvailable = isTauri

export const nativeExecution: ExecutionTransport = {
  async start(executionId, request, receive) {
    const onComplete = new Channel<ExecutionResult>(receive)
    await invoke('start_request', { executionId, request, onComplete })
  },
  cancel: (executionId) => invoke<boolean>('cancel_request', { executionId }),
}
