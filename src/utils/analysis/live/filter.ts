/**
 * 智能体输出过滤 · 纯规则内核（Phase 0/1）
 *
 * 边界：
 * - 只处理「显示层文本」，不改 AG-UI 事件、replyText、transcript 原始数据。
 * - 默认只整行丢弃协议块（[进度] / [HITL_REQUIRED] / 【TASK_RESULT】）；
 *   运维播报默认保留，路径、任务 ID、哈希默认只做短写。
 * - 不确定时 fail-open：宁可多显示，不误删结论。
 * - 不碰 DOM，可单测；流式与一次性共用同一套状态机。
 *
 * 为什么按行缓冲：
 * Phase 1 先保证「同一段文本按任意位置切分 delta，最终结果一致」。
 * 逐字吐出的平滑优化留给 Phase 2；这里不做 partial-line 猜测，避免
 * 「先显示、后消失」的闪烁。超长单行由 maxLineHold 兜底。
 */

export type FilterCategory =
  | 'progress'
  | 'gate'
  | 'artifact'
  | 'ack'
  | 'ops'
  | 'path'
  | 'empty'
  | 'answer'

export interface FilteredItem {
  category: FilterCategory
  /** 命中原文（用于详情折叠与影子统计） */
  text: string
  /** 1-based 行号 */
  line: number
  /** 是否真的从 display 里移除 */
  dropped: boolean
}

export interface ProgressInfo {
  phase: string
  done: string[]
  doing: string[]
  remaining: string[]
  next: string
  status: string
}

export interface FilterOptions {
  /** 丢弃 [进度] / [HITL_REQUIRED] / 【TASK_RESULT】；默认 true */
  dropProtocol?: boolean
  /** 丢弃纯寒暄；默认 false（影子阶段只统计） */
  dropAck?: boolean
  /** 丢弃纯运维播报；默认 false（误伤风险高，Phase 2 再打开） */
  dropOps?: boolean
  /** 把 task_xxx / 会话 ID / 产物绝对路径 / 64 位哈希改成短写法；默认 true */
  sanitizeInline?: boolean
  /** 未完成单行最多缓冲多少字符；默认 4096 */
  maxLineHold?: number
  /** 加载中先显示未完成的普通行（仅显示层用；默认 false） */
  eagerPartial?: boolean
}

export interface FilterResult {
  display: string
  items: FilteredItem[]
  progress?: ProgressInfo
}

export interface FilterChunk {
  display: string
  items: FilteredItem[]
  progress?: ProgressInfo
}

export interface DialogueFilter {
  push(delta: string): FilterChunk
  flush(): FilterChunk
}

/** 渲染层适配器：同一条正文可以先按增量显示，收尾时再按完整规则定稿 */
export interface DialogueTextView {
  sync(raw: string, final?: boolean): FilterResult
}

const DEFAULT_OPTIONS: Required<FilterOptions> = {
  dropProtocol: true,
  dropAck: false,
  dropOps: false,
  sanitizeInline: true,
  maxLineHold: 4096,
  eagerPartial: false,
}

const ACK_RE = /^(?:就绪|收到|明白|好的|已就绪|准备就绪)[。.!！]?$/
const PROGRESS_RE = /^\s*\[进度\]\s*(.*)$/
const PROGRESS_FIELD_RE = /(?:阶段|状态|完成|进行中|剩余|下步)=/
const HITL_RE = /^\s*\[HITL_REQUIRED\]\s*(.*)$/
const HITL_FIELD_RE = /(?:问题|选项|影响)=/
const TASK_RESULT_START_RE = /^\s*【TASK_RESULT】\s*(.*)$/
const TASK_RESULT_END_RE = /^\s*(?:【\/TASK_RESULT】|【TASK_RESULT_END】)\s*$/
const FENCE_RE = /^\s*```/

const TASK_ID_G = /\btask_[0-9a-z][0-9a-z_-]{5,}(?:…|\.{3})?/gi
const SESSION_ID_G = /\b(?:main|sub)-[0-9a-f]{8}-[0-9a-f-]{8,}(?:…|\.{3})?/gi
const HASH_G = /\b[a-f0-9]{64}\b/gi
const ARTIFACT_PATH_G = /(^|[\s`(（])((?:[\w.-]+\/)*artifacts\/[^\s`"'）)]+)/g
const OPS_HINT_RE = /(?:已转后台|转后台|重派|取消回执|并发守卫|水位线|轮询|幂等|InvalidApiKey|401|409|仍在后台|还在后台|后台运行|运行中)/i
const CONCLUSION_HINT_RE = /(?:结论|建议|推荐|因此|所以|风险|注意|需要你|请选择|方案|结果|说明)/

/** 未完成行是否可能长成协议标记；可能就先不吐，避免先把协议头闪出来 */
function couldBeProtocolLine(text: string): boolean {
  const t = text.trimStart()
  if (!t) return false
  return ['[进度]', '[HITL_REQUIRED]', '【TASK_RESULT】', '```'].some(
    (mark) => mark.startsWith(t) || t.startsWith(mark),
  )
}

const PROTOCOL_JSON_KEYS = new Set([
  'artifacts',
  'primary_artifacts',
  'question_id',
  'task_result',
  'qa_report',
  'analysis_result',
])

function resolveOptions(options: FilterOptions): Required<FilterOptions> {
  return { ...DEFAULT_OPTIONS, ...options }
}

function splitList(value: string): string[] {
  return value
    .split(/[,，]/)
    .map((s) => s.trim())
    .filter(Boolean)
}

/** 取 `键=值`；值可能是 `[a,b]`，也可能一直延到下一个 ` 键=` 前 */
function fieldValue(rest: string, key: string): string {
  const token = `${key}=`
  const at = rest.indexOf(token)
  if (at < 0) return ''
  const start = at + token.length
  if (rest[start] === '[') {
    const end = rest.indexOf(']', start + 1)
    return end < 0 ? rest.slice(start + 1) : rest.slice(start + 1, end)
  }
  const tail = rest.slice(start)
  const next = tail.search(/\s+[^\s=]+=/)
  return (next < 0 ? tail : tail.slice(0, next)).trim()
}

export function parseProgress(rest: string): ProgressInfo {
  return {
    phase: fieldValue(rest, '阶段'),
    done: splitList(fieldValue(rest, '完成')),
    doing: splitList(fieldValue(rest, '进行中')),
    remaining: splitList(fieldValue(rest, '剩余')),
    next: fieldValue(rest, '下步'),
    status: fieldValue(rest, '状态'),
  }
}

function protocolJsonCategory(content: string): FilterCategory | null {
  const t = content.trim()
  if (!t || (t[0] !== '{' && t[0] !== '[')) return null
  try {
    const parsed = JSON.parse(t) as unknown
    if (!parsed || typeof parsed !== 'object') return null
    const keys = Array.isArray(parsed) ? [] : Object.keys(parsed as Record<string, unknown>)
    return keys.some((k) => PROTOCOL_JSON_KEYS.has(k)) ? 'artifact' : null
  } catch {
    return null
  }
}

/** 围栏整段是什么协议；不是协议就返回 null（普通代码围栏原样保留） */
function fenceCategory(content: string): FilterCategory | null {
  const t = content.trim()
  if (!t) return null
  if (/^\[进度\]/m.test(t) && PROGRESS_FIELD_RE.test(t)) return 'progress'
  if (/^\[HITL_REQUIRED\]/m.test(t) && HITL_FIELD_RE.test(t)) return 'gate'
  if (/【TASK_RESULT】/.test(t)) return 'artifact'
  return protocolJsonCategory(t)
}

function basename(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean)
  return parts.length ? parts[parts.length - 1] : path
}

function sanitizeInline(line: string): string {
  return line
    .replace(TASK_ID_G, '后台任务')
    .replace(SESSION_ID_G, '会话')
    .replace(ARTIFACT_PATH_G, (_match: string, prefix: string, file: string) => `${prefix}${basename(file)}`)
    .replace(HASH_G, '校验值')
}

function addOnce(items: FilteredItem[], category: FilterCategory, text: string, line: number, dropped: boolean): void {
  if (!items.some((i) => i.category === category)) {
    items.push({ category, text, line, dropped })
  }
}

interface LineDecision {
  text: string
  dropped: boolean
  items: FilteredItem[]
  progress?: ProgressInfo
}

function decideLine(rawLine: string, lineNo: number, opts: Required<FilterOptions>): LineDecision {
  const items: FilteredItem[] = []
  const trimmed = rawLine.trim()
  if (!trimmed) return { text: rawLine, dropped: false, items }

  const progress = rawLine.match(PROGRESS_RE)
  if (progress && PROGRESS_FIELD_RE.test(progress[1] ?? '')) {
    const info = parseProgress(progress[1] ?? '')
    const dropped = opts.dropProtocol
    items.push({ category: 'progress', text: rawLine, line: lineNo, dropped })
    return { text: dropped ? '' : rawLine, dropped, items, progress: info }
  }

  if (HITL_RE.test(rawLine) && HITL_FIELD_RE.test(rawLine)) {
    const dropped = opts.dropProtocol
    items.push({ category: 'gate', text: rawLine, line: lineNo, dropped })
    return { text: dropped ? '' : rawLine, dropped, items }
  }

  if (ACK_RE.test(trimmed)) {
    const dropped = opts.dropAck
    items.push({ category: 'ack', text: rawLine, line: lineNo, dropped })
    return { text: dropped ? '' : rawLine, dropped, items }
  }

  const hasTask = rawLine.match(TASK_ID_G)
  const hasSession = rawLine.match(SESSION_ID_G)
  const hasHash = rawLine.match(HASH_G)
  const hasPath = rawLine.match(ARTIFACT_PATH_G)
  const opsHint = OPS_HINT_RE.test(rawLine)
  const conclusionHint = CONCLUSION_HINT_RE.test(rawLine)
  const opsOnly = opsHint && !conclusionHint

  if (hasTask || hasSession || hasHash) {
    addOnce(items, 'ops', rawLine, lineNo, opts.dropOps && opsOnly)
  }
  if (hasPath) {
    addOnce(items, 'path', rawLine, lineNo, false)
  }
  if (opsHint) {
    addOnce(items, 'ops', rawLine, lineNo, opts.dropOps && opsOnly)
  }

  let text = opts.sanitizeInline ? sanitizeInline(rawLine) : rawLine
  const drop = opts.dropOps && opsOnly
  if (drop) text = ''
  return { text, dropped: drop, items }
}

class StreamFilter implements DialogueFilter {
  private readonly opts: Required<FilterOptions>
  private pending = ''
  private lineNo = 1
  private fence: { opener: string; lines: string[]; startLine: number } | null = null
  private task: { opener: string; lines: string[]; startLine: number } | null = null
  private queued: FilteredItem[] = []
  private progress: ProgressInfo | undefined
  /** 当前未完成行已经先显示出去的长度（仅 eagerPartial） */
  private partialEmitted = 0

  constructor(options: FilterOptions = {}) {
    this.opts = resolveOptions(options)
  }

  push(delta: string): FilterChunk {
    if (!delta) return this.take('')
    this.pending += delta.replace(/\r\n?/g, '\n')

    let out = ''
    for (;;) {
      const nl = this.pending.indexOf('\n')
      if (nl < 0) break
      const line = this.pending.slice(0, nl)
      this.pending = this.pending.slice(nl + 1)
      const skip = this.partialEmitted
      this.partialEmitted = 0
      out += this.consumeLine(line, true, skip)
    }

    /* 显示层：普通未完成行先吐字；协议行/代码围栏先扣住，避免闪现。 */
    if (this.opts.eagerPartial && !this.fence && !this.task && this.pending) {
      if (!couldBeProtocolLine(this.pending) && this.pending.length > this.partialEmitted) {
        out += this.pending.slice(this.partialEmitted)
        this.partialEmitted = this.pending.length
      }
    }

    /* 超长单行兜底：分段喂也能出字；正常行仍等到换行，保证切分一致 */
    if (!this.opts.eagerPartial && !this.fence && !this.task && this.pending.length > this.opts.maxLineHold) {
      out += this.consumeLine(this.pending, false)
      this.pending = ''
    }
    return this.take(out)
  }

  flush(): FilterChunk {
    let out = ''
    if (this.pending) {
      const skip = this.partialEmitted
      this.partialEmitted = 0
      out += this.consumeLine(this.pending, true, skip)
      this.pending = ''
    }
    if (this.fence) out += this.closeFence()
    if (this.task) out += this.closeTask()
    return this.take(out)
  }

  private consumeLine(line: string, complete: boolean, skip = 0): string {
    if (this.fence) {
      if (FENCE_RE.test(line)) {
        const out = this.closeFence(line)
        this.lineNo += 1
        return out
      }
      this.fence.lines.push(line)
      this.lineNo += 1
      return ''
    }

    if (this.task) {
      if (TASK_RESULT_END_RE.test(line)) {
        const out = this.closeTask(line)
        this.lineNo += 1
        return out
      }
      this.task.lines.push(line)
      this.lineNo += 1
      return ''
    }

    if (FENCE_RE.test(line)) {
      this.fence = { opener: line, lines: [], startLine: this.lineNo }
      this.lineNo += 1
      return ''
    }

    if (TASK_RESULT_START_RE.test(line)) {
      this.task = { opener: line, lines: [], startLine: this.lineNo }
      this.lineNo += 1
      if (TASK_RESULT_END_RE.test(line)) return this.closeTask()
      return ''
    }

    const decision = decideLine(line, this.lineNo, this.opts)
    this.lineNo += 1
    this.queued.push(...decision.items)
    if (decision.progress) this.progress = decision.progress
    if (decision.dropped) return ''
    const text = skip > 0 ? decision.text.slice(Math.min(skip, decision.text.length)) : decision.text
    return complete ? `${text}\n` : text
  }

  private closeFence(closingLine?: string): string {
    const f = this.fence
    if (!f) return ''
    this.fence = null
    const content = f.lines.join('\n')
    const category = fenceCategory(content)
    const block = closingLine === undefined
      ? (content ? `${f.opener}\n${content}` : f.opener)
      : (content ? `${f.opener}\n${content}\n${closingLine}` : `${f.opener}\n${closingLine}`)

    if (category) {
      const dropped = this.opts.dropProtocol
      this.queued.push({ category, text: block, line: f.startLine, dropped })
      if (category === 'progress') {
        const first = content.split('\n').find((l) => /^\s*\[进度\]/.test(l))
        if (first) this.progress = parseProgress(first.replace(/^\s*\[进度\]\s*/, ''))
      }
      return dropped ? '' : `${block}\n`
    }
    return `${block}\n`
  }

  private closeTask(closingLine?: string): string {
    const t = this.task
    if (!t) return ''
    this.task = null
    const lines = [t.opener, ...t.lines, ...(closingLine === undefined ? [] : [closingLine])]
    const content = lines.join('\n')
    const dropped = this.opts.dropProtocol
    this.queued.push({ category: 'artifact', text: content, line: t.startLine, dropped })
    return dropped ? '' : `${content}\n`
  }

  private take(display: string): FilterChunk {
    const items = this.queued
    this.queued = []
    return { display, items, progress: this.progress }
  }
}

export function createDialogueFilter(options: FilterOptions = {}): DialogueFilter {
  return new StreamFilter(options)
}

/**
 * 一次性过滤。
 *
 * 与流式入口共用同一个状态机；测试会用「按不同大小切 delta」验证结果一致。
 */
export function filterDialogueText(raw: string, options: FilterOptions = {}): FilterResult {
  const filter = createDialogueFilter(options)
  const first = filter.push(raw)
  const last = filter.flush()
  let display = `${first.display}${last.display}`
  /* 行状态机为完整行补 \n；原文没有尾换行时去掉这一枚合成换行。
     其余空白（尤其代码围栏内的空行）必须原样保留。 */
  if (!/(?:\r\n|\r|\n)$/.test(raw) && display.endsWith('\n')) display = display.slice(0, -1)
  const items = [...first.items, ...last.items]
  if (!display.trim() && raw.trim()) {
    display = ''
    items.push({ category: 'empty', text: raw.trim().slice(0, 160), line: 1, dropped: true })
  }
  return {
    display,
    items,
    progress: last.progress ?? first.progress,
  }
}

/**
 * 流式显示适配器。
 *
 * 加载中：普通正文立即显示，协议行/协议围栏先扣住，避免先闪现再消失。
 * 收尾：直接按完整规则重算一次，保证最终结果与一次性过滤完全一致。
 */
class TextView implements DialogueTextView {
  private readonly opts: FilterOptions
  private stream: DialogueFilter
  private source = ''
  private streamed = ''
  private items: FilteredItem[] = []
  private progress: ProgressInfo | undefined
  private finalSource = ''
  private finalResult: FilterResult | null = null

  constructor(options: FilterOptions = {}) {
    this.opts = { ...options }
    this.stream = this.makeStream()
  }

  sync(raw: string, final = false): FilterResult {
    if (final) {
      if (this.finalResult && this.finalSource === raw) return cloneResult(this.finalResult)
      const result = filterDialogueText(raw, this.opts)
      this.finalSource = raw
      this.finalResult = cloneResult(result)
      return cloneResult(result)
    }

    if (this.finalResult || !raw.startsWith(this.source)) this.reset()
    const delta = raw.slice(this.source.length)
    if (delta) {
      this.apply(this.stream.push(delta))
      this.source = raw
    }

    /* 加载中的尾换行来自已完整吐出的上一行，是真实分隔，不当作合成换行删掉。 */
    return {
      display: this.streamed,
      items: this.items.map((item) => ({ ...item })),
      progress: cloneProgress(this.progress),
    }
  }

  private makeStream(): DialogueFilter {
    /* 加载中先不做行内短写：未完成行的前缀可能正好截在 task_ / 路径中间，
       先吐原文、收尾再统一按完整规则定稿，避免半截文本被错误改写。 */
    return createDialogueFilter({ ...this.opts, eagerPartial: true, sanitizeInline: false })
  }

  private reset(): void {
    this.stream = this.makeStream()
    this.source = ''
    this.streamed = ''
    this.items = []
    this.progress = undefined
    this.finalSource = ''
    this.finalResult = null
  }

  private apply(chunk: FilterChunk): void {
    this.streamed += chunk.display
    this.items.push(...chunk.items)
    if (chunk.progress) this.progress = chunk.progress
  }
}

function cloneProgress(progress: ProgressInfo | undefined): ProgressInfo | undefined {
  if (!progress) return undefined
  return {
    ...progress,
    done: [...progress.done],
    doing: [...progress.doing],
    remaining: [...progress.remaining],
  }
}

function cloneResult(result: FilterResult): FilterResult {
  return {
    display: result.display,
    items: result.items.map((item) => ({ ...item })),
    progress: cloneProgress(result.progress),
  }
}

export function createDialogueView(options: FilterOptions = {}): DialogueTextView {
  return new TextView(options)
}
