import { esc } from '../shared/dom'
import { withDeckCss } from '@/styles/embedCss'

type AnimationSegment = { label?: string; html: string }

export const caseAnimationSandbox = 'allow-scripts allow-forms allow-downloads'

export function caseAnimationFrameHtml(html: string) {
  return withDeckCss(html)
}

export function caseAnimationFrameUrl(html: string) {
  return 'data:text/html;charset=utf-8,' + encodeURIComponent(caseAnimationFrameHtml(html))
}

export function readCaseAnimationSegments(json: string | null) {
  try {
    const parsed: unknown = JSON.parse(json || '[]')
    if (Array.isArray(parsed)) {
      return parsed.filter((part): part is AnimationSegment => typeof part?.html === 'string' && !!part.html.trim())
    }
  } catch {
    // Single-file cases still use animationHtml when the segment list is unavailable.
  }
  return []
}

export function renderCaseAnimationViewer(segments: AnimationSegment[], fallbackHtml: string) {
  const initial = segments[0]?.html || fallbackHtml
  if (!initial) return ''
  const tabs = segments.map((segment, index) =>
    '<button type="button" class="case-anim-tab" aria-pressed="' + (index === 0) +
    '" data-case-anim="' + index + '">' + esc(segment.label || '第 ' + (index + 1) + ' 段') + '</button>',
  ).join('')
  return '<div class="card case-animation-card">' +
    '<div class="card-b case-animation-viewer">' +
    '<div class="case-animation-bar">' +
    (segments.length > 1 ? '<div class="case-animation-tabs" role="group" aria-label="可视化章节">' + tabs + '</div>' : '') +
    '<button type="button" class="btn-ghost case-animation-fullscreen" data-case-anim-fullscreen>全屏</button></div>' +
    '<dialog open class="case-animation-stage" aria-label="可视化演示">' +
    '<button type="button" class="btn-ghost case-animation-exit">退出全屏</button>' +
    '<iframe class="case-animation-frame" title="可视化演示" loading="lazy" referrerpolicy="no-referrer" sandbox="' +
    (segments.length ? caseAnimationSandbox : 'allow-scripts') + '" srcdoc="' + esc(caseAnimationFrameHtml(initial)) +
    '"></iframe></dialog></div></div>'
}

export function wireCaseAnimationViewer(panel: HTMLElement, segments: AnimationSegment[]) {
  const frame = panel.querySelector<HTMLIFrameElement>('.case-animation-frame')
  const tabs = Array.from(panel.querySelectorAll<HTMLButtonElement>('[data-case-anim]'))
  tabs.forEach((tab, index) => tab.addEventListener('click', () => {
    if (!frame || tab.getAttribute('aria-pressed') === 'true') return
    frame.srcdoc = caseAnimationFrameHtml(segments[index].html)
    for (const button of tabs) button.setAttribute('aria-pressed', String(button === tab))
  }))
  const fullscreen = panel.querySelector<HTMLButtonElement>('[data-case-anim-fullscreen]')
  const stage = panel.querySelector<HTMLDialogElement>('.case-animation-stage')
  if (fullscreen && stage) {
    fullscreen.addEventListener('click', () => {
      stage.removeAttribute('open')
      stage.showModal()
    })
    stage.querySelector('.case-animation-exit')?.addEventListener('click', () => stage.close())
    stage.addEventListener('close', () => {
      stage.show()
      fullscreen.focus({ preventScroll: true })
    })
  }
}
