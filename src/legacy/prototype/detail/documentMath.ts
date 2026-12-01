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

export function renderCaseHtmlMath(root: HTMLElement, legacyFormulaBlocks = false): boolean {
  const doc = root.ownerDocument
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: node => node.parentElement?.closest('math, pre, code, script, style, textarea, noscript, mjx-container, .katex')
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
    if (!offset && legacyFormulaBlocks && node.parentElement?.closest('.case-legacy-fx')) {
      // Older guides mark a block as a formula but mix prose and plain-text symbols inside it.
      const symbols = /(?<![\w])(?:Σ_(?:\{[^{}\n]+\}|[a-z\d]+)|Σ车次|[a-zα-ω]_[a-z\d]+(?:\s*\/\s*(?:\d+(?:\.\d+)?|[a-z]\([a-z]_[a-z\d]+\)))?)(?!\w)/gi
      for (const match of text.matchAll(symbols)) {
        const raw = match[0]
        const [numerator, denominator] = raw.split(/\s*\/\s*/)
        const tex = numerator.replace('Σ车次', '\\sum_{\\text{车次}}').replace(/^Σ_/, '\\sum_')
          .replace(/_([a-z\d]+)/gi, '_{$1}')
        const source = denominator
          ? '\\frac{' + tex + '}{' + denominator.replace(/_([a-z\d]+)/gi, '_{$1}') + '}'
          : tex.replace(/∈/g, '\\in ').replace(/′/g, "'")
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
