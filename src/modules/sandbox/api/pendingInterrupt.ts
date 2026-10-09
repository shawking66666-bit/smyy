/** Pending HITL forms: register on interrupt, rehydrate after refreshing the sandbox. */
import { http } from '@/modules/sandbox/api/http'
import type { AguiInterrupt } from '@/modules/sandbox/types/agui'

const base = (agentId: string, sessionId: string) =>
  `/api/agents/${encodeURIComponent(agentId)}/sessions/${encodeURIComponent(sessionId)}/form-interrupts`

interface PendingForm {
  interruptId: string
  replyId?: string
  toolCallId: string
  toolName?: string
  toolInput?: string
  createdAt?: string
  runId?: string
}

export async function registerInterrupts(agentId: string, sessionId: string, interrupts: AguiInterrupt[], runId?: string): Promise<void> {
  await Promise.all(interrupts.map(async (interrupt) => {
    const interruptId = interrupt.id || interrupt.interruptId || ''
    const toolCallId = interrupt.toolCallId || interruptId.split(':').slice(1).join(':')
    if (!interruptId || !toolCallId) return
    const raw = interrupt.metadata?.toolInput ?? interrupt.metadata?.toolContent ?? {}
    await http.put<void>(base(agentId, sessionId), {
      interruptId,
      runId,
      toolCallId,
      replyId: interruptId.split(':')[0],
      toolName: interrupt.metadata?.toolName || '',
      toolInput: typeof raw === 'string' ? raw : JSON.stringify(raw),
      createdAt: new Date().toISOString(),
    } satisfies PendingForm)
  }))
}

export async function listPendingInterrupts(agentId: string, sessionId: string): Promise<AguiInterrupt[]> {
  const items = await http.get<PendingForm[]>(base(agentId, sessionId))
  return items.map((item) => ({
    id: item.interruptId,
    toolCallId: item.toolCallId,
    message: '运行等待确认，请完成以下表单后继续',
    metadata: { toolName: item.toolName, toolInput: item.toolInput, runId: item.runId },
  }))
}

export function clearPendingInterrupts(agentId: string, sessionId: string): Promise<void> {
  return http.delete<void>(base(agentId, sessionId))
}
