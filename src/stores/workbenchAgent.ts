/**
 * 工作台智能体状态机（2026-10-25）
 *
 * 工作台里真正在干活的是三条通道 —— S1 题目分析（含对话追问）、S2 动画生成、
 * S3 代码生成。它们各有自己的 store 与等待气泡，但**顶栏没有一个地方说得清
 * 「智能体此刻到底在干什么」**：连接、思考、等用户确认、后台跑、完成、失败，
 * 过去只能靠气泡里的进度行各自猜。
 *
 * 这个模块把三条通道的上报收敛成一个**显式状态机**，供顶栏实时监控：
 *
 *   空闲 idle → 连接中 connecting → 思考中 thinking
 *                                   ↘ 等待用户确认 waiting →（提交后回连接中/思考中）
 *                                   ↘ 后台运行 background → 完成 completed
 *   任意活动态 → 失败 failed / 取消中 cancelling → 空闲 idle
 *   刷新/切任务接回产物 → 恢复中 recovering
 *
 * 三条硬约束：
 *   1. **只做前端观测**：不新增、不修改任何后端接口；状态全部由既有 SSE 事件、
 *      闸门、产物轮询与 store 状态推导。
 *   2. **通道互不覆盖**：一个通道（按 run id 区分，代码通道按问）一条记录；
 *      聚合状态按优先级（取消中 > 等待确认 > 思考中 > 连接中 > 后台运行 > 恢复中）
 *      选“主状态”，面板里同时列出全部记录。
 *   3. **取消必须真的能停**：取消按钮只调用外部注册的取消处理器（页面外壳负责
 *      调后端 interrupt 与各通道 abort），状态机自己不发网络请求。
 *      取消期间通道再报 failed 一律忽略 —— 那是取消的自然结果，不是故障。
 *
 * 为什么用 Vue 的 reactive 而不是 Pinia：和 `stores/tasks.ts` 同款 —— 读它的既有
 * 页面外壳（Vue）也有 legacy 桥接层（非 Vue 上下文），一个纯模块 + reactive
 * 快照最省事，也不会把三条通道绑成一个 store。
 */

import { reactive } from 'vue'

/* ── 状态定义 ─────────────────────────────────────────────────────────── */

export type AgentState =
  | 'idle'
  | 'connecting'
  | 'thinking'
  | 'waiting'
  | 'background'
  | 'completed'
  | 'failed'
  | 'cancelling'
  | 'recovering'
  | 'paused'

export type AgentChannel = 'analysis' | 'chat' | 'animation' | 'code'

export const AGENT_STATE_LABEL: Record<AgentState, string> = {
  idle: '空闲',
  connecting: '连接中',
  thinking: '思考中',
  waiting: '等待用户确认',
  background: '后台运行',
  completed: '完成',
  failed: '失败',
  cancelling: '取消中',
  recovering: '恢复中',
  paused: '已暂停',
}

/** 通道常量与默认标题 */
const CHANNEL_LABEL: Record<AgentChannel, string> = {
  analysis: '题目分析',
  chat: '对话追问',
  animation: '动画生成',
  code: '代码生成',
}

const CODE_CN = ['一', '二', '三', '四', '五', '六', '七', '八']

export function codeRunId(qi: number): string {
  return `code:${qi}`
}

export function codeLabel(qi: number): string {
  return `代码 · 问题${CODE_CN[qi] ?? String(qi + 1)}`
}

export function channelOfRunId(id: string): AgentChannel {
  if (id.startsWith('code:')) return 'code'
  if (id === 'chat') return 'chat'
  if (id === 'animation') return 'animation'
  return 'analysis'
}

export function stateLabel(state: AgentState): string {
  return AGENT_STATE_LABEL[state] ?? state
}

/* ── 对外视图 ─────────────────────────────────────────────────────────── */

export interface AgentRunView {
  /** 通道内的稳定 id：analysis / chat / animation / code:<qi> */
  id: string
  channel: AgentChannel
  channelLabel: string
  label: string
  state: AgentState
  /** 当前状态的人话说明（顶栏与面板都显示这一句） */
  detail: string
  /** 本轮 run 起跑时刻 */
  startedAt: number
  /** 进入当前状态的时刻 */
  since: number
  updatedAt: number
  /** 思考段数 / 工具调用次数 / 已输出字数（来自事件流与通道进度） */
  think: number
  tools: number
  textLength: number
  lastTool: string
  runId: string
  /** 代码通道的问题号 */
  qi?: number
}

export interface AgentTransition {
  at: number
  id: string
  label: string
  from: AgentState
  to: AgentState
  detail: string
}

export interface AgentMonitorView {
  state: AgentState
  label: string
  detail: string
  /** 主状态进入时刻 */
  since: number
  /** 主状态所属 run 的起跑时刻 */
  startedAt: number
  /** 主状态对应的 run id；空串 = 没有记录 */
  activeId: string
}

/** 当前所有通道记录（含刚结束、尚未自动归零的） */
export const agentRuns = reactive<AgentRunView[]>([])
/** 聚合后的主状态 —— 顶栏徽标只读这一份 */
export const agentMonitor = reactive<AgentMonitorView>({
  state: 'idle',
  label: AGENT_STATE_LABEL.idle,
  detail: '',
  since: 0,
  startedAt: 0,
  activeId: '',
})
/** 最近状态变化（面板里的「最近变化」） */
export const agentHistory = reactive<AgentTransition[]>([])

/* ── 状态迁移表 ───────────────────────────────────────────────────────── */

/*
 * 允许的迁移。刻意写得宽一点：真实通道会遇到「流关了但后台补出新事件」
 * 「失败后重试成功」这类路径，状态机不能因为没列边就把真实进展丢掉；
 * 真正要防的是 **终态被普通事件拉回活动态** —— 那靠各上报函数的入口守卫。
 */
const ALLOWED: Record<AgentState, readonly AgentState[]> = {
  idle: ['connecting', 'recovering', 'completed', 'failed', 'paused'],
  connecting: ['thinking', 'waiting', 'background', 'completed', 'failed', 'cancelling', 'recovering', 'paused', 'idle'],
  thinking: ['waiting', 'background', 'completed', 'failed', 'cancelling', 'recovering', 'paused', 'idle'],
  waiting: ['thinking', 'connecting', 'background', 'completed', 'failed', 'cancelling', 'recovering', 'paused', 'idle'],
  background: ['thinking', 'waiting', 'completed', 'failed', 'cancelling', 'recovering', 'paused', 'idle'],
  completed: ['idle', 'connecting', 'recovering', 'cancelling', 'paused'],
  failed: ['idle', 'connecting', 'recovering', 'cancelling', 'completed', 'paused'],
  cancelling: ['idle', 'failed', 'completed', 'paused'],
  recovering: ['idle', 'completed', 'failed', 'connecting', 'thinking', 'waiting', 'background', 'cancelling', 'paused'],
  paused: ['idle', 'connecting', 'recovering', 'completed', 'failed'],
}

/** 聚合优先级：越靠前越“主” */
const PRIORITY: readonly AgentState[] = [
  'cancelling',
  'waiting',
  'thinking',
  'connecting',
  'background',
  'recovering',
]

const ACTIVE_STATES: ReadonlySet<AgentState> = new Set<AgentState>([
  'connecting',
  'thinking',
  'waiting',
  'background',
  'cancelling',
  'recovering',
])

export function isActiveAgentState(state: AgentState): boolean {
  return ACTIVE_STATES.has(state)
}

/** 结束态会在保留一段时间后自动回落到「空闲」—— 它只用于让用户看见这一轮的结果 */
export interface AgentHoldTimings {
  completed: number
  failed: number
  idle: number
  skip: number
}

const holdTimings: AgentHoldTimings = {
  completed: 12_000,
  failed: 0,
  idle: 45_000,
  skip: 700,
}

/** 测试与调参用：改终结态停留多长 */
export function setAgentHoldTimings(patch: Partial<AgentHoldTimings>): void {
  Object.assign(holdTimings, patch)
}

/* ── 内部存储 ─────────────────────────────────────────────────────────── */

const records = new Map<string, AgentRunView>()
const flushTimers = new Map<string, ReturnType<typeof setTimeout>>()
const holdTimers = new Map<string, ReturnType<typeof setTimeout>>()
const cancelTimers = new Map<string, ReturnType<typeof setTimeout>>()

interface ActivityBuffer {
  textLength: number
  tools: number
  think: number
  lastTool: string
  /**
   * 通道是否给了权威进度（onProgress 的累计值）。
   * 给了之后事件流只负责“还活着”，不再自己数 —— 否则工具次数会翻倍。
   */
  authoritative: boolean
  dirty: boolean
}

const activityBuf = new Map<string, ActivityBuffer>()

function now(): number {
  return Date.now()
}

function bufferOf(id: string): ActivityBuffer {
  let b = activityBuf.get(id)
  if (!b) {
    b = { textLength: 0, tools: 0, think: 0, lastTool: '', authoritative: false, dirty: false }
    activityBuf.set(id, b)
  }
  return b
}

function clearTimer(map: Map<string, ReturnType<typeof setTimeout>>, id: string): void {
  const t = map.get(id)
  if (t !== undefined) {
    clearTimeout(t)
    map.delete(id)
  }
}

function trimHistory(): void {
  if (agentHistory.length > 40) agentHistory.splice(0, agentHistory.length - 40)
}

function pushHistory(run: AgentRunView, from: AgentState, to: AgentState, detail: string): void {
  agentHistory.push({
    at: now(),
    id: run.id,
    label: run.label,
    from,
    to,
    detail,
  })
  trimHistory()
}

/**
 * 一次状态迁移。同态调用只更新说明（不刷历史）；
 * 不在迁移表里的边直接忽略 —— 这是状态机的硬闸门。
 */
function transition(
  run: AgentRunView,
  to: AgentState,
  detail: string,
  opts: { force?: boolean; quiet?: boolean } = {},
): boolean {
  const from = run.state
  if (from === to) {
    run.detail = detail
    run.updatedAt = now()
    syncMonitor()
    return true
  }
  if (!opts.force && !ALLOWED[from].includes(to)) return false

  run.state = to
  run.detail = detail
  run.since = now()
  run.updatedAt = run.since
  if (!opts.quiet) pushHistory(run, from, to, detail)

  /* 结束态/取消后的自动归零 */
  clearTimer(holdTimers, run.id)
  clearTimer(cancelTimers, run.id)
  if (to === 'completed' || to === 'failed') scheduleHold(run)
  else if (to === 'idle') scheduleIdleRemoval(run)

  syncMonitor()
  return true
}

function scheduleHold(run: AgentRunView): void {
  const wait = run.state === 'completed' ? holdTimings.completed : holdTimings.failed
  if (wait <= 0) return
  const t = setTimeout(() => {
    holdTimers.delete(run.id)
    if (run.state !== 'completed' && run.state !== 'failed') return
    const note = run.state === 'completed' ? '上一轮已完成' : `上一轮失败：${run.detail}`
    transition(run, 'idle', note, { quiet: true })
  }, wait)
  holdTimers.set(run.id, t)
}

function scheduleIdleRemoval(run: AgentRunView): void {
  const t = setTimeout(() => {
    holdTimers.delete(run.id)
    if (run.state === 'idle') removeRun(run.id, false)
  }, holdTimings.idle)
  holdTimers.set(run.id, t)
}

function removeRun(id: string, sync = true): void {
  records.delete(id)
  activityBuf.delete(id)
  clearTimer(flushTimers, id)
  clearTimer(holdTimers, id)
  clearTimer(cancelTimers, id)
  const i = agentRuns.findIndex((r) => r.id === id)
  if (i >= 0) agentRuns.splice(i, 1)
  if (sync) syncMonitor()
}

function createRun(id: string, state: AgentState, detail: string, meta?: AgentRunMeta): AgentRunView {
  const channel = channelOfRunId(id)
  const label = meta?.label || (channel === 'code' ? codeLabel(meta?.qi ?? Number(id.split(':')[1] ?? 0)) : CHANNEL_LABEL[channel])
  const at = now()
  const run = reactive<AgentRunView>({
    id,
    channel,
    channelLabel: CHANNEL_LABEL[channel],
    label,
    state: 'idle',
    detail,
    startedAt: at,
    since: at,
    updatedAt: at,
    think: 0,
    tools: 0,
    textLength: 0,
    lastTool: '',
    runId: meta?.runId || '',
    qi: meta?.qi,
  })
  records.set(id, run)
  agentRuns.push(run)
  const b = bufferOf(id)
  b.textLength = 0
  b.tools = 0
  b.think = 0
  b.lastTool = ''
  b.authoritative = false
  b.dirty = false
  transition(run, state, detail, { force: true })
  return run
}

/** 确保记录存在（结束态上报可能先于任何 begin） */
function ensureRun(id: string, meta?: AgentRunMeta): AgentRunView {
  return records.get(id) ?? createRun(id, 'idle', '刚刚结束', meta)
}

/* ── 聚合 ─────────────────────────────────────────────────────────────── */

function mostRecent(list: AgentRunView[]): AgentRunView {
  let best = list[0]
  for (const r of list) if (r.updatedAt >= best.updatedAt) best = r
  return best
}

function aggregateDetail(dominant: AgentRunView): string {
  const active = agentRuns.filter((r) => isActiveAgentState(r.state))
  if (active.length > 1) {
    const names = active.map((r) => r.label).join('、')
    return `${names} 同时进行 · ${dominant.detail}`
  }
  return dominant.detail
}

function syncMonitor(): void {
  let dominant: AgentRunView | null = null
  for (const state of PRIORITY) {
    const candidates = agentRuns.filter((r) => r.state === state)
    if (candidates.length) {
      dominant = mostRecent(candidates)
      break
    }
  }
  if (!dominant) {
    for (const terminal of ['failed', 'paused', 'completed'] as const) {
      const candidates = agentRuns.filter((r) => r.state === terminal)
      if (candidates.length) {
        dominant = mostRecent(candidates)
        break
      }
    }
  }
  if (!dominant) {
    agentMonitor.state = 'idle'
    agentMonitor.label = AGENT_STATE_LABEL.idle
    agentMonitor.detail = ''
    agentMonitor.since = 0
    agentMonitor.startedAt = 0
    agentMonitor.activeId = ''
    return
  }
  agentMonitor.state = dominant.state
  agentMonitor.label = AGENT_STATE_LABEL[dominant.state]
  agentMonitor.detail = aggregateDetail(dominant)
  agentMonitor.since = dominant.since
  agentMonitor.startedAt = dominant.startedAt
  agentMonitor.activeId = dominant.id
}

/* ── 活动量（事件流 / 进度） ──────────────────────────────────────────── */

function scheduleFlush(id: string): void {
  if (flushTimers.has(id)) return
  const t = setTimeout(() => {
    flushTimers.delete(id)
    const run = records.get(id)
    const b = activityBuf.get(id)
    if (!run || !b || !b.dirty) return
    run.textLength = b.textLength
    run.tools = b.tools
    run.think = b.think
    if (b.lastTool) run.lastTool = b.lastTool
    run.updatedAt = now()
    b.dirty = false
    syncMonitor()
  }, 160)
  flushTimers.set(id, t)
}

function readToolName(ev: Record<string, unknown>): string {
  for (const key of ['toolCallName', 'toolName', 'name']) {
    const v = ev[key]
    if (typeof v === 'string' && v) return v
  }
  const meta = ev['metadata']
  if (meta && typeof meta === 'object' && typeof (meta as Record<string, unknown>)['toolName'] === 'string') {
    return (meta as Record<string, unknown>)['toolName'] as string
  }
  return ''
}

/* ── 对外上报 API ─────────────────────────────────────────────────────── */

export interface AgentRunMeta {
  label?: string
  detail?: string
  runId?: string
  qi?: number
  preserveFailed?: boolean
}

/** 发起一次 run：进入「连接中」 */
export function agentConnect(id: string, meta?: AgentRunMeta): AgentRunView {
  const detail = meta?.detail || '正在连接智能体…'
  const existing = records.get(id)
  if (existing) {
    clearTimer(holdTimers, id)
    clearTimer(cancelTimers, id)
    const b = bufferOf(id)
    b.textLength = 0
    b.tools = 0
    b.think = 0
    b.lastTool = ''
    b.authoritative = false
    b.dirty = false
    existing.state = 'idle'
    existing.startedAt = now()
    existing.think = 0
    existing.tools = 0
    existing.textLength = 0
    existing.lastTool = ''
    if (meta?.label) existing.label = meta.label
    if (meta?.runId) existing.runId = meta.runId
    if (meta?.qi !== undefined) existing.qi = meta.qi
    transition(existing, 'connecting', detail, { force: true })
    return existing
  }
  return createRun(id, 'connecting', detail, meta)
}

/** 只更新说明，不动状态（连接前的准备步骤、排队说明都走这里） */
export function agentDetail(id: string, detail: string): void {
  const run = records.get(id)
  if (!run) return
  run.detail = detail
  run.updatedAt = now()
  syncMonitor()
}

/** 运行中改标签（不动状态）：用户指令认出了阶段名，run 标签跟着换，
 *  顶栏徽章的步骤名才跟得上实际推进（2026-11-10） */
export function agentLabel(id: string, label: string): void {
  const run = records.get(id)
  if (!run || !label || run.label === label) return
  run.label = label
  run.updatedAt = now()
  syncMonitor()
}

/** 流里来了第一个事件：连接中 → 思考中 */
export function agentTouch(id: string, detail = '智能体已连接，正在思考…'): void {
  const run = records.get(id)
  if (!run) return
  if (run.state === 'connecting') {
    transition(run, 'thinking', detail)
    return
  }
  /* 后台阶段仍可能有补拉事件：保持「后台运行」，只说明有新进展 */
  if (run.state === 'background') {
    const b = bufferOf(id)
    b.dirty = true
    scheduleFlush(id)
  }
}

/** 增量事件：同时充当“还活着”的信号与（无权威进度时的）活动量统计 */
export function agentStreamEvent(id: string, ev: Record<string, unknown>): void {
  const run = records.get(id)
  if (!run) return
  agentTouch(id)
  if (!isActiveAgentState(run.state)) return
  const type = String(ev['type'] ?? '')
  const b = bufferOf(id)
  /* 思考段数不在通道的 onProgress 里，事件流自己数（权威进度只压正文/工具计数） */
  if (type === 'THINKING_BLOCK_START') {
    b.think += 1
    b.dirty = true
  }
  if (!b.authoritative) {
    if (/TEXT_MESSAGE_CONTENT/i.test(type)) {
      const delta = typeof ev['delta'] === 'string' ? ev['delta'] : ''
      if (delta) {
        b.textLength += delta.length
        b.dirty = true
      }
    }
    if (/TOOL_CALL_START/i.test(type)) {
      b.tools += 1
      const name = readToolName(ev)
      if (name) b.lastTool = name
      b.dirty = true
    }
  }
  if (b.dirty) scheduleFlush(id)
}

/** 通道给来的权威进度（onProgress 的累计值） */
export function agentActivity(
  id: string,
  p: { textLength?: number; toolCalls?: number; lastTool?: string },
): void {
  const run = records.get(id)
  if (!run) return
  const b = bufferOf(id)
  b.authoritative = true
  if (typeof p.textLength === 'number') b.textLength = p.textLength
  if (typeof p.toolCalls === 'number') {
    /* 进度里的工具次数只增不减；用户重试会重置 buffer，这里不做回退 */
    b.tools = Math.max(b.tools, p.toolCalls)
  }
  if (p.lastTool) b.lastTool = p.lastTool
  b.dirty = true
  if (run.state === 'connecting') transition(run, 'thinking', '智能体已连接，正在思考…')
  scheduleFlush(id)
}

/** 智能体挂出闸门：等用户确认 */
export function agentWaiting(id: string, detail = '等待你在右栏确认'): AgentRunView {
  const run = records.get(id) ?? createRun(id, 'waiting', detail)
  if (run.state === 'cancelling') return run
  transition(run, 'waiting', detail, { force: true })
  return run
}

/** 用户提交了确认，run 继续跑 */
export function agentResumed(id: string, detail = '已提交确认，智能体继续执行…'): void {
  const run = records.get(id)
  if (!run || run.state !== 'waiting') return
  transition(run, 'connecting', detail)
}

/** 清除其他通道残留的「等待确认」态，避免闸门已处理后顶栏仍提示等待确认 */
export function agentClearWaiting(excludeId?: string): void {
  for (const run of agentRuns) {
    if (excludeId && run.id === excludeId) continue
    if (run.state === 'waiting') {
      transition(run, 'idle', '确认已处理', { quiet: true })
    }
  }
}

/** 本地流已收，后端仍在后台推进（产物流水线 / 子智能体） */
export function agentBackground(id: string, detail = '模型已交回，正在等后台产物落盘'): AgentRunView {
  const run = records.get(id) ?? createRun(id, 'background', detail)
  if (run.state === 'cancelling') return run
  if (run.state === 'completed' || run.state === 'failed' || run.state === 'idle') return run
  transition(run, 'background', detail, { force: true })
  return run
}

/** 本轮完成 */
export function agentDone(id: string, detail = '本轮已完成'): void {
  const run = ensureRun(id)
  if (run.state === 'cancelling') return
  transition(run, 'completed', detail, { force: true })
}

/** 本轮失败（取消期间的上报一律忽略） */
export function agentFailed(id: string, reason = '智能体运行失败'): void {
  const run = records.get(id) ?? createRun(id, 'failed', reason)
  if (run.state === 'cancelling') return
  transition(run, 'failed', reason, { force: true })
}

/** 刷新 / 切任务：开始接回本会话已有产物 */
export function agentRecover(id: string, meta?: AgentRunMeta): AgentRunView {
  const detail = meta?.detail || '正在接回本会话已有产物…'
  const existing = records.get(id)
  if (existing && meta?.preserveFailed && existing.state === 'failed') return existing
  if (existing && isActiveAgentState(existing.state)) return existing
  if (existing) {
    clearTimer(holdTimers, id)
    clearTimer(cancelTimers, id)
    existing.startedAt = now()
    existing.think = 0
    existing.tools = 0
    existing.textLength = 0
    existing.lastTool = ''
    const b = bufferOf(id)
    b.textLength = 0
    b.tools = 0
    b.think = 0
    b.lastTool = ''
    b.authoritative = false
    b.dirty = false
    if (meta?.label) existing.label = meta.label
    transition(existing, 'recovering', detail, { force: true })
    return existing
  }
  return createRun(id, 'recovering', detail, meta)
}

/** 接回结束但没有产物：静默回到空闲（不会在顶栏留下“恢复中”的假象） */
export function agentRecoverMiss(id: string, detail = '本会话还没有可接回的产物'): void {
  const run = records.get(id)
  if (!run || run.state !== 'recovering') return
  transition(run, 'idle', detail, { quiet: true })
}

/** 用户点了跳过 / 暂停：短暂显示「取消中」，随后回到空闲 */
export function agentSkip(id: string, detail = '正在停止等待…'): void {
  const run = records.get(id)
  if (!run || !isActiveAgentState(run.state) || run.state === 'cancelling') return
  transition(run, 'cancelling', detail, { force: true })
  const t = setTimeout(() => {
    cancelTimers.delete(id)
    if (run.state === 'cancelling') transition(run, 'idle', '已取消（后台可能仍在运行）', { quiet: true })
  }, holdTimings.skip)
  cancelTimers.set(id, t)
}

/** 用户点了取消，等待收尾 */
export function agentCancelling(id: string, detail = '正在取消这次运行…'): void {
  const run = records.get(id)
  if (!run || !isActiveAgentState(run.state) || run.state === 'cancelling') return
  transition(run, 'cancelling', detail, { force: true })
}

/** 用户打断或暂停任务：显式保留「已暂停」态，直到继续或重新发起 */
export function agentPaused(id: string, detail = '当前执行已暂停，可随时在对话区继续'): AgentRunView {
  const run = records.get(id) ?? createRun(id, 'paused', detail)
  transition(run, 'paused', detail, { force: true })
  return run
}

/** 关闭/忽略已结束或失败的状态提示 */
export function agentDismissTerminal(id?: string): void {
  if (id) {
    const run = records.get(id)
    if (run && (run.state === 'failed' || run.state === 'completed' || run.state === 'paused')) {
      removeRun(id)
    }
    return
  }
  for (const run of [...agentRuns]) {
    if (run.state === 'failed' || run.state === 'completed' || run.state === 'paused') {
      removeRun(run.id, false)
    }
  }
  syncMonitor()
}

/** 取消完成（或本地已收手） */
export function agentCancelled(id: string, detail = '已取消'): void {
  const run = records.get(id)
  if (!run) return
  if (run.state === 'cancelling') transition(run, 'idle', detail, { quiet: true })
}

/* ── 取消处理器（由页面外壳注册） ─────────────────────────────────────── */

export type AgentCancelHandler = (run: AgentRunView) => Promise<void> | void

let cancelHandler: AgentCancelHandler | null = null

export function setAgentCancelHandler(fn: AgentCancelHandler | null): void {
  cancelHandler = fn
}

export function hasAgentCancelHandler(): boolean {
  return cancelHandler !== null
}

export function canCancelAgentRun(run: AgentRunView): boolean {
  return (
    cancelHandler !== null &&
    run.state !== 'cancelling' &&
    run.state !== 'recovering' &&
    isActiveAgentState(run.state)
  )
}

/** 取消某条 run：置「取消中」→ 调外部处理器（后端中断 + 通道 abort）→ 回「空闲」 */
export async function cancelAgentRun(id: string): Promise<void> {
  const run = records.get(id)
  if (!run || !cancelHandler || !canCancelAgentRun(run)) return
  transition(run, 'cancelling', '正在取消，等待后端收尾…', { force: true })
  try {
    await cancelHandler(run)
    if (run.state === 'cancelling') transition(run, 'idle', '已取消', { quiet: true })
  } catch (e) {
    if (run.state === 'cancelling') {
      transition(run, 'failed', `取消失败：${e instanceof Error ? e.message : String(e)}`, { force: true })
    }
  }
}

/* ── 清理 ─────────────────────────────────────────────────────────────── */

export function agentClear(id: string): void {
  removeRun(id)
}

export function agentClearChannel(channel: AgentChannel): void {
  for (const run of [...agentRuns]) {
    if (run.channel === channel) removeRun(run.id, false)
  }
  syncMonitor()
}

export function agentClearAll(): void {
  for (const run of [...agentRuns]) removeRun(run.id, false)
  syncMonitor()
}

/** 清空状态变化历史（测试 / 换账号时用） */
export function agentClearHistory(): void {
  agentHistory.splice(0, agentHistory.length)
}

/** 测试用：读内部记录（不进入响应式数组时也能断言） */
export function peekAgentRuns(): AgentRunView[] {
  return [...records.values()]
}