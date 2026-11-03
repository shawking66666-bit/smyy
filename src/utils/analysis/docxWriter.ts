/** Legacy text-only math utility; Word export uses native OMML. */
import type { WordOptions } from './wordDocument'
export type { WordOptions } from './wordDocument'

export async function markdownToDocx(markdown: string, options: WordOptions = {}): Promise<Blob> {
  const writer = await import('./wordDocument')
  return writer.markdownToDocx(markdown, options)
}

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

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** `$…$` / `$$…$$` 里的 LaTeX → Unicode；`\sqrt{2}` 连花括号一起换。
 *  只动公式定界符内的内容 —— 文本里的裸 `$`（金额之类）原样保留。 */
export function latexToUnicode(input: string): string {
  return input
    .replace(/\$\$([\s\S]+?)\$\$/g, (_m, s: string) => symbolsOf(s.trim()))
    .replace(/\$([^$\n]+?)\$/g, (_m, s: string) => symbolsOf(s))
}

function symbolsOf(src: string): string {
  let out = src
  for (const [key, symbol] of LATEX_SORTED) {
    out = out.replace(new RegExp(escapeRe(key) + '\\{([^{}]*)\\}', 'g'), symbol + '$1')
    out = out.split(key).join(symbol)
  }
  return out
}
