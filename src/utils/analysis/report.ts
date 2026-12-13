/**
 * 分析报告卡—— 分析跑完后把产物里的分析主稿整理成 Word 交到对话区
 *
 *
 * 三条与产物卡一致的纪律：
 *   ① **会话坐标挂载时冻结**（cardId），切任务后点「重新生成」不会读错会话；
 *   ② **只读地拿会话**（`sessionThreadFor`）—— 看一眼产物不该顺手建一个会话；
 *   ③ **读不到就如实说**：找不到可导出的 Markdown、后端不可用，都写清楚是哪一种，
 *      不画成「正在生成」转到天荒地老。
 *
 * 先按文档角色隔离全局分析与论文，再各自选稿；论文优先版本号。
 * 逐问稿、输入附件、清单和辅助说明不能兜底成全局主稿。
 */

import { fetchArtifactTree } from '@/api/artifact'
import { AGENT_ID } from '@/config'
import { artifactDownload, artifactPreview, sessionThreadFor } from '@/utils/analysis/artifact'
import { flattenFiles, type ArtifactFile } from '@/utils/analysis/artifact/render'
import { saveBlob, type ExportedDoc } from '@/api/exportDoc'
import { canExportWord, exportDocLocal } from '@/utils/analysis/docExport'
import { documentRoleOf, findCompanionPdf } from './artifact/document'
import { artifactFileName, compareArtifactVersions } from './artifact/file'

export type ReportKind = 'analysis' | 'paper' | 'paper-outline'
const REPORT_LABEL: Record<ReportKind, string> = { analysis: '全局分析', paper: '论文稿', 'paper-outline': '论文初稿框架' }

type Stage = 'idle' | 'finding' | 'exporting' | 'ready' | 'error'

interface View {
  /** 挂载时冻结的题号 */
  caseId: string
  kind: ReportKind
  stage: Stage
  /** 这次导出用的源文件 */
  source: ArtifactFile | null
  pdfSource: ArtifactFile | null
  doc: ExportedDoc | null
  /** 找不到可导出文件时的说明（与「出错」分开：这是「还没写出来」） */
  missing: string
  error: string
}

const views = new WeakMap<HTMLElement, View>()
let mounted: HTMLElement | null = null

function viewOf(box: HTMLElement, caseId: string): View {
  let v = views.get(box)
  if (!v) {
    v = { caseId, kind: 'analysis', stage: 'idle', source: null, pdfSource: null, doc: null, missing: '', error: '' }
    views.set(box, v)
  } else if (caseId) {
    v.caseId = caseId
  }
  return v
}

function paint(box: HTMLElement, v: View): void {
  ensureReportStyle()
  box.innerHTML = cardHTML(v)
}

export function reportMount(el: HTMLElement | null, caseId = ''): void {
  mounted = el
  if (!el) return
  paint(el, viewOf(el, caseId))
}

/* ── 挑源文件 ───────────────────────────────────────────────────────────── */

/** 用户自己传的原题 / 附件所在目录，不算分析结果 */
const INPUT_DIR = /(^|\/)(input|uploads|truth|logs|selftest|process|tmp|cache|_lifecycle)\//i

function scoreOf(f: ArtifactFile): number {
  const path = f.path.toLowerCase()
  const name = artifactFileName(f).toLowerCase()
  let s = 0
  if (path.includes('/analysis/')) s += 4
  if (/analysis[v_-]?\d/.test(name)) s += 4
  else if (name.includes('analysis')) s += 2
  if (name.includes('result')) s += 1
  return s
}

/** 按当前类别挑主稿，缺少该类稿件就返回 null。 */
export function pickReportSource(files: ArtifactFile[], kind: ReportKind = 'analysis'): ArtifactFile | null {
  const md = files.filter((f) => (kind === 'paper' ? /\.(md|markdown|txt|rst|pdf)$/i : /\.(md|markdown|txt|rst|docx?)$/i).test(artifactFileName(f)) && !INPUT_DIR.test(f.path.replace(/\\/g, '/'))
    && documentRoleOf(f) === kind && !/(?:^|\/)q\d{1,2}(?:[._\-/]|$)/i.test(f.path.replace(/\\/g, '/')))
  if (!md.length) return null
  return md.reduce((best, f) => {
    const d = compareArtifactVersions(f.path, best.path) || (kind === 'analysis' ? scoreOf(f) - scoreOf(best) : 0)
    if (d > 0) return f
    // 同分取更新的一份：重跑过的产物比旧的更可信
    if (d !== 0) return best
    if (kind === 'paper' && f.path.replace(/\.[^.]+$/, '') === best.path.replace(/\.[^.]+$/, '')) {
      if (/\.pdf$/i.test(f.path)) return f
      if (/\.pdf$/i.test(best.path)) return best
    }
    if (f.updatedAt !== best.updatedAt) return f.updatedAt > best.updatedAt ? f : best
    return /\.docx?$/i.test(f.path) && !/\.docx?$/i.test(best.path) ? f : best
  })
}

/* ── 导出 ───────────────────────────────────────────────────────────────── */

/**
 * 拉产物树 → 挑主稿 → 导出 docx（结果存进这一格的 view，供「下载」直接用）。
 *
 * 重复调用替换卡片里的本地导出缓存，不写会话目录。
 */
export function reportRefresh(el?: HTMLElement | null, caseId = '', kind?: ReportKind): Promise<void> {
  const box = el ?? mounted
  if (!box) return Promise.resolve()
  const v = viewOf(box, caseId)
  if (kind) v.kind = kind
  v.source = null
  v.pdfSource = null
  v.doc = null

  const threadId = sessionThreadFor(v.caseId)
  if (!AGENT_ID || !threadId) {
    v.stage = 'error'
    v.error = v.caseId ? '这道题的会话还没在后端建立，暂时导不出报告' : '还没有会话（先在首页发一次题）'
    paint(box, v)
    return Promise.resolve()
  }

  v.stage = 'finding'
  v.error = ''
  v.missing = ''
  paint(box, v)

  return fetchArtifactTree(AGENT_ID, threadId)
    .then((nodes) => {
      const files = flattenFiles(nodes)
      const src = pickReportSource(files, v.kind)
      if (!src) {
        v.stage = 'error'
        v.source = null
        v.doc = null
        v.missing = '这个会话的产物里还没有可导出的' + (v.kind === 'analysis' ? '全局分析文本稿' : REPORT_LABEL[v.kind]) + '。'
          + '过会儿点「重新生成」再看；已经写好的文件都在右侧「产物」面板里。'
        paint(box, v)
        return
      }
      v.source = src
      v.pdfSource = findCompanionPdf(src.path, files) ?? null
      if (v.kind === 'paper') {
        v.stage = 'ready'
        paint(box, v)
        return
      }
      v.stage = 'exporting'
      paint(box, v)
      /* 不叫服务端导出：脚手架没有该路由（私有扩展在云端不存在），
         直接在浏览器里按原稿生成 docx（见 utils/analysis/docxWriter.ts）。 */
      return exportDocLocal(AGENT_ID, threadId, src.path, v.kind === 'analysis' ? 'analysis' : 'paper')
        .then((doc) => {
          v.doc = doc
          v.stage = 'ready'
          paint(box, v)
        })
    })
    .catch((e: unknown) => {
      v.stage = 'error'
      v.error = e instanceof Error ? e.message : String(e)
      paint(box, v)
    })
}

/** 下载 Word；还没生成过就先导一次再下载 */
export async function reportDownload(el?: HTMLElement | null, caseId = '', format?: 'pdf'): Promise<void> {
  const box = el ?? mounted
  if (!box) return Promise.resolve()
  const v = viewOf(box, caseId)
  if (format === 'pdf' || v.kind === 'paper') {
    const source = v.pdfSource
    if (!source) throw new Error('当前没有可下载的 PDF 文件')
    const error = await artifactDownload(source.path, box, v.caseId, artifactFileName(source), 'pdf')
    if (error) throw new Error(error)
    return
  }
  if (v.doc) {
    saveBlob(v.doc.blob, v.doc.fileName)
    return Promise.resolve()
  }
  return reportRefresh(box, caseId).then(() => {
    if (v.doc) saveBlob(v.doc.blob, v.doc.fileName)
  })
}

/** 预览**原稿 Markdown**（Word 不在这里渲染——那是下载后本地打开的事） */
export function reportPreview(el?: HTMLElement | null, caseId = '') {
  const box = el ?? mounted
  if (!box) return Promise.resolve(null)
  const v = viewOf(box, caseId)
  if (!v.source) return Promise.resolve(null)
  return artifactPreview(v.source.path, box, v.caseId)
}

/* ────────────────────渲染 ───────────────────── */

function esc(s: string): string {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function fmtSize(bytes: number): string {
  if (!bytes || bytes < 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function cardHTML(v: View): string {
  const busy = v.stage === 'finding' || v.stage === 'exporting'
  const head =
    '<div class="rep-head"><span class="rep-title">' + REPORT_LABEL[v.kind] + '</span>' +
    '<em class="rep-badge">' + (v.kind === 'paper' ? 'PDF' : 'Word') + '</em>' +
    '<button type="button" class="rep-btn ghost" data-report="refresh">' +
    (v.stage === 'exporting' || v.stage === 'finding' ? '处理中…' : '重新生成') +
    '</button></div>' +
    '<div class="rep-acts" role="group" aria-label="导出来源">' +
    (['analysis', 'paper'] as const).map((kind) => '<button type="button" class="rep-btn' + (v.kind === kind ? ' main' : '') +
      '" data-report="' + kind + '" aria-pressed="' + (v.kind === kind) + '"' + (busy ? ' disabled' : '') + '>' +
      (kind === 'paper' ? '论文稿' : '全局分析') + '</button>').join('') +
    (v.pdfSource && !busy ? '<button type="button" class="rep-btn" data-report="pdf">下载 PDF</button>' : '') + '</div>'

  let body: string
  if (v.stage === 'idle') {
    body = '<div class="rep-note">准备生成分析报告…</div>'
  } else if (v.stage === 'finding') {
    body = '<div class="rep-note">正在读这个会话的产物，找' + (v.kind === 'paper' ? '论文主稿' : '全局分析稿') + '…</div>'
  } else if (v.stage === 'exporting') {
    body = '<div class="rep-note">正在把《' + esc(v.source?.name ?? '') + '》整理成 Word…</div>'
  } else if (v.stage === 'ready' && v.kind === 'paper' && v.source) {
    body = '<div class="rep-file"><span class="rep-ico">' + (v.pdfSource ? 'PDF' : 'MD') + '</span>' +
      '<span class="rep-meta"><b>' + esc(v.source.name) + '</b><em>' + esc(fmtSize(v.source.size)) + '</em></span></div>' +
      '<div class="rep-acts"><button type="button" class="rep-btn main" data-report="preview">' +
      (v.pdfSource ? '预览论文' : '预览草稿') + '</button></div>' +
      '<div class="rep-note small">' + (v.pdfSource ? 'LaTeX 编译的论文 PDF，源码包可在产物区下载' : '论文草稿已生成，等待 LaTeX 编译 PDF') + '</div>'
  } else if (v.stage === 'ready' && v.doc) {
    body =
      '<div class="rep-file"><span class="rep-ico">DOCX</span>' +
      '<span class="rep-meta"><b>' + esc(v.doc.fileName) + '</b>' +
      '<em>' + esc(fmtSize(v.doc.size)) + ' · 源：' + esc(v.doc.storedPath || (v.source?.name ?? '')) + '</em>' +
      '</span></div>' +
      '<div class="rep-acts">' +
      '<button type="button" class="rep-btn main" data-report="download">下载 Word</button>' +
      (v.source && canExportWord(v.source.path) ? '<button type="button" class="rep-btn" data-report="preview">预览原稿</button>' : '') +
      '</div>' +
      '<div class="rep-note small">' +
      (v.doc.local === false ? '下载会话中已有的 Word 文件，保留原始格式。' :
        '这份 Word 由浏览器按原稿生成，可直接编辑，原稿仍保存在产物区。') + '</div>'
  } else if (v.missing) {
    body = '<div class="rep-note warn">' + esc(v.missing) + '</div>'
  } else {
    body =
      '<div class="rep-note warn">导出没成功：' + esc(v.error || '未知原因') + '</div>' +
      '<div class="rep-acts"><button type="button" class="rep-btn" data-report="retry">重试</button></div>'
  }
  return head + body
}

/* ── 样式 ── */

const STYLE_ID = 'smyy-report-style'

export function ensureReportStyle(): void {
  if (typeof document === 'undefined') return
  /* 光看 id 不够：活久了的文档里那张表可能是旧版本的（见 live/index.ts 同一处说明） */
  const prev = document.getElementById(STYLE_ID)
  if (prev) {
    if (prev.textContent === REPORT_CSS) return
    prev.remove()
  }
  const el = document.createElement('style')
  el.id = STYLE_ID
  el.textContent = REPORT_CSS
  document.head.appendChild(el)
}

const REPORT_CSS = `
.rep-card{display:block;margin:10px 0 2px;padding:14px 16px;border:1px solid #d8e8e5;border-radius:16px;background:#fff;box-shadow:0 4px 16px -4px rgb(11 110 104 / 6%),0 1px 3px rgb(11 110 104 / 4%)}
.rep-head{display:flex;align-items:center;gap:8px}
.rep-title{font-size:13.5px;font-weight:700;color:#0b2e36}
.rep-badge{padding:0 8px;border-radius:999px;background:#e6f6f3;color:#0b6e68;font-style:normal;font-size:11px;line-height:17px;font-weight:700}
.rep-head .rep-btn{margin-left:auto}
.rep-btn{flex:0 0 auto;padding:4px 13px;border:1px solid #cde6e3;border-radius:999px;background:#f2fbfa;color:#0b6e68;font-size:12px;font-weight:600;line-height:18px;cursor:pointer;transition:background .12s ease,color .12s ease,border-color .12s ease,transform .12s ease}
.rep-btn:not(:disabled):hover{transform:scale(1.03)}
.rep-btn:not(:disabled):active{transform:scale(.97)}
.rep-btn:disabled{opacity:.6;cursor:wait}
@media (prefers-reduced-motion:no-preference){
  .rep-btn[data-report="pdf"]{animation:rep-pdf-in .18s ease-out}
  @keyframes rep-pdf-in{from{opacity:0;transform:translateY(3px)}}
}
.rep-btn:hover{background:#12a594;border-color:#12a594;color:#fff}
.rep-btn.main{background:#12a594;border-color:#12a594;color:#fff;box-shadow:0 3px 10px -2px rgb(18 165 148 / 32%)}
.rep-btn.main:hover{background:#0b6e68;border-color:#0b6e68}
.rep-acts{display:flex;gap:8px;margin-top:8px}
.rep-file{display:flex;align-items:center;gap:9px;margin-top:8px;padding:9px 11px;border:1px solid #d8e8e5;border-radius:12px;background:#fafdfd}
.rep-ico{flex:0 0 auto;width:34px;height:26px;display:flex;align-items:center;justify-content:center;border-radius:8px;background:#146c87;color:#fff;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:9.5px;font-weight:700}
.rep-meta{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:1px}
.rep-meta b{font-size:12.5px;font-weight:600;color:#123039;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rep-meta em{font-style:normal;font-size:11px;color:#8fa5a9;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rep-note{margin:6px 0 2px;padding:10px 12px;border:1px dashed #d8e8e5;border-radius:12px;background:#fafdfd;color:#57727c;font-size:12.5px;line-height:1.7}
.rep-note.small{margin-top:8px;font-size:11.5px;color:#8fa5a9;border-style:solid;background:#fbfdfd}
.rep-note.warn{border-color:#e7d9bf;background:#fdfaf3;color:#8a6313}
`
