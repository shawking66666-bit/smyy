import { loadCaseVideoPoster, cancelCaseVideoPoster } from '@/utils/caseVideoPoster'
import type { CaseVideoFile } from '@/api/outsourcedCases'
import { esc } from '../shared/dom'

export function renderCaseVideo(file: CaseVideoFile | null | undefined): string {
  if (!file) return ''
  return '<div class="card case-video-card">' +
    '<div class="card-b"><div class="case-video-stage">' +
    '<video width="1280" height="720" controlsList="nodownload" playsinline preload="none" aria-label="案例讲解视频"></video>' +
    '<button type="button" class="case-video-start" aria-label="播放讲解视频">' +
    '<svg aria-hidden="true" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="m8 5 11 7-11 7z"/></svg>' +
    '</button></div>' +
    '<p class="case-video-error" role="status" hidden>视频加载失败或编码不受支持 请检查网络后重试</p>' +
    '</div></div>'
}

export function wireCaseVideo(panel: HTMLElement, file: CaseVideoFile): void {
  const video = panel.querySelector('video')!
  const start = panel.querySelector<HTMLButtonElement>('.case-video-start')!
  const error = panel.querySelector<HTMLElement>('.case-video-error')!
  loadCaseVideoPoster(video, start, '/case-files/' + file.path.split('/').map(encodeURIComponent).join('/'))
  start.onclick = () => {
    error.hidden = true
    start.hidden = true
    video.controls = true
    // No src exists before this user gesture, even on browsers that ignore preload.
    if (!video.getAttribute('src')) {
      video.src = file.url || '/case-files/' + file.path.split('/').map(encodeURIComponent).join('/')
    }
    void video.play().catch(() => {
      error.hidden = false
      start.hidden = false
    })
  }
  video.onerror = () => {
    error.hidden = false
    start.hidden = false
    video.removeAttribute('src')
    video.load()
  }
}

/**
 * 离开详情时释放视频缓冲。
 *
 * 只 pause 会保留已解码的媒体数据；用户看过大视频再回首页，内存还挂在那。
 * 下次进详情会重新渲染播放按钮，这里同步恢复按钮状态即可。
 */
export function releaseCaseVideo(panel: HTMLElement | null | undefined): void {
  const video = panel?.querySelector('video')
  if (!panel || !video) return
  cancelCaseVideoPoster(video)
  if (!video.getAttribute('src')) return
  video.pause()
  video.removeAttribute('src')
  video.load()
  const start = panel.querySelector<HTMLButtonElement>('.case-video-start')
  if (start) start.hidden = false
  const error = panel.querySelector<HTMLElement>('.case-video-error')
  if (error) error.hidden = true
}
