/**
 * 工作台任务仓：taskId 是工作身份，caseId 是题目，threadId 是平台会话。
 * 本地索引按平台 / agent / 智能体账号分区；旧共享缓存原样保留待迁移。
 * 查看选择与执行状态分别管理；刷新后的执行状态须重新核实。
 * 本轮仍沿用 localStorage 与远端 v1 会话扩展；结构化持久化在第二步实现。
 */

import { computed, ref, shallowRef, watch } from 'vue'
import { readWorkbench, writeWorkbench, MAX_REMOTE_RAIL, MAX_REMOTE_STREAM, WORKBENCH_VERSION, type WorkbenchSnapshot } from '@/api/workbenchStore'
import { fetchSessionWorkState } from '@/api/session'
import { refreshTaskScope, taskScope, type TaskScope } from '@/stores/taskScope'
import { createUuid } from '@/utils/uuid'
import { TASK_PHASES, type TaskPhase } from '@/utils/analysis/taskPhase'
import { problemTitleFromInput } from '@/utils/problemFileTitle'

export interface WorkTask {
  /** 任务 id（本地 UUID，不由题面派生） */
  id: string
  /** 平台、智能体和账号归属；远端 v1 快照不能改写。 */
  scope: TaskScope
  /** 原始题面（恢复 state.workTitle 与题目身份用），显示题名不覆盖它。 */
  title: string
  /** 读题产物中的题名仅用于显示，不改变原始题面与会话键。 */
  displayTitle?: string
  displayTitleSource?: 'auto' | 'manual'
  /** 内置题号（'p3' 之类）；用户自己输入的题目为空串 */
  protoId: string
  /** 是不是从题目详情页进来的（来自详情页的才算内置题） */
  fromDetail: boolean
  createdAt: number
  /** 最后一次动过的时间（对话区有变化 / 阶段变化时更新） */
  updatedAt: number
  /** 顶栏那条阶段文案（顶栏徽章已下掉，现由 snapshotWork 从 core.phase 映射；只喂任务行副标题） */
  stage: string
  commandPhase: TaskPhase
  /**
   * 顶栏六步进度条走到第几步（0 = 全局分析，5 = 论文）。
   *
   * 为什么任务仓要管它：那条进度条只在 `startWork()` 里由 `renderSteps()` 画过一次，
   * 刷新 / 换任务时没人补 —— 用户回来看到的是空的一块（2026-10-12 取证）。
   * 存下来，恢复时才画得出「他当时停在哪一步」，而不是一律高亮第一步。
   */
  step: number
  /** 对话区 HTML 快照 */
  stream: string
  /**
   * 右栏「闸门」区的 HTML 快照。
   *
   * 为什么单独存：2026-10-12 起人工决策闸门**不再进对话流**，只在右栏渲染
   * （用户定的布局：左对话 / 右闸门+产物）。它也就不在 `stream` 里了 ——
   * 不单独存的话，刷新或切任务回来右栏会空掉，用户以为闸门丢了。
   */
  rail: string
  /**
   * 这条任务的**会话键**（形如 `user-3z12ft` / `2026-C`）。
   *
   * 开题那一刻由页面外壳算一次并记下（那时附件暂存区一定是对的），此后一律按它
   * 查会话，不再重新推导 —— 暂存区是内存态，刷新或切视图就没
   * （2026-10-09 修：正是它把暂停/删除逼到回落一条 404 的死会话）。
   */
  caseId: string
  /**
   * 这条任务在平台后端那边的**会话 id**（形如 main-xxxxxxxx-…）。
   *
   * 运行通路通过任务 ID 读写本字段；异步落地回调携带账号代次与任务 ID。
   * 空串 = 这条任务还没跑过真实 run（后端没有它的会话），暂停/删除就只能改本地。
   */
  threadId: string
  /** 用户主动暂停过（后端那份 run 已被 interrupt 端点叫停，产物目录保留） */
  paused: boolean
  /**
   * 开题那一刻的**题目文件名列表**（题面由文件承担的任务才有）。
   *
   * 附件暂存区是内存态，刷新即丢 —— 不把文件名持久化下来，「用题目文件开的题」
   * 刷新后就永远解不出题面（resolveCase 返回 null），对话区一句话都发不出去。
   * 文件名列表不变 ⇒ 算出的 caseId 不变 ⇒ 还能接回原会话。
   */
  paperNames: string[]
}

const KEY = 'smyy.work.tasks'
const MAX_TASKS = 12
const MAX_STREAM = 180_000

/** 任务列表（按 updatedAt 倒序，最新的在前） */
export const tasks = ref<WorkTask[]>([])
/** 前台任务 id；空串 = 还没有任何任务 */
export const currentId = ref('')
/** 查看与执行分别管理；保留 currentId 兼容 legacy hooks。 */
export const viewedTaskId = currentId

export type TaskExecutionStatus = 'unknown' | 'idle' | 'running' | 'waiting' | 'stopping' | 'stopped'
export interface TaskExecution {
  status: TaskExecutionStatus
  threadId: string
  checkedAt: number
}
export interface TaskHandle { taskId: string; scopeKey: string; generation: number }
export const taskExecutions = shallowRef<Record<string, TaskExecution>>({})
export const runningTaskIds = computed(() => tasks.value.filter((t) =>
  ['running', 'waiting', 'stopping'].includes(taskExecutions.value[t.id]?.status)).map((t) => t.id))
export const runningTaskId = computed(() => runningTaskIds.value.length === 1 ? runningTaskIds.value[0] : '')

let loadedKey: string | null | undefined
let generation = 0
const executionRevisions = new Map<string, number>()

export function captureTask(id: string): TaskHandle | null {
  const t = getTask(id)
  return t ? { taskId: t.id, scopeKey: t.scope.key, generation } : null
}

export function isTaskHandleCurrent(handle: TaskHandle): boolean {
  refreshTaskScope()
  return handle.generation === generation && handle.scopeKey === taskScope.value?.key &&
    tasks.value.some((t) => t.id === handle.taskId)
}

/** 请求前固定账号与任务，返回时还必须匹配同一代身份和会话。 */
export async function refreshTaskExecution(id: string): Promise<void> {
  const handle = captureTask(id)
  const t = getTask(id)
  if (!handle || !t?.threadId) return
  const threadId = t.threadId
  const revision = (executionRevisions.get(id) || 0) + 1
  executionRevisions.set(id, revision)
  const isCurrent = (): boolean => isTaskHandleCurrent(handle) && getTask(id)?.threadId === threadId &&
    executionRevisions.get(id) === revision
  try {
    const { busy } = await fetchSessionWorkState(t.scope.agentId, threadId, isCurrent)
    if (!isCurrent()) return
    setTaskExecution(handle, busy === null ? 'unknown' : busy ? 'running' : 'idle', threadId)
  } catch {
    if (isCurrent()) {
      setTaskExecution(handle, 'unknown', threadId)
    }
  }
}

export function setTaskExecution(handle: TaskHandle, status: TaskExecutionStatus, threadId = ''): void {
  if (!isTaskHandleCurrent(handle)) return
  executionRevisions.set(handle.taskId, (executionRevisions.get(handle.taskId) || 0) + 1)
  taskExecutions.value = { ...taskExecutions.value,
    [handle.taskId]: { status, threadId: threadId || getTask(handle.taskId)?.threadId || '', checkedAt: Date.now() } }
}

/* ── id / 时间 ───────────────────────────────────────────────────────────── */

const pad = (n: number): string => String(n).padStart(2, '0')

function newId(): string { return `t-${createUuid()}` }

/** 「刚刚 / 12 分钟前 / 昨天 18:20」—— 任务列表用 */
export function relTime(ts: number): string {
  if (!ts) return '—'
  const diff = Date.now() - ts
  if (diff < 60_000) return '刚刚'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`
  const d = new Date(ts)
  if (diff < 86_400_000) return `${pad(d.getHours())}:${pad(d.getMinutes())}`
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** 对话更新只影响排序；执行状态来自运行通路或后端核实。 */
export function isLive(t: WorkTask, _now = Date.now()): boolean {
  return runningTaskIds.value.includes(t.id)
}

/** 列表里显示的短题面（原型的 state.workTitle 用的是 46 字截断，这里跟它一致） */
export function shortTitle(title: string): string {
  const s = (title || '').replace(/\s+/g, ' ').trim()
  if (!s) return '未命名题目'
  return s.length > 26 ? `${s.slice(0, 26)}…` : s
}

/* ── 落盘 ────────────────────────────────────────────────────────────────── */

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

function coerce(v: unknown, scope: TaskScope): WorkTask | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const id = typeof o.id === 'string' ? o.id : ''
  const title = typeof o.title === 'string' ? o.title : ''
  if (!id || !title) return null
  const owner = o.scope as TaskScope | undefined
  if (owner?.key !== scope.key || owner.userId !== scope.userId ||
      owner.platformId !== scope.platformId || owner.agentId !== scope.agentId) return null
  const at = typeof o.updatedAt === 'number' ? o.updatedAt : Date.now()
  return {
    id,
    scope: { ...scope },
    title,
    displayTitle: typeof o.displayTitle === 'string' ? o.displayTitle : '',
    displayTitleSource: o.displayTitleSource === 'manual' ? 'manual' : 'auto',
    protoId: typeof o.protoId === 'string' ? o.protoId : '',
    fromDetail: o.fromDetail === true,
    createdAt: typeof o.createdAt === 'number' ? o.createdAt : at,
    updatedAt: at,
    stage: typeof o.stage === 'string' ? o.stage : '',
    commandPhase: TASK_PHASES.includes(o.commandPhase as TaskPhase) ? o.commandPhase as TaskPhase : '题目分析',
    /* 升级前的老任务没有这个字段 —— 当第 0 步（与 startWork 的起点一致） */
    step: typeof o.step === 'number' ? o.step : 0,
    stream: typeof o.stream === 'string' ? o.stream : '',
    /* 升级前的老任务没有这个字段 —— 当右栏空着（闸门本来也只在等待时才出现） */
    rail: typeof o.rail === 'string' ? o.rail : '',
    /* 升级前的老任务没有这个字段 —— 留空串，暂停/删除会回落到按题面现算那条路 */
    caseId: typeof o.caseId === 'string' && o.caseId
      ? o.caseId
      : (typeof o.threadId === 'string' && o.threadId ? `session-${o.threadId}` : ''),
    threadId: typeof o.threadId === 'string' ? o.threadId : '',
    paused: o.paused === true,
    /* 升级前的老任务没有这个字段 —— 当空列表（那些题刷新后仍需重传一次题目文件） */
    paperNames: Array.isArray(o.paperNames) ? o.paperNames.filter((x) => typeof x === 'string') : [],
  }
}

/** 首次使用或账号空间变化时读盘，同一空间的重复调用不重载 */
export function loadTasks(): void {
  refreshTaskScope()
  const scope = taskScope.value
  if (loadedKey === (scope?.key ?? null)) return
  loadedKey = scope?.key ?? null
  generation += 1
  tasks.value = []
  currentId.value = ''
  taskExecutions.value = {}
  executionRevisions.clear()
  dirty.clear()
  if (!scope) return
  const ls = safeStorage()
  if (!ls) return
  try {
    // 共享旧键没有归属证据，留给第二步迁移；绝不自动认领。
    const raw = ls.getItem(`${KEY}.${scope.key}`)
    if (!raw) return
    const parsed = JSON.parse(raw) as { currentId?: unknown; items?: unknown }
    const items = Array.isArray(parsed.items) ? parsed.items : []
    const list = items.map((item) => coerce(item, scope)).filter((t): t is WorkTask => !!t)
    list.sort((a, b) => b.updatedAt - a.updatedAt)
    tasks.value = list.slice(0, MAX_TASKS)
    currentId.value = typeof parsed.currentId === 'string' ? parsed.currentId : ''
    if (!tasks.value.some((t) => t.id === currentId.value)) currentId.value = tasks.value[0]?.id ?? ''
    taskExecutions.value = Object.fromEntries(tasks.value.map((t) => [t.id,
      { status: t.threadId ? 'unknown' : 'idle', threadId: t.threadId, checkedAt: 0 }]))
  } catch {
    /* 盘上的数据坏了就当没有 —— 不要把整页拖垮 */
  }
}

let writeWarned = false

function persist(): void {
  refreshTaskScope()
  const scope = taskScope.value
  if (!scope || loadedKey !== scope.key) return
  const ls = safeStorage()
  if (!ls) return
  try {
    ls.setItem(`${KEY}.${scope.key}`, JSON.stringify({ v: 2, currentId: currentId.value, items: tasks.value }))
  } catch {
    /* 配额满 / 隐私模式：退化成内存内有效，只提醒一次 */
    if (!writeWarned) {
      writeWarned = true
      console.warn('[workbench] 任务仓落盘失败（localStorage 配额或隐私模式），本次会话只在内存里有效')
    }
  }
}

function resort(): void {
  tasks.value = [...tasks.value].sort((a, b) => b.updatedAt - a.updatedAt)
}

/* ── 后端落盘（2026-10-12：任务与对话存到 smyy 库）────────────────────────────
   口径见文件头。这里只做三件事：攒脏、推、拉。两者都不抛错给调用方 ——
   后端抖一下就退回本地那一份，页面不该因为一次 500 就崩。 */

/** 有改动待推的任务 id */
const dirty = new Set<string>()

/** 记一笔「这条任务变了」。没有会话 id 的直接跳过 —— 那时后端也没这条会话 */
function touch(t: WorkTask | null | undefined): void {
  if (t && t.threadId) dirty.add(t.id)
}

function fitStream(html: string, limit: number): string {
  if (html.length <= limit) return html
  const template = document.createElement('template')
  template.innerHTML = html
  const nodes = Array.from(template.content.children).map(node => ({
    html: node.outerHTML,
    user: node.matches('.msg.me'),
    keep: false,
  }))
  let remaining = limit
  // 保住用户气泡和最近的完整回复。缺少的正文由平台转录补齐。
  const newestFirst = [...nodes].reverse()
  for (const node of [...newestFirst.filter(node => node.user), ...newestFirst.filter(node => !node.user)]) {
    if (node.html.length > remaining) continue
    node.keep = true
    remaining -= node.html.length
  }
  return nodes.filter(node => node.keep).map(node => node.html).join('')
}

export function snapshotOf(t: WorkTask): WorkbenchSnapshot {
  const cut = (s: string, max: number): string => (s.length > max ? `${s.slice(0, max)}<!--truncated-->` : s)
  return {
    v: WORKBENCH_VERSION,
    updatedAt: t.updatedAt,
    title: t.title,
    displayTitle: t.displayTitle,
    displayTitleSource: t.displayTitleSource,
    protoId: t.protoId,
    fromDetail: t.fromDetail,
    createdAt: t.createdAt,
    step: t.step,
    stream: fitStream(t.stream, MAX_REMOTE_STREAM),
    rail: cut(t.rail, MAX_REMOTE_RAIL),
    caseId: t.caseId,
    paused: t.paused,
    paperNames: t.paperNames,
    commandPhase: t.commandPhase,
  }
}

let flushing = false
let flushWarned = false

/**
 * 把攒下的改动推回后端。
 *
 * 由页面外壳按 10 秒的慢节拍调用（离开页面时也调一次）。串行推、失败不重试轰炸：
 * 推失败的那条留在 dirty 里，下一轮自然再试。
 */
export async function flushRemote(): Promise<void> {
  loadTasks()
  if (flushing || !dirty.size) return
  flushing = true
  try {
    for (const id of [...dirty]) {
      const handle = captureTask(id)
      const t = getTask(id)
      if (!handle || !t || !t.threadId) {
        dirty.delete(id)
        continue
      }
      dirty.delete(id)
      if (!t.stream.trim() && !t.rail.trim() && t.updatedAt === 0) continue
      const threadId = t.threadId
      try {
        await writeWorkbench(threadId, snapshotOf(t), () => isTaskHandleCurrent(handle))
      } catch {
        if (isTaskHandleCurrent(handle) && getTask(id)?.threadId === threadId) dirty.add(id)
        if (!flushWarned) {
          flushWarned = true
          console.warn('[workbench] 任务没能推到后端（网络或权限），本地那份照常用')
        }
      }
      if (!isTaskHandleCurrent(handle)) break
    }
  } finally {
    flushing = false
  }
}

/** 后端那份覆盖本地那份 —— **不走 touch / persist 的那套语义**，避免自己推自己 */
function applyRemote(t: WorkTask, s: WorkbenchSnapshot): void {
  if (s.commandPhase) t.commandPhase = s.commandPhase
  t.title = s.title || t.title
  if (s.displayTitle) {
    t.displayTitle = s.displayTitle
    t.displayTitleSource = s.displayTitleSource
  }
  t.protoId = s.protoId
  t.fromDetail = s.fromDetail
  t.createdAt = s.createdAt || t.createdAt
  t.updatedAt = s.updatedAt
  t.step = s.step
  t.stream = s.stream
  t.rail = s.rail
  if (s.caseId) t.caseId = s.caseId
  t.paused = s.paused
  /* 老快照没有 paperNames（v 不升，缺字段回落空数组）—— 别拿空数组盖掉本地已有的 */
  if (s.paperNames.length) t.paperNames = s.paperNames
}

/**
 * 挂载时从后端把任务记录拉回来（页面外壳调一次）。
 *
 * 只有**后端那份更新**才覆盖本地：本地刚写完还没推上去的改动，不能被一份
 * 稍旧的后端数据盖掉。返回「有没有任何一条被覆盖」——调用方据此决定要不要重画。
 */
export async function hydrateTasks(): Promise<boolean> {
  loadTasks()
  const targets = tasks.value.filter((t) => !!t.threadId)
  if (!targets.length) return false
  let changed = false
  await Promise.all(
    targets.map(async (t) => {
      const handle = captureTask(t.id)
      const threadId = t.threadId
      const snap = await readWorkbench(t.threadId, () => !!handle && isTaskHandleCurrent(handle))
      if (!handle || !isTaskHandleCurrent(handle) || getTask(t.id)?.threadId !== threadId ||
          !snap || snap.updatedAt <= t.updatedAt) return
      applyRemote(t, snap)
      changed = true
    }),
  )
  if (changed) {
    resort()
    persist()
  }
  return changed
}

/* ── 增删改查 ────────────────────────────────────────────────────────────── */

export function getTask(id: string): WorkTask | null {
  loadTasks()
  return tasks.value.find((t) => t.id === id) ?? null
}

export function currentTask(): WorkTask | null {
  loadTasks()
  return getTask(currentId.value) ?? tasks.value[0] ?? null
}

/** 题目仅用于校验；同题多任务必须优先采用明确的任务 ID。 */
export function taskForCase(caseId: string, taskId?: string): WorkTask | null {
  if (taskId) {
    const t = getTask(taskId)
    return t?.caseId === caseId ? t : null
  }
  const selected = currentTask()
  if (selected?.caseId === caseId) return selected
  const matches = tasks.value.filter((t) => t.caseId === caseId)
  return matches.length === 1 ? matches[0] : null
}

/** 开一道新题：登记一条任务并置为前台。返回这条任务 */
export function beginTask(init: {
  title: string
  protoId: string
  fromDetail: boolean
  paperNames?: string[]
}): WorkTask {
  loadTasks()
  if (!taskScope.value) throw new Error('请先登录，再创建工作台任务')
  const now = Date.now()
  const inputTitle = init.fromDetail ? '' : problemTitleFromInput(init.title)
  const t: WorkTask = {
    id: newId(),
    scope: { ...taskScope.value },
    title: init.title || '新题目',
    displayTitle: inputTitle,
    displayTitleSource: 'auto',
    protoId: init.protoId || '',
    fromDetail: !!init.fromDetail,
    createdAt: now,
    updatedAt: now,
    stage: '',
    commandPhase: '题目分析',
    step: 0,
    stream: '',
    rail: '',
    caseId: '',
    threadId: '',
    paused: false,
    paperNames: Array.isArray(init.paperNames) ? init.paperNames.filter((x) => !!x) : [],
  }
  insertTask(t, 'idle')
  return t
}

function insertTask(t: WorkTask, execStatus: TaskExecutionStatus): void {
  tasks.value = [t, ...tasks.value]
  currentId.value = t.id
  taskExecutions.value = { ...taskExecutions.value, [t.id]: { status: execStatus, threadId: t.threadId, checkedAt: 0 } }
  /* 超上限就淘汰最久没动的（当前这条永远留着） */
  if (tasks.value.length > MAX_TASKS) {
    const keep = tasks.value.slice(0, MAX_TASKS)
    if (!keep.some((x) => x.id === currentId.value)) {
      const cur = tasks.value.find((x) => x.id === currentId.value)
      if (cur) keep[MAX_TASKS - 1] = cur
    }
    tasks.value = keep
  }
  resort()
  persist()
}

/**
 * 从「我的成果」认领一条本机尚无索引的远端会话：先拉远端 `smyy.workbench` 快照，
 * 再落本地任务仓并选中，且不回推脏标（绝不拿本地空壳覆盖服务端已存快照）。
 */
export async function adoptRemoteSession(sessionId: string, fallbackTitle: string): Promise<WorkTask | null> {
  loadTasks()
  if (!taskScope.value || !sessionId) return null
  const existing = tasks.value.find((item) => item.threadId === sessionId)
  if (existing) {
    selectTask(existing.id)
    return existing
  }
  const scope = { ...taskScope.value }
  const gen = generation
  const snap = await readWorkbench(sessionId, () => taskScope.value?.key === scope.key && generation === gen)
  if (taskScope.value?.key !== scope.key || generation !== gen) return null
  const race = tasks.value.find((item) => item.threadId === sessionId)
  if (race) {
    selectTask(race.id)
    return race
  }
  const now = Date.now()
  const t: WorkTask = {
    id: newId(),
    scope,
    title: snap?.title || fallbackTitle || '未命名赛题',
    ...(snap?.displayTitle ? { displayTitle: snap.displayTitle } : {}),
    displayTitleSource: snap?.displayTitleSource ?? 'auto',
    protoId: snap?.protoId || '',
    fromDetail: snap?.fromDetail === true,
    createdAt: snap?.createdAt || now,
    updatedAt: snap?.updatedAt || 0,
    stage: '',
    commandPhase: snap?.commandPhase ?? '题目分析',
    step: snap?.step ?? 0,
    stream: snap?.stream || '',
    rail: snap?.rail || '',
    caseId: snap?.caseId || `session-${sessionId}`,
    threadId: sessionId,
    paused: snap?.paused === true,
    paperNames: snap?.paperNames ?? [],
  }
  insertTask(t, 'unknown')
  return t
}

/** 改了某条任务（阶段 / 快照 / 标题）；只有真变了才写盘 */
export function patchTask(id: string, patch: Partial<Omit<WorkTask, 'id' | 'scope' | 'threadId'>>): void {
  const t = getTask(id)
  if (!t) return
  let changed = false
  for (const [k, v] of Object.entries(patch) as Array<[keyof WorkTask, never]>) {
    if (k === 'id' || k === 'scope' || k === 'threadId') continue
    if (t[k] !== v) {
      ;(t as unknown as Record<string, unknown>)[k] = v
      changed = true
    }
  }
  if (!changed) return
  t.updatedAt = Date.now()
  resort()
  persist()
  touch(t)
}

/**
 * 存一次对话区快照。
 *
 * 调用方（页面外壳）在对话区变化后（或 8 秒保底节拍）读一次 `#stream-in` ——
 * 所以这里必须先比一遍，内容没变就直接返回：不然每次都要往 localStorage
 * 写一遍几十 KB 的字符串。
 */
export function saveStream(id: string, html: string): void {
  const t = getTask(id)
  if (!t) return
  const next = fitStream(html, MAX_STREAM)
  /* 空内容永不覆盖已有快照：换台/恢复的那几十毫秒里可能读到空容器，
     覆盖掉就等于把这条任务的对话删了（之后 paste 也无从贴回）。 */
  if (!next.trim() && t.stream) return
  if (t.stream === next) return
  t.stream = next
  t.updatedAt = Date.now()
  resort()
  persist()
  touch(t)
}

export function saveStage(id: string, stage: string): void {
  patchTask(id, { stage })
}

/**
 * 存一次「步骤条走到第几步」。
 *
 * 与 saveStage 同一口径：外壳随快照节拍读一次，只有真变了才写盘
 * （patchTask 会先比对，没变就直接返回，不会把 updatedAt 顶起来）。
 */
export function saveStep(id: string, step: number): void {
  patchTask(id, { step: Number.isFinite(step) ? step : 0 })
}

/**
 * 存一次右栏闸门区快照（与 saveStream 同一口径：没变就不写盘）。
 *
 * 闸门区比对话区小得多，不需要 MAX_STREAM 那个上限，但还是设一个 —— 万一哪次
 * 卡片里带进一大段文本，别把 localStorage 顶爆。
 */
const MAX_RAIL = 60_000
export function saveRail(id: string, html: string): void {
  const t = getTask(id)
  if (!t) return
  const next = html.length > MAX_RAIL ? `${html.slice(0, MAX_RAIL)}<!--truncated-->` : html
  if (t.rail === next) return
  t.rail = next
  t.updatedAt = Date.now()
  resort()
  persist()
  touch(t)
}

/** 绑定独立平台会话；异步回写须带捕获的任务身份，禁止两条任务共用会话。 */
export function setTaskThread(id: string, threadId: string, handle?: TaskHandle): boolean {
  if (handle && (!isTaskHandleCurrent(handle) || handle.taskId !== id)) return false
  const t = getTask(id)
  if (!t || !threadId) return false
  if (tasks.value.some((other) => other.id !== id && other.threadId === threadId)) return false
  if (t.threadId === threadId) return true
  t.threadId = threadId
  const identity = captureTask(id)
  const previous = taskExecutions.value[id]?.status
  if (identity) setTaskExecution(identity,
    previous === 'running' || previous === 'waiting' ? previous : 'unknown', threadId)
  persist()
  touch(t)
  return true
}

/**
 * 记下这条任务的会话键。
 *
 * 只在开题那一刻写一次（那时题面/附件都在手上，算得准），此后暂停/删除一律
 * 按它查会话 —— 不再重新推导。空值直接忽略，不覆盖已有的。
 */
export function setTaskCase(id: string, caseId: string): void {
  if (!caseId) return
  patchTask(id, { caseId })
}

/** 暂停 / 继续：只改标记，真正的后端中断由调用方先做完再来打标 */
export function setPaused(id: string, paused: boolean): void {
  patchTask(id, { paused })
}

export function removeTask(id: string): void {
  loadTasks()
  const before = tasks.value.length
  tasks.value = tasks.value.filter((t) => t.id !== id)
  if (tasks.value.length === before) return
  if (currentId.value === id) currentId.value = tasks.value[0]?.id ?? ''
  const { [id]: _removed, ...rest } = taskExecutions.value
  taskExecutions.value = rest
  dirty.delete(id)
  persist()
}

export function selectTask(id: string): void {
  if (!getTask(id)) return
  if (currentId.value === id) return
  currentId.value = id
  persist()
}

/** 任务列表为空时也要能用 —— 页面外壳在挂载时调用 */
export function ensureLoaded(): void {
  loadTasks()
}

export function taskCount(): number {
  loadTasks()
  return tasks.value.length
}

/* 模块被引入即读盘：首页那条常驻入口与「刷新落到 #/work」的兜底，
   都要在组件渲染之前就拿到数据。 */
watch(taskScope, () => loadTasks(), { flush: 'sync' })
loadTasks()
