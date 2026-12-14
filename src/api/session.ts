/**
 * 会话接口 —— 对接后端 AgentManagementController / SessionExtensionController。
 *
 * 会话 ID 即工作台的 `sessionId`（前端约定前缀 `main-<uuid>`）。后端按 JWT userId
 * 校验会话归属，非本人会话返回 403/404。
 *
 * 端点：
 *   GET    /api/agents/{agentId}/sessions                                   会话列表
 *   PATCH  /api/agents/{agentId}/sessions/{sid}/title                       设置标题
 *   PATCH  /api/agents/{agentId}/sessions/{sid}/archive                     归档 / 取消归档
 *   POST   /api/agents/{agentId}/sessions/{sid}/clear                       硬删（不可恢复）
 *   GET    /api/agents/{agentId}/sessions/{sid}/transcript                  完整转录（持久化）
 *   GET    /api/agents/{agentId}/sessions/{sid}/progress                    进度台账
 *   GET    /api/agents/{agentId}/sessions/{sid}/extensions                 读取扩展键值
 *   PUT    /api/agents/{agentId}/sessions/{sid}/extensions                 批量 upsert
 *   POST   /api/agents/{agentId}/sessions/{sid}/extensions/entries         写单条
 *   DELETE /api/agents/{agentId}/sessions/{sid}/extensions/entries/{key}   删单条
 *   DELETE /api/agents/{agentId}/sessions/{sid}/extensions                 清空
 *
 * 说明：后端**禁止引入业务表**（架构硬约束），业务数据一律以 key-value 形式挂在会话上。
 * 同步语义见 `fetchSessionTranscript` / `fetchSessionProgress` / `mergeTranscript`：
 * transcript 是权威源（刷新/重启不丢），本地乐观气泡在未被后端确认前保留。
 */

import { http, isHomeRoute, type RequestOptions } from '@/api/http'
import { shadowText } from '@/utils/analysis/live/shadow'

/* ── 会话列表 / 生命周期 ─────────────────────────────────────────────── */

/** 会话列表项（后端 RuntimeDtos.SessionInfo） */
export interface SessionInfo {
  sessionId: string
  /** 后端生成的状态摘要，可能为空 */
  summary: string
  updatedAt: string
  /** 非 null 表示已归档（状态与产物目录均保留，可恢复） */
  archivedAt: string | null
  /** 手工设置过的标题；未设置时为 null */
  title: string | null
}

function sessionBase(agentId: string): string {
  return `/api/agents/${encodeURIComponent(agentId)}/sessions`
}

function sessionPath(agentId: string, sessionId: string): string {
  return `${sessionBase(agentId)}/${encodeURIComponent(sessionId)}`
}

/** 当前用户的会话列表（后端按真实用户分区，不允许匿名） */
export function listSessions(agentId: string, includeArchived = false, options?: RequestOptions): Promise<SessionInfo[]> {
  return http.get<SessionInfo[]>(sessionBase(agentId), { includeArchived: String(includeArchived) }, options)
}

/**
 * 设置会话标题（例如把题目名写成会话标题）。
 *
 * ⚠️ 后端是 `UPDATE agent_session_owners SET title=...`，**会话不存在时静默影响 0 行**。
 * 因此必须在会话真正落库之后调用（首条 AG-UI 消息发出之后）。
 */
export function setSessionTitle(agentId: string, sessionId: string, title: string, options?: RequestOptions): Promise<void> {
  return http.patch<void>(`${sessionPath(agentId, sessionId)}/title`, { title }, options)
}

/** 归档 / 取消归档（幂等，产物与状态均保留） */
export function setSessionArchived(agentId: string, sessionId: string, archived: boolean): Promise<void> {
  return http.patch<void>(`${sessionPath(agentId, sessionId)}/archive`, { archived })
}

/** 硬删会话（产物文件、运行状态、扩展元数据一并删除，不可恢复） */
export function clearSession(agentId: string, sessionId: string): Promise<void> {
  return http.post<void>(`${sessionPath(agentId, sessionId)}/clear`)
}

/* ── 转录同步（工作台对话区恢复用） ─────────────────────────────────── */

export interface SessionTextMessage {
  id: string
  role: string
  createdAt?: string
  metadata?: Record<string, unknown> | null
  content: Array<{ type: string; text?: string }>
}

/** 进度台账（宽松形态，仅取工作台要展示的字段） */
export interface SessionProgress {
  /** 智能体自己写的阶段标记（S0 / S1a / S1b / S2 / S3 / S5）—— 平台从尾文本的「阶段=」抽的 */
  phase?: string
  /** CONTINUE / WAIT_HITL / DONE / IDLE / UNKNOWN */
  nextAction?: string
  progressLine?: string
  stallNow?: boolean
  hitlStuck?: boolean
}

/** 工作台对话区的一条消息（本地乐观气泡 + 远端权威文本的合并结果） */
export interface SyncedChatMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  at: number
  remoteId?: string
  local?: boolean
  /** 本地真实输入的来源标记，远端确认后仍保留，避免被当作框架伪 user。 */
  userAuthored?: boolean
  /** 平台会在转录中透传 synthetic，用于识别运维补发等注入消息。 */
  metadata?: Record<string, unknown> | null
  /** 仅显示层赋值，平台留痕不冒充用户发言。 */
  displayRole?: 'system'
}

export interface SessionTranscript {
  messages: SessionTextMessage[]
  total?: number
  stale?: boolean
  running?: boolean
}

/** 不传分页参数时沿用现有全量同步语义。状态被清理后不保证可恢复磁盘镜像。 */
export function fetchSessionTranscript(
  agentId: string,
  sessionId: string,
  page?: { limit?: number; before?: string; after?: string },
  options?: RequestOptions,
): Promise<SessionTranscript> {
  const params = page ? Object.fromEntries(Object.entries(page).map(([key, value]) => [key, String(value)])) : undefined
  return http.get(`${sessionPath(agentId, sessionId)}/transcript`, params, options)
}

/** 拉取会话进度台账 */
export function fetchSessionProgress(agentId: string, sessionId: string, signal?: AbortSignal): Promise<SessionProgress> {
  /* 首页只展示案例卡片；残留的对账/成果卡片刷新也不该打 progress。 */
  if (isHomeRoute()) return Promise.resolve({})
  return http.get(`${sessionPath(agentId, sessionId)}/progress`, undefined, { signal })
}

/**
 * 这条会话的后端 run 还在不在跑 —— 返回两个口径，别混用。
 *
 * 为什么非有这个探针：AG-UI 的 SSE 受超时约束挂不久，前端断流 ≠ 后端干完 ——
 * smyy 的智能体是**异步编排型**，流一关它就转后台（派子智能体 + wakeup 自驱续跑），
 * 实测一轮 20–40 分钟。而这段窗口里再发 run 必被并发守卫拒（409）。
 *
 * - `running`：**父会话**还有 run 在跑（`SessionActivityTracker` 权威）。
 *   决定「用户新发一句话要不要排队」—— `waitForIdle` 只认它。
 * - `pendingWork`（可选，取决于部署版本）：这条会话**还有在途工作** ——
 *   父会话在跑 ∪ 子任务还在 RUNNING/PENDING ∪ 子任务结果尚未投递回父会话。
 *   决定「跟随要不要收工」—— `followSession` 取 `running || pendingWork`。
 *
 * ⚠ 分开的理由（2026-10-14 实测）：派完子任务后父会话必然收流空闲，此时
 * `running=false` 而 `pendingWork=true`（子智能体跑在它自己的会话里）。旧版只看
 * `running`，于是 303 秒的交接空窗里把还在跑的一轮判成「会话已空闲」。
 * 反过来也不能把两者合并：合并后子智能体在跑时 `running` 也为真，
 * 用户想追问一句就会被 `waitForIdle` 卡到子任务结束。
 *
 * ⚠ 平台侧的活跃计数已知会泄漏（`begin/end` 不配对，看护 300s 才兜底释放），
 * 所以 `running=true` 可能是**滞后**的；调用方不要拿它当唯一出口，见 analysis 的
 * `waitForIdle`（有上限）与 `followSession`（还有台账/产物两条旁证）。
 *
 * `pendingWork` 缺席时，父会话空闲不能证明后台工作已结束。
 */
export interface SessionRunStatus {
  running: boolean
  pendingWork?: boolean
  backgroundBusy?: boolean
  backgroundTasks?: unknown[]
  sealed?: boolean
  externalState?: { state?: string }
}

export interface SessionWorkState {
  status: SessionRunStatus
  liveRun?: boolean
  busy: boolean | null
  authoritativeIdle: boolean
  foregroundRunning: boolean
}

export async function fetchSessionRunStatus(
  agentId: string,
  sessionId: string,
  isCurrent?: () => boolean,
  options?: Pick<RequestOptions, 'signal' | 'timeoutMs'>,
): Promise<SessionRunStatus> {
  /* 首页只展示案例卡片；残留的定时/恢复探针也不该在后台打 run-status。 */
  if (isHomeRoute()) return { running: false, pendingWork: false }
  const response = await http.get<unknown>(`${sessionPath(agentId, sessionId)}/run-status`, undefined, { ...options, isCurrent })
  if (!response || typeof response !== 'object' || !('running' in response)
    || typeof response.running !== 'boolean'
    || ('pendingWork' in response && typeof response.pendingWork !== 'boolean')
    || ('backgroundBusy' in response && typeof response.backgroundBusy !== 'boolean')) {
    throw new Error('会话运行状态响应格式不正确')
  }
  const externalState = 'externalState' in response ? response.externalState : null
  const state = externalState && typeof externalState === 'object' && 'state' in externalState
    ? externalState.state : null
  return {
    running: response.running,
    ...('pendingWork' in response && { pendingWork: response.pendingWork as boolean }),
    ...('backgroundBusy' in response && { backgroundBusy: response.backgroundBusy as boolean }),
    ...('backgroundTasks' in response && Array.isArray(response.backgroundTasks) && { backgroundTasks: response.backgroundTasks }),
    ...('sealed' in response && typeof response.sealed === 'boolean' && { sealed: response.sealed }),
    ...(typeof state === 'string' && { externalState: { state } }),
  }
}

function hasBackgroundTasks(status: SessionRunStatus): boolean {
  return Array.isArray(status.backgroundTasks) && status.backgroundTasks.length > 0
}

function isTerminalExternalState(state?: string): boolean {
  return state === 'STOPPED' || state === 'COMPLETED' || state === 'NEEDS_ATTENTION' || state === 'WAITING_HITL'
}

/** null 表示父会话空闲，但部署版本未报告后台工作状态。 */
export function sessionHasWork(status: SessionRunStatus, liveRun?: boolean): boolean | null {
  if (status.pendingWork === true || status.backgroundBusy === true || hasBackgroundTasks(status)) return true
  if (liveRun === true) return true
  if (status.sealed === true) return false
  if (status.running === true) {
    if (status.backgroundBusy === false && !hasBackgroundTasks(status) && liveRun === false) return false
    if (isTerminalExternalState(status.externalState?.state) && status.backgroundBusy === false && !hasBackgroundTasks(status)) {
      return false
    }
    return true
  }
  if (status.pendingWork === false || status.backgroundBusy === false) return false
  return null
}

/** 现代后端已明确确认无活跃后台任务且前台无活动 run（或会话已封存）。 */
export function isAuthoritativeIdle(status: SessionRunStatus, liveRun?: boolean): boolean {
  if (sessionHasWork(status, liveRun) !== false) return false
  if (status.sealed === true) return true
  return status.backgroundBusy === false && !hasBackgroundTasks(status) && (status.running === false || liveRun === false)
}

/**
 * 结合轻量转录活跃态（`transcript.running`）校验 `run-status` 的运行中口径：
 * 当 `run-status` 报 `running=true` 但 `backgroundBusy=false`、无后台任务且未封存时，
 * 补拉 1 条转录核对活动计数，避免 `externalState="RUNNING"` 污染导致界面假运行。
 */
export async function fetchSessionWorkState(
  agentId: string,
  sessionId: string,
  isCurrent?: () => boolean,
  options?: Pick<RequestOptions, 'signal' | 'timeoutMs'>,
): Promise<SessionWorkState> {
  const status = await fetchSessionRunStatus(agentId, sessionId, isCurrent, options)
  let liveRun: boolean | undefined
  if (status.running === true
    && status.backgroundBusy === false
    && status.pendingWork !== true
    && !hasBackgroundTasks(status)
    && status.sealed !== true) {
    const transcript = await fetchSessionTranscript(
      agentId,
      sessionId,
      { limit: 1 },
      { ...options, isCurrent },
    ).catch(() => null)
    if (!transcript?.stale && typeof transcript?.running === 'boolean') liveRun = transcript.running
  }
  return {
    status,
    liveRun,
    busy: sessionHasWork(status, liveRun),
    authoritativeIdle: isAuthoritativeIdle(status, liveRun),
    foregroundRunning: status.sealed === true
      ? false
      : typeof liveRun === 'boolean'
        ? liveRun
        : status.running,
  }
}

/**
 * 把远端转录合并进本地消息列表。
 *
 * 先按 id / remoteId 匹配；匹配不到时用「同角色 + 同文本」消费一条本地乐观气泡
 * （每条至多消费一次）。**尚未被后端确认的本地消息一律保留** —— 后端快照只对
 * 已落库的消息是权威的，不代表用户刚发出的输入。
 */
export function mergeTranscript(
  local: SyncedChatMessage[],
  remote: SessionTextMessage[],
): SyncedChatMessage[] {
  const consumed = new Set<string>()
  const seen = new Set<string>()
  const out: SyncedChatMessage[] = []
  for (const item of remote) {
    if (!item.id || seen.has(item.id) || (item.role !== 'user' && item.role !== 'assistant')) continue
    seen.add(item.id)
    const text = (item.content ?? []).filter((b) => b.type === 'text').map((b) => b.text ?? '').join('')
    if (!text) continue
    if (item.role === 'assistant') shadowText('transcript', text, item.id)
    const match =
      local.find((m) => !consumed.has(m.id) && (m.id === item.id || m.remoteId === item.id)) ??
      local.find((m) => m.local && !consumed.has(m.id) && m.role === item.role && m.text === text)
    if (match) consumed.add(match.id)
    out.push({
      id: match?.id ?? item.id,
      remoteId: item.id,
      role: item.role,
      text,
      at: Date.parse(item.createdAt ?? '') || match?.at || 0,
      ...(item.metadata ? { metadata: item.metadata } : {}),
      ...(item.role === 'user' && (match?.local || match?.userAuthored) ? { userAuthored: true } : {}),
    })
  }
  return [...out, ...local.filter((m) => m.local && !consumed.has(m.id))]
}

/* ── 会话扩展键值 ───────────────────────────────────────────────────── */

/** 单个扩展条目 */
export interface ExtensionEntry {
  key: string
  value: string
}

/** 会话扩展信息完整响应 */
export interface SessionExtension {
  id: string
  agentId: string
  sessionId: string
  userId: string
  entries: ExtensionEntry[]
  createdAt: string
  updatedAt: string
}

function extBase(agentId: string, sessionId: string): string {
  return `${sessionPath(agentId, sessionId)}/extensions`
}

/** 读取某会话的全部扩展信息（不存在时后端返回 404） */
export function getExtension(agentId: string, sessionId: string, isCurrent?: () => boolean): Promise<SessionExtension> {
  return http.get<SessionExtension>(extBase(agentId, sessionId), undefined, { isCurrent })
}

/** 批量写入扩展条目（已存在的 key 覆盖，不存在的 key 新增） */
export function upsertExtensionEntries(
  agentId: string,
  sessionId: string,
  entries: ExtensionEntry[],
  isCurrent?: () => boolean,
): Promise<SessionExtension> {
  return http.put<SessionExtension>(extBase(agentId, sessionId), { entries }, { isCurrent })
}

/** 写入单个扩展条目 */
export function putExtensionEntry(
  agentId: string,
  sessionId: string,
  key: string,
  value: string,
): Promise<SessionExtension> {
  return http.post<SessionExtension>(`${extBase(agentId, sessionId)}/entries`, { key, value })
}

/** 删除单个扩展条目 */
export function deleteExtensionEntry(agentId: string, sessionId: string, key: string): Promise<void> {
  return http.delete<void>(`${extBase(agentId, sessionId)}/entries/${encodeURIComponent(key)}`)
}

/** 清空某会话的全部扩展信息 */
export function deleteExtension(agentId: string, sessionId: string): Promise<void> {
  return http.delete<void>(extBase(agentId, sessionId))
}
