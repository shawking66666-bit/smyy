import temml from 'temml'
import { findPlainMathSpans, plainMathToTex } from '@/legacy/prototype/detail/plainMath'

const MAX_CACHE = 512
const mathCache = new Map<string, string>()

const INLINE_DELIM_RE = /\\\(([^\n]+?)\\\)|\$(?![\s$])((?:\\.|[^\\$\n])+?)(?<!\s)\$(?![\d$])/g

export function escMathHtml(s: string): string {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export interface RenderTexOptions {
  silentError?: boolean
  errorClass?: string
  tag?: boolean
}

/**
 * Compile LaTeX to MathML via Temml with bounded LRU/FIFO in-memory caching for 0-latency streaming.
 */
export function renderTexCached(source: string, displayMode: boolean, opts: RenderTexOptions = {}): string {
  const raw = String(source ?? '')
  const trimmed = raw.trim()
  if (!trimmed) return ''

  const tagMatch = opts.tag ? /\\tag\{([^{}]+)\}/.exec(trimmed) : null
  const cleanTex = tagMatch ? trimmed.replace(/\\tag\{[^{}]+\}/g, '').trim() : trimmed
  const key = `${displayMode ? 'D' : 'I'}:${cleanTex}`

  let mathml = mathCache.get(key)
  if (mathml === undefined) {
    try {
      mathml = temml.renderToString(cleanTex, {
        displayMode,
        throwOnError: true,
        trust: false,
        xml: true,
        annotate: false,
      })
      if (mathCache.size >= MAX_CACHE) {
        const oldest = mathCache.keys().next().value
        if (oldest !== undefined) mathCache.delete(oldest)
      }
      mathCache.set(key, mathml)
    } catch {
      if (opts.silentError) return escMathHtml(raw)
      const cls = opts.errorClass ?? 'lv-math-error'
      return `<code class="${cls}">${escMathHtml(trimmed)}</code>`
    }
  }

  return tagMatch
    ? `${mathml}<span class="art-equation-number">(${escMathHtml(tagMatch[1])})</span>`
    : mathml
}

/**
 * Render plain-text math spans inside an unescaped prose segment, keeping non-math text escaped.
 */
export function renderPlainMathInText(segment: string): string {
  if (!segment) return ''
  const spans = findPlainMathSpans(segment, false)
  if (!spans.length) return escMathHtml(segment)
  let offset = 0
  let out = ''
  for (const span of spans) {
    out += escMathHtml(segment.slice(offset, span.start))
    const tex = plainMathToTex(span.raw)
    out += tex ? renderTexCached(tex, false, { silentError: true }) : escMathHtml(span.raw)
    offset = span.end
  }
  out += escMathHtml(segment.slice(offset))
  return out
}

export interface RenderInlineOptions {
  allowPlain?: boolean
  silentError?: boolean
  errorClass?: string
}

/**
 * Render an unescaped inline string containing explicit LaTeX (`$...$`, `\(...\)`) and/or plain-text math.
 */
export function renderInlineMathText(text: string, opts: RenderInlineOptions = {}): string {
  if (!text) return ''
  const allowPlain = opts.allowPlain !== false
  const silentError = opts.silentError ?? true
  const re = new RegExp(INLINE_DELIM_RE.source, 'g')
  let offset = 0
  let out = ''
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const gap = text.slice(offset, m.index)
    out += allowPlain ? renderPlainMathInText(gap) : escMathHtml(gap)
    const tex = m[1] ?? m[2] ?? ''
    const rendered = renderTexCached(tex, false, { silentError, errorClass: opts.errorClass })
    out += silentError && rendered === escMathHtml(tex) ? escMathHtml(m[0]) : rendered
    offset = re.lastIndex
  }
  const tail = text.slice(offset)
  out += allowPlain ? renderPlainMathInText(tail) : escMathHtml(tail)
  return out
}

export interface RenderBlockOptions {
  silentError?: boolean
  wrapperClass?: string
  errorClass?: string
  tag?: boolean
}

/**
 * Render a display-mode math block wrapped in a scrollable accessible region.
 */
export function renderDisplayMathBlock(tex: string, opts: RenderBlockOptions = {}): string {
  const wrapperClass = opts.wrapperClass ?? 'lv-math'
  const inner = renderTexCached(tex, true, {
    silentError: opts.silentError ?? false,
    errorClass: opts.errorClass,
    tag: opts.tag ?? true,
  })
  return `<div class="${wrapperClass}" role="region" aria-label="数学公式" tabindex="0">${inner}</div>`
}
