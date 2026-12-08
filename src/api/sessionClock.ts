import { rawFetchWithAuth, isHomeRoute } from '@/api/http'
import { fetchAguiEvents, fetchAguiEventWatermark } from '@/api/aguiEvents'
import { fetchSessionTranscript, sessionHasWork, type SessionRunStatus } from '@/api/session'

export interface SessionClockSnapshot {
  elapsedMs: number | null
  busy: boolean | null
  runStartSeq: number | null
}

function needsLiveRunCheck(status: SessionRunStatus): boolean {
  const hasBgTasks = Array.isArray(status.backgroundTasks) && status.backgroundTasks.length > 0
  return status.running === true
    && status.backgroundBusy === false
    && status.pendingWork !== true
    && !hasBgTasks
    && status.sealed !== true
}

/** 结合服务端运行口径、AG-UI 尾事件与转录活跃态获取最近一轮耗时与忙闲状态。 */
export async function fetchSessionClockDetailed(agentId: string, sessionId: string): Promise<SessionClockSnapshot> {
  if (isHomeRoute()) return { elapsedMs: null, busy: false, runStartSeq: null }
  const [response, mark] = await Promise.all([
    rawFetchWithAuth(`/api/agents/${encodeURIComponent(agentId)}/sessions/${encodeURIComponent(sessionId)}/run-status`, { timeoutMs: 5000 }),
    fetchAguiEventWatermark(sessionId),
  ])
  if (!response.ok) throw new Error(`会话状态同步失败 HTTP ${response.status}`)
  const status = await response.json() as SessionRunStatus
  if (!status || typeof status.running !== 'boolean') throw new Error('会话状态响应格式不正确')

  if (mark.latest !== true || !mark.lastRunStartSequence) {
    let liveRun: boolean | undefined
    if (needsLiveRunCheck(status)) {
      const transcript = await fetchSessionTranscript(agentId, sessionId, { limit: 1 }).catch(() => null)
      if (typeof transcript?.running === 'boolean') liveRun = transcript.running
    }
    return {
      elapsedMs: null,
      busy: sessionHasWork(status, liveRun),
      runStartSeq: null,
    }
  }

  const [first, last] = await Promise.all([
    fetchAguiEvents(sessionId, mark.lastRunStartSequence - 1, 1),
    fetchAguiEvents(sessionId, Math.max(0, mark.nextAfterSequence - 1), 1),
  ])
  const start = Date.parse(first.events[0]?.recordedAt || '')
  const lastEvent = last.events[0]
  const lastType = lastEvent?.eventType || lastEvent?.payload?.type
  const runEnded = lastType === 'RUN_FINISHED' || lastType === 'RUN_ERROR'

  let liveRun: boolean | undefined
  if (!runEnded && needsLiveRunCheck(status)) {
    const transcript = await fetchSessionTranscript(agentId, sessionId, { limit: 1 }).catch(() => null)
    if (typeof transcript?.running === 'boolean') liveRun = transcript.running
  }

  const hasBgTasks = Array.isArray(status.backgroundTasks) && status.backgroundTasks.length > 0
  const busy = runEnded && status.running === true && status.backgroundBusy === false && status.pendingWork !== true && !hasBgTasks
    ? false
    : sessionHasWork(status, liveRun)
  const isBusy = busy === true
  const end = Date.parse(isBusy ? response.headers.get('Date') || '' : lastEvent?.recordedAt || '')
  const elapsedMs = Number.isFinite(start) && Number.isFinite(end) ? Math.max(0, end - start) : null
  return {
    elapsedMs,
    busy,
    runStartSeq: mark.lastRunStartSequence,
  }
}

/** 计时只使用服务端时间戳，连接成功但缺少时间信息时返回 null。 */
export async function fetchSessionClock(agentId: string, sessionId: string): Promise<number | null> {
  const snapshot = await fetchSessionClockDetailed(agentId, sessionId)
  return snapshot.elapsedMs
}

export function formatSessionElapsed(ms: number | null): string {
  if (ms === null) return '--:--'
  const seconds = Math.floor(ms / 1000)
  return `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}`
}
