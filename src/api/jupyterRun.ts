import { http, httpStream } from '@/api/http'

/**
 * Jupyter 沙箱执行客户端（对接 agents-backend-smyy 的 `/api/smyy/sandbox/**`）。
 *
 * 执行是 SSE 流式：`POST /api/smyy/sandbox/{protoId}/run`，每行 `data: {json}`，
 * 事件 `type` 为 status / stdout / stderr / result / display / error / done。
 *
 * `/api/smyy/**` 走业务 token（见 http.ts 的 channelOf），由主线登录态即可。
 */

/** 提交给内核的输入文件。encoding 为 base64 时 content 直接解码，否则按 UTF-8 落盘。 */
export interface JupyterSourceFile {
  path: string
  content: string
  encoding?: 'utf8' | 'base64'
}

/** 后端推送的单条事件。字段宽松，未知事件由调用方忽略。 */
export interface JupyterEvent {
  type: string
  text?: string
  data?: Record<string, unknown>
  status?: string
  ename?: string
  evalue?: string
  traceback?: string[]
  executionCount?: number
  outputs?: string[]
}

const base = (protoId: string): string => `/api/smyy/sandbox/${encodeURIComponent(protoId)}`

/** 发起一次执行，返回原始 Response 供读流。 */
export function runJupyter(
  protoId: string,
  body: { code: string; path?: string; files?: JupyterSourceFile[] },
  signal?: AbortSignal,
): Promise<Response> {
  return httpStream(`${base(protoId)}/run`, body, signal)
}

/** 中断当前会话正在执行的任务。 */
export function interruptJupyter(protoId: string): Promise<unknown> {
  return http.post(`${base(protoId)}/interrupt`)
}

/** 释放会话内核（重建执行环境）。 */
export function resetJupyter(protoId: string): Promise<unknown> {
  return http.post(`${base(protoId)}/reset`)
}

function dispatchLine(line: string, onEvent: (event: JupyterEvent) => void): void {
  const payload = line.startsWith('data:') ? line.slice(5).trim() : line
  if (!payload || payload.startsWith(':') || payload.startsWith('event:')) return
  try {
    onEvent(JSON.parse(payload) as JupyterEvent)
  } catch {
    /* 非 JSON 控制行忽略 */
  }
}

/**
 * 解析 SSE 流，每解析出一条 JSON 事件回调一次。
 *
 * 与 `parseAguiStream` 同思路：裁 `data:` 前缀、跳过控制行、未知事件不打断整条流；
 * 额外保留空行/半行缓冲，避免事件被截断。
 */
export async function parseJupyterStream(
  response: Response,
  onEvent: (event: JupyterEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  if (!response.ok || !response.body) {
    throw new Error(`请求失败（${response.status}）`)
  }
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  const cancelled = (): DOMException => new DOMException('运行已停止', 'AbortError')
  const onAbort = (): void => {
    void reader.cancel().catch(() => {})
  }
  signal?.addEventListener('abort', onAbort, { once: true })
  try {
    for (;;) {
      if (signal?.aborted) throw cancelled()
      const { done, value } = await reader.read()
      if (signal?.aborted) throw cancelled()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let index: number
      while ((index = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, index).replace(/\r$/, '').trim()
        buffer = buffer.slice(index + 1)
        if (line) dispatchLine(line, onEvent)
      }
    }
    const tail = buffer.trim()
    if (tail) dispatchLine(tail, onEvent)
  } finally {
    signal?.removeEventListener('abort', onAbort)
  }
}
