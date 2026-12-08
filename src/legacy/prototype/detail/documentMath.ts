import MarkdownIt from 'markdown-it'
import temml from 'temml'

const mathSource = String.raw`\\\[([\s\S]+?)\\\]|\$\$([\s\S]+?)\$\$|\\\(([^\n]+?)\\\)|\$(?![\s$])((?:\\.|[^\\$\n])+?)(?<!\s)\$(?![\d$])`
const atMath = new RegExp('^(?:' + mathSource + ')')
const delimitedMath = new RegExp('(?<!\\\\)(?:' + mathSource + ')')
const md = new MarkdownIt({ html: false, breaks: true })
const escape = md.utils.escapeHtml

function renderFormula(source: string, display: boolean, fallback: string): string {
  try {
    const math = temml.renderToString(source, { displayMode: display, trust: false, throwOnError: true, xml: true })
    return display ? '<span class="case-math-block" tabindex="0" role="region" aria-label="数学公式">' + math + '</span>' : math
  } catch {
    return '<span class="case-math-error">' + escape(fallback) + '</span>'
  }
}

export function caseEquation(source: string): string {
  return '<div class="formula">' + renderFormula(source, true, source) + '</div>'
}

function renderMatch(match: RegExpExecArray): string {
  return renderFormula(match[1] ?? match[2] ?? match[3] ?? match[4], !!(match[1] ?? match[2]), match[0])
}

md.inline.ruler.before('escape', 'case_math', (state, silent) => {
  if (!['$', '\\'].includes(state.src[state.pos])) return false
  const match = atMath.exec(state.src.slice(state.pos, state.posMax))
  if (!match) return false
  if (!silent) state.push('case_math', '', 0).content = renderMatch(match)
  state.pos += match[0].length
  return true
})

md.block.ruler.after('fence', 'case_math_block', (state, start, end, silent) => {
  const offset = state.bMarks[start] + state.tShift[start]
  if (!state.src.startsWith('$$', offset) && !state.src.startsWith('\\[', offset)) return false
  if (state.sCount[start] - state.blkIndent >= 4) return false
  const match = atMath.exec(state.src.slice(offset, state.eMarks[end - 1]))
  if (!match) return false
  const next = start + match[0].split('\n').length
  if (state.src.slice(offset + match[0].length, state.eMarks[next - 1]).trim()) return false
  if (silent) return true
  state.push('case_math', '', 0).content = renderMatch(match)
  state.line = next
  return true
}, { alt: ['paragraph'] })

md.renderer.rules.case_math = (tokens, index) => tokens[index].content

export function renderCaseMarkdown(source: string): string {
  return md.render(source)
}

const wordSubscripts = 'air|max|min|avg|opt|ref|init|end|in|out|eq|tot|sum|net|cur|prev|next'
const wordSubscriptRe = new RegExp(`_(${wordSubscripts})\\b`, 'g')
const fileExts = 'py|js|ts|mjs|cjs|json|csv|xlsx|xls|html|htm|md|txt|png|jpg|svg|pdf|zip|docx|pptx'
const accent = '[\\u0304\\u0302\\u0303\\u0307]?'
const mathVarChar = `[A-Za-z\\u03b1-\\u03c9\\u0391-\\u03a9\\u2113]${accent}`
const subPart = `(?:\\{[^{}\\n]{1,24}\\}|(?:${wordSubscripts})\\b|\\d+|[A-Za-z])`
const supPart = `(?:\\^(?:\\{[^{}\\n]{1,16}\\}|[A-Za-z\\d*′']+))?`
const fracPart = `(?:\\s*\\/\\s*(?:\\d+(?:\\.\\d+)?|[\\u03b1-\\u03c9]|[a-z]\\([a-z]_[a-z\\d]+\\)))?`

function buildPlainMathRegex(allowFraction: boolean): RegExp {
  const varCore = `(?<![A-Za-z_])${mathVarChar}_${subPart}${supPart}${allowFraction ? fracPart : ''}(?![A-Za-z0-9_])(?!\\.(?:${fileExts})\\b)`
  const deltaAbs = `\\|Δ${mathVarChar}(?:_${subPart})?\\|`
  const sumSub = `Σ_(?:\\{[^{}\\n]{1,24}\\}|[A-Za-z\\d]+)${supPart}`
  const sumPrefix = `Σ(?=\\(?(?:\\d+(?:\\.\\d+)?)?${mathVarChar}_)`
  return new RegExp(`Σ车次|${sumSub}|${sumPrefix}|${deltaAbs}|${varCore}`, 'g')
}

const plainMathWithFrac = buildPlainMathRegex(true)
const plainMathNoFrac = buildPlainMathRegex(false)

function normalizePlainMathSegment(segment: string): string {
  return segment
    .replace(/^Σ_/, '\\sum_')
    .replace(/([A-Za-z\u03b1-\u03c9\u0391-\u03a9\u2113])\u0304/g, '\\bar{$1}')
    .replace(/([A-Za-z\u03b1-\u03c9\u0391-\u03a9\u2113])\u0302/g, '\\hat{$1}')
    .replace(/([A-Za-z\u03b1-\u03c9\u0391-\u03a9\u2113])\u0303/g, '\\tilde{$1}')
    .replace(/([A-Za-z\u03b1-\u03c9\u0391-\u03a9\u2113])\u0307/g, '\\dot{$1}')
    .replace(/\u2113/g, '\\ell')
    .replace(/Δ/g, '\\Delta ')
    .replace(/∈/g, '\\in ')
    .replace(/′/g, "'")
    .replace(/−/g, '-')
    .replace(/≤/g, '\\le ')
    .replace(/≥/g, '\\ge ')
    .replace(wordSubscriptRe, '_{\\text{$1}}')
    .replace(/_([A-Za-z\d]+)/g, '_{$1}')
}

export function plainTextSymbolToTex(raw: string, allowFraction = false): string {
  if (raw === 'Σ车次') return '\\sum_{\\text{车次}}'
  if (raw === 'Σ') return '\\sum'
  if (allowFraction && raw.includes('/')) {
    const [numerator, denominator] = raw.split(/\s*\/\s*/)
    return `\\frac{${normalizePlainMathSegment(numerator)}}{${normalizePlainMathSegment(denominator)}}`
  }
  return normalizePlainMathSegment(raw)
}

export function renderCaseHtmlMath(root: HTMLElement, legacyFormulaBlocks = false): boolean {
  const doc = root.ownerDocument
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: node => node.parentElement?.closest('math, pre, code, script, style, textarea, noscript, mjx-container, .katex, a')
      ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  })
  const nodes: Text[] = []
  while (walker.nextNode()) nodes.push(walker.currentNode as Text)
  let changed = false
  for (const node of nodes) {
    const text = node.data
    let offset = 0
    let html = ''
    const matches = new RegExp(delimitedMath, 'g')
    for (let match = matches.exec(text); match; match = matches.exec(text)) {
      html += escape(text.slice(offset, match.index)) + renderMatch(match)
      offset = matches.lastIndex
    }
    if (!offset && legacyFormulaBlocks) {
      const inLegacyFx = Boolean(node.parentElement?.closest('.case-legacy-fx'))
      const symbols = new RegExp(inLegacyFx ? plainMathWithFrac : plainMathNoFrac, 'g')
      for (const match of text.matchAll(symbols)) {
        const raw = match[0]
        const source = plainTextSymbolToTex(raw, inLegacyFx)
        html += escape(text.slice(offset, match.index)) + renderFormula(source, false, raw)
        offset = match.index + raw.length
      }
    }
    if (!offset) continue
    const template = doc.createElement('template')
    template.innerHTML = html + escape(text.slice(offset))
    node.replaceWith(template.content)
    changed = true
  }
  return changed
}

export function caseDocumentBody(source: string, name: string): string {
  if (/\.(?:md|markdown)$/i.test(name)) return renderCaseMarkdown(source)
  if (!/\.txt$/i.test(name) && /<!doctype\s+html|<\s*[a-z][^>]*>/i.test(source)) return source
  return '<div class="case-doc-text">' + escape(source) + '</div>'
}
