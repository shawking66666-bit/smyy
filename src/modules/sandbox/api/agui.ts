/**
 * AG-UI 协议客户端
 *
 * 端点：`POST /agui/run/{agentId}`（SSE 流式），由后端
 * agentscope-agui-spring-boot-starter 自动暴露。同一个端点同时承担 HITL resume。
 *
 * 流程：
 *   1. 前端 POST { threadId, runId, messages:[userMsg] }
 *   2. 后端 SSE 推送 RUN_STARTED / TEXT_MESSAGE_* / TOOL_CALL_* / TOOL_RESULT_*
 *      需要用户确认时，末尾是 RUN_FINISHED { outcome:{ type:'interrupt', interrupts:[...] } }
 *   3. resume 时**复用同一 (threadId, runId)**，body 带 resume:[{interruptId,status,payload}]
 *   4. 继续推送直至 RUN_FINISHED { outcome:{ type:'success' } }
 *
 * 解析是纯函数，不碰 DOM、不碰 store，便于单测。
 */

import { httpStream } from '@/modules/sandbox/api/http'
import type { AguiEvent, AguiInterrupt, AguiRunRequest } from '@/modules/sandbox/types/agui'

export type { AguiEvent }

/** 发起一次 AG-UI run（或 resume），返回原始 Response 供读流 */
export function runAgui(
  agentId: string,
  body: AguiRunRequest,
  signal?: AbortSignal,
): Promise<Response> {
  return httpStream(`/agui/run/${agentId}`, body, signal)
}

/**
 * 解析 SSE 流，每解析出一个 JSON 事件回调一次。
 *
 * 后端默认每行 `data: {...}`，也存在纯 JSON 行；统一裁掉 `data:` 前缀，
 * 跳过 `event:` / `:heartbeat` 等非 JSON 控制行。
 *
 * ⚠️ 未知事件一律静默跳过 —— 后端加新事件类型时不能把整条流打断。
 */
export async function parseAguiStream(
  response: Response,
  onEvent: (event: AguiEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  if (!response.ok || !response.body) {
    throw new Error(`请求失败（${response.status}）`)
  }

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break

      buffer += decoder.decode(value, { stream: true })

      let sep: number
      while ((sep = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, sep).trim()
        buffer = buffer.slice(sep + 1)
        if (line) processJsonLine(line, onEvent)
      }

      if (signal?.aborted) break
    }

    // 收尾：处理最后一段没有换行符的残留
    if (buffer.trim()) processJsonLine(buffer.trim(), onEvent)
  } finally {
    reader.releaseLock()
  }
}

/** 单行 → 事件（纯函数，可单测） */
export function processJsonLine(line: string, onEvent: (event: AguiEvent) => void): void {
  let jsonStr = line
  if (jsonStr.startsWith('data:')) jsonStr = jsonStr.slice(5).trim()

  // 只解析以 { 或 [ 开头的行，SSE 的 event: / : 注释行直接忽略
  const first = jsonStr.charCodeAt(0)
  if (first !== 123 /* { */ && first !== 91 /* [ */) return

  try {
    onEvent(JSON.parse(jsonStr) as AguiEvent)
  } catch {
    // 格式错误行忽略，避免整条流中断
  }
}

/** 从 run 结束事件里取中断列表（HITL） */
export function extractInterrupts(event: AguiEvent): AguiInterrupt[] {
  const outcome = event['outcome'] as { type?: string; interrupts?: AguiInterrupt[] } | undefined
  if (!outcome) return []
  if (outcome.type && outcome.type !== 'interrupt') return []
  return Array.isArray(outcome.interrupts) ? outcome.interrupts : []
}
