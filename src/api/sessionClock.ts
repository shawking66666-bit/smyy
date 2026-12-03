import { rawFetchWithAuth, isHomeRoute } from '@/api/http'
import { fetchAguiEvents, fetchAguiEventWatermark } from '@/api/aguiEvents'

/** 计时只使用服务端时间戳，连接成功但缺少时间信息时返回 null。 */
export async function fetchSessionClock(agentId: string, sessionId: string): Promise<number | null> {
  if (isHomeRoute()) return null
  const [response, mark] = await Promise.all([
    rawFetchWithAuth(`/api/agents/${encodeURIComponent(agentId)}/sessions/${encodeURIComponent(sessionId)}/run-status`, { timeoutMs: 5000 }),
    fetchAguiEventWatermark(sessionId),
  ])
  if (!response.ok) throw new Error(`会话状态同步失败 HTTP ${response.status}`)
  const status = await response.json()
  if (!status || typeof status.running !== 'boolean') throw new Error('会话状态响应格式不正确')
  if (mark.latest !== true || !mark.lastRunStartSequence) return null
  const [first, last] = await Promise.all([
    fetchAguiEvents(sessionId, mark.lastRunStartSequence - 1, 1),
    fetchAguiEvents(sessionId, Math.max(0, mark.nextAfterSequence - 1), 1),
  ])
  const start = Date.parse(first.events[0]?.recordedAt || '')
  const busy = status.running || status.pendingWork === true || status.backgroundBusy === true
  const end = Date.parse(busy ? response.headers.get('Date') || '' : last.events[0]?.recordedAt || '')
  return Number.isFinite(start) && Number.isFinite(end) ? Math.max(0, end - start) : null
}

export function formatSessionElapsed(ms: number | null): string {
  if (ms === null) return '--:--'
  const seconds = Math.floor(ms / 1000)
  return `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}`
}
