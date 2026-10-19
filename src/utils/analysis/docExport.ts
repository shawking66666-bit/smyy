/**
 * 本地导出 Word —— 后端没有 `POST …/export` 时的兜底。
 *
 * 手法照搬 kuaike（`components/workbench/FinalReviewDesk.vue#exportWord`）：
 * Markdown → HTML，用 `application/msword` 的 Blob 存成 `.doc`，Word / WPS 都能打开并编辑。
 * 浏览器侧零新增依赖 —— `markdown-it` 本来就在 package.json 里。
 *
 * 边界（别当它和真 docx 等价）：
 *   · 文件是 `.doc`（HTML 内核），Word 可能提示「格式与扩展名不一致」；
 *   · 公式只做 LaTeX → Unicode 降级（与后端 `MarkdownDocxRenderer` 同一套映射）；
 *   · 图片不内联：产物里的相对路径在独立文档中没有落点，会显示成空图。
 */

import MarkdownIt from 'markdown-it'

import { fetchArtifactContent } from '@/api/artifact'
import type { ExportedDoc } from '@/api/exportDoc'

const md = new MarkdownIt({ html: false, linkify: false, breaks: false })

/** 与后端 `MarkdownDocxRenderer.LATEX_SYMBOLS` 对齐的子集（够读，不求全） */
const LATEX_SYMBOLS: ReadonlyArray<readonly [string, string]> = [
  ['\\alpha', 'α'], ['\\beta', 'β'], ['\\gamma', 'γ'], ['\\delta', 'δ'], ['\\epsilon', 'ε'],
  ['\\varepsilon', 'ε'], ['\\zeta', 'ζ'], ['\\eta', 'η'], ['\\theta', 'θ'], ['\\lambda', 'λ'],
  ['\\mu', 'μ'], ['\\nu', 'ν'], ['\\xi', 'ξ'], ['\\pi', 'π'], ['\\rho', 'ρ'], ['\\sigma', 'σ'],
  ['\\tau', 'τ'], ['\\phi', 'φ'], ['\\varphi', 'φ'], ['\\chi', 'χ'], ['\\psi', 'ψ'], ['\\omega', 'ω'],
  ['\\Delta', 'Δ'], ['\\Theta', 'Θ'], ['\\Lambda', 'Λ'], ['\\Pi', 'Π'], ['\\Sigma', 'Σ'],
  ['\\Phi', 'Φ'], ['\\Omega', 'Ω'],
  ['\\times', '×'], ['\\cdot', '·'], ['\\div', '÷'], ['\\pm', '±'], ['\\mp', '∓'],
  ['\\le', '≤'], ['\\leq', '≤'], ['\\ge', '≥'], ['\\geq', '≥'], ['\\ne', '≠'], ['\\neq', '≠'],
  ['\\approx', '≈'], ['\\equiv', '≡'], ['\\propto', '∝'], ['\\infty', '∞'], ['\\partial', '∂'],
  ['\\sum', '∑'], ['\\prod', '∏'], ['\\int', '∫'], ['\\sqrt', '√'], ['\\in', '∈'], ['\\notin', '∉'],
  ['\\cup', '∪'], ['\\cap', '∩'], ['\\subset', '⊂'], ['\\forall', '∀'], ['\\exists', '∃'],
  ['\\rightarrow', '→'], ['\\leftarrow', '←'], ['\\Rightarrow', '⇒'], ['\\to', '→'],
]

/** 长命令先换，否则 `\le` 会吃掉 `\leq` 的前缀 */
const LATEX_SORTED = [...LATEX_SYMBOLS].sort((a, b) => b[0].length - a[0].length)

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** `$…$` 里的 LaTeX → Unicode；`\sqrt{2}` 连花括号一起换，不留孤零零的 `}` */
export function latexToUnicode(input: string): string {
  let out = input
  for (const [key, symbol] of LATEX_SORTED) {
    out = out.replace(new RegExp(escapeRe(key) + '\\{([^{}]*)\\}', 'g'), symbol + '$1')
    out = out.split(key).join(symbol)
  }
  return out
}

function escHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/** Markdown → Word 能认的 HTML 片段（行间公式单独成段居中） */
function renderBody(markdown: string): string {
  let html = md.render(markdown)
  html = html.replace(/\$\$([\s\S]+?)\$\$/g, (_m, s: string) => '<p class="fx">' + latexToUnicode(s.trim()) + '</p>')
  html = html.replace(/\$([^$\n]+?)\$/g, (_m, s: string) => latexToUnicode(s))
  return html
}

const WORD_STYLE =
  '@page{margin:22mm 20mm}' +
  "body{font-family:'Songti SC','SimSun',serif;color:#1a1a1a;line-height:1.75;font-size:10.5pt}" +
  'h1{font-size:16pt;text-align:center;border-bottom:1.5pt solid #cbd5e1;padding-bottom:6pt;margin:0 0 14pt}' +
  'h2{font-size:13pt;margin:16pt 0 8pt}h3{font-size:11.5pt;margin:12pt 0 6pt}' +
  'table{border-collapse:collapse;width:100%;margin:8pt 0}' +
  'th,td{border:1pt solid #94a3b8;padding:4pt 6pt;font-size:10pt}th{background:#f1f5f9}' +
  'pre{white-space:pre-wrap;font-family:Consolas,monospace;font-size:9.5pt;border:1pt solid #cbd5e1;background:#f8fafc;padding:6pt}' +
  'code{font-family:Consolas,monospace}img{max-width:100%}' +
  'blockquote{border-left:3pt solid #cbd5e1;margin:8pt 0;padding:2pt 0 2pt 10pt;color:#475569}' +
  "p.fx{text-align:center;font-family:'Cambria Math',serif;margin:8pt 0}"

/** 完整文档（Word 靠这些 meta/style 认版式） */
export function wordHtmlOf(markdown: string, title: string): string {
  return (
    '<!DOCTYPE html><html lang="zh"><head><meta charset="utf-8">' +
    '<title>' + escHtml(title) + '</title><style>' + WORD_STYLE + '</style></head>' +
    '<body>' + renderBody(markdown) + '</body></html>'
  )
}

/** `…/analysis_v1.0.md` → `analysis_v1.0.doc` */
export function docNameOf(path: string): string {
  const base = path.slice(path.lastIndexOf('/') + 1) || 'report.md'
  return base.replace(/\.[^.]+$/, '') + '.doc'
}

/**
 * 拉原稿 → 本地生成 Word。
 *
 * 与后端导出相比少两件事：不落会话 `exports/`、不是真 OOXML。
 * 前端 `report.ts` 的次序是「先问后端，404 才走这里」——后端接口补上就自动回到服务端渲染。
 */
export async function exportDocLocal(agentId: string, sessionId: string, path: string): Promise<ExportedDoc> {
  const file = await fetchArtifactContent(agentId, sessionId, path)
  if (!file || !file.content) throw new Error(file?.reason || '读不到原稿内容，无法本地生成 Word')
  const fileName = docNameOf(path)
  /* BOM：Word 认它判 UTF-8，缺了中文在部分版本里会乱码 */
  const blob = new Blob(['\ufeff' + wordHtmlOf(file.content, fileName.replace(/\.doc$/, ''))], {
    type: 'application/msword;charset=utf-8',
  })
  return { fileName, blob, size: blob.size, storedPath: '', local: true }
}
