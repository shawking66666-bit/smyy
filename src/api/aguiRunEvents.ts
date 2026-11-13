import { extractInterrupts, runEventError } from '@/api/agui'
import type { AguiEvent, AguiInterrupt } from '@/types/agui'

interface RunProgress {
  textLength: number
  toolCalls: number
  lastTool: string
}

interface RunEventCallbacks {
  onEvent?: (event: AguiEvent) => void
  onProgress?: (progress: RunProgress) => void
}

interface RunEventSummary {
  text: string
  toolCalls: number
  finished: boolean
  interrupted: boolean
  pending: AguiInterrupt[]
  streamError: string
}

export function collectRunEvents(callbacks: RunEventCallbacks) {
  const summary: RunEventSummary = {
    text: '',
    toolCalls: 0,
    finished: false,
    interrupted: false,
    pending: [],
    streamError: '',
  }
  let lastTool = ''

  function onEvent(event: AguiEvent): void {
    // 实时区先消费原始事件，进度回调再收到包含该事件的摘要。
    callbacks.onEvent?.(event)
    const type = String(event['type'] ?? '')
    if (/TEXT_MESSAGE_CONTENT/i.test(type) && typeof event['delta'] === 'string') {
      summary.text += event['delta']
    }
    if (/TOOL_CALL_START|TOOL_CALL_ARGS/i.test(type)) {
      if (/TOOL_CALL_START/i.test(type)) summary.toolCalls += 1
      lastTool = toolNameOf(event) || lastTool
    }
    if (type === 'RUN_FINISHED') {
      summary.finished = true
      const outcome = event['outcome']
      if (isRecord(outcome) && outcome['type'] === 'interrupt') summary.interrupted = true
    }
    const forms = extractInterrupts(event)
    if (forms.length) {
      summary.pending = forms
      summary.interrupted = true
    }
    summary.streamError ||= runEventError(event)
    callbacks.onProgress?.({ textLength: summary.text.length, toolCalls: summary.toolCalls, lastTool })
  }

  return { summary, onEvent }
}

function toolNameOf(event: AguiEvent): string {
  for (const key of ['toolCallName', 'toolName', 'name']) {
    const value = event[key]
    if (typeof value === 'string' && value) return value
  }
  const metadata = event['metadata']
  return isRecord(metadata) && typeof metadata['toolName'] === 'string' ? metadata['toolName'] : ''
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}
