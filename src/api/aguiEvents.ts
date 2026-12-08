import { http } from '@/api/http'
import type { AguiEvent } from '@/types/agui'

export interface AguiEventPage {
  sessionId: string
  count: number
  nextAfterSequence: number
  events: Array<{ eventSequence: number; eventType?: string; runId?: string; recordedAt?: string; payload: AguiEvent }>
}
export interface AguiEventWatermark { sessionId: string; nextAfterSequence: number; lastRunStartSequence?: number; latest?: boolean }
export function fetchAguiEventWatermark(sessionId: string, signal?: AbortSignal): Promise<AguiEventWatermark> {
  return http.get('/api/agui-events', { sessionId, latest: 'true' }, { timeoutMs: 5000, signal })
}
export function fetchAguiEvents(sessionId: string, afterSequence: number, limit = 500, signal?: AbortSignal): Promise<AguiEventPage> {
  return http.get('/api/agui-events', { sessionId, afterSequence: String(afterSequence), limit: String(limit) }, { timeoutMs: 5000, signal })
}

/** 刷新后只读接回最近一轮；游标仅在事件已交付后推进，临时断网继续重试。 */
export async function recoverAguiEvents(sessionId: string, opts: {
  isStopped: () => boolean
  onEvents: (events: AguiEvent[]) => void
  onSync: () => Promise<void>
}, intervalMs = 2000): Promise<void> {
  let cursor: number | null = null
  // 转录和事件分别推进，事件接口卡住时仍能接回已落库的消息。
  const sync = async (): Promise<void> => {
    while (!opts.isStopped()) {
      try { await opts.onSync() } catch { /* 下轮重试。 */ }
      if (!opts.isStopped()) await new Promise<void>(resolve => window.setTimeout(resolve, intervalMs))
    }
  }
  const syncing = sync()
  try {
    while (!opts.isStopped()) {
      try {
        if (cursor === null) {
          const mark = await fetchAguiEventWatermark(sessionId)
          if (opts.isStopped()) return
          if (mark.latest === true) cursor = Math.max(0, (mark.lastRunStartSequence || 1) - 1)
        }
        let more = cursor !== null
        while (more && !opts.isStopped()) {
          const page = await fetchAguiEvents(sessionId, cursor!)
          if (opts.isStopped()) return
          const items = (page.events ?? []).filter(item => item.eventSequence > cursor!)
          opts.onEvents(items.map(item => item.payload))
          const next: number = page.nextAfterSequence ?? cursor!
          more = items.length > 0 && next > cursor!
          cursor = Math.max(cursor!, next)
        }
      } catch { /* 保留游标，下轮恢复；不触发任何新 run。 */ }
      if (!opts.isStopped()) await new Promise<void>(resolve => window.setTimeout(resolve, intervalMs))
    }
  } finally {
    await syncing
  }
}
/** SSE 收尾后跟随 Java 后台仍在落库的事件；不可用时静默降级到产物轮询。 */
export async function followAguiEvents(sessionId: string, afterSequence: number, onEvent: (event: AguiEvent) => void, isStopped: () => boolean, intervalMs = 2000): Promise<void> {
  let cursor = afterSequence
  while (!isStopped()) {
    try {
      const page = await fetchAguiEvents(sessionId, cursor)
      if (isStopped()) return
      for (const item of page.events ?? []) if (item?.payload && typeof item.payload === 'object') onEvent(item.payload)
      cursor = page.nextAfterSequence ?? cursor
    } catch { /* 保留游标，下一轮继续接收。 */ }
    if (!isStopped()) await new Promise<void>((resolve) => window.setTimeout(resolve, intervalMs))
  }
}

