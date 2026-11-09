/**
 * 智能体输出过滤 · 纯规则内核
 *
 * 边界：
 * - 只处理「显示层文本」，不改 AG-UI 事件、replyText、transcript 原始数据。
 * - 隐藏框架注入通知与常态进度；决策、阻塞与交付回报转换成可读说明。
 * - 普通正文保留路径、任务 ID 与哈希；显式交接块中的内部清单收进过程详情。
 * - 不确定时 fail-open：宁可多显示，不误删结论。
 * - 不碰 DOM，可单测；流式与一次性共用同一套状态机。
 *
 * 为什么按行缓冲：
 * Phase 1 先保证「同一段文本按任意位置切分 delta，最终结果一致」。
 * 逐字吐出的平滑优化留给 Phase 2；这里不做 partial-line 猜测，避免
 * 「先显示、后消失」的闪烁。超长单行由 maxLineHold 兜底。
 */

import { taskResultText } from './taskResultText'
import { DsmlFilter } from './dsml'

export type FilterCategory =
  | 'thinking'
  | 'system'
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
  /** 丢弃系统通知与常态进度；决策/阻塞/结果回报仍保留；默认 true */
  dropProtocol?: boolean
  /** 丢弃纯寒暄；默认 false（影子阶段只统计） */
  dropAck?: boolean
  /** 丢弃纯运维播报；默认 false（误伤风险高，Phase 2 再打开） */
  dropOps?: boolean
  /** 可选短写 task_xxx / 会话 ID / 产物路径 / 哈希；数模核验需要原值，默认 false */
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
  sanitizeInline: false,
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
const FENCE_RE = /^\s*(?:`{3,}|~{3,})/
// 与实际平台 AguiWakeupTarget / SessionProgressService / HitlRecoveryGuardMiddleware 对齐。
// [PLAN] / [DECISION] / [LOG] 等未被证明是本项目内部协议，不能仅凭名字丢弃。
const NOTIFICATION_PREFIXES = ['[异步任务完成通知]', '[停滞自检]', '[HITL_RECOVERY]']
const SYSTEM_TAG = '<system-notification>'
const SYSTEM_TAG_END = '</system-notification>'

/** 平台明确的注入通知前缀；真实本地用户输入不走此判断。 */
export function isSystemInjectedText(text: string): boolean {
  const t = text.trimStart()
  return NOTIFICATION_PREFIXES.some((prefix) => t.startsWith(prefix)) ||
    t.startsWith(SYSTEM_TAG)
}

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
  return ['[进度]', '[HITL_REQUIRED]', '【TASK_RESULT】', '```', '~~~', SYSTEM_TAG,
    ...NOTIFICATION_PREFIXES].some(
    (mark) => mark.startsWith(t) || t.startsWith(mark),
  )
}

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

function isActionableProgress(progress: ProgressInfo): boolean {
  // 只确认两种常态可以省略；缺状态/新状态也保留，避免吞掉未来的阻塞语义。
  return !['执行中', '已完成'].includes(progress.status)
}

export function waitingProgressText(progress: ProgressInfo): string {
  return [
    '**等待你确认下一步**',
    progress.phase && `当前阶段：${progress.phase}`,
    progress.done.length && `已完成：${progress.done.join('、')}`,
    progress.doing.length && `待确认内容：${progress.doing.join('、')}`,
    progress.next ? `下一步：${progress.next}` : '请在对话区说明你的选择或修改意见',
    progress.remaining.length && `后续待办：${progress.remaining.join('、')}`,
  ].filter(Boolean).join('\n\n')
}

function progressNoticeText(progress: ProgressInfo): string {
  if (progress.status === '等待人工') return waitingProgressText(progress)
  return [
    `**任务进展：${progress.status}**`,
    progress.phase && `当前阶段：${progress.phase}`,
    progress.done.length && `已完成：${progress.done.join('、')}`,
    progress.doing.length && `当前事项：${progress.doing.join('、')}`,
    progress.remaining.length && `待处理：${progress.remaining.join('、')}`,
    progress.next && `下一步：${progress.next}`,
  ].filter(Boolean).join('\n\n')
}

/** 围栏整段是什么协议；不是协议就返回 null（普通代码围栏原样保留） */
function fenceCategory(content: string): FilterCategory | null {
  const t = content.trim()
  if (!t) return null
  // 只有整段都是常态进度才可省略；混有答案/代码、人工决策或阻塞说明时保留。
  const lines = t.split('\n').filter((line) => line.trim())
  if (lines.every((line) => {
    const progress = line.match(PROGRESS_RE)
    return progress && PROGRESS_FIELD_RE.test(progress[1]) && !isActionableProgress(parseProgress(progress[1]))
  })) return 'progress'
  // question_id / primary_artifacts / qa_report 都可能是用户需要的逐问结果，不据此吞 JSON。
  return null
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
    const dropped = opts.dropProtocol && !isActionableProgress(info)
    items.push({ category: 'progress', text: rawLine, line: lineNo, dropped })
    const text = opts.dropProtocol && ['等待人工', '部分完成', '已阻塞'].includes(info.status) ? progressNoticeText(info) : rawLine
    return { text: dropped ? '' : text, dropped, items, progress: info }
  }

  const hitl = rawLine.match(HITL_RE)
  if (hitl && HITL_FIELD_RE.test(hitl[1])) {
    // 表单登记/重建可能失败，文本不能随之消失。保留问题、选项与影响作为兜底。
    items.push({ category: 'gate', text: rawLine, line: lineNo, dropped: false })
    return { text: opts.dropProtocol ? `需要你确认：${hitl[1]}` : rawLine, dropped: false, items }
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
  private previousCR = false
  private lineNo = 1
  private fence: { opener: string; lines: string[]; startLine: number } | null = null
  private task: { opener: string; lines: string[]; startLine: number; fence: string } | null = null
  private queued: FilteredItem[] = []
  private progress: ProgressInfo | undefined
  /** 框架通知的后续行也属于通知；不能只删标题而留下任务 JSON。 */
  private notification = false
  private systemTag = false
  private dsml = new DsmlFilter()
  private thinking = false
  private inlineTicks = 0
  private seenContent = false
  /** 当前未完成行已经先显示出去的长度（仅 eagerPartial） */
  private partialEmitted = 0

  constructor(options: FilterOptions = {}) {
    this.opts = resolveOptions(options)
  }

  push(delta: string): FilterChunk {
    if (!delta) return this.take('')
    // CRLF 可能跨两个 delta；上一片的 CR 已转成换行，不再重复计下一片的 LF。
    const chunk = this.previousCR && delta.startsWith('\n') ? delta.slice(1) : delta
    this.previousCR = delta.endsWith('\r')
    this.pending += chunk.replace(/\r\n?/g, '\n')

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
    if (this.opts.eagerPartial && !this.fence && !this.task && !this.notification && !this.systemTag && !this.thinking && !this.dsml.active && !this.pending.includes('<') && this.pending) {
      if (!couldBeProtocolLine(this.pending) && this.pending.length > this.partialEmitted) {
        out += this.pending.slice(this.partialEmitted)
        this.partialEmitted = this.pending.length
      }
    }

    /* 超长单行兜底：分段喂也能出字；正常行仍等到换行，保证切分一致 */
    if (!this.opts.eagerPartial && !this.fence && !this.task && !this.notification && !this.systemTag && !this.thinking && !this.dsml.active && !this.pending.includes('<') &&
      !couldBeProtocolLine(this.pending) && this.pending.length > this.opts.maxLineHold) {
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
      if (FENCE_RE.test(line) && line.trimStart().startsWith(this.fence.opener.trimStart().slice(0, 3))) {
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
      const fence = /^\s*(`{3,}|~{3,})/.exec(line)
      if (fence) {
        if (this.task.fence && fence[1] === this.task.fence && line.trim() === this.task.fence) {
          const out = this.closeTask()
          this.lineNo += 1
          return out
        }
        if (!this.task.fence) this.task.fence = fence[1]
      }
      this.lineNo += 1
      return ''
    }

    if (!this.seenContent && line.trim()) {
      this.notification = NOTIFICATION_PREFIXES.some((prefix) => line.trimStart().startsWith(prefix))
      this.seenContent = true
    }
    if (this.notification) {
      this.queued.push({ category: 'system', text: line, line: this.lineNo++, dropped: this.opts.dropProtocol })
      return this.opts.dropProtocol ? '' : `${line}${complete ? '\n' : ''}`
    }

    if (this.systemTag || line.trimStart().startsWith(SYSTEM_TAG)) {
      const end = line.indexOf(SYSTEM_TAG_END)
      this.systemTag = end < 0
      const cut = end < 0 ? line.length : end + SYSTEM_TAG_END.length
      this.queued.push({ category: 'system', text: line.slice(0, cut), line: this.lineNo, dropped: this.opts.dropProtocol })
      if (!this.opts.dropProtocol) {
        this.lineNo += 1
        return `${line}${complete ? '\n' : ''}`
      }
      line = line.slice(cut)
      skip = 0
      if (!line.trim()) {
        this.lineNo += 1
        return ''
      }
    }

    if (!this.thinking && !this.dsml.active && FENCE_RE.test(line)) {
      this.fence = { opener: line, lines: [], startLine: this.lineNo }
      this.lineNo += 1
      return ''
    }

    if (!this.thinking && !this.dsml.active && TASK_RESULT_START_RE.test(line)) {
      this.task = { opener: line, lines: [], startLine: this.lineNo, fence: '' }
      this.lineNo += 1
      if (TASK_RESULT_END_RE.test(line)) return this.closeTask()
      return ''
    }

    if (!this.thinking && !this.dsml.active && TASK_RESULT_END_RE.test(line)) {
      this.lineNo += 1
      return this.opts.dropProtocol ? '' : `${line}\n`
    }

    const dsml = this.dsml.ranges(line)
    if (dsml.length) {
      const dropped = this.opts.dropProtocol
      for (const [start, end] of dsml) {
        this.queued.push({ category: 'system', text: line.slice(start, end), line: this.lineNo, dropped })
      }
      if (dropped) {
        for (const [start, end] of dsml.reverse()) line = line.slice(0, start) + line.slice(end)
      }
      if (!line.trim()) { this.lineNo += 1; return '' }
    }

    line = this.separateThinking(line)
    if (!line && this.thinking) { this.lineNo += 1; return '' }
    const decision = decideLine(line, this.lineNo, this.opts)
    this.lineNo += 1
    this.queued.push(...decision.items)
    if (decision.progress) this.progress = decision.progress
    if (decision.dropped) return ''
    const text = skip > 0 ? decision.text.slice(Math.min(skip, decision.text.length)) : decision.text
    return complete && !this.thinking ? `${text}\n` : text
  }

  private separateThinking(line: string): string {
    let cursor = 0
    let answer = ''
    let ticks = this.inlineTicks
    // 现场残缺形态是行首 <thinkingAll good，不能靠英文内容猜测归类。
    const broken = /^\s*<thinking(?=[A-Z\s]|$)(?!>)/.exec(line)
    if (!this.thinking && !ticks && broken) { this.thinking = true; cursor = broken[0].length }
    const tokens = /`+|<\/?(?:thinking|analysis|summary)>/gi
    tokens.lastIndex = cursor
    for (let token = tokens.exec(line); token; token = tokens.exec(line)) {
      const mark = token[0]
      if (this.thinking) {
        if (!/^<\/(?:thinking|analysis|summary)>$/i.test(mark)) continue
        this.queued.push({ category: 'thinking', text: line.slice(cursor, token.index), line: this.lineNo, dropped: true })
        this.thinking = false
        cursor = tokens.lastIndex
      } else if (mark.startsWith('`')) {
        if (!ticks) ticks = mark.length
        else if (ticks === mark.length) ticks = 0
      } else if (!ticks && /^<(?:thinking|analysis|summary)>$/i.test(mark)) {
        answer += line.slice(cursor, token.index)
        cursor = tokens.lastIndex
        this.thinking = true
      }
    }
    this.inlineTicks = ticks
    if (this.thinking) {
      this.queued.push({ category: 'thinking', text: line.slice(cursor), line: this.lineNo, dropped: true })
      return answer
    }
    return answer + line.slice(cursor)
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
    this.queued.push({ category: 'artifact', text: content, line: t.startLine, dropped: this.opts.dropProtocol })
    return `${this.opts.dropProtocol ? taskResultText(content) : content}\n`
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
