/**
 * 产物卡（Step3）—— 把智能体的**全部**产物列进工作台对话区
 *
 * 数据来源是既有的产物树接口（`sandbox/api/artifact.ts` 的 fetchArtifactTree →
 * 后端 `SessionArtifactController`）。它本来就把**本会话 + 全部子会话**的
 * `artifacts/` 合并成一棵树，所以「全部产物」这件事后端早就做完了 —— 这里只补 UI。
 *
 * 三条设计约束：
 *   ① **会话坐标在挂载那一刻冻结**（`caseId` 由桥接层传进来）。切到别的任务后
 *      再点刷新，读的仍是这张卡所属那道题的会话 —— 否则会读到「当前任务」的产物，
 *      出现「A 的卡里长出 B 的文件」这种错。
 *   ② **用只读的 thread 访问器**（`threadIdsForCase`），不碰 `threadIdOf` ——
 *      后者会顺手把 caseId 写进映射表并生成一条新会话，只是看一眼产物不该建会话。
 *   ③ **失败如实说**（没读到清单 / 后端不可用），不把「读不到」画成「没有产物」。
 */

import { ApiError } from '@/api/http'
import { fetchArtifactContent, fetchArtifactObjectUrl, fetchArtifactTree } from '@/api/artifact'
import { AGENT_ID } from '@/config'
import { status as analysisStatus, threadIdsForCase } from '@/stores/analysis'
import { subscribeSessionActivity } from '@/stores/notifyStream'
import { canExportWord, exportDocLocal, docNameOf, imageArtifactPath } from '../docExport'
import { saveBlob } from '@/api/exportDoc'

import { ARTIFACT_FILTERS, ensureArtifactStyle, esc, flattenFiles, isAnimationArchive, wallHTML, type ArtifactFilter, type WallState } from './render'
import { isMarkdownArtifact } from './file'
import { resolveQuestionAnalyses } from './questionAnalysis'
import { documentRoleOf, findCompanionPdf } from './document'
import { updateArtifactWall } from './wallDom'

/** 每张卡一份状态（容器是 key，节点回收则状态跟着走） */
interface View extends WallState {
  /** 这张卡属于哪个会话（挂载时冻结） */
  caseId: string
}

/** 产物栏自动刷新间隔：5 分钟 */
export const ARTIFACT_AUTO_REFRESH_MS = 5 * 60 * 1000

const views = new WeakMap<HTMLElement, View>()
/** 最近一次挂载的容器 */
let mounted: HTMLElement | null = null
let stopWatching: (() => void) | null = null

function viewOf(box: HTMLElement, caseId: string): View {
  let v = views.get(box)
  if (!v) {
    v = { caseId, files: [], loading: false, loaded: false, error: '' }
    views.set(box, v)
  } else if (caseId && caseId !== v.caseId) {
    // 换题：旧清单属于上一道题，先清空再拉，避免串味
    v.caseId = caseId
    v.files = []
    v.loaded = false
    v.error = ''
    v.directoriesOnly = false
  }
  return v
}

function paint(box: HTMLElement, v: View): void {
  ensureArtifactStyle()
  v.generating = analysisStatus() === 'running'
  const workflowOpen = box.querySelector<HTMLDetailsElement>('.art-workflow')?.open ?? false
  box.dataset.caseId = v.caseId
  if (typeof (box as Partial<HTMLElement>).replaceChildren === 'function') updateArtifactWall(box, wallHTML(v))
  else box.innerHTML = wallHTML(v)
  const workflow = box.querySelector<HTMLDetailsElement>('.art-workflow')
  if (workflow) workflow.open = workflowOpen
}

/**
 * 这道题的**主会话** threadId。
 *
 * 只取第一个（主会话）是刻意的：单问深挖那几个 `-qN` 会话是前端另开的、
 * 不在框架的 spawn registry 里，产物树接口不会把它们的子会话合并进来 ——
 * 也就是说**主会话那棵树里本来就没有它们**，多取几个也没用。
 */
export function sessionThreadFor(caseId: string): string {
  if (!caseId) return ''
  return threadIdsForCase(caseId)[0] ?? ''
}

/** 挂上这张卡（传 null 卸载）。caseId 为空时先画空态，刷新时再按参数补 */
export function artifactMount(el: HTMLElement | null, caseId = ''): void {
  stopWatching?.()
  stopWatching = null
  mounted = el
  if (!el) return
  const v = viewOf(el, caseId)
  paint(el, v)
  const onFilter = (event: MouseEvent) => {
    const button = (event.target as Element).closest<HTMLElement>('[data-art-filter]')
    const key = button?.dataset.artFilter
    if (!key || !el.contains(button) || !Object.prototype.hasOwnProperty.call(ARTIFACT_FILTERS, key)) return
    v.filter = key as ArtifactFilter
    paint(el, v)
  }
  el.addEventListener('click', onFilter)
  const refresh = () => {
    if (el.isConnected && !document.hidden) {
      void artifactRefresh(el, v.caseId).then(() => el.dispatchEvent(new Event('artifacts-refreshed')))
    }
  }
  const unsubscribe = subscribeSessionActivity((activity) => {
    if (activity.reason === 'run-finished' && activity.sessionId === sessionThreadFor(v.caseId)) refresh()
  })
  const onVisible = () => { if (!document.hidden) refresh() }
  document.addEventListener('visibilitychange', onVisible)
  const timer = setInterval(() => {
    if (!el.isConnected) {
      stopWatching?.()
      stopWatching = null
      return
    }
    const view = typeof el.closest === 'function' ? el.closest('.view') : null
    if (view && !view.classList.contains('on')) return
    if (!document.hidden && !v.loading && sessionThreadFor(v.caseId)) refresh()
  }, ARTIFACT_AUTO_REFRESH_MS)
  stopWatching = () => {
    clearInterval(timer)
    unsubscribe()
    document.removeEventListener('visibilitychange', onVisible)
    el.removeEventListener('click', onFilter)
  }
}

/** 清掉某个容器的记录（换题、退出工作台） */
export function artifactReset(el?: HTMLElement | null): void {
  const box = el ?? mounted
  if (!box) return
  if (box === mounted) {
    stopWatching?.()
    stopWatching = null
    mounted = null
  }
  views.delete(box)
  box.innerHTML = ''
}

/**
 * 拉一次产物树并重画。
 *
 * **不轮询**（2026-10-09 用户拍板「跑完自动刷一次 + 手动刷新」）：
 * 智能体写产物要二三十分钟，逐秒轮询只是白打接口；跑完那一次由桥接层触发，
 * 之后用户想看新的就点卡上的「刷新」。
 */
export function artifactRefresh(el?: HTMLElement | null, caseId = ''): Promise<void> {
  const box = el ?? mounted
  if (!box) return Promise.resolve()

  const v = viewOf(box, caseId)
  const threadId = sessionThreadFor(v.caseId)
  if (!AGENT_ID || !threadId) {
    v.loading = false
    if (AGENT_ID && v.caseId && analysisStatus() === 'running') {
      v.error = ''
      paint(box, v)
      return Promise.resolve()
    }
    v.error = v.caseId ? '这道题的会话还没在后端建立，暂时读不到产物' : '还没有会话（先在首页发一次题）'
    paint(box, v)
    return Promise.resolve()
  }

  v.loading = true
  v.error = ''
  paint(box, v)

  return fetchArtifactTree(AGENT_ID, threadId)
    .then(async (nodes) => {
      const files = flattenFiles(nodes)
      v.directoriesOnly = nodes.length > 0 && files.length === 0
      v.files = await resolveQuestionAnalyses(files, async path =>
        (await fetchArtifactContent(AGENT_ID, threadId, path)).content)
      v.loaded = true
      v.loading = false
      v.error = ''
      paint(box, v)
    })
    .catch((e: unknown) => {
      v.loading = false
      v.error = e instanceof ApiError && e.status === 404 && analysisStatus() === 'running'
        ? ''
        : (e instanceof Error ? e.message : String(e))
      paint(box, v)
    })
}

/* ── 预览 ───────────────────────────────────────────────────────────────── */

export interface ArtifactPreview {
  title: string
  sub: string
  html: string
  /** 文件在原会话里的路径 —— 抽屉的「下载」按它取字节，没路径（如报告卡）就不给下载 */
  path: string
  pdfPath?: string
  caseId?: string
  dispose?: () => void
}

/** 后端内容接口在二进制 / 超限 / 非 UTF-8 时**不抛错**，只把内容置空并给 reason */
interface ContentEnvelope {
  path?: string
  content?: string | null
  reason?: string | null
}

function noteHTML(text: string): string {
  return '<div class="art-pv-note">' + esc(text) + '</div>'
}

/**
 * 可当图片预览的扩展名。
 *
 * 与后端的二进制名单（`SessionArtifactController.BINARY_EXT`）不冲突：那边决定的只是
 * 「`/content` 不给文本」，图片实际内容走 `/download` 取字节，两条路互不干扰。
 */
const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp|svg)$/i

/** 取一个产物文件的预览（标题 / 副标题 / 正文 HTML）—— 二进制与超限也返回卡片，只是写明原因 */
export async function artifactPreview(
  path: string,
  el?: HTMLElement | null,
  caseId = '',
): Promise<ArtifactPreview | null> {
  ensureArtifactStyle()
  const box = el ?? mounted
  const v = box ? viewOf(box, caseId) : null
  const threadId = sessionThreadFor(v?.caseId ?? caseId)
  if (!AGENT_ID || !threadId) return null

  const name = path.slice(path.lastIndexOf('/') + 1) || path
  const isWord = /\.docx?$/i.test(path)
  let pdfPath: string | undefined
  if (isWord || canExportWord(path)) {
    const files = v?.loaded ? v.files : await fetchArtifactTree(AGENT_ID, threadId).then(flattenFiles).catch(() => [])
    pdfPath = findCompanionPdf(path, files)?.path
  }
  const preview = { title: name, sub: path, path, caseId: v?.caseId ?? caseId, pdfPath }

  if (isAnimationArchive(path)) {
    return { ...preview, html: noteHTML('下载并解压整套动画，再打开全局档切换各章。') }
  }

  if (isWord) {
    const note = pdfPath ? 'Word 文件可下载后查看' : '当前没有同版本 PDF，可请智能体将这份 Word 转为 PDF'
    return { ...preview, html: noteHTML(note) }
  }

  if (/\.pdf$/i.test(path)) {
    try {
      const url = await fetchArtifactObjectUrl(AGENT_ID, threadId, path)
      return { ...preview, html: '<iframe class="art-pv-pdf" title="PDF 预览" src="' + esc(url) + '"></iframe>', dispose: () => URL.revokeObjectURL(url) }
    } catch (e: unknown) {
      return { ...preview, html: noteHTML(e instanceof Error ? e.message : String(e)) }
    }
  }

  // 图片走 /download 取字节再转 objectURL —— /content 对二进制只回 reason，拿不到图。
  // ⚠️ objectURL 生命周期交给浏览器缓存（同一次预览里复用同一张），不再逐个 revoke：
  //    预览抽屉会反复打开同一个文件，每次 revoke 反而会让还在显示的图变空。
  if (IMAGE_EXT.test(path)) {
    try {
      const url = await fetchArtifactObjectUrl(AGENT_ID, threadId, path)
      return { title: name, sub: path, path, caseId: v?.caseId ?? caseId, html: '<img class="art-pv-img" src="' + esc(url) + '" alt="">', dispose: () => URL.revokeObjectURL(url) }
    } catch (e: unknown) {
      return { title: name, sub: path, path, html: noteHTML(e instanceof Error ? e.message : String(e)) }
    }
  }

  try {
    const got = (await fetchArtifactContent(AGENT_ID, threadId, path)) as unknown as ContentEnvelope
    if (typeof got?.content !== 'string') {
      return { ...preview, html: noteHTML(got?.reason || '这个文件没有可预览的文本内容') }
    }
    if (isMarkdownArtifact(path)) {
      const { renderDocumentPreview } = await import('../documentPreview')
      const rendered = await renderDocumentPreview(got.content, source => fetchArtifactObjectUrl(AGENT_ID, threadId, imageArtifactPath(path, source)))
      return { ...preview, ...rendered }
    }
    return { ...preview, html: '<pre class="art-pv">' + esc(got.content) + '</pre>' }
  } catch (e: unknown) {
    return { ...preview, html: noteHTML(e instanceof Error ? e.message : String(e)) }
  }
}

/**
 * 阅读型 Markdown/txt/rst 转为 Word；二进制、代码及数据保持原字节。
 *
 * 不用 `/content`：那个接口只回文本，二进制给 null；xlsx / docx / png 都得靠字节。
 *
 * `fileName` 是落盘名（产物短名，如「问题一分析.md」）。不传才退回原文件名 ——
 * 全局稿与逐问稿的原文件名都是 `analysis_v1.0.md`，一律用原名下载等于把两份文件
 * 存成同一个名字，用户回看时分不清哪份是哪份。
 *
 * 返回空串表示成功，否则返回给人看的原因（core 那边直接 toast）。
 */
export async function artifactDownload(
  path: string,
  el?: HTMLElement | null,
  caseId = '',
  fileName = '',
  format?: 'pdf',
): Promise<string> {
  const box = el ?? mounted
  const v = box ? views.get(box) : null
  const threadId = sessionThreadFor(caseId || v?.caseId || '')
  if (!AGENT_ID || !threadId) return '这道题的会话还没在后端建立，暂时取不到文件'
  if (!path) return '这个预览没有对应的文件'

  const saveAs = String(fileName || path.slice(path.lastIndexOf('/') + 1) || 'artifact')
    .replace(/[\\/:*?"<>|]/g, '_')

  let url = ''
  try {
    if (format === 'pdf' && !/\.pdf$/i.test(path)) return '当前没有可下载的 PDF 文件'
    if (canExportWord(path) && documentRoleOf({ path, name: saveAs, size: 0, updatedAt: 0 }) !== 'paper') {
      const wordPath = docNameOf(path)
      const sibling = path.slice(0, path.lastIndexOf('/') + 1) + wordPath
      const source = v?.files.some(file => file.path === sibling && documentRoleOf(file) === 'paper') ? sibling : path
      const doc = await exportDocLocal(AGENT_ID, threadId, source)
      saveBlob(doc.blob, docNameOf(saveAs))
      return ''
    }
    url = await fetchArtifactObjectUrl(AGENT_ID, threadId, path)
    const a = document.createElement('a')
    a.href = url
    a.download = format === 'pdf' ? saveAs.replace(/\.[^.]+$/, '') + '.pdf' : saveAs
    a.rel = 'noopener'
    document.body.appendChild(a)
    a.click()
    a.remove()
    return ''
  } catch (e: unknown) {
    if (url) URL.revokeObjectURL(url)
    return e instanceof Error ? e.message : String(e)
  } finally {
    /* 让浏览器先把字节读走，再回收 blob（立刻 revoke 会让下载变空文件） */
    if (url) setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }
}
