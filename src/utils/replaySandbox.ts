import type { HandoffCodeFile } from '@/data/runHandoff'

export interface ReplaySandboxRequest {
  type: 'smyy:replay-sandbox-open'
  version: 1
  files: HandoffCodeFile[]
  codeName: string
}

export function bindReplaySandbox(frame: HTMLIFrameElement, open: (request: ReplaySandboxRequest) => void): () => void {
  const receive = (event: MessageEvent) => {
    if (event.source !== frame.contentWindow || !isReplaySandboxRequest(event.data)) return
    // srcdoc 保持 sandbox 隔离后是 opaque origin，只能向已核对的窗口回复。
    frame.contentWindow?.postMessage({ type: 'smyy:replay-sandbox-accepted', version: 1 }, '*')
    open(event.data)
  }
  window.addEventListener('message', receive)
  return () => window.removeEventListener('message', receive)
}

function isReplaySandboxRequest(value: unknown): value is ReplaySandboxRequest {
  if (!value || typeof value !== 'object') return false
  const request = value as Record<string, unknown>
  if (request.type !== 'smyy:replay-sandbox-open' || request.version !== 1 ||
      typeof request.codeName !== 'string' || !request.codeName.endsWith('.py') ||
      !Array.isArray(request.files) || !request.files.length) return false
  const names = new Set<string>()
  for (const file of request.files) {
    if (!file || typeof file.path !== 'string' || typeof file.content !== 'string' ||
        !file.path || /[\\:\x00]/.test(file.path) ||
        file.path.split('/').some((part: string) => !part || part === '.' || part === '..') || names.has(file.path)) return false
    names.add(file.path)
  }
  return names.has(request.codeName)
}
