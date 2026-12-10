import type { HandoffCodeFile } from '@/data/runHandoff'

export interface ReplaySandboxRequest {
  type: 'smyy:replay-sandbox-open'
  version: 1
  files: HandoffCodeFile[]
  codeName: string
}

export type ReplayResourceKind = 'animation' | 'paper' | 'paper-preview' | 'paper-pdf-download' | 'paper-tex-download'
export interface ReplayResource {
  html?: string
  pdf?: string
  tex?: string
  texUrl?: string
}

export function bindReplayResources(frame: HTMLIFrameElement, load: (kind: ReplayResourceKind) => Promise<ReplayResource>): () => void {
  let active = true
  const receive = async (event: MessageEvent) => {
    const request = event.data
    if (event.source !== frame.contentWindow || request?.type !== 'smyy:replay-resource-request' ||
        request.version !== 1 || !['animation', 'paper', 'paper-preview', 'paper-pdf-download', 'paper-tex-download'].includes(request.kind)) return
    try {
      const resource = await load(request.kind)
      if (!active) return
      frame.contentWindow?.postMessage({ type: 'smyy:replay-resource-response', version: 1, kind: request.kind, resource }, '*')
    } catch {
      if (!active) return
      frame.contentWindow?.postMessage({ type: 'smyy:replay-resource-response', version: 1, kind: request.kind,
        error: '平台文件加载失败，请稍后重试' }, '*')
    }
  }
  window.addEventListener('message', receive)
  return () => { active = false; window.removeEventListener('message', receive) }
}

export function replayResourceFromCase(kind: ReplayResourceKind, detail: {
  animationHtml?: string | null; animationSegmentsJson?: string | null
  resultHtml?: string | null; resultFilesJson?: string | null
}, origin: string): ReplayResource {
  if (kind === 'animation') {
    const segments = detail.animationHtml ? [] : JSON.parse(detail.animationSegmentsJson || '[]')
    const html = detail.animationHtml || (Array.isArray(segments) ? segments[0]?.html : '')
    if (typeof html !== 'string' || !html.trim()) throw new Error('尚未上传可视化')
    return { html }
  }
  const parsed = JSON.parse(detail.resultFilesJson || '[]')
  if (!Array.isArray(parsed)) throw new Error('成果文件清单格式错误')
  const papers = parsed.filter(file => file && typeof file.name === 'string' &&
    (file.category || 'paper') === 'paper' && !file.supportGroup)
  const url = (file: typeof papers[number] | undefined) => {
    const value = file?.url || (file?.path ? '/case-files/' + file.path.split('/').map(encodeURIComponent).join('/') : '')
    return value ? new URL(value, origin).href : ''
  }
  const pdf = papers.find(file => /\.pdf$/i.test(file.name))
  const tex = papers.find(file => /\.tex$/i.test(file.name))
  const page = papers.find(file => /\.html?$/i.test(file.name))
  const pageUrl = url(page)
  const resource = { html: pageUrl
    ? '<iframe title="论文正文" loading="lazy" sandbox="allow-scripts" style="width:100%;height:75vh;border:0" src="' + pageUrl.replace(/&/g, '&amp;').replace(/"/g, '&quot;') + '"></iframe>'
    : page?.text || detail.resultHtml || '', pdf: url(pdf), tex: tex?.text || '', texUrl: url(tex) }
  if (!resource.html && !resource.pdf) throw new Error('尚未上传论文')
  return resource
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
