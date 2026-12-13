export interface PlainMathSpan {
  start: number
  end: number
  raw: string
}

const WORD_SUBSCRIPTS = new Set([
  'air', 'max', 'min', 'avg', 'opt', 'ref', 'init', 'end', 'in', 'out',
  'eq', 'tot', 'sum', 'net', 'cur', 'prev', 'next', 'base',
])

const MATH_FUNC_WORDS = new Set([
  'exp', 'ln', 'log', 'log2', 'log10', 'sin', 'cos', 'tan', 'cot', 'sec', 'csc',
  'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh', 'sqrt', 'abs',
  'min', 'max', 'sup', 'inf', 'lim', 'det', 'arg', 'argmin', 'argmax',
  'median', 'mean', 'var', 'std', 'cov', 'mod', 'gcd', 'lcm', 'sgn', 'dim', 'rank', 'tr', 'diag',
])

const ALLOWED_PLAIN_WORDS = new Set([
  ...MATH_FUNC_WORDS,
  'cp', 's.t.', 'Zone',
])

const FILE_EXTS = 'py|js|ts|mjs|cjs|json|csv|xlsx|xls|html|htm|md|txt|png|jpg|jpeg|webp|gif|svg|pdf|zip|docx|pptx|tex|bib|log|sh|bat|ps1|ipynb|yml|yaml|toml|sql|xml|r|m|jl'
const FILE_EXT_RE = new RegExp(`\\.(?:${FILE_EXTS})\\b`, 'i')
const CLI_CMD_RE = /^(?:python3?|pip3?|npm|pnpm|yarn|node|git|uvicorn|java|mvn|docker|curl|bash)\s+\S/i
const URL_RE = /^https?:\/\//i
const DATE_RE = /^\d{4}[-–/.]\d{1,2}(?:[-–/.]\d{1,2})?$/
const NUMERIC_RANGE_RE = /^\d+(?:\.\d+)?\s*[–-]\s*\d+(?:\.\d+)?$/
const LABEL_CODE_RE = /^[A-Za-z]\d+(?:\s*[–-]\s*[A-Za-z]?\d+)?$/
const HYPHEN_TOKEN_RE = /^[A-Za-z0-9]+(?:[-–][A-Za-z0-9]+)+$/
const SNAKE_CASE_RE = /(?:^|[^A-Za-z0-9_])(?:[A-Za-z]{2,}_[A-Za-z0-9_]{2,}|[A-Za-z]_[A-Za-z0-9]+_[A-Za-z0-9_]+)(?=$|[^A-Za-z0-9_])/
const BARE_NUMERIC_RATIO_RE = /^\d+(?:\.\d+)?\s*\/\s*\d+(?:\.\d+)?$/
const STANDALONE_UNIT_RE = /^(?:°C|℃|%|kg\/kg|kg\/m[³3]|kg\/m\^3|m\/s|km\/h|W\/\(m[²2]·K\)|K·m[²2]\/W|L\/100km|kWh\/100km|MJ\/K|kWh|kW|MW|cm|mm|km|m[²2]|m[³3]|kg|mg|min|ms|Hz|Pa|MPa|kPa|mol|mL|ha⁻¹|a⁻¹|ha⁻¹·a⁻¹|g\s+C\/m[²2])$/
const CODE_SNAKE_IDENT_RE = /^[a-z]_[a-z]{3,}$/
const STANDALONE_SCRIPT_RE = /^[A-Za-z\u03b1-\u03c9\u0391-\u03a9\u2113](?:[\u0304\u0302\u0303\u0307])?(?:_(?:\{[^{}\n]{1,32}\}|[A-Za-z\d]+)|\^(?:\{[^{}\n]{1,24}\}|\([^()\n]{1,24}\)|[A-Za-z\d*′'+-]+))$/

const STRONG_MATH_RE = /[∂∫∑Σ∏√∞∀∃∈∉⊂⊆∪∩≤≥≠≈≡∝≪≫±∓∇Δℓ‖⌈⌉⌊⌋⟨⟩\u0304\u0302\u0303\u0307ṘṙẊẋẎẏṁṅẇżāēīōūỹñ]/
const GREEK_RE = /[\u03b1-\u03c9\u0391-\u03a9]/
const UNICODE_SUB_SUP_RE = /[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₐₑₒₓᵢⱼₖₙₜ]/
const SCRIPT_SYNTAX_RE = /(?:^|[^A-Za-z_])[A-Za-z\u03b1-\u03c9\u0391-\u03a9\u2113)\]}](?:[\u0304\u0302\u0303\u0307])?(?:_(?:\{[^{}\n]{1,32}\}|[A-Za-z\d]+)|\^(?:\{[^{}\n]{1,24}\}|\([^()\n]{1,24}\)|[A-Za-z\d*′'+-]+))/
const RELATION_OP_RE = /[=<>≤≥≠≈]/

const UNIT_WITH_SPACE_RE = /\s+(?:°C|℃|%|kg\/kg|kg\/m[³3]|kg\/m\^3|m\/s|km\/h|W\/\(m[²2]·K\)|K·m[²2]\/W|L\/100km|kWh\/100km|kWh|kW|MW|MJ\/K|g\s+C\/m[²2]|ha⁻¹·a⁻¹|ha⁻¹|a⁻¹|cm|mm|km|m[²2]|m[³3]|kg|mg|min|ms|Hz|Pa|MPa|kPa|mol|mL|s|h|t|m|K|W|J|V|A|Ω|元)$/
const UNIT_NO_SPACE_RE = /(?:°C|℃|%|kg\/kg|kg\/m[³3]|kg\/m\^3|m\/s|km\/h|W\/\(m[²2]·K\)|K·m[²2]\/W|L\/100km|kWh\/100km|kWh|MW|MJ\/K|ha⁻¹|cm|mm|km|m[²2]|m[³3]|kg|mg|ms|Hz|MPa|kPa|mL)$/

const GREEK_MAP: Record<string, string> = {
  α: '\\alpha', β: '\\beta', γ: '\\gamma', δ: '\\delta', ε: '\\varepsilon',
  ζ: '\\zeta', η: '\\eta', θ: '\\theta', ι: '\\iota', κ: '\\kappa',
  λ: '\\lambda', μ: '\\mu', ν: '\\nu', ξ: '\\xi', ο: 'o',
  π: '\\pi', ρ: '\\rho', σ: '\\sigma', τ: '\\tau', υ: '\\upsilon',
  φ: '\\varphi', χ: '\\chi', ψ: '\\psi', ω: '\\omega',
  Α: 'A', Β: 'B', Γ: '\\Gamma', Δ: '\\Delta', Ε: 'E', Ζ: 'Z',
  Η: 'H', Θ: '\\Theta', Ι: 'I', Κ: 'K', Λ: '\\Lambda', Μ: 'M',
  Ν: 'N', Ξ: '\\Xi', Ο: 'O', Π: '\\Pi', Ρ: 'P', Σ: '\\Sigma',
  Τ: 'T', Υ: '\\Upsilon', Φ: '\\Phi', Χ: 'X', Ψ: '\\Psi', Ω: '\\Omega',
}

const PRECOMPOSED_ACCENTS: Record<string, string> = {
  Ṙ: 'R\u0307', ṙ: 'r\u0307',
  Ẋ: 'X\u0307', ẋ: 'x\u0307',
  Ẏ: 'Y\u0307', ẏ: 'y\u0307',
  ṁ: 'm\u0307', ṅ: 'n\u0307', ẇ: 'w\u0307', ż: 'z\u0307',
  ā: 'a\u0304', ē: 'e\u0304', ī: 'i\u0304', ō: 'o\u0304', ū: 'u\u0304',
  ỹ: 'y\u0303', ñ: 'n\u0303',
}

const ACCENT_CMD: Record<string, string> = {
  '\u0304': '\\bar',
  '\u0302': '\\hat',
  '\u0303': '\\tilde',
  '\u0307': '\\dot',
}

const SUP_MAP: Record<string, string> = {
  '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4',
  '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9',
  '⁺': '+', '⁻': '-', '⁼': '=', '⁽': '(', '⁾': ')',
  'ⁿ': 'n', 'ⁱ': 'i',
}

const SUB_MAP: Record<string, string> = {
  '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4',
  '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9',
  '₊': '+', '₋': '-', '₌': '=', '₍': '(', '₎': ')',
  'ₐ': 'a', 'ₑ': 'e', 'ₒ': 'o', 'ₓ': 'x', 'ᵢ': 'i',
  'ⱼ': 'j', 'ₖ': 'k', 'ₙ': 'n', 'ₜ': 't',
}

function isCjkChar(ch: string): boolean {
  const code = ch.charCodeAt(0)
  return (code >= 0x4e00 && code <= 0x9fff)
    || (code >= 0x3400 && code <= 0x4dbf)
    || (code >= 0xf900 && code <= 0xfaff)
}

function isHardBoundaryChar(ch: string): boolean {
  return isCjkChar(ch) || /[，。；：、（）「」【】《》！？“”‘’—…　\r\n\t]/.test(ch)
}

function isMathOpChar(ch: string): boolean {
  return /[+\-−*/=<>≤≥≠≈·×→⇒]/.test(ch)
}

/**
 * Trim trailing physical units preceded by a digit (e.g. `28°C`, `2.55 kg/kg`, `100 s`).
 */
function stripTrailingUnit(raw: string): string {
  let s = raw
  while (true) {
    const withSpace = UNIT_WITH_SPACE_RE.exec(s)
    if (withSpace) {
      const before = s.slice(0, withSpace.index)
      if (/\d$/.test(before)) {
        s = before
        continue
      }
    }
    const noSpace = UNIT_NO_SPACE_RE.exec(s)
    if (noSpace) {
      const before = s.slice(0, noSpace.index)
      if (/\d$/.test(before)) {
        s = before
        continue
      }
    }
    break
  }
  return s
}

function trimEdgeDelimiters(text: string, start: number, end: number): { start: number; end: number; raw: string } | null {
  let s = start
  let e = end
  while (s < e && /\s/.test(text[s])) s++
  while (e > s && /\s/.test(text[e - 1])) e--

  // Trim leading binary operators or prose punctuation (keep unary -, ±, ∂, ∫, Σ, ∏, √, ∀, ∃, ∇; trim '+' followed by space)
  while (s < e && (/^[=<>≤≥≠≈·×*/.,;:!?→⇒←]$/.test(text[s]) || (text[s] === '+' && s + 1 < e && /\s/.test(text[s + 1])))) {
    s++
    while (s < e && /\s/.test(text[s])) s++
  }
  // Trim trailing binary operators or sentence punctuation
  while (e > s && /^[=<>≤≥≠≈·×*/.,;:!?+\-−–→⇒←]$/.test(text[e - 1])) {
    e--
    while (e > s && /\s/.test(text[e - 1])) e--
  }

  // Strip trailing unit if preceded by a digit
  const beforeUnit = text.slice(s, e)
  const afterUnit = stripTrailingUnit(beforeUnit)
  if (afterUnit.length < beforeUnit.length) {
    e = s + afterUnit.length
    while (e > s && /\s/.test(text[e - 1])) e--
  }

  // Trim unbalanced leading ')' or ']' or trailing '(' or '['
  while (s < e && /[)\]}]/.test(text[s])) s++
  while (e > s && /[(\[{]/.test(text[e - 1])) e--

  // Trim unbalanced outer '(' ... ')' if extra '(' at start or extra ')' at end
  let slice = text.slice(s, e)
  let openCount = 0
  for (const ch of slice) {
    if (ch === '(') openCount++
    else if (ch === ')') openCount--
  }
  while (openCount > 0 && text[s] === '(') {
    s++
    openCount--
    while (s < e && /\s/.test(text[s])) s++
  }
  while (openCount < 0 && text[e - 1] === ')') {
    e--
    openCount++
    while (e > s && /\s/.test(text[e - 1])) e--
  }

  // Trim leading/trailing non-math English prose words (e.g. `for `, `and `)
  while (s < e) {
    const m = /^([A-Za-z]{2,}(?:\.[A-Za-z]+)*)\s+/.exec(text.slice(s, e))
    if (!m) break
    const word = m[1]
    if (ALLOWED_PLAIN_WORDS.has(word)) break
    s += m[0].length
  }
  while (e > s) {
    const m = /\s+([A-Za-z]{2,})$/.exec(text.slice(s, e))
    if (!m) break
    const word = m[1]
    if (ALLOWED_PLAIN_WORDS.has(word)) break
    e -= m[0].length
  }

  slice = text.slice(s, e)
  if (!slice) return null
  return { start: s, end: e, raw: slice }
}

function hasBalancedDelims(raw: string): boolean {
  const stack: string[] = []
  const match: Record<string, string> = { ')': '(', ']': '[', '}': '{', '⌉': '⌈', '⌋': '⌊', '⟩': '⟨' }
  for (const ch of raw) {
    if (ch === '(' || ch === '[' || ch === '{' || ch === '⌈' || ch === '⌊' || ch === '⟨') {
      stack.push(ch)
    } else if (match[ch]) {
      if (stack.pop() !== match[ch]) return false
    }
  }
  return stack.length === 0
}

function isValidEquationLhs(lhs: string): boolean {
  const t = lhs.trim()
  if (!t || t.length > 48) return false
  if (SNAKE_CASE_RE.test(t) || FILE_EXT_RE.test(t)) return false
  if (STRONG_MATH_RE.test(t) || GREEK_RE.test(t) || SCRIPT_SYNTAX_RE.test(t) || UNICODE_SUB_SUP_RE.test(t)) return true
  if (/^[A-Za-z][A-Za-z0-9]*\([^()]+\)$/.test(t)) return true
  if (/^[A-Za-z][A-Za-z0-9]*(?:\[[^\]]+\])+$/.test(t)) return true
  if (/^(?:(?:min|max|sup|inf)\s+)?[A-Za-z]$/.test(t)) return true
  if (/^(?:cp|d[A-Za-z])$/.test(t)) return true
  if (/^(?:[A-Za-z]|\d+(?:\.\d+)?)(?:\s*[+\-−*/·×]\s*(?:[A-Za-z]|\d+(?:\.\d+)?))+$/.test(t)) return true
  if (/^[A-Za-z]\*$/.test(t)) return true
  return false
}

/**
 * Determine whether a candidate non-CJK span represents a genuine mathematical formula.
 */
export function isPlainMathSpan(raw: string, _inFormulaBlock = false): boolean {
  const s = raw.trim()
  if (!s) return false
  if (s === 'Σ车次') return true

  // Hard rejections for prose, code, files, URLs, JSON, dates, and labels
  if (/^[A-Za-z]$/.test(s)) return false
  if (/^[+\-−]?\d+(?:\.\d+)?%?$/.test(s)) return false
  if (/^[±]\d+(?:\.\d+)?%$/.test(s)) return false
  if (DATE_RE.test(s) || NUMERIC_RANGE_RE.test(s) || LABEL_CODE_RE.test(s)) return false
  if (HYPHEN_TOKEN_RE.test(s) && !/^\d+(?:\.\d+)?[eE][+-]\d+$/.test(s)) return false
  if (URL_RE.test(s) || CLI_CMD_RE.test(s)) return false
  if (FILE_EXT_RE.test(s)) return false
  if (SNAKE_CASE_RE.test(s)) return false
  if (/^\{.*"[^"]+"\s*:.*\}$/.test(s)) return false
  if (BARE_NUMERIC_RATIO_RE.test(s)) return false
  if (STANDALONE_UNIT_RE.test(s)) return false
  if (/^[A-Z]+\/[A-Z]+$/.test(s)) return false
  if (/^[^\s()+\-−*=<>]+\/[^\s()+\-−*=<>]+\/[^\s()+\-−*=<>]+/.test(s)) return false
  if (/^\d+(?:\.\d+)?\s+[A-Z]+\/[A-Z]+$/.test(s)) return false
  if (CODE_SNAKE_IDENT_RE.test(s)) {
    const suffix = s.slice(2)
    if (!WORD_SUBSCRIPTS.has(suffix)) return false
  }
  if (/^[A-Za-z]+(?:\s+[A-Za-z]+)*$/.test(s)) return false
  if (/^\d+(?:\.\d+)?\s*[→⇒←]\s*\d+(?:\.\d+)?$/.test(s)) return false
  if (!hasBalancedDelims(s)) return false

  // E1: Strong math-only symbols / accents
  if (STRONG_MATH_RE.test(s)) return true

  // E2: Greek letters
  if (GREEK_RE.test(s)) return true

  // E3: Subscripts / superscripts (excluding bare units already trimmed)
  if (STANDALONE_SCRIPT_RE.test(s)) {
    return SCRIPT_SYNTAX_RE.test(s)
  }
  if (SCRIPT_SYNTAX_RE.test(s)) return true
  if (UNICODE_SUB_SUP_RE.test(s) && !/^(?:m|cm|mm|km|kg\/m)[²³]$/.test(s)) return true

  // E4: Equation or inequality with valid math LHS and non-empty RHS
  const relMatch = RELATION_OP_RE.exec(s)
  if (relMatch) {
    const lhs = s.slice(0, relMatch.index).trim()
    const rhs = s.slice(relMatch.index + 1).trim()
    if (lhs && rhs && !/[A-Za-z]{4,}_/.test(rhs) && isValidEquationLhs(lhs)) {
      return true
    }
  }

  // E5: Math function call, algebraic fraction, or norm/abs expression
  if (/\b(?:exp|ln|log|log2|log10|sin|cos|tan|cot|sec|csc|arcsin|arccos|arctan|sinh|cosh|tanh|sqrt|median|argmin|argmax)\s*\([^()]+\)/.test(s)) {
    return true
  }
  if (/^(?:[A-Za-z]|O)\([A-Za-z0-9_+\-−*/^.,\s²³]+\)$/.test(s) && !/^[A-Z]\(\d+\)$/.test(s)) {
    return true
  }
  if (/\|[^|\s][^|]*\|/.test(s)) {
    return true
  }
  if (s.includes('/')) {
    const parts = s.split('/')
    if (parts.length === 2) {
      const [num, den] = parts.map(p => p.trim())
      const proseOrUnitSide = /(?:%|°C|℃|\d[A-Za-z]{1,3}$|^[A-Za-z]+\d+$|^(?:Sheet|BRT|P\d+))/i
      if (num && den && !proseOrUnitSide.test(num) && !proseOrUnitSide.test(den)) {
        const hasComplexDenOrNum = /\([^()]*[+\-−*(][^()]*\)/.test(num) || /\([^()]*[+\-−*(][^()]*\)/.test(den)
        const hasOuterAddSub = /[+\-−]/.test(s.replace(/\([^()]*\)/g, ''))
        const cleanAlgebraic = /^[A-Za-z0-9()\s.+\-−*]+$/.test(num) && /^[A-Za-z0-9()\s.+\-−*]+$/.test(den)
        if (cleanAlgebraic && (hasComplexDenOrNum || hasOuterAddSub)) return true
      }
    }
  }

  return false
}

function splitNonCjkChunk(text: string, chunkStart: number, chunkEnd: number): Array<{ start: number; end: number }> {
  const ranges: Array<{ start: number; end: number }> = []
  let i = chunkStart

  const skipProtectedAt = (pos: number): number => {
    const rest = text.slice(pos, chunkEnd)
    // CLI command (until end of chunk or >=2 spaces)
    if (pos === chunkStart || /\s/.test(text[pos - 1])) {
      const cli = /^(?:python3?|pip3?|npm|pnpm|yarn|node|git|uvicorn|java|mvn|docker|curl|bash)\s+[^\n]*?(?=\s{2,}|$)/.exec(rest)
      if (cli) return pos + cli[0].length
      const url = /^https?:\/\/\S+/.exec(rest)
      if (url) return pos + url[0].length
    }
    // JSON object literal
    if (rest.startsWith('{') && /^\{[^{}]*"[^"]+"\s*:[^{}]*\}/.test(rest)) {
      const jsonMatch = /^\{[^{}]*"[^"]+"\s*:[^{}]*\}/.exec(rest)
      if (jsonMatch) return pos + jsonMatch[0].length
    }
    return -1
  }

  let curStart = -1
  let depth = 0
  while (i < chunkEnd) {
    if (depth === 0) {
      const skipEnd = skipProtectedAt(i)
      if (skipEnd > i) {
        if (curStart !== -1) {
          ranges.push({ start: curStart, end: i })
          curStart = -1
        }
        i = skipEnd
        continue
      }
    }

    const ch = text[i]
    if (ch === '(' || ch === '[' || ch === '{' || ch === '⌈' || ch === '⌊' || ch === '⟨') depth++
    else if ((ch === ')' || ch === ']' || ch === '}' || ch === '⌉' || ch === '⌋' || ch === '⟩') && depth > 0) depth--

    // Split on >=2 spaces at top level unless flanked by math binary operators
    if (depth === 0 && ch === ' ') {
      let spaceEnd = i
      while (spaceEnd < chunkEnd && text[spaceEnd] === ' ') spaceEnd++
      if (spaceEnd - i >= 2) {
        const prev = i > chunkStart ? text[i - 1] : ''
        const next = spaceEnd < chunkEnd ? text[spaceEnd] : ''
        const keepGap = (spaceEnd - i === 2) && (isMathOpChar(prev) || isMathOpChar(next))
        if (!keepGap) {
          if (curStart !== -1) {
            ranges.push({ start: curStart, end: i })
            curStart = -1
          }
          i = spaceEnd
          continue
        }
      }
    }

    // Split on top-level ASCII semicolon `;`
    if (depth === 0 && ch === ';') {
      if (curStart !== -1) {
        ranges.push({ start: curStart, end: i })
        curStart = -1
      }
      i++
      continue
    }

    // Split on standalone non-math English words at top level when not preceded by a math operator
    if (depth === 0 && /[A-Za-z]/.test(ch) && (i === chunkStart || /[\s,;:]/.test(text[i - 1]))) {
      const prevNonSpace = text.slice(chunkStart, i).trimEnd().slice(-1)
      const inOperatorRhs = /[=<>≤≥≠≈∈∉⊂⊆·×+\-−*/(,]/.test(prevNonSpace)
      const wordMatch = /^([A-Za-z][A-Za-z0-9_.-]*)/.exec(text.slice(i, chunkEnd))
      if (wordMatch && !inOperatorRhs) {
        const tok = wordMatch[1]
        const afterPos = i + tok.length
        const nextCh = afterPos < chunkEnd ? text[afterPos] : ''
        const isPlainProseWord = /^[A-Za-z]{2,}$/.test(tok) && !ALLOWED_PLAIN_WORDS.has(tok) && !/[([{_^]/.test(nextCh)
        const isBadIdent = FILE_EXT_RE.test(tok) || SNAKE_CASE_RE.test(tok) || (HYPHEN_TOKEN_RE.test(tok) && !/^\d+(?:\.\d+)?[eE][+-]\d+$/.test(tok))
        if (isPlainProseWord || isBadIdent) {
          if (curStart !== -1) {
            ranges.push({ start: curStart, end: i })
            curStart = -1
          }
          i = afterPos
          continue
        }
      }
    }

    if (curStart === -1 && !/\s/.test(ch)) curStart = i
    i++
  }
  if (curStart !== -1) ranges.push({ start: curStart, end: chunkEnd })
  return ranges
}

/**
 * Find all plain-text mathematical expression spans inside a plain text string.
 */
export function findPlainMathSpans(text: string, inFormulaBlock = false): PlainMathSpan[] {
  const spans: PlainMathSpan[] = []
  let i = 0
  const n = text.length

  while (i < n) {
    if (isHardBoundaryChar(text[i])) {
      i++
      continue
    }
    const chunkStart = i
    while (i < n) {
      if (text.startsWith('Σ车次', i)) {
        i += 3
        continue
      }
      if (isHardBoundaryChar(text[i])) break
      i++
    }
    const chunkEnd = i

    const subRanges = splitNonCjkChunk(text, chunkStart, chunkEnd)
    for (const sub of subRanges) {
      const trimmed = trimEdgeDelimiters(text, sub.start, sub.end)
      if (!trimmed) continue
      if (isPlainMathSpan(trimmed.raw, inFormulaBlock)) {
        spans.push(trimmed)
      }
    }
  }

  return spans
}

// ============================================================================
// Stage 2: Lexer + Recursive-Descent Parser -> LaTeX
// ============================================================================

type TokenKind =
  | 'NUM' | 'SCI' | 'IDENT' | 'GREEK' | 'BIGOP' | 'PARTIAL' | 'SQRT'
  | 'OP' | 'REL' | 'LPAREN' | 'RPAREN' | 'LBRACK' | 'RBRACK'
  | 'NORM' | 'BAR' | 'LCEIL' | 'RCEIL' | 'LFLOOR' | 'RFLOOR' | 'LANGLE' | 'RANGLE'
  | 'COMMA' | 'SUB' | 'SUP' | 'PRIME' | 'CARET_GROUP' | 'SUB_GROUP'

interface Token {
  kind: TokenKind
  value: string
  spaceBefore: boolean
  raw?: string
}

function expandUnicodeScripts(input: string): string {
  let out = ''
  let i = 0
  while (i < input.length) {
    const ch = input[i]
    if (PRECOMPOSED_ACCENTS[ch]) {
      out += PRECOMPOSED_ACCENTS[ch]
      i++
      continue
    }
    if (SUP_MAP[ch] !== undefined) {
      let buf = ''
      while (i < input.length && SUP_MAP[input[i]] !== undefined) {
        buf += SUP_MAP[input[i++]]
      }
      out += `^{${buf}}`
      continue
    }
    if (SUB_MAP[ch] !== undefined) {
      let buf = ''
      while (i < input.length && SUB_MAP[input[i]] !== undefined) {
        buf += SUB_MAP[input[i++]]
      }
      out += `_{${buf}}`
      continue
    }
    if (ch === '−') out += '-'
    else if (ch === '′' || ch === '’') out += "'"
    else out += ch
    i++
  }
  return out
}

function readBalanced(src: string, start: number, open: string, close: string): { content: string; end: number } | null {
  if (src[start] !== open) return null
  let depth = 0
  let i = start
  while (i < src.length) {
    if (src[i] === open) depth++
    else if (src[i] === close) {
      depth--
      if (depth === 0) return { content: src.slice(start + 1, i), end: i + 1 }
    }
    i++
  }
  return null
}

function tokenizePlainMath(normalized: string): Token[] {
  const tokens: Token[] = []
  let i = 0
  const n = normalized.length
  let spaceBefore = false

  while (i < n) {
    const ch = normalized[i]
    if (/\s/.test(ch)) {
      spaceBefore = true
      i++
      continue
    }

    if (normalized.startsWith('Σ车次', i)) {
      tokens.push({ kind: 'BIGOP', value: '\\sum_{\\text{车次}}', spaceBefore })
      i += 3
      spaceBefore = false
      continue
    }

    if (normalized.startsWith('s.t.', i)) {
      tokens.push({ kind: 'IDENT', value: '\\,\\text{s.t.}\\,', spaceBefore, raw: 's.t.' })
      i += 4
      spaceBefore = false
      continue
    }

    // Scientific notation or plain number
    const sciMatch = /^(\d+(?:\.\d+)?)[eE]([+-]?\d+)/.exec(normalized.slice(i))
    if (sciMatch) {
      tokens.push({ kind: 'SCI', value: `${sciMatch[1]}\\times 10^{${sciMatch[2]}}`, spaceBefore })
      i += sciMatch[0].length
      spaceBefore = false
      continue
    }

    const numMatch = /^\d+(?:\.\d+)?/.exec(normalized.slice(i))
    if (numMatch) {
      tokens.push({ kind: 'NUM', value: numMatch[0], spaceBefore })
      i += numMatch[0].length
      spaceBefore = false
      continue
    }

    // Subscript / Superscript attachments
    if (ch === '_') {
      if (normalized[i + 1] === '{') {
        const grp = readBalanced(normalized, i + 1, '{', '}')
        if (grp) {
          tokens.push({ kind: 'SUB_GROUP', value: grp.content, spaceBefore })
          i = grp.end
          spaceBefore = false
          continue
        }
      }
      const subMatch = /^([A-Za-z\u03b1-\u03c9\u0391-\u03a9\d]+)/.exec(normalized.slice(i + 1))
      if (subMatch) {
        tokens.push({ kind: 'SUB', value: subMatch[1], spaceBefore })
        i += 1 + subMatch[1].length
        spaceBefore = false
        continue
      }
    }

    if (ch === '^') {
      if (normalized[i + 1] === '{') {
        const grp = readBalanced(normalized, i + 1, '{', '}')
        if (grp) {
          tokens.push({ kind: 'CARET_GROUP', value: grp.content, spaceBefore })
          i = grp.end
          spaceBefore = false
          continue
        }
      }
      if (normalized[i + 1] === '(') {
        const grp = readBalanced(normalized, i + 1, '(', ')')
        if (grp) {
          tokens.push({ kind: 'CARET_GROUP', value: `(${grp.content})`, spaceBefore })
          i = grp.end
          spaceBefore = false
          continue
        }
      }
      const supMatch = /^([A-Za-z\u03b1-\u03c9\u0391-\u03a9\d*'+-]+)/.exec(normalized.slice(i + 1))
      if (supMatch) {
        tokens.push({ kind: 'SUP', value: supMatch[1], spaceBefore })
        i += 1 + supMatch[1].length
        spaceBefore = false
        continue
      }
    }

    if (ch === "'") {
      let primes = ''
      while (i < n && normalized[i] === "'") {
        primes += "'"
        i++
      }
      tokens.push({ kind: 'PRIME', value: primes, spaceBefore })
      spaceBefore = false
      continue
    }

    // Operators and delimiters
    if (ch === '∫') { tokens.push({ kind: 'BIGOP', value: '\\int', spaceBefore }); i++; spaceBefore = false; continue }
    if (ch === '∑' || ch === 'Σ') { tokens.push({ kind: 'BIGOP', value: '\\sum', spaceBefore }); i++; spaceBefore = false; continue }
    if (ch === '∏') { tokens.push({ kind: 'BIGOP', value: '\\prod', spaceBefore }); i++; spaceBefore = false; continue }
    if (ch === '∂') { tokens.push({ kind: 'PARTIAL', value: '\\partial', spaceBefore }); i++; spaceBefore = false; continue }
    if (ch === '√') { tokens.push({ kind: 'SQRT', value: '\\sqrt', spaceBefore }); i++; spaceBefore = false; continue }
    if (ch === 'ℓ') { tokens.push({ kind: 'IDENT', value: '\\ell', spaceBefore, raw: 'ℓ' }); i++; spaceBefore = false; continue }
    if (ch === '∞') { tokens.push({ kind: 'IDENT', value: '\\infty', spaceBefore, raw: '∞' }); i++; spaceBefore = false; continue }
    if (ch === '‖') { tokens.push({ kind: 'NORM', value: '\\|', spaceBefore }); i++; spaceBefore = false; continue }
    if (ch === '⌈') { tokens.push({ kind: 'LCEIL', value: '\\lceil', spaceBefore }); i++; spaceBefore = false; continue }
    if (ch === '⌉') { tokens.push({ kind: 'RCEIL', value: '\\rceil', spaceBefore }); i++; spaceBefore = false; continue }
    if (ch === '⌊') { tokens.push({ kind: 'LFLOOR', value: '\\lfloor', spaceBefore }); i++; spaceBefore = false; continue }
    if (ch === '⌋') { tokens.push({ kind: 'RFLOOR', value: '\\rfloor', spaceBefore }); i++; spaceBefore = false; continue }
    if (ch === '⟨') { tokens.push({ kind: 'LANGLE', value: '\\langle', spaceBefore }); i++; spaceBefore = false; continue }
    if (ch === '⟩') { tokens.push({ kind: 'RANGLE', value: '\\rangle', spaceBefore }); i++; spaceBefore = false; continue }
    if (ch === '(') { tokens.push({ kind: 'LPAREN', value: '(', spaceBefore }); i++; spaceBefore = false; continue }
    if (ch === ')') { tokens.push({ kind: 'RPAREN', value: ')', spaceBefore }); i++; spaceBefore = false; continue }
    if (ch === '[') { tokens.push({ kind: 'LBRACK', value: '[', spaceBefore }); i++; spaceBefore = false; continue }
    if (ch === ']') { tokens.push({ kind: 'RBRACK', value: ']', spaceBefore }); i++; spaceBefore = false; continue }
    if (ch === '|') { tokens.push({ kind: 'BAR', value: '|', spaceBefore }); i++; spaceBefore = false; continue }
    if (ch === '{') { tokens.push({ kind: 'IDENT', value: '\\{', spaceBefore, raw: '{' }); i++; spaceBefore = false; continue }
    if (ch === '}') { tokens.push({ kind: 'IDENT', value: '\\}', spaceBefore, raw: '}' }); i++; spaceBefore = false; continue }
    if (ch === ':') { tokens.push({ kind: 'IDENT', value: ':', spaceBefore, raw: ':' }); i++; spaceBefore = false; continue }
    if (ch === '%') { tokens.push({ kind: 'IDENT', value: '\\%', spaceBefore, raw: '%' }); i++; spaceBefore = false; continue }
    if (ch === ',') { tokens.push({ kind: 'COMMA', value: ',', spaceBefore }); i++; spaceBefore = false; continue }

    const relMap: Record<string, string> = {
      '=': '=', '<': '<', '>': '>', '≤': '\\le', '≥': '\\ge',
      '≠': '\\ne', '≈': '\\approx', '≡': '\\equiv', '∝': '\\propto',
      '~': '\\sim', '≪': '\\ll', '≫': '\\gg', '∈': '\\in', '∉': '\\notin',
      '⊂': '\\subset', '⊆': '\\subseteq', '∪': '\\cup', '∩': '\\cap',
      '→': '\\to', '⇒': '\\Rightarrow', '←': '\\leftarrow',
    }
    if (relMap[ch]) {
      tokens.push({ kind: 'REL', value: relMap[ch], spaceBefore })
      i++
      spaceBefore = false
      continue
    }

    const opMap: Record<string, string> = {
      '+': '+', '-': '-', '·': '\\cdot', '×': '\\times', '*': '*', '/': '/',
      '±': '\\pm', '∓': '\\mp', '∀': '\\forall', '∃': '\\exists', '∇': '\\nabla',
    }
    if (opMap[ch]) {
      tokens.push({ kind: 'OP', value: opMap[ch], spaceBefore })
      i++
      spaceBefore = false
      continue
    }

    // Greek letter + optional combining accent
    if (GREEK_MAP[ch]) {
      let val = GREEK_MAP[ch]
      let nextIdx = i + 1
      if (nextIdx < n && ACCENT_CMD[normalized[nextIdx]]) {
        val = `${ACCENT_CMD[normalized[nextIdx]]}{${val}}`
        nextIdx++
      }
      tokens.push({ kind: 'GREEK', value: val, spaceBefore, raw: ch })
      i = nextIdx
      spaceBefore = false
      continue
    }

    // ASCII identifier / known math function / differential
    if (/[A-Za-z]/.test(ch)) {
      const wordMatch = /^[A-Za-z]+/.exec(normalized.slice(i))!
      const word = wordMatch[0]
      // Check multi-letter math functions or upright identifiers
      if (MATH_FUNC_WORDS.has(word)) {
        const builtin = new Set(['exp', 'ln', 'log', 'sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh', 'min', 'max', 'sup', 'inf', 'lim', 'det', 'arg'])
        const tex = builtin.has(word) ? `\\${word}` : `\\operatorname{${word}}`
        tokens.push({ kind: 'IDENT', value: tex, spaceBefore, raw: word })
        i += word.length
        spaceBefore = false
        continue
      }
      if (word === 'cp') {
        tokens.push({ kind: 'IDENT', value: 'c_{p}', spaceBefore, raw: 'cp' })
        i += 2
        spaceBefore = false
        continue
      }
      if (/^(?:FPK|EPK|CPC|CVR|Zone|PVC|PV)$/.test(word)) {
        tokens.push({ kind: 'IDENT', value: `\\mathrm{${word}}`, spaceBefore, raw: word })
        i += word.length
        spaceBefore = false
        continue
      }
      // Single letter + optional combining accent
      let val = ch
      let nextIdx = i + 1
      if (nextIdx < n && ACCENT_CMD[normalized[nextIdx]]) {
        val = `${ACCENT_CMD[normalized[nextIdx]]}{${val}}`
        nextIdx++
      }
      tokens.push({ kind: 'IDENT', value: val, spaceBefore, raw: ch })
      i = nextIdx
      spaceBefore = false
      continue
    }

    // Fallback for any other character
    tokens.push({ kind: 'IDENT', value: ch, spaceBefore, raw: ch })
    i++
    spaceBefore = false
  }

  return tokens
}

type Node =
  | { type: 'atom'; tex: string; isBigOp?: boolean; isFunc?: boolean; isDiff?: boolean; isPartial?: boolean; needsThinSpace?: boolean }
  | { type: 'script'; base: Node; sub?: string; sup?: string }
  | { type: 'paren'; open: string; close: string; inner: Node; stretch: boolean }
  | { type: 'unary'; op: string; arg: Node }
  | { type: 'juxta'; items: Node[] }
  | { type: 'div'; num: Node; den: Node }
  | { type: 'mul'; left: Node; op: string; right: Node }
  | { type: 'add'; left: Node; op: string; right: Node }
  | { type: 'rel'; left: Node; op: string; right: Node }
  | { type: 'seq'; items: Node[] }

function hasTallMath(node: Node): boolean {
  switch (node.type) {
    case 'div': return true
    case 'atom': return Boolean(node.isBigOp)
    case 'script': return hasTallMath(node.base)
    case 'paren': return node.stretch || hasTallMath(node.inner)
    case 'unary': return hasTallMath(node.arg)
    case 'juxta': return node.items.some(hasTallMath)
    case 'mul':
    case 'add':
    case 'rel': return hasTallMath(node.left) || hasTallMath(node.right)
    case 'seq': return node.items.some(hasTallMath)
  }
}

function unwrapParens(node: Node): Node {
  if (node.type === 'paren' && node.open === '(' && node.close === ')') {
    return node.inner
  }
  return node
}

function formatSubscript(raw: string): string {
  const trimmed = raw.trim()
  if (WORD_SUBSCRIPTS.has(trimmed) || /^[A-Za-z]{3,}$/.test(trimmed)) {
    return `\\text{${trimmed}}`
  }
  return compileInner(trimmed)
}

function compileInner(raw: string): string {
  // Compile inner script expression without infinite recursion
  if (/^[A-Za-z\u03b1-\u03c9\u0391-\u03a9\d+\-−,*′' ]+$/.test(raw)) {
    return raw
      .replace(/−/g, '-')
      .replace(/′/g, "'")
      .replace(/([\u03b1-\u03c9\u0391-\u03a9])/g, (_, g) => (GREEK_MAP[g] ?? g) + ' ')
      .trim()
  }
  return plainMathToTex(raw)
}

function emitNode(node: Node): string {
  switch (node.type) {
    case 'atom':
      return node.tex
    case 'script': {
      const baseTex = emitNode(node.base)
      const subTex = node.sub !== undefined ? `_{${node.sub}}` : ''
      const supTex = node.sup !== undefined ? `^{${node.sup}}` : ''
      return `${baseTex}${subTex}${supTex}`
    }
    case 'paren': {
      const innerTex = emitNode(node.inner)
      if (node.stretch || hasTallMath(node.inner)) {
        const openCmd = node.open === '(' ? '\\left(' : node.open === '[' ? '\\left[' : `\\left${node.open}`
        const closeCmd = node.close === ')' ? '\\right)' : node.close === ']' ? '\\right]' : `\\right${node.close}`
        return `${openCmd}${innerTex}${closeCmd}`
      }
      return `${node.open}${innerTex}${node.close}`
    }
    case 'unary': {
      const argTex = emitNode(node.arg)
      if (node.op === '\\sqrt') return `\\sqrt{${emitNode(unwrapParens(node.arg))}}`
      if (node.op === '\\forall' || node.op === '\\exists') return `${node.op} ${argTex}`
      return `${node.op}${argTex}`
    }
    case 'juxta': {
      let out = ''
      for (let idx = 0; idx < node.items.length; idx++) {
        const cur = node.items[idx]
        const curTex = emitNode(cur)
        if (idx > 0) {
          const prev = node.items[idx - 1]
          const prevTex = emitNode(prev)
          if (cur.type === 'atom' && cur.isDiff) {
            out += `\\,${curTex}`
          } else if (
            prev.type === 'atom' && prev.isFunc && cur.type !== 'paren'
          ) {
            out += ` ${curTex}`
          } else if (
            prev.type === 'atom' && prev.isBigOp
          ) {
            out += ` ${curTex}`
          } else if (
            prev.type === 'script' && prev.base.type === 'atom' && prev.base.isBigOp
          ) {
            out += ` ${curTex}`
          } else if (/\\[A-Za-z]+$/.test(prevTex) && /^[A-Za-z0-9]/.test(curTex)) {
            out += ` ${curTex}`
          } else {
            out += curTex
          }
        } else {
          out += curTex
        }
      }
      return out
    }
    case 'div': {
      const numTex = emitNode(unwrapParens(node.num))
      const denTex = emitNode(unwrapParens(node.den))
      return `\\frac{${numTex}}{${denTex}}`
    }
    case 'mul': {
      const leftTex = emitNode(node.left)
      const rightTex = emitNode(node.right)
      if (node.op === '') {
        if (node.left.type === 'atom' && (node.left.isBigOp || node.left.isFunc)) {
          return `${leftTex} ${rightTex}`
        }
        if (node.left.type === 'script' && node.left.base.type === 'atom' && node.left.base.isBigOp) {
          return `${leftTex} ${rightTex}`
        }
        if (node.right.type === 'atom' && node.right.isDiff) {
          return `${leftTex}\\,${rightTex}`
        }
        if (/\\[A-Za-z]+$/.test(leftTex) && /^[A-Za-z0-9]/.test(rightTex)) {
          return `${leftTex} ${rightTex}`
        }
        return `${leftTex}${rightTex}`
      }
      return `${leftTex} ${node.op} ${rightTex}`
    }
    case 'add':
      return `${emitNode(node.left)} ${node.op} ${emitNode(node.right)}`
    case 'rel':
      return `${emitNode(node.left)} ${node.op} ${emitNode(node.right)}`
    case 'seq':
      return node.items.map(emitNode).join(', ')
  }
}

class PlainMathParser {
  private pos = 0
  constructor(private readonly tokens: Token[]) {}

  private peek(offset = 0): Token | undefined {
    return this.tokens[this.pos + offset]
  }

  private consume(): Token {
    return this.tokens[this.pos++]
  }

  parse(): Node {
    if (!this.tokens.length) return { type: 'atom', tex: '' }
    return this.parseSeq()
  }

  private parseSeq(): Node {
    const items: Node[] = [this.parseRel()]
    while (this.peek()?.kind === 'COMMA') {
      this.consume()
      if (!this.peek() || this.isCloseDelim(this.peek()!)) break
      items.push(this.parseRel())
    }
    return items.length === 1 ? items[0] : { type: 'seq', items }
  }

  private parseRel(): Node {
    let left = this.parseAdd()
    while (this.peek()?.kind === 'REL') {
      const op = this.consume().value
      if (!this.peek() || this.isCloseDelim(this.peek()!)) break
      const right = this.parseAdd()
      left = { type: 'rel', left, op, right }
    }
    return left
  }

  private parseAdd(): Node {
    let left = this.parseMul()
    while (this.peek()?.kind === 'OP' && (this.peek()!.value === '+' || this.peek()!.value === '-' || this.peek()!.value === '\\pm' || this.peek()!.value === '\\mp')) {
      const op = this.consume().value
      if (!this.peek() || this.isCloseDelim(this.peek()!)) break
      const right = this.parseMul()
      left = { type: 'add', left, op, right }
    }
    return left
  }

  private parseMul(): Node {
    let left = this.parseDiv()
    while (true) {
      const next = this.peek()
      if (!next) break
      if (next.kind === 'OP' && (next.value === '\\cdot' || next.value === '\\times' || next.value === '*')) {
        const opToken = this.consume()
        const opTex = opToken.value === '*' ? '\\cdot' : opToken.value
        if (!this.peek() || this.isCloseDelim(this.peek()!)) break
        const right = this.parseDiv()
        left = { type: 'mul', left, op: opTex, right }
        continue
      }
      if (this.canStartPrimary(next)) {
        const right = this.parseDiv()
        left = { type: 'mul', left, op: '', right }
        continue
      }
      break
    }
    return left
  }

  private parseDiv(): Node {
    let left = this.parseUnary()
    while (this.peek()?.kind === 'OP' && this.peek()!.value === '/') {
      this.consume()
      if (!this.peek() || this.isCloseDelim(this.peek()!)) break
      const right = this.parseUnary()
      left = { type: 'div', num: left, den: right }
    }
    return left
  }

  private parseUnary(): Node {
    const tok = this.peek()
    if (tok && ((tok.kind === 'OP' && (tok.value === '-' || tok.value === '+' || tok.value === '\\pm' || tok.value === '\\mp' || tok.value === '\\forall' || tok.value === '\\exists' || tok.value === '\\nabla')) || tok.kind === 'SQRT')) {
      this.consume()
      if (!this.peek() || this.isCloseDelim(this.peek()!)) return { type: 'atom', tex: tok.value }
      const arg = tok.kind === 'SQRT' ? this.parseFactor() : this.parseDiv()
      return { type: 'unary', op: tok.value, arg }
    }
    return this.parseJuxta()
  }

  private parseJuxta(): Node {
    const items: Node[] = [this.parseFactor()]
    while (true) {
      const prev = items[items.length - 1]
      if (prev.type === 'atom' && prev.isPartial) break
      const next = this.peek()
      if (!next || next.kind === 'PARTIAL' || next.kind === 'BIGOP' || next.kind === 'SQRT') break
      // Stop tight juxtaposition on space unless continuing a differential `d<var>`
      if (next.spaceBefore) break
      if (!this.canStartPrimary(next)) break
      items.push(this.parseFactor())
    }
    return items.length === 1 ? items[0] : { type: 'juxta', items }
  }

  private parseFactor(): Node {
    const tok = this.peek()
    // Differential `d` followed immediately by a variable or partial `∂`
    if (tok?.kind === 'IDENT' && tok.raw === 'd') {
      const next = this.peek(1)
      if (next && !next.spaceBefore && (next.kind === 'IDENT' || next.kind === 'GREEK') && !MATH_FUNC_WORDS.has(next.raw ?? '')) {
        this.consume()
        const varNode = this.parseFactor()
        return { type: 'atom', tex: `d${emitNode(varNode)}`, isDiff: true }
      }
    }
    if (tok?.kind === 'PARTIAL') {
      this.consume()
      const next = this.peek()
      if (next && !next.spaceBefore && (next.kind === 'IDENT' || next.kind === 'GREEK') && !MATH_FUNC_WORDS.has(next.raw ?? '')) {
        const varTok = this.consume()
        const baseNode: Node = { type: 'atom', tex: varTok.value }
        let sub: string | undefined
        let sup: string | undefined
        while (this.peek() && (this.peek()!.kind === 'SUB' || this.peek()!.kind === 'SUB_GROUP' || this.peek()!.kind === 'SUP' || this.peek()!.kind === 'CARET_GROUP')) {
          const sTok = this.consume()
          if (sTok.kind === 'SUB' || sTok.kind === 'SUB_GROUP') {
            sub = sTok.kind === 'SUB' ? formatSubscript(sTok.value) : compileInner(sTok.value)
          } else {
            sup = compileInner(sTok.value)
          }
        }
        const varNode: Node = (sub !== undefined || sup !== undefined)
          ? { type: 'script', base: baseNode, sub, sup }
          : baseNode
        return { type: 'atom', tex: `\\partial ${emitNode(varNode)}`, isPartial: true }
      }
      return { type: 'atom', tex: '\\partial', isPartial: true }
    }
    return this.parsePostfix()
  }

  private parsePostfix(): Node {
    let node = this.parsePrimary()
    while (true) {
      const next = this.peek()
      if (!next) break
      if (next.kind === 'SUB' || next.kind === 'SUB_GROUP') {
        this.consume()
        const subTex = next.kind === 'SUB' ? formatSubscript(next.value) : compileInner(next.value)
        if (node.type === 'script' && node.sub === undefined) {
          node.sub = subTex
        } else {
          node = { type: 'script', base: node, sub: subTex }
        }
        continue
      }
      if (next.kind === 'SUP' || next.kind === 'CARET_GROUP') {
        this.consume()
        const supTex = next.kind === 'SUP' ? compileInner(next.value) : compileInner(next.value)
        if (node.type === 'script' && node.sup === undefined) {
          node.sup = supTex
        } else {
          node = { type: 'script', base: node, sup: supTex }
        }
        continue
      }
      if (next.kind === 'PRIME') {
        this.consume()
        const p = next.value
        if (node.type === 'script') {
          node.sup = node.sup ? `${node.sup}${p}` : p
        } else {
          node = { type: 'script', base: node, sup: p }
        }
        continue
      }
      // Postfix `*` (like `P*`) when not followed by a primary expression
      if (next.kind === 'OP' && next.value === '*' && !next.spaceBefore && (!this.peek(1) || !this.canStartPrimary(this.peek(1)!))) {
        this.consume()
        if (node.type === 'script') {
          node.sup = node.sup ? `${node.sup}*` : '*'
        } else {
          node = { type: 'script', base: node, sup: '*' }
        }
        continue
      }
      // Postfix function call `f(x)` or indexing `D[i][j]` when attached without space
      if ((next.kind === 'LPAREN' || next.kind === 'LBRACK') && !next.spaceBefore) {
        const argNode = this.parsePrimary()
        node = { type: 'juxta', items: [node, argNode] }
        continue
      }
      break
    }
    return node
  }

  private parsePrimary(): Node {
    const tok = this.peek()
    if (!tok) return { type: 'atom', tex: '' }

    if (tok.kind === 'LPAREN') {
      this.consume()
      if (this.peek()?.kind === 'RPAREN') {
        this.consume()
        return { type: 'atom', tex: '()' }
      }
      const inner = this.parseSeq()
      if (this.peek()?.kind === 'RPAREN') this.consume()
      return { type: 'paren', open: '(', close: ')', inner, stretch: false }
    }
    if (tok.kind === 'LBRACK') {
      this.consume()
      if (this.peek()?.kind === 'RBRACK') {
        this.consume()
        return { type: 'atom', tex: '[]' }
      }
      const inner = this.parseSeq()
      if (this.peek()?.kind === 'RBRACK') this.consume()
      return { type: 'paren', open: '[', close: ']', inner, stretch: false }
    }
    if (tok.kind === 'LCEIL') {
      this.consume()
      const inner = this.parseSeq()
      if (this.peek()?.kind === 'RCEIL') this.consume()
      return { type: 'paren', open: '\\lceil', close: '\\rceil', inner, stretch: true }
    }
    if (tok.kind === 'LFLOOR') {
      this.consume()
      const inner = this.parseSeq()
      if (this.peek()?.kind === 'RFLOOR') this.consume()
      return { type: 'paren', open: '\\lfloor', close: '\\rfloor', inner, stretch: true }
    }
    if (tok.kind === 'LANGLE') {
      this.consume()
      const inner = this.parseSeq()
      if (this.peek()?.kind === 'RANGLE') this.consume()
      return { type: 'paren', open: '\\langle', close: '\\rangle', inner, stretch: true }
    }
    if (tok.kind === 'NORM') {
      this.consume()
      const normTokens: Token[] = []
      let depth = 0
      while (this.peek()) {
        const cur = this.peek()!
        if (cur.kind === 'LPAREN' || cur.kind === 'LBRACK' || cur.kind === 'LCEIL' || cur.kind === 'LFLOOR') depth++
        else if ((cur.kind === 'RPAREN' || cur.kind === 'RBRACK' || cur.kind === 'RCEIL' || cur.kind === 'RFLOOR') && depth > 0) depth--
        else if (cur.kind === 'NORM' && depth === 0) break
        normTokens.push(this.consume())
      }
      if (this.peek()?.kind === 'NORM') {
        this.consume()
        const inner = new PlainMathParser(normTokens).parse()
        return { type: 'paren', open: '\\|', close: '\\|', inner, stretch: true }
      }
      return { type: 'atom', tex: '\\|' }
    }
    if (tok.kind === 'BAR') {
      this.consume()
      const barTokens: Token[] = []
      let depth = 0
      while (this.peek()) {
        const cur = this.peek()!
        if (cur.kind === 'LPAREN' || cur.kind === 'LBRACK' || cur.kind === 'LCEIL' || cur.kind === 'LFLOOR') depth++
        else if ((cur.kind === 'RPAREN' || cur.kind === 'RBRACK' || cur.kind === 'RCEIL' || cur.kind === 'RFLOOR') && depth > 0) depth--
        else if (cur.kind === 'BAR' && depth === 0) break
        barTokens.push(this.consume())
      }
      if (this.peek()?.kind === 'BAR') {
        this.consume()
        const inner = new PlainMathParser(barTokens).parse()
        return { type: 'paren', open: '|', close: '|', inner, stretch: hasTallMath(inner) }
      }
      return { type: 'atom', tex: '|' }
    }

    this.consume()
    if (tok.kind === 'BIGOP') return { type: 'atom', tex: tok.value, isBigOp: true }
    if (tok.kind === 'IDENT' && tok.raw && MATH_FUNC_WORDS.has(tok.raw)) {
      return { type: 'atom', tex: tok.value, isFunc: true }
    }
    return { type: 'atom', tex: tok.value }
  }

  private isCloseDelim(tok: Token): boolean {
    return tok.kind === 'RPAREN' || tok.kind === 'RBRACK' || tok.kind === 'RCEIL'
      || tok.kind === 'RFLOOR' || tok.kind === 'RANGLE' || tok.kind === 'COMMA'
  }

  private canStartPrimary(tok: Token): boolean {
    return tok.kind === 'NUM' || tok.kind === 'SCI' || tok.kind === 'IDENT'
      || tok.kind === 'GREEK' || tok.kind === 'BIGOP' || tok.kind === 'PARTIAL'
      || tok.kind === 'SQRT' || tok.kind === 'LPAREN' || tok.kind === 'LBRACK'
      || tok.kind === 'LCEIL' || tok.kind === 'LFLOOR' || tok.kind === 'LANGLE'
      || tok.kind === 'NORM' || tok.kind === 'BAR'
  }
}

/**
 * Compile a detected plain-text mathematical expression into LaTeX suitable for Temml.
 */
export function plainMathToTex(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  if (trimmed === 'Σ车次') return '\\sum_{\\text{车次}}'
  if (trimmed === 'Σ') return '\\sum'

  const normalized = expandUnicodeScripts(trimmed)
  const tokens = tokenizePlainMath(normalized)
  if (!tokens.length) return trimmed
  const ast = new PlainMathParser(tokens).parse()
  return emitNode(ast)
}
