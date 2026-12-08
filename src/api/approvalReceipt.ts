import { fetchAguiEvents } from '@/api/aguiEvents'
import type { AguiEvent } from '@/types/agui'

/** plan_exit 的实际执行结果才证明审批已消费，RUN_STARTED 也可能紧接契约错误。 */
export function isApprovalResult(event: AguiEvent, interruptId: string, approved: boolean): boolean {
  const toolCallId = interruptId.slice(interruptId.indexOf(':') + 1)
  if (event.type !== 'TOOL_CALL_RESULT' || event.toolCallId !== toolCallId) return false
  const content = event.content ?? event.result
  const text = typeof content === 'string' ? content : JSON.stringify(content ?? '')
  return approved
    ? event.isError !== true && /\bPlan approved\b/.test(text)
    : /Permission denied by user/.test(text)
}

/** 只核对受理事实，正文仍由原 SSE/会话跟随消费，避免两路重放同一段输出。 */
export async function recoverApprovalReceipt(options: {
  threadId: string
  runId: string
  interruptId: string
  approved: boolean
  afterSequence: number
  signal: AbortSignal
  onAccepted: () => void
}): Promise<void> {
  const { threadId, runId, interruptId, approved, signal, onAccepted } = options
  let cursor = options.afterSequence
  let matchingRun = false
  while (!signal.aborted) {
    try {
      const page = await fetchAguiEvents(threadId, cursor, 500, signal)
      if (signal.aborted) return
      for (const item of page.events ?? []) {
        if (item.eventSequence <= cursor) continue
        const event = item.payload
        const eventRun = event.runId ?? item.runId
        if (event.type === 'RUN_STARTED') {
          const input = event.input as { resume?: Array<{ interruptId?: string; status?: string; payload?: { approved?: boolean } }> } | undefined
          matchingRun = eventRun === runId && !!input?.resume?.some(answer =>
            answer.interruptId === interruptId && answer.status === 'resolved' && answer.payload?.approved === approved)
        }
        if (!matchingRun || (eventRun != null && eventRun !== runId)) continue
        if (event.type === 'RUN_ERROR') return
        if (isApprovalResult(event, interruptId, approved)) {
          onAccepted()
          return
        }
        if (event.type === 'RUN_FINISHED') matchingRun = false
      }
      cursor = Math.max(cursor, page.nextAfterSequence ?? cursor)
    } catch {
      // 暂时读不到落库事件时保留游标，原 SSE 继续工作。
    }
    if (signal.aborted) return
    await new Promise<void>(resolve => {
      const finish = (): void => {
        clearTimeout(timer)
        signal.removeEventListener('abort', finish)
        resolve()
      }
      const timer = setTimeout(finish, 2000)
      signal.addEventListener('abort', finish, { once: true })
    })
  }
}
