/**
 * 「题目分析」通道的状态机
 *
 * 职责边界：
 *   - 决定**哪道题有真实通道**（内置题面 / 用户输入的题目）
 *   - 发起一次分析、缓存结果、给出进度与失败原因
 *   - 把结果交给 render.ts 变成对话能吃的形状
 *   - 其余一概不管：不碰 DOM、不认识路由、不认识原型那套函数
 *
 * 为什么用模块级单例而不是 Pinia store：这条通路的消费者是 core.ts 里的
 * 同步渲染流程，它不参与 Vue 的响应式；用 store 只会多一层 setup 依赖，
 * 换不来任何东西。
 *
 * 生命周期：一次分析 = 一次 AG-UI run。产物落在会话工作区里，所以刷新页面后
 * 可以**先试着把已存在的产物读回来**，读到了就不重跑（见 reuse()）——
 * 否则每次刷新都烧一次模型调用。
 */

import { ApiError, USER_ID_KEY, getAccessToken } from '@/api/http'
import { AGENT_ID } from '@/config'
import { fetchArtifactTree } from '@/api/artifact'
import { deleteAttachment, precheckFiles, uploadAttachment } from '@/api/attachment'
import { fetchSessionProgress, fetchSessionRunStatus, fetchSessionTranscript, fetchSessionWorkState, isAuthoritativeIdle, sessionHasWork, listSessions, setSessionTitle } from '@/api/session'
import { TURN_HANDOFF_PROMPT } from '@/utils/analysis/turnHandoff'
import { hasDsmlFormInvocation } from '@/utils/analysis/live/dsml'
import { isSessionBusyError } from '@/api/sessionBusy'
import { extractInterrupts, parseAguiStream, runAgui, userMessage, runEventError } from '@/api/agui'
import type { AguiEvent, AguiInterrupt, AguiMessage } from '@/types/agui'
import { fetchAguiEventWatermark, recoverAguiEvents } from '@/api/aguiEvents'
import { listLiveInterruptIds, registerInterrupts, removePendingInterrupt } from '@/api/formInterrupt'
import {
  humanizeFailure,
  isUnresolvedInterruptsError,
  pendingInterruptIds,
  probePendingInterruptIds,
  releaseInterrupts,
  releasePendingInterrupts,
  submitResumeCoveringAll,
} from '@/api/interruptRelease'
import { subscribeSessionActivity } from '@/stores/notifyStream'
import {
  agentActivity,
  agentBackground,
  agentClearChannel,
  agentClearWaiting,
  agentConnect,
  agentDetail,
  agentDone,
  agentFailed,
  agentLabel,
  agentPaused,
  agentRecover,
  agentResumed,
  agentSkip,
  agentStreamEvent,
  agentWaiting,
  isActiveAgentState,
  peekAgentRuns,
  type AgentChannel,
} from '@/stores/workbenchAgent'
import { rebuildPendingGate, type PendingGate } from '@/utils/analysis/gateRebuild'
import { isTransportErrorText } from '@/utils/analysis/transportError'
import {
  flattenArtifacts,
  harvestAnalysis,
  readAnalysisSnapshot,
  runProblemAnalysis,
} from '@/api/analysisRun'
import {
  followStopReason,
  isSettledAction,
  type FollowStopReason,
} from '@/utils/analysis/followPolicy'
import { forgetThreads, judgeSessionUsable, markFreshThread, settleThread } from '@/utils/analysis/sessionProbe'
import { createUuid } from '@/utils/uuid'
import { commandedPhase, isPaperArtifactPath, phaseFromArtifacts, phaseFromLedger, phaseOrder, type TaskPhase } from '@/utils/analysis/taskPhase'
import { getTask, patchTask } from '@/stores/tasks'
import { agentOpening, buildSessionReadyPrompt } from '@/utils/agentOpening'
import { cleanProblemTitle, problemFileTitle, problemTitleFromInput } from '@/utils/problemFileTitle'
import { builtinProblem, type BuiltinAttachment } from '@/data/problemStatement'
import { reactive, watch } from 'vue'
import { taskScope, taskScopeSignal } from '@/stores/taskScope'
import { captureTask, isTaskHandleCurrent, taskForCase, setTaskThread, refreshTaskExecution,
  setTaskExecution, type TaskHandle } from '@/stores/tasks'
/**
 * 实时对话通道。
 *
 * 过去这条通路**只把产物收回来**、事件流当场丢掉，所以站点对话区里看不到
 * 智能体「思考了多久、跑了哪些工具、逐段说了什么」—— 而这些在平台那边都看得见。
 * 现在每个 AG-UI 事件都喂给 live 模块，由它渲染成对话块。
 */
import { liveBegin, liveBeginResume, liveMessageAnchor, liveClose, liveFeed, liveFinishResume, liveNoteResume, liveReset, liveMount, liveRender } from '@/utils/analysis/live'
import { ASK_PROMPT_BOUNDARY, reconcileWorkbenchTranscript } from '@/utils/analysis/live/workbenchTranscript'
export {
  liveActive,
  liveBlocks,
  liveClosed,
  liveCounters,
  liveMount,
  liveRender,
  liveReset,
} from '@/utils/analysis/live'
import { renderLiveDoc } from '@/utils/analysis/render'
import type {
  AnalysisOutcome,
  AnalysisResult,
  ProblemAnalysisRequest,
  ProblemContract,
  SolutionMap,
} from '@/types/analysis'
import { GATE_DETACHED, createGateReceipt, gateFromInterrupts, gatePayload, gateToolCallId, type GateResponse, type GateSpec, type GateSubmitResult, type GateValues } from '@/utils/analysis/gate'
import type { ArtifactNode } from '@/types/sandbox'

export type AnalysisStatus = 'idle' | 'running' | 'done' | 'failed'

/**
 * 通道开关。
 *
 * 与沙箱的 `VITE_SANDBOX_MODE` 分开：那个开关管的是沙箱模块的假会话，
 * 这里管的是「要不要真的调智能体做分析」。两者混在一个开关上，
 * 会出现「沙箱用 mock 演示、分析也跟着永不生效」这种莫名其妙的结果。
 * 默认 real —— 后端不可用时链路自己会回落，不会把页面卡住。
 */
const rawMode = import.meta.env.VITE_ANALYSIS_MODE as string | undefined
export const ANALYSIS_MODE: 'mock' | 'real' = rawMode === 'mock' ? 'mock' : 'real'

/**
 * 最长等待（毫秒）。超时按失败回落，不无限期挂着。
 *
 */
const MAX_WAIT_MS = 40 * 60 * 1000

/**
 * 单问深挖的最长等待 —— 比全局那次宽得多。
 *
 * 实测（2026-09-29 真机）：全局一次跑四问约 5 分钟就交回；但**只做一问**时
 * 子智能体会把这一问写到 700+ 行，全程 **21 分钟**。这不是慢，是深。
 * 所以这里不按全局的 8 分钟卡，免得把正常在跑的深挖当成失败回落到剧本。
 * 用户随时可以放弃等待（`skip()` 通道仍在；工作台入口已于 2026-11-09 移出）。
 */
const QUESTION_WAIT_MS = 40 * 60 * 1000

/**
 * 流关掉之后，再给产物多少时间才认输（毫秒）。
 *
 * 为什么必须有这一段：smyy 挂的「数学建模解答助手」是**异步编排型**智能体 ——
 * 它把 S1 派给「题目解析智能体」（`agent_spawn` 同步等 120s 超时后转后台），
 * 本轮就先收尾**把 SSE 流关掉**，产物要再等十几到二十几分钟才落盘。
 * 流关掉 ≠ 活干完。旧逻辑把两者当成一回事，于是：
 *   14:47:22 发 run → 14:48:16 流结束（只回了一句「S1 仍在跑」）→ 立刻收产物 →
 *   什么都没有 → 报「智能体没有写出约定的产物文件」并回落内置剧本。
 *   而同一时刻后台的 S1 还在跑（14:56 仍在调工具），约 15 分钟后才写出 truth/*。
 * 也就是说那句「没有写出产物」是**误判**，不是失败。
 *
 * 所以这里补一段「跟随」：流一关就开始每隔 {@link FOLLOW_POLL_MS} 问一次
 * 「后端还在跑吗 / 产物变了吗 / 台账说什么」（见 `followSession`），直到它真的收尾，
 * 或等到这个上限。期间**只读，不发新 run** —— 后端靠 inbox 唤醒自己接着跑，
 * 我们插进去反而会撞上「同会话已有活跃 run」。
 *
 * 上限取 40 分钟（与单问深挖同一量级，比全局那 8 分钟宽得多）：实测这类题的 S1
 * 从派发到写完全部四份产物要 **26 分钟以上** —— 14:11 派发的那次 14:37 才写完
 * `analysis_result.json`；用户当前这次 14:37 派发、15:02 仍在写。按 8 分钟卡必然误判。
 * 用户不想等可以走 `skip()`（工作台入口已移出）；跳过之后后台**不会停**，
 * 回头刷新页面时 `reuse()` 会把已经落盘的产物接回来，不用重跑模型。
 */
const HARVEST_WAIT_MS = 40 * 60 * 1000

/**
 * 流关掉之后的**跟随轮询**间隔（2026-10-14 新增）。
 *
 * 旧的 `harvestUntil` 每 10 秒只看一眼产物，**第一份产物落盘就收工** —— 而那时
 * 后端往往才刚把 S1 派出去（实测 14:39 开题、15:17 仍在逐件填内容）。收工之后
 * 气泡定格、事件不再上屏、进度条不动，用户看到的就是「对话不再同步」。
 * 现在改成持续跟随：每 5 秒并问一次「后端还在跑吗 / 产物变了吗 / 台账说什么」。
 */
const FOLLOW_POLL_MS = 5 * 1000

/** 模型流中断后再跟随后台多久：流断 ≠ 活干完，期间落盘的产物照常接上。
 *  不能只给 5 分钟：平台 run-failure-retry 是 60s/120s… 的退避链，实测 15:00 断流、
 *  15:04 还在重试、15:07 才落盘；5 分钟会在后台恢复前就把这一轮判死。 */
const TRANSPORT_FOLLOW_MS = 15 * 60 * 1000

/** 「模型流中断」类错误（只决定要不要继续跟随，不改文案；判据见 utils/analysis/transportError） */
function isTransportFailure(note: string): boolean {
  return isTransportErrorText(note)
}

/**
 * 跟随期间每几轮真正去读一次产物**内容**与台账。
 *
 * 产物树的「有没有」每轮都看（便宜），但把 `analysis_result.json` /
 * `analysis_v*.md` 全文读回来只是为了收尾时能渲染 —— 没必要 5 秒读一次。
 */
const FOLLOW_DEEP_EVERY = 3

/**
 * 「后端没在跑算不算收工」这套判据已经抽到 `utils/analysis/followPolicy.ts`
 * （纯函数 + 回归测试）—— 2026-10-14 的误判就出在这条规则上。
 *
 * 一句话：旧规则「空闲 3 轮（15 秒）即收工」在**异步交接空窗**里会误判 ——
 * 父会话把活派给子智能体后自己收流空闲，子智能体跑在自己的会话里，
 * `run-status.running`（`SessionActivityTracker`，按 sessionId 计）读出来恒 false。
 * 实测空窗 303 秒（16:34:04 收流 → 16:39:07 被 wakeup 唤醒）。
 *
 * 现在喂给判据的是 `running || pendingWork`（P0-2：后端 `run-status` 已补
 * `pendingWork`，含「子任务还在 RUNNING/PENDING」与「结果待投递」两路），
 * 再加两道保险：台账说 CONTINUE 就不据空闲收尾；拿不到台账才退回「空闲满 3 分钟」。
 */

/** 顶部六步进度条的终点（论文） */
const LAST_STEP = 5

/**
 * 发言排队的最长等待（毫秒）。
 *
 * 后端同一会话只允许一个活跃 run，而平台会自己把智能体唤醒着往下做（20–40 分钟）。
 * 这段时间用户发言必然撞 409，所以只能排队 —— 但不能无限排：等满这个上限就如实
 * 告诉用户「没发出去」，并把出口指给他（工作台可以暂停这个任务）。
 */
const ASK_WAIT_MS = 10 * 60 * 1000

/** 排队期间的探针间隔 —— 后端的「空闲窗口」很短（看门狗 force-release 那一刻），探密一点 */
const ASK_POLL_MS = 4 * 1000

/** 撞 409 之后重试几次（探到空闲与真正发出之间有竞态） */
const ASK_RETRY_MAX = 4
const ASK_RETRY_MS = 4 * 1000

/**
 * 「读不到线程全量未决中断」时补在失败文案后面的一句话。
 *
 * 触发场景（2026-10-14 实测）：会话级接口带归属校验，**换账号操作别人的会话**时
 * `/interrupts` 直接 404、`/form-interrupts` 静默返回空数组，前端据此拼出的
 * `resume[]` 凑不齐，被框架整体拒掉。不给这句话，用户只会看到一句英文报错，
 * 无从知道「这个会话根本不属于当前账号」。
 */
const DEGRADED_HINT = '（另外：当前账号读不到这条会话的「未决确认清单」——它可能不属于当前账号）'

/**
 * 什么时候才该补那句「读不到未决清单」。
 *
 * 只对**契约类**失败有意义：只有「resume[] 凑不齐」这一档才和读不到清单直接相关。
 * 会话忙（409）跟账号归属毫无关系 —— 之前它被无条件挂在所有失败后面，用户看到
 * 「该会话有正在执行的任务（另外：当前账号读不到…）」会以为是权限问题，跑偏。
 */
function degradedHintFor(error: string, degraded: boolean): string {
  return degraded && isUnresolvedInterruptsError(error) ? DEGRADED_HINT : ''
}

/** 台账 nextAction → 人话 */
const NEXT_ACTION_CN: Record<string, string> = {
  CONTINUE: '推进中',
  WAIT_HITL: '在等你确认',
  DONE: '已完成',
  IDLE: '已停住',
  UNKNOWN: '未知',
}

/**
 * 一个附件条目。
 *
 * 两种来源：① 内置题面里点名、但只有名字的（`uploaded` 为空，提示词照旧写「内容未提供」）；
 * ② 用户真上传到本会话工作区的（`uploaded: true`，提示词要如实写「已提供」）。
 * 这个标记决定提示词与页内文案怎么措辞，不能靠猜 —— 见 analysisRun.buildAnalysisPrompt。
 */
export interface CaseAttachment extends BuiltinAttachment {
  uploaded?: boolean
  /**
   * 这份文件在本题里扮什么角色。
   *
   *   'problem' —— 题目文件：题面本身。用户没在输入框写题面时，题目要求全在这里，
   *                提示词要请智能体先读它。
   *   'data'    —— 数据附件：补充材料，题面另有出处。
   * 缺省（内置题面里点名的那几个）按 'data' 对待。
   */
  role?: AttachKind
}

/** 上传槽的两类文件：题目文件与数据附件 */
export type AttachKind = 'problem' | 'data'

/** 一次分析的题面与元信息 */
export interface CaseRef {
  protoId: string
  /**
   * **站点这一侧的会话键**，不是智能体的 case_id。
   *
   * 只有两个用途：分配 threadId、在产物树里优先精确匹配。
   * 智能体那边按自己的口径另起 case_id（`YYYYMMDD_题目标识_短随机码`），
   * 所以产物**不能只靠这个值去找** —— 见 analysisRun.findArtifactByTail 的回退匹配。
   * 形如 `2026-C` / `user-xxxx`，需匹配 ^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$。
   */
  caseId: string
  title: string
  text: string
  source: 'builtin' | 'user'
  attachments: CaseAttachment[]
}

/* ── 会话映射（独立于沙箱那条，互不干扰） ─────────────────────────────── */

const THREAD_KEY = 'smyy.analysis_thread_map'

/**
 * 会话映射必须**按登录用户隔离**，否则会拿到别人的会话。
 *
 * 后端把「会话归属」当权限：owner 只在一次 run 被处理时登记，附件 / 产物接口
 * 一律按 owner 校验，不属于你的会话回 404「会话不存在」（SessionAccessGuard）。
 * 而这份映射落在 localStorage 里、跨登录态保留 —— 换账号后如果 caseId 相同
 * （例如两次都传同一组文件名 → 同一个 `user-<hash>`），就会命中**上一个账号**
 * 分配的 threadId。此时后端对这次 run 只告警不报错（SessionOwnerService 的
 * keep-existing），run 照常 200，附件却在下一步必然 404。
 *
 * key 带上 userId 之后，换账号即换映射空间，各账号只看得见自己的会话。
 */
function threadKey(): string {
  return taskScope.value ? `${THREAD_KEY}.${taskScope.value.key}` : ''
}

function readThreadMap(): Record<string, string> {
  try {
    if (!threadKey()) return {}
    const raw = localStorage.getItem(threadKey())
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, string>
  } catch {
    // 坏掉就重建，不影响本次会话
  }
  return {}
}

function writeThreadMap(map: Record<string, string>): void {
  try {
    if (!threadKey()) return
    localStorage.setItem(threadKey(), JSON.stringify(map))
  } catch {
    // 隐私模式：本次会话仍能用，只是刷新后换会话
  }
}

/** 前缀必须是 main-：后端按它识别「前端新建的会话」 */
function newThreadId(): string {
  const id = `main-${createUuid()}`
  /* 记进白名单：这会话后端还没登记（登记发生在第一次 run 被处理时），
     会话探活要跳过列表判定，免得把它误判成「不是我的会话」而白换一条 */
  markFreshThread(id)
  return id
}

function threadOf(caseId: string, taskId?: string): string {
  const task = taskForCase(caseId, taskId)
  if (task) {
    if (task.threadId) return task.threadId
    const tid = newThreadId()
    if (!setTaskThread(task.id, tid)) throw new Error('任务会话绑定失败')
    return tid
  }
  if (taskId) throw new Error('任务已失效或不属于当前账号')
  if (!taskScope.value) throw new Error('请先登录智能体平台')
  const map = readThreadMap()
  if (map[caseId]) return map[caseId]
  const tid = newThreadId()
  writeThreadMap({ ...map, [caseId]: tid })
  return tid
}

/**
 * 丢掉 caseId 现有的 threadId，换一个全新的（并写回映射）。
 *
 * 用在拿到 404「会话不存在」之后：那说明这个 threadId 已被别的账号登记过
 * （换账号后残留的旧映射），本账号永远写不进去。换新 id 后本账号就是它的
 * 第一个 owner —— 上一轮想上传的附件也才有着落。
 *
 * 代价：旧会话里的产物不再被本账号读到。但那些产物本来就读不到（同样 404），
 * 所以这是纯改善。
 */
export function rotateThread(caseId: string, taskId?: string): string {
  const tid = newThreadId()
  const task = taskForCase(caseId, taskId)
  if (task) {
    if (!setTaskThread(task.id, tid)) throw new Error('任务会话绑定失败')
    return tid
  }
  if (taskId || !taskScope.value) throw new Error('任务已失效或不属于当前账号')
  writeThreadMap({ ...readThreadMap(), [caseId]: tid })
  return tid
}

/**
 * 会话被硬删（后端 `POST …/clear` 置墓碑）后，清掉本地对它的全部记忆。
 *
 * 两处都得清：① `sessionProbe` 的「刚新建」白名单会永久放行墓碑会话（同页面删完再输同一题
 * 就是这条路）；② `caseId → threadId` 映射留着会让下次输入同一道题又指回同一座墓碑。
 * 清掉映射后，同一题面会由 `threadOf` 派生一条全新会话。
 */
export function forgetSessions(ids: readonly string[]): void {
  const drop = new Set(ids.filter(Boolean))
  if (!drop.size) return
  for (const id of drop) sessionReady.delete(id)
  const map = readThreadMap()
  let dirty = false
  for (const [caseId, tid] of Object.entries(map)) {
    if (drop.has(tid)) {
      delete map[caseId]
      dirty = true
    }
  }
  if (dirty) writeThreadMap(map)
  forgetThreads([...drop])
}

/**
 * 会话键 → threadId 的对外只读口。
 *
 * S2（动画）/ S3（代码）与 S1 跑在**同一个会话**里：智能体只有在本会话空间内
 * 才能按相对路径读到 S1 落盘的分析产物。两个后续通道一律经这里取同一个 thread，
 * 不得自己再开映射（会分叉会话，产物互不可见）。
 */
export function threadIdOf(caseId: string, taskId?: string): string {
  return threadOf(caseId, taskId)
}

/**
 * 用户自己输入的那道题也要一个合规的 case_id。
 *
 * 这里用的是一个**纯前端、只需稳定**的短哈希 —— 它不参与任何跨语言一致性校验，
 * 只要求「同一段题面得到同一个目录名」。所以可以就地算，不必像 agentId 那样
 * 写成常量 + 校验脚本（那类值的纪律见 config/index.ts 的注释）。
 */
function shortHash(text: string): string {
  let h = 5381
  for (let i = 0; i < text.length; i += 1) h = ((h << 5) + h + text.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
}

/** 题面短到一定程度就不值得送模型（多半是标题而不是题目） */
const MIN_USER_TEXT = 20

/**
 * 判断当前这道题该用哪份题面。
 *
 * 四种情况：
 *   1. 题库里登记了内置题面的真题 → 用内置题面（真实公开材料）
 *   2. 用户从首页输入框自己写的题 → 用用户那段文本
 *   3. **只传了题目文件**（`paperAsProblem` 为真且首页有待上传/已上传的题目文件）
 *      → 题面正文由文件承担：这里给一个稳定会话键与标题，`text` 留空，
 *        提示词那边会写明「题面在文件里，先读它」
 *   4. 其余（题库真题但没有内置题面 / 输入太短 / 两者都没有）→ 返回 null，走内置剧本
 *
 * 第 4 个参数由桥接层给出（`attachHasProblem('home')`）—— 只有首页入口可能为真；
 * 从详情页进来用的始终是题库题面。之所以不让本函数自己去读暂存区：暂存区是
 * 模块私有状态，摆到参数上，调用点与判定条件在同一处看得见。
 */
export function resolveCase(
  protoId: string | null,
  title: string,
  fromDetail: boolean,
  paperAsProblem = false,
  /** 刷新后的兜底：开题那一刻记下的题目文件名列表（附件暂存区已空时用它） */
  paperNamesFallback: string[] = [],
): CaseRef | null {
  const builtin = builtinProblem(protoId)
  if (builtin) {
    return {
      protoId: builtin.protoId,
      // caseId 原由 problemMap 提供（p3 → 2026-C）；该映射表已随沙箱侧重构删除，
      // 改由题目自带。值不变，已有产物照旧读得回来。
      caseId: builtin.caseId || 'builtin-case',
      title: builtin.title,
      text: builtin.text,
      source: 'builtin',
      attachments: builtin.attachments,
    }
  }

  const typed = (title || '').trim()
  if (fromDetail) return null

  /* 题面来自题目文件：首页暂存区还有就用实时的；刷新后暂存区没了，
     就用开题那一刻持久化下来的文件名列表（同一份文件 ⇒ 同一个 caseId）。 */
  const papers = paperAsProblem ? problemFiles('home') : []
  const names = papers.map((f) => f.name)
  const paperNames = names.length ? names : paperNamesFallback.filter((n) => !!n)
  const hasTyped = typed.length >= MIN_USER_TEXT
  if (!hasTyped && !paperNames.length) return null

  if (hasTyped) {
    return {
      protoId: protoId ?? '',
      caseId: `user-${shortHash(typed)}`,
      title: typed.slice(0, 40),
      text: typed,
      source: 'user',
      attachments: [],
    }
  }

  /* 题面来自题目文件。会话键用文件名列表算 —— 与「同一段题面得到同一个目录名」
     同一个性质：文件不变，会话就稳定，刷新后还能接回产物。 */
  return {
    protoId: protoId ?? '',
    caseId: `user-${shortHash(`paper:${paperNames.join('|')}`)}`,
    title: (problemTitle('home') || paperNames[0] || '').slice(0, 40),
    text: '',
    source: 'user',
    attachments: [],
  }
}

/* ── 待上传附件（用户在首页/工作台真选的文件）───────────────────────────── */

/**
 * 选文件与上传是两件事，中间要有个暂存区。
 *
 * 原因：上传必须落在「本次分析那个会话」里，而会话是由 caseId 决定的、caseId
 * 又是由题面算出来的 —— 用户在首页选文件那一刻，caseId 还不存在。所以：
 *   - home 入口：先留着，点「开始演易」时随 start() 一起传
 *   - work 入口：题目已经定了，当场传到本题会话
 * 两个入口各存一份，不共用一个槽（否则在工作台选的文件会跟着下一道题走）。
 */
export type AttachScope = 'home' | 'work'

export interface HeldFile {
  /** 前端稳定键：待上传用序号+文件名，已上传用后端给的附件 ref */
  key: string
  name: string
  uploaded: boolean
  /** 正在传 —— 首次开题要先登记会话再传，这段时间界面得看得见 */
  uploading?: boolean
  /** 题目文件还是数据附件 —— 决定附件条上打不打「题目」标、提示词怎么写 */
  kind: AttachKind
}

/** 暂存项：文件本身 + 它被选进来的那个入口类型 */
interface HeldEntry {
  file: File
  kind: AttachKind
}

const heldFiles: Record<AttachScope, HeldEntry[]> = { home: [], work: [] }
const heldUploaded: Record<AttachScope, CaseAttachment[]> = { home: [], work: [] }
const uploading: Record<AttachScope, boolean> = { home: false, work: false }

/**
 * 没过校验的文件（白名单 / 体积）。
 *
 * 这一条得留着，不能只靠一句一闪而过的 toast：用户选完看到"没反应"，
 * 会以为文件已经交出去了，转头就来问"智能体怎么读不到"。
 */
export interface RejectedFile {
  key: string
  name: string
  reason: string
}
const heldRejected: Record<AttachScope, RejectedFile[]> = { home: [], work: [] }

/**
 * 已上传附件的原始 `File`（按 attachment_id 存）。
 *
 * 为什么非留不可：`uploadHeld` 成功后文件就被移出待上传区、`File` 随之失去引用；
 * 而**单问深挖跑在独立会话（`-q1`..`-q4`）**，智能体的文件工具锚定在本会话目录 ——
 * 全局那次传上去的文件在那一问的会话里根本不存在，只能重传一份过去。
 * 没有原始 File 就没法重传，于是提示词里只能写「未提供」，用户看到的就是
 * 「我明明传了，它却读不到」。
 */
const uploadedBlobs: Record<AttachScope, Map<string, { file: File; kind: AttachKind }>> = {
  home: new Map(),
  work: new Map(),
}

/** 选文件：先过白名单与体积，通过的留下来（kind 记录它算题目还是附件） */
export function holdFiles(
  scope: AttachScope,
  files: File[],
  kind: AttachKind = 'data',
  maxBytes?: number,
): { accepted: number; rejected: string[] } {
  const { accepted, rejected } = precheckFiles(files, maxBytes)
  if (accepted.length) heldFiles[scope] = [...heldFiles[scope], ...accepted.map((file) => ({ file, kind }))]
  if (rejected.length) {
    const stamp = Date.now()
    heldRejected[scope] = [
      ...heldRejected[scope],
      ...rejected.map((r, i) => ({ key: `bad-${stamp}-${i}-${r.file.name}`, name: r.file.name, reason: r.message })),
    ]
  }
  return { accepted: accepted.length, rejected: rejected.map((r) => r.message) }
}

/** 没过校验的那几个（供附件条如实标出来） */
export function rejectedList(scope: AttachScope): RejectedFile[] {
  return heldRejected[scope]
}

/** 用户点掉一条没通过的提示 */
export function dropRejected(scope: AttachScope, key: string): void {
  heldRejected[scope] = heldRejected[scope].filter((x) => x.key !== key)
}

/** 当前挂着的附件（待上传在前、已上传在后），给 UI 画附件条用 */
export function heldList(scope: AttachScope): HeldFile[] {
  return [
    ...heldUploaded[scope].map((a) => ({
      key: a.attachment_id,
      name: a.name,
      uploaded: true,
      kind: a.role ?? 'data',
    })),
    ...heldFiles[scope].map((e, i) => ({
      key: `pending-${i}-${e.file.name}`,
      name: e.file.name,
      uploaded: false,
      uploading: uploading[scope],
      kind: e.kind,
    })),
  ]
}

/** 题目文件（含已上传的）—— 只有它们算题面来源 */
export function problemFiles(scope: AttachScope): HeldFile[] {
  return heldList(scope).filter((f) => f.kind === 'problem')
}

/**
 * 这个入口有没有题目文件。
 *
 * 用来回答「只传了题目文件、一个字没写，能不能开始演易」—— 能。
 * 题面的正文由文件承担（见 resolveCase 的 paperAsProblem）。
 */
export function hasProblemFile(scope: AttachScope): boolean {
  return heldList(scope).some((f) => f.kind === 'problem')
}

/** 题目文件的显示名（去扩展名）—— 只传了题目文件时，用它当工作台标题 */
export function problemTitle(scope: AttachScope): string {
  const hit = heldList(scope).find((f) => f.kind === 'problem')
  if (!hit) return ''
  const stem = hit.name.replace(/\.[^.]+$/, '').trim()
  return (stem || hit.name).slice(0, 60)
}

/** 撤掉一个：待上传的直接丢；已上传的连会话里的文件一起删 */
export async function removeHeld(scope: AttachScope, key: string): Promise<void> {
  const idx = heldFiles[scope].findIndex((e, i) => `pending-${i}-${e.file.name}` === key)
  if (idx >= 0) {
    heldFiles[scope].splice(idx, 1)
    return
  }
  const hit = heldUploaded[scope].find((a) => a.attachment_id === key)
  if (!hit) return
  heldUploaded[scope] = heldUploaded[scope].filter((a) => a.attachment_id !== key)
  /* 原始 File 一并丢掉 —— 单问深挖重传时不该再带上已经撤掉的这份 */
  uploadedBlobs[scope].delete(key)
  if (!state.current) return
  try {
    /* key 是附件 ref（`@uploads/<存储名>`），删除端点要的是 uploads 目录下的真实文件名 */
    const stored = key.startsWith('@uploads/') ? key.slice('@uploads/'.length) : key
    await deleteAttachment(AGENT_ID, threadOf(state.current.caseId), stored)
  } catch {
    // 删不掉不影响本次流程：文件留在会话里本来也不会有害
  }
}

/** 已上传的那几个（拼请求时用） */
export function uploadedOf(scope: AttachScope): CaseAttachment[] {
  return heldUploaded[scope]
}

/**
 * 工作台里选完就传：那时题目已经定了，当场送到本题会话。
 *
 * 还没跑过分析（`state.current` 为空）就返回空 —— 待上传的先留着，
 * 等开题那次 start() 一起传。
 */
export async function uploadHeldNow(scope: AttachScope): Promise<string[]> {
  const cur = state.current
  if (!cur || !heldFiles[scope].length) return []
  const before = new Set(heldUploaded[scope].map((a) => a.attachment_id))
  let failed = await uploadHeld(scope, threadOf(cur.caseId))
  if (failed.some(sessionMissing)) {
    /* 会话已被别的账号登记（换账号后残留的旧 threadId）→ 换一个会话再传一次。
       不换的话这份文件永远传不上去，用户只看到一句没头没尾的「会话不存在」。
       换会话同时意味着本任务早先传上去的附件也在旧会话里 —— 一并搬过来。 */
    const fresh = rotateThread(cur.caseId)
    failed = [...(await carryUploaded(fresh)), ...(await uploadHeld(scope, fresh))]
  }
  /* 这一轮 run 已经发过请求了吗？发过了，刚传上来的这份就不在那一轮里 —— 智能体读不到。
     记下来，让界面如实说清楚（否则用户只看到一个绿色的「已上传」，以为智能体已经看到） */
  if (state.sentIds.length || state.status === 'running' || state.status === 'done') {
    for (const a of heldUploaded[scope]) {
      if (!before.has(a.attachment_id) && !state.sentIds.includes(a.attachment_id)) {
        if (!state.lateIds.includes(a.attachment_id)) state.lateIds.push(a.attachment_id)
      }
    }
  }
  return failed
}

/** 传上去了、但这一轮 run 已经发过请求、智能体读不到的附件 */
export function lateAttachments(): CaseAttachment[] {
  const all = [...heldUploaded.home, ...heldUploaded.work]
  return all.filter((a) => state.lateIds.includes(a.attachment_id))
}

/**
 * 「带上刚传的附件重新分析」。
 *
 * 只丢结果，不动附件：它们已经在会话工作区里，重跑时照常随请求带上。
 * 正在跑的那一轮不打断（同会话并发 run 会被平台拒），交给调用方先拦。
 */
export function rerun(): void {
  if (state.status === 'running') throw new Error('这一轮分析还在跑，等它结束再重跑')
  state.status = 'idle'
  state.outcome = null
  state.failure = ''
  state.attachFailure = ''
  state.skipped = false
  state.progress = { textLength: 0, toolCalls: 0, lastTool: '' }
  state.inflight = null
  state.lateIds = []
  /* 旧产物还在会话里，reuse 会把它们当成本轮结果直接接回来 —— 重跑必须绕开 */
  state.reuseBlocked = true
}

/**
 * 换了一道题：把上一题已上传的附件摘下来。
 *
 * 只清「已上传」，**不动待上传的那些** —— 首页是「先选文件、再点开始演易」，
 * 这个动作发生在开题时，那时用户的文件还没上传，清掉就白选了。
 */
export function beginProblem(): void {
  heldUploaded.home = []
  heldUploaded.work = []
  uploadedBlobs.home.clear()
  uploadedBlobs.work.clear()
  state.attachFailure = ''
}

/** 未传上去的附件原因（给等待气泡如实显示） */
export function attachFailureText(): string {
  return state.attachFailure
}

/** 清空。不传 scope 就清两个入口 */
export function resetHeld(scope?: AttachScope): void {
  const targets: AttachScope[] = scope ? [scope] : ['home', 'work']
  for (const s of targets) {
    heldFiles[s] = []
    heldUploaded[s] = []
    heldRejected[s] = []
    uploadedBlobs[s].clear()
  }
}

/**
 * 真上传：把暂存区里那几个文件送进 threadId 对应的会话工作区。
 *
 * 不抛异常 —— 返回没传上去的原因列表，由调用方如实告诉用户。
 * 少一个附件不该把整条分析通道拖垮：传上去几个就用几个。
 */
export async function uploadHeld(scope: AttachScope, threadId: string): Promise<string[]> {
  const jobs = heldFiles[scope]
  if (!jobs.length) return []
  uploading[scope] = true
  const failed: string[] = []
  try {
    for (const job of jobs) {
      const f = job.file
      try {
        const item = await uploadAttachment(AGENT_ID, threadId, f)
        const id = item.ref || item.fileName
        heldUploaded[scope].push({
          /* 后端上传响应只有 fileName / ref（没有 fileId —— 类型里的 fileId 是理想化字段，
             实测恒为 undefined）。ref 形如 `@uploads/<uuid>-<ascii 名>`，后端自己说它就是
             「用户消息里应携带的引用文本」，所以拿它当附件 id：提示词里智能体可以照抄引用。
             删的时候再去掉 `@uploads/` 前缀（删除端点要的是真实文件名）。 */
          attachment_id: id,
          name: item.fileName,
          media_type: f.type || 'application/octet-stream',
          uploaded: true,
          role: job.kind,
        })
        /* 原始 File 留一份 —— 单问深挖要在自己的会话里重传（见 uploadedBlobs 的说明） */
        uploadedBlobs[scope].set(id, { file: f, kind: job.kind })
        /* 传成一个摘一个 —— 而不是开头把待上传区清空：清空的话上传过程中
           附件条会空掉，用户看不见「上传中」，只会看到东西先消失再出现 */
        heldFiles[scope] = heldFiles[scope].filter((x) => x !== job)
      } catch (e) {
        failed.push(`「${f.name}」上传失败：${e instanceof Error ? e.message : '未知原因'}`)
        /* 没传上去的留在待上传区 —— 附件条上继续显示「待上传」，下一次重试还会带上它。
           直接丢掉的话，用户会以为已经传好了 */
      }
    }
  } finally {
    uploading[scope] = false
  }
  return failed
}

/* ── 会话登记（上传附件的前置条件）───────────────────────────────────────── */

/**
 * 会话归属是**一次 run 被处理时才登记**的，附件接口按归属校验。
 *
 * 后端在模型调用**之前**就 ensureSessionDir + record（见
 * PlatformAguiRuntimeContextResolver），没登记的会话一律 404「会话不存在」。
 * 也就是说：第一次开一道新题时，会话还不存在，直接传附件必然失败。
 *
 * 办法：先用一条极短的 run 把会话登记下来，等它跑完再上传。
 * 不能与正式 run 并发 —— 平台对同一会话有 run 互斥守卫（已有 run 在跑时 409）。
 *
 * 只在真的选了附件时才会走到这里：没选附件的老路径一次调用都不多。
 */
const sessionReady = new Set<string>()

/**
 * 后端对「不属于你的会话」统一回 404，文案写死在 SessionAccessGuard
 * （`ApiException.notFound("会话不存在")`）。上传失败原因被 uploadHeld 拍平成
 * 字符串带出来，所以这里按文案判 —— 后端改文案时要同步改这一行。
 */
const sessionMissing = (s: string): boolean => s.includes('会话不存在')

/**
 * 这座会话**现在还能不能接着用**：归属是我的 + 没被删过，两件事一起问。
 *
 * 不能用「run 成功」代替：READY run 落在别人的会话上时后端只告警不报错
 * （SessionOwnerService 保留原 owner），run 会照常 200，附件却必然 404。
 *
 * **为什么不用附件接口探**（2026-10-13 修）：删除会话**不删归属行** ——
 * `AgentRuntimeService.clearSession` 第一步就是 `markDeleted`，只置墓碑
 * `deleted_at`、保留整行；而归属校验 `SessionAccessGuard.requireSessionOwned`
 * 走的是 `findByAgentIdAndSessionId` 派生查询（**不看墓碑**），owner 仍是本人
 * ⇒ 放行、目录按路径算得出来 ⇒ 附件接口对一座已删会话照回 200（列表为空）。
 * 于是探活把墓碑会话读成「可用」，紧接着的 run 被后端终态拒绝：
 * `PlatformAguiRuntimeContextResolver` 第 2.2 步 `isDeletedBySession` → 410
 * 「该会话已被删除，请新建会话」。用户看到的正是「删掉旧任务后，同一道题再输
 * 一遍就报错、旧任务干扰新任务」——因为 caseId 由题面短哈希决定，同一道题的
 * 会话键永远相同，映射表里那条墓碑会话被反复复用。
 *
 * 会话列表才是如实回答这个问题的接口：它按 `deleted_at IS NULL` 过滤
 * （归档的用 includeArchived 一并取回，归档不算删）。列表里没有 = 已删或
 * 从不是我的会话，两种都该换一条新的。
 *
 * 只按「别误换会话」的三种例外放行：本模块刚新建的（`freshThreads`，后端还没登记）、
 * 列表请求本身失败（网络抖动 / 后端没起）。
 */
async function sessionUsable(threadId: string): Promise<boolean> {
  try {
    return judgeSessionUsable(await listSessions(AGENT_ID, true), threadId)
  } catch {
    // 网络抖动 / 后端没起：不算「不能用了」，免得白换一个会话
    return judgeSessionUsable(null, threadId)
  }
}

const READY_TIMEOUT_MS = 60 * 1000
const READY_RECOVERY_MS = 10 * 60 * 1000

async function waitForSessionInitialization(threadId: string, signal: AbortSignal): Promise<void> {
  agentDetail('analysis', '会话还在准备，空闲后会自动上传附件并开始解题…')
  const waitSignal = AbortSignal.any([signal, AbortSignal.timeout(READY_RECOVERY_MS)])
  const isCurrent = (): boolean => !waitSignal.aborted
  const options = { signal: waitSignal, timeoutMs: 5000, isCurrent }
  while (isCurrent()) {
    try {
      const work = await fetchSessionWorkState(AGENT_ID, threadId, isCurrent, options)
      const status = work.status
      if (status.sealed || status.externalState?.state === 'STOPPED' || status.externalState?.state === 'WAITING_HITL') {
        break
      }
      if (work.foregroundRunning === false) {
        // 管理员探针和墓碑会话也可能返回空闲，附件上传前仍要确认这是本人有效会话。
        const sessions = await listSessions(AGENT_ID, true, options)
        if (sessions.some((session) => session.sessionId === threadId)) {
          if (isCurrent()) return
          break
        }
      }
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) throw error
    }
    if (isCurrent()) await sleep(ASK_POLL_MS)
  }
  signal.throwIfAborted()
  throw new Error('还无法确认会话可以继续，附件仍待上传，正式解题尚未发送。请稍后重试。')
}

async function ensureSession(threadId: string, opening: string, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted()
  if (sessionReady.has(threadId)) return
  const timeout = new AbortController()
  const streamSignal = AbortSignal.any([signal, timeout.signal])
  const timer = window.setTimeout(() => timeout.abort(), READY_TIMEOUT_MS)
  let terminal = false
  let failure = ''
  try {
    const res = await runAgui(
      AGENT_ID,
      {
        threadId,
        runId: `run-${createUuid()}`,
        // id 不能省：后端 RunAgentInput 反序列化缺 id 直接 400
        messages: [userMessage(`u-ready-${createUuid()}`, buildSessionReadyPrompt(opening))],
      },
      streamSignal,
    )
    await parseAguiStream(res, (event) => {
      failure ||= runEventError(event)
      if (event.type === 'RUN_FINISHED') {
        terminal = true
        if ((event.outcome as { type?: string } | undefined)?.type === 'interrupt') failure = '会话初始化等待人工确认'
      }
    }, streamSignal)
  } catch (error) {
    signal.throwIfAborted()
    if (!timeout.signal.aborted && !isSessionBusyError(error)
      && !(error instanceof TypeError)
      && !(error instanceof ApiError && [0, 408, 502, 503, 504].includes(error.status))) throw error
  } finally {
    window.clearTimeout(timer)
  }
  signal.throwIfAborted()
  if (failure && !isSessionBusyError(new Error(failure))) throw new Error(failure)
  // 浏览器停止读流后初始化仍可继续。等同一会话空闲，才允许上传和正式请求。
  if (!terminal || failure || timeout.signal.aborted) await waitForSessionInitialization(threadId, signal)
  signal.throwIfAborted()
  sessionReady.add(threadId)
  settleThread(threadId)
}

/**
 * 复用旧会话之前先确认它**还能用**（是我的 + 没被删）；新会话不做额外探活。
 *
 * 为什么复用前要问这一句：会话键由题面短哈希决定，同一道题永远指向同一座会话；
 * 而「删除任务」会把后端那座会话置墓碑。墓碑会话的归属行还在，光问归属问不出来
 * （见 `sessionUsable` 的说明），结果就是删了旧任务再输同一道题时，run 被后端
 * 终态拒绝（410）。这里问一次，判死就换一条全新的，用户无感。
 *
 * 返回值带 `rotated`：换过会话意味着旧会话里的 `@uploads/<存储名>` 引用全部作废
 * （会话是文件可见性的边界），调用方据此把已上传的附件搬进新会话。
 */
async function ownedThreadForRun(
  caseId: string,
  handle: TaskHandle | null,
): Promise<{ threadId: string; rotated: boolean }> {
  if (handle && !isTaskHandleCurrent(handle)) throw new Error('任务身份已变化')
  const previous = taskForCase(caseId, handle?.taskId)?.threadId || readThreadMap()[caseId]
  const threadId = threadOf(caseId, handle?.taskId)
  if (previous && !(await sessionUsable(threadId))) {
    if (handle && !isTaskHandleCurrent(handle)) throw new Error('任务身份已变化')
    sessionReady.delete(threadId)
    return { threadId: rotateThread(caseId, handle?.taskId), rotated: true }
  }
  return { threadId, rotated: false }
}

/**
 * 换会话后把已上传的附件搬过去。
 *
 * 会话是文件可见性的边界：旧会话里的 `@uploads/<存储名>` 在新会话里根本不存在，
 * 提示词若照抄旧 ref，智能体会如实回「没有这份文件」。所以一旦换过会话，就用本地
 * 留存的原始 `File` 在新会话里重传一份，并把 `heldUploaded` / `uploadedBlobs` 的键
 * 一起换成新会话的 ref（旧 ref 从这里起作废）。
 *
 * 拿不到原始 `File` 的（刷新或换账号后本地已清空）无从搬运：那种情况下文件本就在
 * 别的账号的会话里，按归属规则本账号也读不到 —— 只能请用户重传。
 */
async function carryUploaded(threadId: string): Promise<string[]> {
  const failed: string[] = []
  for (const scope of ['home', 'work'] as AttachScope[]) {
    const entries = [...uploadedBlobs[scope].entries()]
    if (!entries.length) continue
    const next: CaseAttachment[] = []
    const blobs = new Map<string, { file: File; kind: AttachKind }>()
    for (const [, held] of entries) {
      try {
        const item = await uploadAttachment(AGENT_ID, threadId, held.file)
        const id = item.ref || item.fileName
        next.push({
          attachment_id: id,
          name: item.fileName,
          media_type: held.file.type || 'application/octet-stream',
          uploaded: true,
          role: held.kind,
        })
        blobs.set(id, held)
      } catch (e) {
        failed.push(`「${held.file.name}」没能带进新会话：${e instanceof Error ? e.message : '未知原因'}`)
      }
    }
    heldUploaded[scope] = next
    uploadedBlobs[scope] = blobs
  }
  return failed
}

/**
 * 附件上路：先确认会话能用，再登记，最后上传。
 *
 * 返回真正落地的 threadId 与没能传上去的原因（空数组表示都成了）。
 * 没有待上传附件、也没换过会话时直接返回，一次网络请求都不发 —— 老路径零额外调用。
 *
 * **为什么要换 threadId**：两种情形都只有换新会话这一条出路 ——
 * ① 会话被别的账号登记过（换账号后 localStorage 残留的旧映射），本账号既传不了
 *    附件也读不到产物；② 会话已被删除（墓碑，归属行还在，见 `sessionUsable`）。
 * 换完本轮 run 也跑在新会话里，不会再往死会话里写东西。
 *
 * **换过会话的附件必须搬过来**（`rotated`）：`ownedThreadForRun` 只换了 id，
 * 早先传上去的那几个文件还在旧会话里 —— 不搬的话智能体看到的仍是「文件没有」。
 */
async function prepareAttachments(
  caseId: string,
  threadId: string,
  opening: string,
  rotated = false,
  handle: TaskHandle | null = null,
  signal: AbortSignal = taskScopeSignal(),
): Promise<{ threadId: string; failed: string[] }> {
  if (handle && !isTaskHandleCurrent(handle)) throw new Error('任务身份已变化')
  const pending = heldFiles.home.length + heldFiles.work.length
  const carryable = uploadedBlobs.home.size + uploadedBlobs.work.size
  /* 没待传的、也没有要搬的：老路径一次网络请求都不发 */
  if (!pending && !(rotated && carryable)) return { threadId, failed: [] }
  const papers = [...heldFiles.home, ...heldFiles.work,
    ...uploadedBlobs.home.values(), ...uploadedBlobs.work.values()].filter(entry => entry.kind === 'problem')
  const paper = papers[0]
  if (paper && (!handle || getTask(handle.taskId)?.displayTitleSource !== 'manual')) {
    const fileName = paper.file.name.replace(/\.[^.]+$/, '')
    const title = await problemFileTitle(paper.file) || problemTitleFromInput(opening) || cleanProblemTitle(fileName) || fileName
    if (handle && !isTaskHandleCurrent(handle)) throw new Error('任务身份已变化')
    if (title) {
      opening = title
      if (handle) patchTask(handle.taskId, { displayTitle: title, displayTitleSource: 'auto' })
    }
  }
  /* ① 先确认这座会话还能用（已删 / 别人的 → 换新会话，顺带把附件搬过去）。
        `rotated` 的那条是 `ownedThreadForRun` 刚换出来的，不必重问。 */
  let tid = threadId
  let fresh = rotated
  if (!fresh && !(await sessionUsable(tid))) {
    if (handle && !isTaskHandleCurrent(handle)) throw new Error('任务身份已变化')
    sessionReady.delete(tid)
    tid = rotateThread(caseId, handle?.taskId)
    fresh = true
  }
  /* ② 把会话登记出来：登记发生在第一次 run 被处理时，而上传接口按 owner 校验，
        没登记的会话必然 404。登记不了（后端没起 / 超时）就到此为止 ——
        别把「后端没起来」误判成「会话不属于我」而白换一座会话。 */
  await ensureSession(tid, opening, signal)
  signal.throwIfAborted()
  if (handle && !isTaskHandleCurrent(handle)) throw new Error('任务身份已变化')
  /* ③ 换过会话的那批文件先搬进新会话，再把本轮待传的传上去 */
  const moved = fresh ? await carryUploaded(tid) : []
  return {
    threadId: tid,
    failed: [...moved, ...(await uploadHeld('home', tid)), ...(await uploadHeld('work', tid))],
  }
}

/**
 * 单问深挖要用的附件 —— 把本任务**已经传过**的文件再传一份进这一问自己的会话。
 *
 * 为什么必须重传：会话是文件可见性的边界（智能体的文件工具锚定在本会话目录），
 * 全局那轮落在 `uploads/` 里的文件在 `-qN` 会话里根本不存在。早先只把附件清单
 * 写进提示词、文件没过去，智能体只能如实回「附件清单为空」—— 用户看到的就是
 * 「我明明传了，它却读不到」。
 *
 * 会话是新的（第一次进这一问）时先按附件通道的硬规矩 `ensureSession` 把它登记出来，
 * 否则上传必然 404「会话不存在」。
 *
 * 传不上去的照样列进清单，但 `uploaded:false` —— 提示词那边会写「本次未随请求
 * 提供内容」。宁可如实说没给，也不能让智能体以为手上真有这份文件。
 */
async function attachmentsForQuestion(threadId: string, opening: string): Promise<CaseAttachment[]> {
  const jobs: Array<{ file: File; kind: AttachKind }> = []
  for (const scope of ['home', 'work'] as AttachScope[]) {
    for (const a of heldUploaded[scope]) {
      const hit = uploadedBlobs[scope].get(a.attachment_id)
      if (hit) jobs.push(hit)
    }
  }
  if (!jobs.length) return []
  const missing = (j: { file: File; kind: AttachKind }): CaseAttachment => ({
    attachment_id: j.file.name,
    name: j.file.name,
    media_type: j.file.type || 'application/octet-stream',
    uploaded: false,
    role: j.kind,
  })
  await ensureSession(threadId, opening, taskScopeSignal())

  const out: CaseAttachment[] = []
  for (const j of jobs) {
    try {
      const item = await uploadAttachment(AGENT_ID, threadId, j.file)
      out.push({
        attachment_id: item.ref || item.fileName,
        name: item.fileName,
        media_type: j.file.type || 'application/octet-stream',
        uploaded: true,
        role: j.kind,
      })
    } catch {
      out.push(missing(j))
    }
  }
  return out
}

/* ── 运行态 ─────────────────────────────────────────────────────────────── */

let localRunController = new AbortController()

function localRunSignal(): AbortSignal {
  return AbortSignal.any([taskScopeSignal(), localRunController.signal])
}

function stopLocalRuns(): void {
  const previous = localRunController
  localRunController = new AbortController()
  previous.abort()
  state.inflight = null
}

const state = {
  taskId: '',
  current: null as CaseRef | null,
  status: 'idle' as AnalysisStatus,
  outcome: null as AnalysisOutcome | null,
  failure: '',
  /** 附件没传上去的原因（后端不可用等）；空表示本次没有附件问题 */
  attachFailure: '',
  progress: { textLength: 0, toolCalls: 0, lastTool: '' },
  startedAt: 0,
  skipped: false,
  inflight: null as Promise<void> | null,
  /** 这一轮 run 已经带出去的附件 id —— 用来判断「刚传的这份本轮读不到」 */
  sentIds: [] as string[],
  /** 传上去了、但这一轮 run 已经发过请求、智能体读不到的附件 */
  lateIds: [] as string[],
  /** 用户点了「带上附件重新分析」：这一轮不许拿旧产物直接接回来 */
  reuseBlocked: false,
  /**
   * 流已经关了、正在等产物落盘。
   *
   * 与「正在跑」区分开只为了一件事：等待气泡上那句进度得说实话 ——
   * 「智能体还在写产物」和「模型正在回话」对用户是两种不同的等待。
   */
  harvesting: false,
  /**
   * 顶部六步进度条走到第几步（0=全局分析 … 5=论文）。
   *
   * 由**产物树 + 平台台账**推出来，只前进不后退（见 `syncStep`）。
   * 2026-10-14 之前这个值是 core.ts 扫对话文本猜的 —— 智能体一句进度话术里
   * 写了 `q02-q04`，进度条就跳到「问题四」，而那一问一个字都没写。
   */
  step: 0,
  /**
   * 产物签名变更计数 —— 对话区据此决定要不要重拉产物卡。
   *
   * 以前产物卡只在「开题那次 run 跑完」刷一次，跟随期间新落盘的产物在清单里看不见。
   */
  artifactStamp: 0,
  /** 全局那次 run 挂起的闸门（等用户填表），没有就是 null */
  gate: null as GateSlot | null,
}

/**
 * 排队等待期间的说明（空 = 没在排队）。
 *
 * 后端忙时发言要排队，而队列可能长达十分钟 —— 用户必须看得见「它在等什么」，
 * 否则「输入框吞了消息」和「发不出去」在体感上没区别。core 把它写进气泡头部。
 */
let askWaitNote = ''

/** 最近一次台账快照（阶段 / 下一步 / 那句话）—— 进度条与进度文案共用 */
export const workbenchProgress = reactive({
  taskId: '',
  phase: '',
  nextAction: '',
  progressLine: '',
})
const ledger = workbenchProgress

/** 产物清单签名（变了才抬 `artifactStamp`，避免每轮都重拉产物卡） */
let lastArtSig = ''

/* ── 闸门（HITL）：把「智能体在等你填表」这件事交到页面上 ────────────────────
   平台侧闸门（ui_form_advanced / ui_gate）是 external 工具：模型一调，run 就挂起，
   等人提交后按同一 (threadId, runId) 续跑。站点这边要做两件事：
     ① 把挂起的表单交给对话区渲染成卡片（`gateOf` → 桥接层画卡）；
     ② 用户填完把值送回 await 中的那条 run（`gateSubmit` → resolve）。
   所以这里是「一个 promise 的两个头」：flow 持有 resolver，页面持有规范化的表单描述。
   一个任务同时最多只有一张挂起的闸门（run 是串行发起的），故全局/单问各存一个槽。
   注意：run 一侧的 `onGate` 触发点目前未接（2026-10-10 重构移除），槽位不会被创建，
   gateOf 恒为 null、闸门按取消收尾 —— 这组 API 仅为桥接层/原型 UI 的既有调用保留。 */

interface GateSlot {
  spec: GateSpec
  resolve: (values: GateResponse) => void
  receipt?: Promise<GateSubmitResult>
  /**
   * 这张闸门归哪条工作台通道（顶栏状态机用）。
   *
   * 分析与对话追问共用同一个 state.gate 槽位，但它们是状态机里的两条记录 ——
   * 不记 owner 的话，「等待用户确认」会永远记在分析头上，对话追问那条
   * 记录就停在思考中，面板显示的通道是错的。缺省按分析处理。
   */
  owner?: AgentChannel
  /**
   * 这张闸门挂在哪条会话上（SSE 路径没有 `adopt`，只能在这里记）。
   *
   * 提交/取消时要用它把「已消费」写进 `consumedGates` 的去重集合 —— 否则
   * 续跑窗口里守望层重扫会把同一张闸门再画一遍。
   */
  threadId?: string
  /**
   * 转录重建出来的闸门（见 `gateRebuild.ts`）。
   *
   * 与 SSE 路径的根本差别：那条背后有一条本地 run 在 `await onGate`，`resolve`
   * 一下它就顺着跑；**这条背后什么都没有** —— run 是后端自己唤醒的，前端连
   * SSE 都没见过。所以提交时不能只 resolve，必须自己发一次 resume。
   * 为 null / 缺省 = 正常的 SSE 闸门。
   */
  adopt?: AdoptedGate
}

/** 一张「从 transcript 重建来」的闸门：够 resume 一次所需的全部信息 */
interface AdoptedGate {
  anchor?: HTMLElement | null
  threadId: string
  /** 登记表未返回 runId 时，由恢复提交生成 */
  runId: string
  /** resume 用的中断 id（复合 id 优先，见 gateRebuild） */
  interruptId: string
  /** 收产物用的 caseId */
  caseId: string
  /** 去重键：同一个 toolCallId 只呈现一次 */
  toolCallId: string
}

/**
 * 取当前挂起的闸门（没有返回 null）。
 *
 * 只有**一个槽**：分析只有一条 run（进工作台那次开题），闸门不会同时挂两张。
 */
export function gateOf(): GateSpec | null {
  return state.gate ? state.gate.spec : null
}

/** 用户提交了表单 —— 把值送回那条挂起的 run，它按同一 runId 续跑 */
export function gateSubmit(values: GateValues): Promise<GateSubmitResult> {
  return closeGate(values)
}

/** 用户点了「取消」—— 按取消收尾，不让那条 run 永远挂着 */
export function gateCancel(): Promise<GateSubmitResult> {
  return closeGate(null)
}

/**
 * 给「转录重建」出来的闸门自造一个 runId。
 *
 * 为什么非自造不可（2026-10-16 实测故障的根因）：重建闸门的 runId 只能从平台
 * form-interrupts 登记表里取，而那个 record **根本没有 runId 字段**（后端
 * `PendingFormInterruptStore.PendingFormInterrupt` 的六个字段是 interruptId /
 * replyId / toolCallId / toolName / toolInput / createdAt）⇒ 恒为空串。早先这里
 * 写的是「没 runId 就续不了」直接 bail —— 后果是**一个请求都没发出去**，而卡片
 * 已经被定格成「已提交」，用户看到的就是「确定闸门之后后端接收不到」。
 *
 * 而 runId 在框架侧只作本次 run 的标识：resume 的契约（`AguiResumeCoordinator`）
 * 只比对 **interruptId 集合**与 `pendingInterruptsByThread` 是否精确相等，不校验
 * 这个 runId 是不是那条挂起 run 的名字。取消路径（`releaseInterrupts`）一直用的
 * 就是这个手法（`release-<时间戳>`），后端照常处理。故同款自造。
 */
function resumeRunId(): string {
  return `resume-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

/**
 * 关掉当前闸门：提交（values）或取消（null）；返回回执。
 *
 * 回执存在的唯一理由是**失败必须看得见** —— 早先这三个函数都是 void，core 只能
 * 盲着定格「已提交」，于是「后端没收到」在界面上长得跟「提交成功」一模一样。
 */
function closeGate(values: GateValues | null): Promise<GateSubmitResult> {
  const slot = state.gate
  /* 没有槽位不是「成功」：这张卡背后已经没有可提交的东西了（平台清理过 / 已经提交过
     一次）。早先 `if (!slot) return` 静默什么都不做，卡片照样定格成「已提交」——
     用户等一个永远不会来的答复。如实报错，让卡片自己说清楚。 */
  if (!slot) {
    return Promise.resolve({
      ok: false,
      reason: '这张闸门已经不在挂起状态了（平台侧可能已清理或已被提交过）。刷新页面再看一眼右栏。',
    })
  }
  state.gate = null
  /* 顶栏状态机：确认提交 → 回「连接中」；取消 → 短暂「取消中」后归零。
     分析与对话追问共用槽位，按 owner 记到各自记录上。 */
  const gateChannel: AgentChannel = slot.owner ?? 'analysis'
  /* 提交/取消都算「这张闸门已经消费」：interrupt 会由 resume（或 cancelled 的
     release）消费掉，而框架映射 / 转录都要过一阵才改口。先记下来，续跑窗口里
     守望层重扫不会把同一张卡再画一遍（见 consumedGates 的说明）。 */
  const gateThread = slot.adopt?.threadId || slot.threadId || ''
  if (gateThread && slot.spec.interruptId) markGateConsumed(gateThread, slot.spec.interruptId)
  if (values) {
    agentResumed(gateChannel)
    agentClearWaiting(gateChannel)
  } else {
    agentSkip(gateChannel, '已取消这次确认')
    agentClearWaiting(gateChannel)
  }
  /* 转录重建的闸门：本地没有 promise 在等 —— 提交即由本模块**自己发一次 resume**。
     取消也必须发一次（`status:'cancelled'`）：中断登记在后端框架的进程内存里，
     不消费掉，这条会话之后**每一次** run 都会被平台拒（`Thread has unresolved interrupts…`）。
     早先这里写的是「取消只把卡片撤掉，下一轮信号/补拉再扫回来」—— 那正是 2026-10-13
     用户报的「一追问就报错、右栏却什么都没有」的来源：卡片撤掉了，中断还在。 */
  if (slot.adopt) {
    /* 取消是幂等的（线程上本来就没有未决中断也算把线程理干净了），故一律报 ok */
    if (!values) {
      return releasePendingInterrupts(AGENT_ID, slot.adopt.threadId, slot.adopt.runId).then(() => ({
        ok: true,
        reason: '',
      }))
    }
    return resumeAdopted(slot.adopt, values, slot.spec).then((r) => {
      /* 失败要把槽位还回去：卡片没定格，用户能当场重试 —— 重试时 gateSubmit 得找得到它 */
      if (!r.ok) {
        unmarkGateConsumed(gateThread, slot.spec.interruptId)
        if (!state.gate) {
          state.gate = slot
          agentWaiting(gateChannel, '确认没有提交成功，请重试')
        }
      }
      return r
    })
  }
  slot.resolve(values)
  if (values && slot.receipt) {
    return slot.receipt.then((result) => {
      if (!result.ok) unmarkGateConsumed(gateThread, slot.spec.interruptId)
      return result
    })
  }
  return Promise.resolve({ ok: true, reason: '' })
}

function clearGate(response: GateResponse = null): void {
  const slot = state.gate
  state.gate = null
  slot?.resolve(response)
}

/* ── 会话守望：把「后端自己唤醒出来的闸门」扫回对话区 ──────────────────────
   移植自 kuaike 的 `notifyStream 订阅 + pollTranscript + detectPendingGate` 三件套
   （见 `@/utils/analysis/gateRebuild` 的说明）。

   为什么这条通道非有不可：闸门是 run 挂起时的瞬时态，而前端只订阅**自己发起**的
   那条 SSE。本站点的分析 run 是站点点名发起的**一次性** run —— 流一收尾，后端后续
   唤醒（子智能体完成 → wakeup 续跑 / 看门狗补投递）产生的闸门就**没有任何路径**
   能到前端：用户看到的就是「对话区一片安静，怎么点都没反应」。
   沙箱通道没这个问题（run 是用户自己发的，闸门走 SSE 就到），所以现状只有分析通道
   （含单问深挖、自由问答）需要这一层。
   ────────────────────────────────────────────────────────────────────────── */

/** 正在盯的会话：threadId → 它对应哪道题的哪座会话 */
interface WatchedSession {
  threadId: string
  caseId: string
}

const watched = new Map<string, WatchedSession>()
/** 通知流订阅句柄（全应用单例连接，引用计数在 notifyStream 里管） */
let notifyUnsub: (() => void) | null = null
let visibilityBound = false
/** 已呈现过的闸门：threadId → toolCallId（避免每轮信号重复弹同一张卡） */
const shownGates = new Map<string, string>()
/**
 * 已消费的闸门：threadId → 裸 toolCallId 集合（提交 / 取消过的那几张）。
 *
 * 为什么非要这一层（2026-10-30 用户报「提交完之后前端又弹一次闸门」）：
 * 提交受理 ≠ 后端立刻把一切改口。框架的 `pendingInterruptsByThread` 只在**那条
 * run 收尾**时才更新，转录里的 `tool_result` 也要等续跑那一轮落库才出现 ——
 * 这段时间里守望层重扫，`rebuildPendingGate` 仍会判定这张闸门「待答」，而且
 * 重建出来的 interruptId 是裸 toolCallId，与 SSE 卡上的复合 id 对不上
 * （`shownGates` 的比对也因此失效）。于是刚提交的卡被当成新卡再画一次。
 *
 * 消费过的 id 在这里记一笔，重建时直接跳过；真正的「新闸门」是新 toolCallId，
 * 不受影响。
 */
const consumedGates = new Map<string, Set<string>>()
const CONSUMED_GATE_STORAGE_PREFIX = 'smyy.consumed_gates.v1:'
const CONSUMED_GATE_TTL_MS = 30 * 60 * 1000
const CONSUMED_GATE_MAX_PER_THREAD = 50
const CONSUMED_GATE_MAX_THREADS = 20

interface StoredConsumedGate {
  id: string
  at: number
}

function consumedStorageKey(): string {
  return `${CONSUMED_GATE_STORAGE_PREFIX}${taskScope.value?.key || 'anon'}`
}

function readConsumedStorage(now = Date.now()): Record<string, StoredConsumedGate[]> {
  if (typeof sessionStorage === 'undefined') return {}
  try {
    const raw = sessionStorage.getItem(consumedStorageKey())
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: Record<string, StoredConsumedGate[]> = {}
    for (const [threadId, entries] of Object.entries(parsed)) {
      if (!threadId || !Array.isArray(entries)) continue
      const fresh = entries.filter((item): item is StoredConsumedGate => (
        !!item && typeof item === 'object'
        && typeof (item as StoredConsumedGate).id === 'string' && !!(item as StoredConsumedGate).id
        && typeof (item as StoredConsumedGate).at === 'number'
        && now - (item as StoredConsumedGate).at <= CONSUMED_GATE_TTL_MS
      ))
      if (fresh.length) out[threadId] = fresh.slice(-CONSUMED_GATE_MAX_PER_THREAD)
    }
    return out
  } catch {
    return {}
  }
}

function writeConsumedStorage(data: Record<string, StoredConsumedGate[]>): void {
  if (typeof sessionStorage === 'undefined') return
  try {
    const trimmed = Object.entries(data)
      .filter(([, entries]) => entries.length > 0)
      .sort((a, b) => Math.max(...b[1].map((item) => item.at)) - Math.max(...a[1].map((item) => item.at)))
      .slice(0, CONSUMED_GATE_MAX_THREADS)
    const key = consumedStorageKey()
    if (!trimmed.length) {
      sessionStorage.removeItem(key)
      return
    }
    sessionStorage.setItem(key, JSON.stringify(Object.fromEntries(trimmed)))
  } catch {
    /* 隐私模式或存储受限时退回内存去重 */
  }
}

function consumedSetOf(threadId: string): Set<string> {
  let set = consumedGates.get(threadId)
  if (!set) {
    set = new Set<string>()
    consumedGates.set(threadId, set)
  }
  return set
}

/** 记「这张闸门已经被用户提交/取消」——interruptId 与裸 toolCallId 归一后只存裸 id */
function markGateConsumed(threadId: string, interruptId: string): void {
  if (!threadId) return
  const bare = gateToolCallId(interruptId)
  if (!bare) return
  consumedSetOf(threadId).add(bare)
  const now = Date.now()
  const stored = readConsumedStorage(now)
  const list = (stored[threadId] ?? []).filter((item) => item.id !== bare)
  list.push({ id: bare, at: now })
  stored[threadId] = list.slice(-CONSUMED_GATE_MAX_PER_THREAD)
  writeConsumedStorage(stored)
}

function unmarkGateConsumed(threadId: string, interruptId: string): void {
  const set = consumedGates.get(threadId)
  const bare = gateToolCallId(interruptId)
  if (set && bare) set.delete(bare)
  if (!threadId || !bare) return
  const stored = readConsumedStorage()
  if (!stored[threadId]) return
  const next = stored[threadId].filter((item) => item.id !== bare)
  if (next.length) stored[threadId] = next
  else delete stored[threadId]
  writeConsumedStorage(stored)
}

/** 守望层 / 发送前对账用：这条中断是不是已经被本页消费掉了 */
function gateConsumed(threadId: string, ...ids: string[]): boolean {
  if (!threadId) return false
  let set = consumedGates.get(threadId)
  if (!set) {
    const stored = readConsumedStorage()[threadId]
    if (stored?.length) {
      set = new Set(stored.map((item) => item.id))
      consumedGates.set(threadId, set)
    }
  }
  if (!set || !set.size) return false
  return ids.some((id) => {
    const bare = gateToolCallId(id)
    return !!bare && set.has(bare)
  })
}

export function isGateConsumed(threadId: string, ...ids: string[]): boolean {
  return gateConsumed(threadId, ...ids)
}
/** 重建去重：上一次还在飞时跳过本轮，别把 transcript / 登记表打爆 */
let rebuildBusy = false
/**
 * 「提交重建闸门 → 跟随后台」的在飞计数（2026-10-19）。
 *
 * 这段窗口里本地**没有** SSE 会把闸门直接画进槽位（那条 resume 流只管回执），
 * 续跑又挂出的新闸门全靠守望层扫回来。而守望层原先的让路判据是
 * `status === 'running' && !harvesting` —— 而重建闸门提交时这两条正好都成立
 * （`resumeAdopted` 会把 status 置成 running），于是**新闸门永远画不出来**：
 * 用户点完一张、智能体接着问第二件事，右栏还是那张定格的老卡。
 */
let adoptedBusy = 0

function enterAdopted(): void {
  adoptedBusy += 1
}

function leaveAdopted(): void {
  if (adoptedBusy > 0) adoptedBusy -= 1
}

function ensureWatchPlumbing(): void {
  if (!notifyUnsub) {
    notifyUnsub = subscribeSessionActivity((a) => {
      if (!watched.has(a.sessionId)) return
      void rebuildGateFor(a.sessionId)
    })
  }
  if (!visibilityBound && typeof document !== 'undefined') {
    visibilityBound = true
    /* kuaike 的 visibilitychange 补拉：轮询在 `document.hidden` 时一律让路，
       切回可见却不补一次的话，后台唤醒的闸门会一直看不到（用户切回来只看到
       一片「还在等」）。这里对所有在盯的会话各补扫一次。 */
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) return
      for (const threadId of [...watched.keys()]) void rebuildGateFor(threadId)
    })
  }
}

/**
 * 开始盯一个会话。各条发起通路在**拿到真正落地的 threadId 之后**调它。
 *
 * 幂等：同一个 threadId 重复登记只覆盖归属信息。
 */
export function watchSession(threadId: string, caseId: string): void {
  if (!threadId || !caseId) return
  watched.set(threadId, { threadId, caseId })
  ensureWatchPlumbing()
}

/** 代码通道已登记中断时，复用右栏闸门的重建与续跑流程。 */
export async function refreshSessionGate(threadId: string, caseId: string): Promise<void> {
  watchSession(threadId, caseId)
  await rebuildGateFor(threadId, true)
}

/** 停止盯（缺省=全部停止）。任务被清掉时必须调，否则会一直拉着一条 SSE 连接 */
export function unwatchSession(threadId?: string): void {
  stopConversationRecovery()
  pendingConversationReceipt = null
  if (threadId) {
    watched.delete(threadId)
    shownGates.delete(threadId)
    consumedGates.delete(threadId)
  } else {
    watched.clear()
    shownGates.clear()
    consumedGates.clear()
  }
  if (!watched.size && notifyUnsub) {
    notifyUnsub()
    notifyUnsub = null
  }
}

let stopConversationRecovery = (): void => {}
interface ConversationReceipt {
  threadId: string
  runId: string
  onAccepted: () => void
}
let pendingConversationReceipt: ConversationReceipt | null = null

function acceptConversationReceipt(threadId: string, runId: string): void {
  const receipt = pendingConversationReceipt
  if (!receipt || receipt.threadId !== threadId || receipt.runId !== runId) return
  pendingConversationReceipt = null
  receipt.onAccepted()
}

/** 恢复已有会话仅消费事件，不向智能体补发用户消息。 */
export function reconnectConversation(
  c: CaseRef,
  box: HTMLElement | null,
  receipt?: Omit<ConversationReceipt, 'threadId'>,
  options?: { preserveFailed?: boolean },
): void {
  stopConversationRecovery()
  const scopeSignal = taskScopeSignal()
  const threadId = threadOf(c.caseId)
  if (receipt) pendingConversationReceipt = { threadId, ...receipt }
  else if (pendingConversationReceipt?.threadId !== threadId) pendingConversationReceipt = null
  const host = box?.closest?.('.msg')?.parentElement
  const task = taskForCase(c.caseId)
  const phaseLabel = task?.commandPhase || '题目分析'
  const preserveFailed = !!options?.preserveFailed
  let stopped = false
  let begun = false
  let syncFailCount = 0
  let settledNotified = false
  stopConversationRecovery = () => { stopped = true }
  const isStopped = (): boolean => stopped || scopeSignal.aborted
  state.current = c
  liveMount(box)
  watchSession(threadId, c.caseId)
  agentRecover('chat', { label: phaseLabel, detail: '正在自动接回会话输出', preserveFailed })
  void recoverAguiEvents(threadId, {
    isStopped,
    onEvents(events) {
      if (!events.length) return
      settledNotified = false
      for (const event of events) {
        if (event.type === 'RUN_STARTED') acceptConversationReceipt(threadId, String(event.runId ?? ''))
      }
      if (!box) return
      if (!begun) {
        const run = events.find(event => event.type === 'RUN_STARTED')
        if (run && box.dataset.runId && box.dataset.runId !== run.runId) {
          box = liveBeginResume(box.closest<HTMLElement>('.msg')) ?? box
        }
        liveMount(box)
        begun = true
      }
      for (const event of events) liveFeed(event, box)
      liveRender(box)
    },
    async onSync() {
      const [runResult, transcriptResult, progressResult] = await Promise.allSettled([
        fetchSessionRunStatus(AGENT_ID, threadId),
        fetchSessionTranscript(AGENT_ID, threadId),
        fetchSessionProgress(AGENT_ID, threadId),
      ])
      if (isStopped()) return
      if (transcriptResult.status === 'fulfilled' && !transcriptResult.value.stale) {
        const receipt = pendingConversationReceipt
        if (receipt?.threadId === threadId && transcriptResult.value.messages.some(message =>
          message.role === 'user' && message.id === `u-${receipt.runId}`)) {
          acceptConversationReceipt(threadId, receipt.runId)
        }
        if (box) reconcileWorkbenchTranscript(box, transcriptResult.value.messages, { mode: 'reconnect', host })
      }
      await rebuildGateFor(threadId)
      if (isStopped()) return
      if (runResult.status === 'rejected') {
        syncFailCount += 1
        if (syncFailCount >= 2 && !state.gate && pendingConversationReceipt?.threadId !== threadId) {
          state.harvesting = false
          agentFailed('chat', '连接同步异常，未能获取最新会话状态')
        }
        return
      }
      syncFailCount = 0
      const liveRun = transcriptResult.status === 'fulfilled' && typeof transcriptResult.value.running === 'boolean'
        ? transcriptResult.value.running
        : undefined
      const busy = sessionHasWork(runResult.value, liveRun)
      const authoritativeIdle = isAuthoritativeIdle(runResult.value, liveRun)
      const action = progressResult.status === 'fulfilled' ? progressResult.value.nextAction : ''
      if (progressResult.status === 'fulfilled' && progressResult.value.phase) {
        advanceTaskPhase(phaseFromLedger(progressResult.value.phase), c.caseId, task?.id)
      }
      if (state.gate) {
        settledNotified = false
        state.status = 'idle'
        state.harvesting = false
        agentWaiting('chat')
      } else if (pendingConversationReceipt?.threadId === threadId) {
        settledNotified = false
        state.status = 'running'
        state.harvesting = true
        agentRecover('chat', { label: phaseLabel, detail: '连接已中断 正在核对原消息是否受理并同步后台输出' })
      } else if (busy === true || (!authoritativeIdle && action === 'CONTINUE') || (busy === null && !isSettledAction(action || ''))) {
        settledNotified = false
        state.status = 'running'
        state.harvesting = true
        agentRecover('chat', { label: phaseLabel })
        agentBackground('chat', busy === true ? '已接回会话 正在接收后台输出' : '正在持续同步 父会话空闲时后台子任务状态仍待确认')
      } else {
        state.status = state.outcome ? 'done' : 'idle'
        state.harvesting = false
        if (begun && box) { liveClose(box); liveRender(box) }
        if (state.gate) {
          agentWaiting('chat')
        } else if (!preserveFailed && !settledNotified) {
          settledNotified = true
          agentDone('chat', '本轮已结束')
        }
        if (authoritativeIdle && !state.gate && pendingConversationReceipt?.threadId !== threadId) {
          stopped = true
        }
      }
      const message = box?.closest<HTMLElement>('.msg')
      if (message?.dataset.receiptPending === 'true') {
        const heading = message.querySelector('.an-head h4')
        const caption = message.querySelector('.an-head > .src-note')
        const confirming = pendingConversationReceipt?.threadId === threadId
        if (heading) heading.textContent = confirming ? '正在核对受理' : state.gate ? '等待你的确认'
          : state.status === 'running' ? '正在同步后台输出' : '智能体回复'
        if (caption) caption.textContent = confirming ? '正在核对原消息 请勿重复发送'
          : state.status === 'running' ? '已接回原会话 后续输出会自动同步' : '已接回原会话'
      }
    },
  }, FOLLOW_POLL_MS)
}

/**
 * 重扫一个会话，把挂起的闸门呈现到对话区。
 *
 * 三条护栏：
 *   ① 本地正有一条 run 在等闸门（SSE 路径已经画过了）→ 让路，别抢；
 *   ② 同一个 toolCallId 已经呈现过 → 跳过，否则每轮信号都会重弹同一张卡；
 *   ③ 扫不到挂起闸门 → 把去重记录清掉（那张卡已被后端消解，允许下次重新呈现）。
 *
 * 自愈路径失败一律静默：下一轮信号 / 补拉会再来，不该为此打扰用户。
 */
function streamedPlanApproval(interrupts: AguiInterrupt[], runId: string): PendingGate | null {
  const spec = gateFromInterrupts(interrupts)
  if (!spec?.planApproval) return null
  return {
    spec, runId, interruptId: spec.interruptId,
    toolCallId: gateToolCallId(spec.interruptId), toolName: spec.toolName, input: {},
  }
}

async function rebuildGateFor(threadId: string, beforeSend = false, streamed?: PendingGate | null): Promise<void> {
  const scopeSignal = localRunSignal()
  const target = watched.get(threadId)
  if (!target || rebuildBusy) return
  /* 本地正开着一条流（还没进入等产物阶段）→ 它自己会把闸门走 SSE 画出来，让路。
     注意「等产物」不算忙：那段可能长达十几分钟，而后端这时是空闲的，闸门正可能在这时冒出来。
     重建闸门的「提交 + 跟随」也不算忙（`adoptedBusy`）：那段窗口里没有本地 waiter 会
     把闸门画出来，让路就等于把新闸门饿死（见 `adoptedBusy` 的说明）。 */
  if (state.status === 'running' && !state.harvesting && !adoptedBusy && !beforeSend) return
  /* 槽位里是本地那条 run 在等用户答（没有 adopt）→ 让路。重建出来的槽位（有 adopt）
     可以被新扫到的闸门顶掉：那张卡背后的中断可能早已被取消/超时，霸着槽位会让
     新闸门永远进不来（右栏只剩一张点不动的旧卡）。 */
  if (state.gate && !state.gate.adopt) return
  rebuildBusy = true
  try {
    const pending = streamed ?? await rebuildPendingGate(
      AGENT_ID,
      threadId,
      undefined,
      true,
      (interruptId, toolCallId) => gateConsumed(threadId, interruptId, toolCallId),
    )
    if (scopeSignal.aborted || watched.get(threadId) !== target) return
    if (!pending) {
      if (beforeSend) return
      shownGates.delete(threadId)
      if (state.gate?.adopt?.threadId !== threadId) return
      // 缺少表单字段可能只是转录还没同步，活中断继续留给用户处理。
      const probe = await probePendingInterruptIds(AGENT_ID, threadId)
      if (scopeSignal.aborted || watched.get(threadId) !== target) return
      if (!probe.ids.length && !probe.degraded && state.gate?.adopt?.threadId === threadId) {
        state.gate = null
        agentDone('analysis', '这张确认已在后台处理，不再等待')
        agentClearWaiting()
      } else if (!probe.ids.length && !probe.degraded && !state.gate) {
        agentClearWaiting()
      }
      return
    }
    if (shownGates.get(threadId) === pending.toolCallId) return
    /* 已经提交/取消过的那张：后端把中断摘掉是异步的（转录补 tool_result、框架映射
       等 run 收尾），这段窗口里重建会把同一张卡当成「待答」——直接跳过。 */
    if (gateConsumed(threadId, pending.interruptId, pending.toolCallId)) return
    shownGates.set(threadId, pending.toolCallId)
    const slot: GateSlot = {
      spec: pending.spec,
      /* 本地没有 waiter —— resolve 只是占位，真正的续跑走 adopt → resumeAdopted */
      resolve: () => {},
      owner: 'analysis',
      adopt: {
        // 发送前发现的闸门不能锚在即将被 UI 撤下的「未发送」气泡上。
        anchor: beforeSend
          ? (liveMessageAnchor()?.previousElementSibling as HTMLElement | null)
          : liveMessageAnchor(),
        threadId,
        runId: pending.runId,
        interruptId: pending.interruptId,
        caseId: target.caseId,
        toolCallId: pending.toolCallId,
      },
    }
    state.gate = slot
    /* 后台唤醒出来的闸门同样要算进顶栏状态：用户此刻确实在等确认 */
    agentWaiting('analysis', '后台发来一张确认，等待你在右栏处理')
  } catch {
    /* 自愈失败不打扰用户 */
  } finally {
    rebuildBusy = false
  }
}

/** 回执等多久算「后端没收下」：受理后 RUN_STARTED 一般 1 秒内就到，给 20 秒余量 */
const RECEIPT_TIMEOUT_MS = 20_000

/** 20 秒回执超时前向后端多路核实：中断已消失、后台已在跑或事件水位已前进均视为已受理 */
async function verifyResumeAcceptedByBackend(
  threadId: string,
  interruptId: string,
  toolCallId: string,
  beforeWatermarkPromise: Promise<Awaited<ReturnType<typeof fetchAguiEventWatermark>> | null>,
  scopeSignal: AbortSignal,
): Promise<boolean> {
  if (scopeSignal.aborted) return false
  const bare = gateToolCallId(toolCallId || interruptId)
  const beforeMark = await beforeWatermarkPromise
  const beforeSeq = beforeMark?.latest === true ? (beforeMark.nextAfterSequence ?? 0) : null
  const checks: Promise<boolean>[] = [
    fetchSessionTranscript(AGENT_ID, threadId, { limit: 1 })
      .then((t) => t?.running === true)
      .catch(() => false),
  ]
  if (bare) {
    checks.push(
      listLiveInterruptIds(AGENT_ID, threadId)
        .then((ids) => !ids.some((id) => gateToolCallId(id) === bare))
        .catch(() => false),
    )
  }
  if (beforeSeq !== null) {
    checks.push(
      fetchAguiEventWatermark(threadId)
        .then((mark) => mark?.latest === true && (mark.nextAfterSequence ?? 0) > beforeSeq)
        .catch(() => false),
    )
  }
  const results = await Promise.all(checks)
  return !scopeSignal.aborted && results.some(Boolean)
}

/**
 * 提交一张**转录重建**的闸门 —— 自己发一次 resume 把那条 run 接着跑完。
 *
 * 与 SSE 路径的差别：那条有本地 run 在 `await onGate`，resolve 一下就顺着跑；
 * 这条背后什么都没有，必须按 (threadId, interruptId) 重新 POST —— runId 自造，
 * 见 `resumeRunId()`。
 *
 * 回执边界（2026-10-19 修正）：**回执 = run 起来了**，不是流跑完了。早先这里
 * `await submitResumeCoveringAll(...)`，而那个函数会一直读到 SSE 收尾 —— 受理后的
 * run 可能连跑几分钟，卡片就被「提交中…」钉在那儿（实测 11:46:50 已受理、11:49 还在转）。
 * 普通表单等待事件回执，计划审批等待对应工具结果，其余交给 tail 在后台收尾。
 */
async function resumeAdopted(a: AdoptedGate, values: GateValues, spec: GateSpec): Promise<GateSubmitResult> {
  stopConversationRecovery()
  const scopeSignal = localRunSignal()
  const target = state
  if (!target) return { ok: false, reason: '分析模块还没准备好，稍后再试' }

  /* 空串 = 后端登记表没记（它压根没这个字段），不是「不能提交」——自造一个 */
  const runId = a.runId || resumeRunId()

  target.status = 'running'
  target.failure = ''
  target.skipped = false
  target.startedAt = Date.now()
  const startedAt = target.startedAt
  agentDetail('analysis', '正在提交确认，续跑分析…')
  /* 2026-10-20：这一轮**新开一条气泡**，不再复用 liveBegin()。
     liveBegin() 会把上一条气泡的实时区清空（beginOn 里 el.innerHTML=''），
     用户看到的就是「点完提交，刚跑完那轮内容被洗掉、只剩我自己说过的上一句话」。 */
  const liveBox = liveBeginResume(a.anchor)
  if (liveBox) liveMount(liveBox)
  let pending: AguiInterrupt[] = []

  try {
    let accepted = false
    let tellAccepted: () => void = () => {}
    const acceptedOnce = new Promise<void>((res) => {
      tellAccepted = res
    })
    const markAccepted = (): void => {
      if (scopeSignal.aborted) return
      if (accepted) return
      accepted = true
      liveNoteResume(liveBox, '')
      tellAccepted()
      if (a.interruptId) markGateConsumed(a.threadId, a.interruptId)
      if (state.gate?.adopt && a.toolCallId && gateToolCallId(state.gate.adopt.interruptId) === a.toolCallId) {
        state.gate = null
        agentResumed('analysis', '后端已受理确认，智能体继续执行…')
      }
      agentClearWaiting('analysis')
      /* 提交已受理 = 这条中断已被框架消费。登记表是进程内记账、要等 run 收尾才清，
         现在就叫后端按 toolCallId 精确删掉 —— 否则 `/form-interrupts` 还会把它报成
         「待答」，刷新或重建时又画出一张已提交的卡（后端专门为此留了 DELETE）。 */
      if (a.toolCallId) void removePendingInterrupt(AGENT_ID, a.threadId, a.toolCallId).catch(() => {})
    }

    /* 线程上未必只有这一条未决中断（登记表回灌 / 超时重发 / 后端唤醒时的多次挂起都会
       留下更多条），而框架要求 `resume[]` 与未决集合**精确相等** —— 只答一条会被整体
       拒掉。统一交给提交器：先查回全量（要答的这条 resolved、其余没有卡片可填的一律
       cancelled），查不到就退回只答这一条；仍被拒时再从后端报错里的 missing 补一次。 */
    /* 从这里到流收尾/跟随结束，本地没有 waiter 会画闸门 ⇒ 守望层必须能扫（见 adoptedBusy） */
    enterAdopted()
    const beforeWatermarkPromise = spec.planApproval
      ? Promise.resolve(null)
      : fetchAguiEventWatermark(a.threadId).catch(() => null)
    /** 提交撞上「会话正忙」排过队 —— 回执时钟要跟着顺延，见下方 which 的循环 */
    let queued = false
    const attemptCtl = new AbortController()
    const resumeSignal = AbortSignal.any([scopeSignal, attemptCtl.signal])
    const work = submitResumeCoveringAll({
      agentId: AGENT_ID,
      threadId: a.threadId,
      runId,
      answerId: a.interruptId,
      payload: gatePayload(values, spec),
      signal: resumeSignal,
      onAccepted: markAccepted,
      /* 409 不再直接甩给用户：等会话空闲（上一轮续跑收尾）后自动补发 */
      waitForIdle: (deadline) => {
        queued = true
        return waitForIdle(a.threadId, () => !resumeSignal.aborted && Date.now() < deadline, {
          note: false,
          onWait: (secs) => {
            liveNoteResume(liveBox, secs > 0
              ? `上一轮还在后台跑（已排队 ${secs} 秒），等它收尾后这次提交会自动补发…`
              : '上一轮还在后台跑，这次提交已排队，等它收尾后自动补发…')
          },
        })
      },
      onEvent: (ev) => {
        if (resumeSignal.aborted) return
        liveFeed(ev, liveBox)
        agentStreamEvent('analysis', ev)
        const forms = extractInterrupts(ev)
        if (forms.length) pending = forms
      },
    }).catch((e: unknown) => ({
      error: humanizeFailure(e instanceof Error ? e.message : '闸门续跑失败'),
      repaired: false,
      degraded: false,
    }))

    /* 后台收尾：等流真的结束（或被拒 / 崩了）再谈「登记新闸门」「跟着收产物」——
       这些都不该压住回执。平台把「拒绝」写在流里（HTTP 依旧 200），只有走到这里
       才拿得到原文。 */
    void work.then((r) => {
      if (scopeSignal.aborted || attemptCtl.signal.aborted) { liveClose(liveBox); leaveAdopted(); return }
      if (r.error) {
        /* 原文只用于判据，露给用户的必须是中文说法（humanizeFailure 覆盖四种报错形状） */
        const shown = humanizeFailure(r.error)
        const hint = degradedHintFor(r.error, r.degraded)
        liveNoteResume(liveBox, '续跑没成功：' + shown + hint)
        liveClose(liveBox)
        leaveAdopted()
        target.status = 'failed'
        target.failure = shown + hint
        agentFailed('analysis', target.failure)
        /* 被「未决中断」拒掉 ⇒ 顺手把这条会话上的挂起中断清干净，用户重发一次就能过 */
        if (!spec.planApproval && isUnresolvedInterruptsError(r.error)) {
          void releasePendingInterrupts(AGENT_ID, a.threadId, runId)
        }
        return
      }
      /* 续跑又挂出一张新闸门（智能体常这么连着问）：登记好，交给守望层下一轮扫回来。
         先退出「跟随窗口」再 rebuild —— 顺序反了会被让路判据挡在门外。 */
      if (pending.length) {
        liveFinishResume(liveBox, '智能体又要你拍一件事 —— 到右栏「闸门」里填一下。')
        agentWaiting('analysis', '智能体又挂出一张确认，等待你在右栏处理')
        const approval = streamedPlanApproval(pending, runId)
        if (approval) {
          void rebuildGateFor(a.threadId, false, approval).finally(leaveAdopted)
          return
        }
        void registerInterrupts(AGENT_ID, a.threadId, pending, runId)
          .catch(() => {})
          .then(() => {
            leaveAdopted()
            void rebuildGateFor(a.threadId)
          })
        return
      }
      /* 没挂新闸门，线程上就不该还有未决中断，补一次核对（见 dropStaleInterrupt） */
      if (!spec.planApproval) void dropStaleInterrupt(a.threadId, runId, a.interruptId)
      void followAdopted(a, startedAt, liveBox, scopeSignal).finally(leaveAdopted)
    })

    /* 回执：受理信号 / 流整体落定 / 超时，谁先到算谁。
       排队期间超时不算「后端没收下」—— 那是已知的 409，回执照旧等（每轮重给 20 秒）。 */
    let which = await Promise.race([
      acceptedOnce.then(() => 'accepted' as const),
      work.then((r) => (r.error ? ('failed' as const) : ('done' as const))),
      sleep(RECEIPT_TIMEOUT_MS).then(() => 'timeout' as const),
    ])
    while (which === 'timeout' && queued) {
      which = await Promise.race([
        acceptedOnce.then(() => 'accepted' as const),
        work.then((r) => (r.error ? ('failed' as const) : ('done' as const))),
        sleep(RECEIPT_TIMEOUT_MS).then(() => 'timeout' as const),
      ])
    }
    if (which === 'timeout' && spec.planApproval) {
      // 审批提交器包含提交前水位读取和独立受理期限，只接受其精确工具结果回执。
      // 通用的会话运行中/水位推进旁证可能来自其他轮次，不能用于批准执行计划。
      which = await Promise.race([
        acceptedOnce.then(() => 'accepted' as const),
        work.then((r) => (r.error ? ('failed' as const) : ('done' as const))),
      ])
    }
    if (scopeSignal.aborted) return { ok: false, reason: '本页已停止接收，确认可回原会话核对' }
    if (which === 'failed') {
      const r = await work
      return { ok: false, reason: humanizeFailure(r.error) + degradedHintFor(r.error, r.degraded) }
    }
    if (which === 'timeout') {
      const confirmed = await verifyResumeAcceptedByBackend(
        a.threadId,
        a.interruptId,
        a.toolCallId,
        beforeWatermarkPromise,
        scopeSignal,
      )
      if (scopeSignal.aborted) return { ok: false, reason: '本页已停止接收，确认可回原会话核对' }
      if (confirmed) {
        markAccepted()
        return { ok: true, reason: '' }
      }
      /* 放弃本次超时请求，防止后台第 22 秒才发出/受理导致与用户重试撞 409 */
      attemptCtl.abort()
      /* 不假装成功：包已经发出去了，但后端连 run 都没起 —— 让用户自己看一眼再决策 */
      return {
        ok: false,
        reason: `提交已经发出，但后端 ${RECEIPT_TIMEOUT_MS / 1000} 秒内没有确认受理。刷新页面看看右栏和对话区是不是已经在跑。`,
      }
    }
    return { ok: true, reason: '' }
  } catch (e) {
    if (scopeSignal.aborted) return { ok: false, reason: '本页已停止接收，确认可回原会话核对' }
    const reason = humanizeFailure(e instanceof Error ? e.message : '闸门续跑失败')
    liveNoteResume(liveBox, '续跑没成功：' + reason)
    liveClose(liveBox)
    leaveAdopted()
    target.status = 'failed'
    target.failure = reason
    return { ok: false, reason }
  }
}

/**
 * 提交受理后核对：我答的那条是否真被后端消费掉了。
 *
 * 平台偶尔会出现「受理了 resume，中断却还留在内存里」，下一句 run 就被整份拒掉。
 * 这里只补作废自己这一条；调用点已确认这轮没有再挂新闸门，不会误杀新卡。
 */
async function dropStaleInterrupt(threadId: string, runId: string, interruptId: string): Promise<void> {
  const id = (interruptId || '').trim()
  if (!id) return
  const live = await pendingInterruptIds(AGENT_ID, threadId).catch(() => [] as string[])
  if (!live.includes(id)) return
  await releaseInterrupts(AGENT_ID, threadId, runId, [id])
}

/**
 * 提交受理之后的「跟着跑」那一段（原 `resumeAdopted` 的后半截）。
 *
 * 单独拆出来的理由只有一个：**回执与跟随的时限差两个数量级** —— 提交几百毫秒就
 * 该有回执，而收产物可以十几分钟。回执交给卡片，跟随留在后台。
 */
async function followAdopted(
  a: AdoptedGate,
  startedAt: number,
  liveBox: ReturnType<typeof liveBegin>,
  scopeSignal = localRunSignal(),
): Promise<void> {
  const target = state
  if (!target) return
  /* 与 `askAgent` 那条路对齐：流已关、正在跟后台推进 ⇒ harvesting。它同时是
     守望层让路判据里的「这段不算忙」（见 `rebuildGateFor`），也让进度文案说得准。 */
  target.harvesting = true
  agentBackground('analysis', '确认已提交，正在跟随后台推进')
  /* 2026-11-10：续跑 run 的标签跟上任务当前的指令阶段 —— 顶栏徽章运行中显示的是
     run 标签，不同步的话闸门确认后它会从「论文初稿」倒退回默认的「题目分析」 */
  {
    const t = state.taskId ? getTask(state.taskId) : null
    if (t?.commandPhase) agentLabel('analysis', t.commandPhase)
  }
  try {
    const follow = await followSession({
      caseId: a.caseId,
      threadId: a.threadId,
      since: startedAt - 5000,
      isStopped: () => target.skipped || scopeSignal.aborted,
      liveBox,
      onEvent: (ev) => {
        if (scopeSignal.aborted) return
        liveFeed(ev, liveBox)
        agentStreamEvent('analysis', ev)
      },
    })
    if (scopeSignal.aborted) return
    if (follow.reason === 'stopped') {
      liveFinishResume(liveBox, '已停止跟随这次续跑')
      return
    }
    if (state.gate) {
      target.status = 'idle'
      target.failure = ''
      agentWaiting('analysis', '等待你在右栏处理新的确认')
      liveFinishResume(liveBox, '智能体需要你确认下一步，请处理右栏闸门')
      return
    }
    if (follow.outcome) {
      target.outcome = follow.outcome
      settle(target, follow.outcome)
      agentDone('analysis', '续跑完成，产物已落盘')
      /* 2026-10-20：这一轮在对话里收个尾 —— 早先续跑的结果只落到状态机里，
         页面上那条气泡永远停在「思考中」，用户以为没连上后端（用户原话）。 */
      liveFinishResume(liveBox)
      return
    }
    // 续跑也可以只回复文字；没有新分析产物不等于这次对话失败。
    if (follow.idle) {
      target.status = 'idle'
      target.failure = ''
      agentDone('analysis', '本轮回复已结束')
      liveFinishResume(liveBox)
      return
    }
    target.status = 'failed'
    target.failure = followNote(follow)
    agentFailed('analysis', target.failure)
    liveFinishResume(liveBox, '这一轮没等到结果：' + followNote(follow))
  } catch (e) {
    if (scopeSignal.aborted) return
    target.status = 'failed'
    target.failure = humanizeFailure(e instanceof Error ? e.message : '闸门续跑失败')
    agentFailed('analysis', target.failure)
    liveFinishResume(liveBox, '这一轮没跑完：' + target.failure)
  } finally {
    if (!scopeSignal.aborted) target.harvesting = false
    /* 兜底：上面任何一条提前 return 的路径都不该把气泡留在「进行中」的样子 */
    liveFinishResume(liveBox)
    if (!scopeSignal.aborted && !target.skipped && liveBox && state.current?.caseId === a.caseId) {
      reconnectConversation(state.current, liveBox)
    }
  }
}
/** 把请求体拼好（拼成给智能体的那条用户消息的入参） */
function buildRequest(ref: CaseRef): ProblemAnalysisRequest {
  const uploaded = ref.attachments.filter((a) => a.uploaded)
  const missing = ref.attachments.filter((a) => !a.uploaded)
  const paper = uploaded.filter((a) => a.role === 'problem')
  const data = uploaded.filter((a) => a.role !== 'problem')
  const constraints: string[] = []
  if (paper.length) {
    constraints.push(
      `${paper.length} 份题目文件已上传到本会话工作区（${paper.map((a) => a.name).join('、')}）：题面以这些文件为准，请先读它们`,
    )
    if (!ref.text) constraints.push('本次没有另附题面文字，题目要求全部在这些题目文件里')
  }
  if (data.length) {
    constraints.push(
      `${data.length} 个数据附件已上传到本会话工作区，可直接读取；里面的数值以文件为准`,
    )
  }
  if (missing.length) {
    constraints.push(
      `${missing.length} 个附件只有文件名、内容未随请求提供，请按未读取处理，不要根据文件名推测其中的数据`,
    )
  }
  constraints.push('只做题意分析与建模路线，不求解、不写代码、不生成动画')
  return {
    schema_version: '1.0',
    case_id: ref.caseId,
    problem: {
      title: taskForCase(ref.caseId)?.displayTitle || ref.title,
      text: ref.text,
      source: ref.source === 'builtin' ? '竞赛题面原文（站点内置）' : '用户在站点输入的题目',
    },
    attachments: ref.attachments.map((a) => ({
      attachment_id: a.attachment_id,
      name: a.name,
      media_type: a.media_type,
      uploaded: !!a.uploaded,
      role: a.role ?? 'data',
    })),
    user_constraints: constraints,
    output_preferences: { language: 'zh-CN' },
  }
}

/** 题名来自与工作台相同的契约结果；修正自动开场名，保留用户另起的名称。 */
async function syncProblemTitle(ref: CaseRef, handle: TaskHandle, threadId: string, title: string): Promise<void> {
  const next = cleanProblemTitle(title) || problemTitleFromInput(getTask(handle.taskId)?.title || '')
  if (!next || !isTaskHandleCurrent(handle)) return
  const task = getTask(handle.taskId)!
  if (task.displayTitleSource === 'manual') return
  const previous = task.displayTitle || ''
  patchTask(handle.taskId, { displayTitle: next, displayTitleSource: 'auto' })
  const isCurrent = () => isTaskHandleCurrent(handle)
  try {
    const sessions = await listSessions(AGENT_ID, true, { isCurrent })
    if (!isCurrent()) return
    const session = sessions.find((item) => item.sessionId === threadId)
    if (!session || session.title === next) return
    const opening = agentOpening(ref.title, ref.source === 'user' ? ref.text : '')
    const originalTitles = [opening, task.title, previous, title, next,
      ...task.paperNames.flatMap(name => [name, name.replace(/\.[^.]+$/, '')])]
    const generated = originalTitles.flatMap((text) => [text, buildSessionReadyPrompt(text)]).map((text) => {
      const normalized = text.replace(/\s+/g, ' ').trim()
      return normalized.length > 40 ? normalized.slice(0, 40).trimEnd() + '…' : normalized
    })
    const current = session.title?.trim() || ''
    if (current && !generated.includes(current) &&
      !current.startsWith('（站点自动消息）') &&
      !/^这是站点[「【“"]?数模演易/.test(current) &&
      !current.startsWith('这是一道数学建模赛题') &&
      !current.startsWith('这是同一道数学建模赛题')) {
      patchTask(handle.taskId, { displayTitle: current, displayTitleSource: 'manual' })
      return
    }
    await setSessionTitle(AGENT_ID, threadId, next, { isCurrent })
  } catch (cause) {
    console.warn('[analysis] 题名已更新到工作台，平台会话名称同步失败，重新进入任务时重试',
      cause instanceof Error ? cause.message : String(cause))
  }
}

/** 从结果里判定「拿到了东西没有」—— 全局与单问同一套判据 */
function settle(
  target: { status: AnalysisStatus; failure: string; skipped: boolean },
  outcome: AnalysisOutcome,
): void {
  if (outcome.result || outcome.contract || outcome.solutionMap || outcome.report) {
    target.status = 'done'
    return
  }
  target.status = 'failed'
  target.failure =
    target.failure ||
    outcome.failureNote ||
    (outcome.replyText ? '智能体没有写出约定的产物文件' : '智能体没有返回可用的分析结果')
}

const sleep = (ms: number): Promise<void> => new Promise((r) => window.setTimeout(r, ms))

/* ── 进度条：产物 + 台账（2026-10-14 新增）──────────────────────────────────

   六步进度条（全局分析 / 问题一~四 / 论文）以前由 core.ts 扫**对话文本**推：
   `stepOfText` 认 `questions/qNN` 与正文里的「问题三」—— 于是智能体在进度话术里
   写一句「q02-q04 是否跨日 SOC 链」，进度条就跳到「问题四」，而逐问（S1b）
   一个字都还没写。这不是显示瑕疵：那个数字还被动画栏当「跟随解答步骤」的档位用。

   现在改成两条真证据，取较大者、只前进：
     · **产物**（硬）：`truth/problem_contract.json` + `truth/solution_map.json`
       + 报告或 `analysis_result.json` ⇒ 全局分析走完；`questions/q0N/**` ⇒ 第 N 问；
       论文稿 ⇒ 论文；
     · **台账**（软）：平台从智能体尾文本抽的「阶段=S5」⇒ 论文。
   台账拿不到（老后端 / 会话还没被看护扫过）时只用产物，不编。 */

function normPath(p: string): string {
  return String(p || '').replace(/\\/g, '/')
}

/** 产物硬证据 → 第几步 */
function stepFromArtifacts(files: ArtifactNode[]): number {
  let n = 0
  let contract = false
  let solution = false
  let result = false
  let report = false
  let paper = false
  for (const f of files) {
    const p = normPath(f.path)
    if (/\/truth\/problem_contract\.json$/.test(p)) contract = true
    else if (/\/truth\/solution_map\.json$/.test(p)) solution = true
    else if (/\/analysis_result\.json$/.test(p)) result = true
    else if (/\/analysis\/(?:analysis|全局分析)_v[\d.]+\.md$/i.test(p)) report = true
    if (isPaperArtifactPath(p)) paper = true
    /* 逐问产物：artifacts/<case_id>/questions/q01/…（早先 -qN 独立会话的形态已下线） */
    const m = p.match(/\/questions\/q0?([1-4])(?:\/|$)/)
    if (m) n = Math.max(n, 1 + parseInt(m[1], 10))
  }
  if (contract && solution && (result || report)) n = Math.max(n, 1)
  if (paper) n = Math.max(n, LAST_STEP)
  return n
}

/** 台账软证据 → 第几步；拿不到返回 null（不编） */
function stepFromLedger(): number | null {
  const phase = String(ledger.phase || '').toUpperCase()
  if (!phase) return null
  if (/S5/.test(phase)) return LAST_STEP
  /* S0 / S1a / S1b / S2 / S3 都不足以单独定档（S1b 的「第几问」要靠产物认），
     所以这里只兜「论文」这一格，其余交给产物。 */
  return null
}

/** 只前进：倒退会让用户以为前面干的活白干了（与设计口径一致） */
function raiseStep(n: number): void {
  const want = Math.max(0, Math.min(LAST_STEP, Math.round(n) || 0))
  if (want > state.step) {
    state.step = want
    /* 2026-11-10：步骤走到论文就把任务的指令阶段带上 —— 顶栏徽章空闲时显示
       commandPhase，不同步的话动画跑完它还停在「动画生成」（用户报的不同步） */
    if (want >= LAST_STEP && state.taskId) {
      const t = getTask(state.taskId)
      if (t && t.commandPhase !== '论文初稿') patchTask(state.taskId, { commandPhase: '论文初稿' })
    }
  }
}

/** 产物清单变了就抬一次签名 —— 对话区据此重拉产物卡 */
function noteArtifacts(files: ArtifactNode[]): void {
  const sig = JSON.stringify(files.map((f) => [normPath(f.path), f.updatedAt ?? null, f.size ?? null]).sort())
  if (sig === lastArtSig) return
  lastArtSig = sig
  state.artifactStamp += 1
}

/** 仅向前推进任务记录的阶段（不覆盖更高阶段） */
function advanceTaskPhase(targetPhase: TaskPhase | null, caseId?: string, taskId?: string): void {
  if (!targetPhase) return
  const t = (taskId ? getTask(taskId) : null) ?? (caseId ? taskForCase(caseId) : null)
  if (!t) return
  if (phaseOrder(targetPhase) > phaseOrder(t.commandPhase)) {
    patchTask(t.id, { commandPhase: targetPhase })
  }
}

/** 用产物树对一次账（进度条 + 产物卡签名 + 阶段校准） */
function syncStep(files: ArtifactNode[] | null): void {
  if (!files) return
  noteArtifacts(files)
  raiseStep(stepFromArtifacts(files))
  const fromLedger = stepFromLedger()
  if (fromLedger != null) raiseStep(fromLedger)
  const artifactPhase = phaseFromArtifacts(files.map((f) => f.path))
  const ledgerPhase = phaseFromLedger(ledger.phase)
  if (artifactPhase && (!ledgerPhase || phaseOrder(artifactPhase) <= phaseOrder(ledgerPhase) || artifactPhase !== '论文初稿')) {
    advanceTaskPhase(artifactPhase, state.current?.caseId, state.taskId)
  }
}

/** 拉一次台账（阶段 / 下一步 / 那句话）。失败静默：跟随是自愈路径，不因它打断 */
async function refreshLedger(threadId: string): Promise<boolean> {
  const scopeSignal = localRunSignal()
  const taskId = state.taskId
  try {
    const p = await fetchSessionProgress(AGENT_ID, threadId)
    if (scopeSignal.aborted) return false
    Object.assign(ledger, {
      taskId,
      phase: String(p?.phase ?? ''),
      nextAction: String(p?.nextAction ?? ''),
      progressLine: String(p?.progressLine ?? ''),
    })
    advanceTaskPhase(phaseFromLedger(ledger.phase), state.current?.caseId, taskId || undefined)
    return true
  } catch {
    /* 老后端没有该端点 / 会话还没被看护扫过 / 跨账号读不到 —— 保持上一次的值 */
    return false
  }
}

/** 台账已经把话说死了：不必再等产物（判据在 followPolicy，与跟随循环同源） */
function ledgerSettled(): boolean {
  return isSettledAction(ledger.nextAction)
}

/* ── 跟随会话 ─────────────────────────────────────────────────────────────── */

export interface FollowReport {
  /** 最后一次收上来的可用产物（null = 全程没读到） */
  outcome: AnalysisOutcome | null
  /** 后端确实收尾了（不是超时、也不是用户停手） */
  idle: boolean
  /** 为什么停 —— 决定失败文案，别把「我们没等到」说成「它空闲了」 */
  reason: FollowStopReason
}

/**
 * 收尾文案：三个停机原因各说各的实话。
 *
 * 刻意**不写「会话已空闲」** —— 2026-10-14 实测这句话会被事实证伪：报错卡出现时
 * 后端子智能体仍在跑（父会话只是暂时收流），用户一看日志就发现前后端对不上。
 */
function followNote(r: FollowReport, waitMs = HARVEST_WAIT_MS): string {
  const mins = Math.round(waitMs / 60000)
  if (r.reason === 'lost') {
    return '读不到这条会话的完整后台状态（接口字段缺失、网络或权限原因），尚不能确认是否结束 —— 可在产物浏览器里核对'
  }
  if (r.reason === 'timeout') {
    return `跟了 ${mins} 分钟仍未见它收尾（后台可能还在跑，可在产物浏览器里核对）`
  }
  return '智能体这一轮还没有写出约定的产物（可能仍在后台生成，可在产物浏览器里核对）'
}

/**
 * 跟着一条会话跑到它自己收尾 —— 取代旧 `harvestUntil` 的「收到第一份产物就收工」。
 *
 * 为什么必须改：smyy 挂的是**异步编排型**智能体 —— 流一关它才刚把 S1 派给子智能体，
 * 之后靠平台的 wakeup 自驱续跑（实测 20–40 分钟），而旧逻辑一看到
 * `truth/*.json`（「四件骨架落盘」）就返回：气泡定格、事件不再上屏、进度条不动。
 * 用户那边看到的就是「第一次产物出来之后，对话就不动了」。
 *
 * 收尾条件（任一）：
 *   · 闸门挂出来了（`state.gate`）—— 智能体在等人，跟随再久也不会有新动静；
 *   · 台账说 DONE / WAIT_HITL / IDLE —— 智能体自己表了态；
 *   · 探到父会话空闲、**且**空闲满阈值 —— 台账说 CONTINUE 时永不据此收尾
 *     （那正是「派了子智能体、在等它回报」的形态）。判据本体见
 *     {@link followStopReason}，纯函数、有回归测试；
 *   · 用户停手 / 到 {@link HARVEST_WAIT_MS} 上限 / 探针连续失联。
 *
 * 全程**只读**：不发 run、不打断后台那一轮（插进去只会撞并发守卫）。
 *
 * @param since 只认这个时刻之后落盘的产物 —— 别把上一轮留下的同名产物当成本轮成果。
 */
async function followSession(opts: {
  caseId: string
  threadId: string
  since: number
  isStopped: () => boolean
  onEvent: (ev: import('@/types/agui').AguiEvent) => void
  liveBox?: HTMLElement | null
  /** 跟随上限；默认 40 分钟，流中断时用较短上限 */
  maxWaitMs?: number
}): Promise<FollowReport> {
  const waitMs = opts.maxWaitMs ?? HARVEST_WAIT_MS
  const deadline = Date.now() + waitMs
  let outcome: AnalysisOutcome | null = null
  let followerStopped = false
  let lastEventAt = 0
  let eventFollower: Promise<void> | null = null
  eventFollower = recoverAguiEvents(opts.threadId, {
    isStopped: () => followerStopped || opts.isStopped(),
    onEvents: events => {
      if (events.length) lastEventAt = Date.now()
      events.forEach(opts.onEvent)
    },
    async onSync() {
      if (!opts.liveBox) return
      const transcript = await fetchSessionTranscript(AGENT_ID, opts.threadId)
      if (followerStopped || opts.isStopped() || transcript.stale) return
      reconcileWorkbenchTranscript(opts.liveBox, transcript.messages, { mode: 'follow' })
    },
  })

  const stop = async (reason: FollowStopReason): Promise<FollowReport> => {
    followerStopped = true
    if (eventFollower) await eventFollower.catch(() => {})
    // 台账可能在第一轮就收尾，早于深读产物的轮次；退出前再收一次最新文件。
    if (reason === 'settled' || reason === 'idle') {
      try {
        const got = await harvestAnalysis(opts.caseId, opts.threadId, opts.since, (files) => {
          if (!opts.isStopped()) syncStep(files)
        })
        if (got) outcome = got
      } catch { /* 读取失败不覆盖已经收到的产物 */ }
    }
    return { outcome, idle: reason === 'settled' || reason === 'idle', reason }
  }

  /* 开工先拉一次台账：后面「CONTINUE 就不收尾」这条判据只认**本会话**刚拉到的值
     （`ledger` 是模块级的，可能是上一轮留下的），拉不到就退回时间阈值 */
  let ledgerOk = await refreshLedger(opts.threadId)
  if (opts.isStopped()) return stop('stopped')

  let idleStreak = 0
  let idleSince = 0
  let probeFails = 0
  let round = 0
  while (Date.now() < deadline) {
    await sleep(FOLLOW_POLL_MS)
    if (opts.isStopped()) return stop('stopped')
    /* 闸门一挂出就收手 —— 人在环优先，而且那条 run 已经挂起，产物不会再动 */
    if (state.gate) return stop('settled')
    round += 1

    /* 每轮只问「变了吗」：产物树 + 后端还有没有在途工作（都便宜）。
       `busy` = `running || pendingWork` —— 只看父会话在不在跑会漏掉「子智能体
       还在跑、父会话在等回报」这段空窗（P0-2 后端补的 `pendingWork` 就是它）。 */
    const [work, tree] = await Promise.all([
      fetchSessionWorkState(AGENT_ID, opts.threadId)
        .catch(() => null),
      fetchArtifactTree(AGENT_ID, opts.threadId).then(flattenArtifacts).catch(() => null),
    ])
    const busy = work?.busy ?? null
    const authoritativeIdle = work?.authoritativeIdle === true
    if (opts.isStopped()) return stop('stopped')
    syncStep(tree)

    /* 每隔几轮才做「贵」的两件事：读产物内容（收尾要渲染）、拉台账（定档） */
    if (round % FOLLOW_DEEP_EVERY === 0) {
      ledgerOk = await refreshLedger(opts.threadId)
      try {
        const got = await harvestAnalysis(opts.caseId, opts.threadId, opts.since)
        if (got) outcome = got
      } catch { /* 单轮读不到不算失败 */ }
    }

    const recentEventActivity = lastEventAt > 0 && Date.now() - lastEventAt < 30_000
    if (busy === true || recentEventActivity) {
      idleStreak = 0
      idleSince = 0
      probeFails = 0
    } else if (busy === false) {
      probeFails = 0
      idleStreak += 1
      if (!idleSince) idleSince = Date.now()
    } else {
      probeFails += 1
    }

    const why = followStopReason({
      ledgerOk,
      nextAction: ledger.nextAction,
      busy,
      idleStreak,
      idleForMs: idleSince ? Date.now() - idleSince : 0,
      probeFails,
      recentEventActivity,
      authoritativeIdle,
    })
    if (why) return stop(why)
  }
  return stop('timeout')
}

/** 「已用时 X 分 Y 秒」—— 等久了要说得出等了多久，光写秒数看不出在不在动 */
function elapsedLine(startedAt: number): string {
  const secs = startedAt ? Math.round((Date.now() - startedAt) / 1000) : 0
  if (secs < 60) return `已用时 ${secs} 秒`
  return `已用时 ${Math.floor(secs / 60)} 分 ${secs % 60} 秒`
}

/* ==================================================================
   对话区（2026-10-09 新增，2026-10-12 改为智能体全权驱动）

   用户在对话区说一句，就是**发给智能体的这一轮指令**。方向盘在智能体手里：
   它可以只是回答，可以接着往下做（派子智能体、写产物、出论文），
   也可以反过来发一张闸门（ui_form_advanced / ui_gate）问用户要一个决定。

   所以这条通路的边界只剩两条：
     · 不碰 state.outcome —— 产物由智能体自己写进工作区，
       站点不再替它规划「第几步该干什么」；
     · 闸门走与读题同一个槽位（state.gate，桥接层按 gateOf() 渲染成卡片），
       用户填完由 gateSubmit 把值送回这里 await 中的那条 run，按同一 (threadId, runId) 续跑。

   与 start 的区别：那一条是「站点点名要一次分析」，
   这一条只是「用户说了一句话」。

   分工：前端不再做意图粗筛（判「是不是跑题」的那套同写死对话一起删掉了），
   跑题与否由智能体自己按它的 AGENTS.md 意图路由处理。
   ================================================================== */

export interface AskResult {
  /** 这一问有没有成功走完（流正常收尾） */
  ok: boolean
  /** 智能体写给用户的正文（失败时可能只有半段，如实带回） */
  text: string
  /** 没成功的原因（ok=true 时为空串） */
  note: string
  retryGate?: boolean
  /** 原消息的受理情况尚待只读核对，不应提供失败重试。 */
  pending?: boolean
  /** 消息在发往后端前已被拦截（如排队超时/未决闸门），未真正发出。 */
  notSent?: boolean
}

/**
 * 对话区一句话的提示词（2026-10-12 重写）。
 *
 * 旧版把这一句钉死成「随手一问、不许推进流程、不许发闸门」—— 那是「前端脚本掌方向盘」
 * 时代的口径。现在方向盘交给智能体，用户说的每一句都是**这一轮的真实指令**：
 * 它可以只是回答，也可以是「继续」，还可以反过来发一张闸门问用户。
 *
 * 仍然写死的只有两条，因为它们是站点这一侧的事实，不是流程约束：
 *   · 本题的 case_id 与产物目录（它得知道在哪落文件）；
 *   · 闸门是允许的 —— 前端会把表单画在右栏并等他填，填完他自己续跑。
 */
function buildAskPrompt(ref: CaseRef, question: string): string {
  return question + ASK_PROMPT_BOUNDARY + [
    '- 按你自己的判断处理这一句：他在问就回答；他让你继续就继续做（派子智能体、写产物、出论文都行）；',
    '  需要他拍板的事，就按平台规范发闸门（`ui_form_advanced` / `ui_gate`），站点会把表单画在右栏并等他提交。',
    '  **关键选择优先发闸门**：S1a用同张表批量选择各问模型；只有单问/换模重做才局部重发，沿原key/kind/label，普通阅读反馈可用对话。单次 run 累计别超过 6 张（站点硬限），建议 ≤ 5；失败或额度耗尽时说明原因再用文字兜底。',
    '- 用户明确要求润色论文或检查论文表达时，按 AGENTS.md 的成稿润色流程处理指定论文章节。',
    '- 他的话**可能就是一条流程指令**（继续 / 重做问题二 / 换成 XX 模型 / 跳过这一问 / 开始动画），',
    '  也**可能是想改主意**（不满意、这个不行、再来一遍）—— 按AGENTS状态机及重做通道处理；已批量选定则按依赖层完成本次范围，不逐问等新指令；只做某问不扩大范围，最多4个在途。',
    '  **不要**当成普通问答答一句就过去；站点侧的前端意图路由已下线，**它不会替你判意图，原话什么样就什么样**。',
    '- S1a默认同一次任务先盘点落盘再全局分析；关键缺件即停。S2独立QA后由总控脚本汇总，S3先骨架再按依赖层派逐问代码（steps=40）；S2→S3严格串行。',
    '- 论文默认S5b首步内嵌框架，只在用户明确先看框架时单派S5a作者；润色仅点名执行。代码运行仍须本轮明确授权。',
    '- **逐问分析全部完成后，默认下一步是整题动画**：可见交接只推荐「确认全部问题，开始整题动画」或「开始动画」；不要主动提出代码，也不要把代码与动画并列成选项。只有用户主动说「出代码／生成代码／写代码」时才走 S3。',
    '- 只谈与本题有关的内容。与本题无关的话题一句话带过，把话题拉回本题，**不要展开**。',
    '- 回答紧凑自然，延续搭档口吻，不套汇报模板；确有并列项或对比维度时再列点。',
    TURN_HANDOFF_PROMPT,
    `- 本题 case_id：\`${ref.caseId}\`；产物落在 \`artifacts/${ref.caseId}/\`，需要看文件时按你的规范去读。`,
  ].join('\n')
}

/**
 * 一次对话最多允许几张闸门 —— 与读题那条链路同口径，防止模型来回问个不停。
 * 超了不静默放弃，而是把原因写在 note 里如实告诉用户。
 */
const ASK_MAX_GATES = 6

/**
 * 等这条会话的后端 run 收尾 —— 忙就**排队**，别硬发。
 *
 * 2026-10-14 之前这里只拦「本地正开着流」，于是「流关了但后端还在跑」时照发，
 * 撞上并发守卫 409，用户看到的是「这句话没能发出去 / 该会话有正在执行的任务，
 * 请等待其完成后再试」，而且完全不知道要等多久。真实原因只有一个：**没排队**。
 *
 * 判据用后端的 run-status（`SessionActivityTracker` 权威）。它有已知的滞后
 * （计数泄漏时看门狗 300s 才放），所以：
 *   · 探针**问不出来**（老后端 404 / 网络抖动）→ 退回旧的本地判据，不把用户卡死；
 *   · 等待有上限（{@link ASK_WAIT_MS}），到点如实回报「没发出去」并把出口指给用户。
 *
 * ⚠ 这里**刻意只认 `running`、不看 `pendingWork`**（2026-10-14 P0-2）。两个字段答的是
 * 两个问题：`running`＝「这条会话能不能再发一条」（并发守卫会不会 409）；`pendingWork`＝
 * 「这单活干完没有」。子智能体在后台跑时未必会拒新 run —— 把它并进来会让用户
 * 想追问的一句被排队卡到子任务结束（最长 10 分钟）。判「该不该收工」的地方
 * （`followSession`）才取两者的并集。
 *
 * @returns true = 可以发了；false = 等到上限还没空闲
 */
interface WaitIdleHooks {
  /**
   * 把「在等什么」写进输入框上方的备注（缺省 true）。
   * 闸门提交等场景传 false —— 那句话是「这条消息已排队」，对闸门不适用。
   */
  note?: boolean
  /** 每次轮询上报已等待秒数（先报 0），供调用方刷新自己的排队文案 */
  onWait?: (secs: number) => void
}

async function waitForIdle(
  threadId: string,
  isCurrent = (): boolean => true,
  hooks: WaitIdleHooks = {},
): Promise<boolean> {
  const showNote = hooks.note !== false
  const clearNote = (): void => {
    if (showNote) askWaitNote = ''
  }
  const t0 = Date.now()
  const deadline = t0 + ASK_WAIT_MS
  hooks.onWait?.(0)
  for (;;) {
    if (!isCurrent()) return false
    if (state.gate) return true
    const running = await fetchSessionWorkState(AGENT_ID, threadId, isCurrent)
      .then((w) => w.foregroundRunning)
      .catch(() => null)
    if (!isCurrent()) return false
    if (running === false) {
      clearNote()
      return true
    }
    if (running === null) {
      /* 探针不可用：退回旧的本地判据。本地流开着（且不是在跟随）＝后端正为我们这条
         run 忙着；其余情况按「可以发」处理，别因为探针不可达就把用户卡死在这。 */
      if (!(state.status === 'running' && !state.harvesting)) {
        clearNote()
        return true
      }
    }
    if (Date.now() >= deadline) {
      clearNote()
      return false
    }
    const secs = Math.round((Date.now() - t0) / 1000)
    if (showNote) {
      askWaitNote = `上一步还在后台跑（已等 ${secs} 秒），这条已排队，等它收尾后会自动发出；等不及可以在上方「暂停任务」`
    }
    hooks.onWait?.(secs)
    await sleep(ASK_POLL_MS)
  }
}

/**
 * 把用户在对话区说的一句交给智能体，它说的话、思考、工具调用实时画进这条气泡。
 *
 * 闸门也在这里收：智能体全权驱动之后，「问你一件事」就是它发闸门的方式。
 * 表单交给桥接层画（同一个 state.gate 槽位），用户在右栏填完 → gateSubmit
 * → 这里的 promise resolve → 按同一 (threadId, runId) 续跑，事件继续喂给
 * liveFeed，所以对话区里始终是同一条气泡、同一段实时输出。
 *
 * 后端忙时**先排队**（见 `waitForIdle`）：等它收尾再发，而不是把 409 甩给用户。
 *
 * 返回而不是抛错 —— 调用方（桥接层的 intentAsk）拿 `ok/note` 如实显示，
 * 不让一次网络抖动把整页弄崩。
 */
export interface AskOptions {
  runId?: string
  signal?: AbortSignal
  onAccepted?: () => void
  follow?: boolean
  fromOutbox?: boolean
}

export async function askAgent(ref: CaseRef, text: string, options: AskOptions = {}): Promise<AskResult> {
  stopConversationRecovery()
  pendingConversationReceipt = null
  const question = String(text ?? '').trim()
  if (!question) return { ok: false, text: '', note: '没有输入内容', notSent: true }
  state.skipped = false

  const task = taskForCase(ref.caseId)
  const taskHandle = task ? captureTask(task.id) : null
  const scopeSignal = localRunSignal()
  const threadId = threadOf(ref.caseId, taskHandle?.taskId)
  if (taskHandle) setTaskExecution(taskHandle, 'running', threadId)
  const runId = options.runId ?? `ask-${createUuid()}`
  /* 自由问答落在全局那一摊上，守望按同一摊登记 ——
     它扫回来的闸门才会画到对应的卡片槽里。 */
  watchSession(threadId, ref.caseId)
  /* 这一轮的宿主容器：答案就画在这条气泡里（与读题气泡同一套实时渲染） */
  const liveBox = liveBegin()
  /* 顶栏状态机：对话追问是独立一条记录（保留任务当前阶段名，不覆盖为「对话追问」） */
  agentConnect('chat', {
    label: task?.commandPhase || '题目分析',
    detail: '正在等上一步收尾（后端同一会话只允许一条活跃 run）…',
    runId,
  })

  /* ── 排队：同一会话只允许一个活跃 run，忙就等（不是失败）─────────────── */
  const ready = await waitForIdle(threadId, () => !scopeSignal.aborted && !options.signal?.aborted)
  if (scopeSignal.aborted) return { ok: false, text: '', note: '本页已停止接收或账号已切换', notSent: true }
  if (options.signal?.aborted) return { ok: false, text: '', note: '本地发送已取消', notSent: true }
  if (taskHandle && !isTaskHandleCurrent(taskHandle)) return { ok: false, text: '', note: '账号已切换，这条消息未继续发送', notSent: true }
  if (!ready) {
    if (taskHandle) void refreshTaskExecution(taskHandle.taskId)
    agentFailed('chat', `上一步还在后台跑，这条排队 ${Math.round(ASK_WAIT_MS / 60000)} 分钟仍没发出去`)
    return { ok: false, text: '', note: `上一步还在后台跑，等了 ${Math.round(ASK_WAIT_MS / 60000)} 分钟仍没收尾，这条没有发出去（可以等它写完再发，或先暂停这个任务）`, notSent: true }
  }
  agentDetail('chat', '会话已就绪，正在把这句话发给智能体…')

  // 空闲的 run 仍可能挂着确认；必须在排队结束之后重新对账。
  const probe = await probePendingInterruptIds(AGENT_ID, threadId)
  if (scopeSignal.aborted || options.signal?.aborted) return { ok: false, text: '', note: '消息已取消或账号已切换', notSent: true }
  /* 本页已经提交/取消过的中断不算「待处理」：中断从框架映射里摘掉是异步的，
     刚提交完紧接着追问很容易撞上旧快照。剔掉消费过的再判。 */
  const liveLeft = probe.ids.filter((id) => !gateConsumed(threadId, id))
  if (gateOf() || liveLeft.length) {
    await rebuildGateFor(threadId, true)
    liveClose(liveBox)
    agentWaiting('chat', '会话有待处理的确认，这条消息未发送')
    return { ok: false, text: '', note: '智能体还有一项确认未处理，这句话没有发出。请先处理右栏闸门，再发送。', notSent: true }
  }

  let out = ''
  let toolCalls = 0
  let replyStart = 0
  let streamError = ''
  let interrupted = false
  let pending: AguiInterrupt[] = []
  let finished = false
  /** 提交 resume 前读不到线程全量未决中断（跨账号 / 会话级接口被归属校验挡掉） */
  let degradedProbe = false
  /* 本函数自己挂上的那个闸门槽（收尾时要放掉，否则 promise 永远挂着）。
     用盒子装一层：TS 的控制流分析看不见闭包里的赋值，直接用变量会让收尾那段被窄化成 never */
  const slotRef: { current: GateSlot | null } = { current: null }
  const ctl = new AbortController()
  const stopOnScopeChange = (): void => {
    ctl.abort()
    const slot = slotRef.current
    if (slot && state.gate === slot) {
      clearGate(GATE_DETACHED)
      shownGates.delete(threadId)
    }
  }
  scopeSignal.addEventListener('abort', stopOnScopeChange, { once: true })
  options.signal?.addEventListener('abort', stopOnScopeChange, { once: true })
  if (scopeSignal.aborted || options.signal?.aborted) ctl.abort()

  let receiptTimer: number | undefined
  let receiptTimedOut = false
  const receiptController = new AbortController()
  const initialStreamSignal = AbortSignal.any([ctl.signal, receiptController.signal])
  const clearReceiptTimer = (): void => {
    window.clearTimeout(receiptTimer)
    receiptTimer = undefined
  }

  /* 一轮 run 的事件处理：首轮与每次闸门续跑共用（续跑是同一条 run 的下一段） */
  const handle = (ev: AguiEvent): void => {
    if (taskHandle && !isTaskHandleCurrent(taskHandle)) return
    if (ctl.signal.aborted) return
    clearReceiptTimer()
    if (ev.type === 'RUN_STARTED') {
      const phase = commandedPhase(question)
      if (phase && taskHandle) patchTask(taskHandle.taskId, { commandPhase: phase })
      /* 2026-11-10：识别出指令阶段就把这条 run 的标签也换上 —— 顶栏徽章运行中跟的是
         run 标签，不改的话指令「写论文初稿」徽章反而显示「对话追问」，倒退 */
      if (phase) agentLabel('chat', phase)
      options.onAccepted?.()
    }
    askWaitNote = ev.type === 'RUN_STARTED' ? '请求已受理，正在等待智能体输出' : ''
    const failure = runEventError(ev)
    if (failure && isUnresolvedInterruptsError(failure)) {
      streamError ||= failure
      return
    }
    liveFeed(ev, liveBox)
    agentStreamEvent('chat', ev)
    const type = String(ev['type'] ?? '')
    if (/TOOL_CALL_START|TOOL_CALL_RESULT/i.test(type)) toolCalls += 1
    if (/TEXT_MESSAGE_CONTENT/i.test(type)) {
      const delta = typeof ev['delta'] === 'string' ? ev['delta'] : ''
      if (delta) out += delta
    }
    if (type === 'RUN_FINISHED') {
      finished = true
      const outcome = ev['outcome']
      if (outcome && typeof outcome === 'object' && (outcome as Record<string, unknown>)['type'] === 'interrupt') {
        interrupted = true
      }
    }
    /* 闸门也可能不靠 RUN_FINISHED 带出来（老版本事件形状不同），单独认一次 */
    const forms = extractInterrupts(ev)
    if (forms.length) {
      pending = forms
      interrupted = true
    }
    streamError ||= runEventError(ev)
  }

  try {
    /* 发一条 run；抽出来是为了自愈时能原样重发。 */
    const sendOnce = async (): Promise<void> => {
      if (taskHandle && !isTaskHandleCurrent(taskHandle)) throw new DOMException('任务身份已变化', 'AbortError')
      const body = {
        threadId,
        runId,
        messages: [userMessage(`u-${runId}`, buildAskPrompt(ref, question))],
      }
      receiptTimedOut = false
      askWaitNote = '正在提交这句话，等待后端确认受理'
      /* 竞态兜底：探到「空闲」与真正发出之间，后台可能又起了一轮（wakeup 的空闲窗口
         很短）。撞 409 不算失败 —— 退避重试，别让它变成一句「发不出去」。 */
      let res: Response | null = null
      for (let attempt = 1; ; attempt += 1) {
        try {
          receiptTimer = window.setTimeout(() => {
            receiptTimedOut = true
            receiptController.abort()
          }, RECEIPT_TIMEOUT_MS)
          res = await runAgui(AGENT_ID, body, initialStreamSignal)
          break
        } catch (e) {
          if (!isSessionBusyError(e) || attempt >= ASK_RETRY_MAX) throw e
          clearReceiptTimer()
          askWaitNote = `上一步刚好又起了一轮，这条正在重试（第 ${attempt} 次）`
          await sleep(ASK_RETRY_MS)
        }
      }
      askWaitNote = ''
      await parseAguiStream(res, handle, initialStreamSignal)
    }

    await sendOnce()
    if (scopeSignal.aborted) return { ok: false, text: '', note: '本页已停止接收或账号已切换' }

    if (streamError && isUnresolvedInterruptsError(streamError)) await rebuildGateFor(threadId, true)

    /* ── 闸门：这一轮里智能体反过来问用户一件事 ────────────────────────────
       平台把表单做成 external 工具：模型一调，run 就停在 RUN_FINISHED(interrupt)。
       与读题那条链路共用 state.gate 槽位（桥接层按 gateOf() 画卡），
       用户填完 → gateSubmit → resolve → 本函数按同一 (threadId, runId) 续跑。 */
    let gates = 0
    /* 主动取消闸门时，必须把中断消费掉 —— 详见 @/api/interruptRelease 的说明：
       留在后端框架的内存里，这条会话之后**每一次** run 都会被平台拒掉。 */
    const releasePending = async (): Promise<void> => {
      if (!pending.length || gateFromInterrupts(pending)?.planApproval) return
      const ids = pending.map((it) => (it.id || it.interruptId || '').trim()).filter(Boolean)
      pending = []
      await releaseInterrupts(AGENT_ID, threadId, runId, ids)
    }
    while (interrupted && finished && !streamError && !ctl.signal.aborted) {
      if (gates >= ASK_MAX_GATES) {
        streamError = `连续 ${ASK_MAX_GATES} 次人工确认仍未结束，已停止等待`
        await releasePending()
        break
      }
      gates += 1
      const spec = gateFromInterrupts(pending)
      if (!spec) {
        /* 认不出来的闸门不能假装已处理 —— 否则这条 run 会永远挂着、气泡一直转圈 */
        streamError = '智能体要人工确认，但没给出可填写的表单'
        await releasePending()
        break
      }
      if (!spec.planApproval) {
        await registerInterrupts(AGENT_ID, threadId, pending, runId).catch(() => {})
      }
      if (ctl.signal.aborted) return { ok: false, text: out, note: '本页已停止接收' }
      const receipt = createGateReceipt()
      replyStart = out.length
      const values = await new Promise<GateResponse>((resolve) => {
        agentWaiting('chat', '等待你确认：' + (spec.title || '人工确认'))
        slotRef.current = { spec, resolve, receipt: receipt.promise, owner: 'chat', threadId }
        state.gate = slotRef.current
        /* 先把「这张卡已经画在界面上」记下来：守望层据此不会把同一张再扫一遍。
           SSE 路径同样要登记 —— 早先只有重建路径会记，提交后守望层一重扫，同一张
           闸门就被当成新卡画回来了。 */
        shownGates.set(threadId, gateToolCallId(spec.interruptId))
      })
      if (values === GATE_DETACHED) return { ok: false, text: out, note: '确认仍可在原会话处理' }
      if (!values) {
        streamError = spec.planApproval ? '执行计划仍在等待审批' : '你取消了这次确认'
        await releasePending()
        break
      }
      const answerId = spec.interruptId
      const submitted = pending
      const answeredTools = spec.planApproval ? [] : pending
        .map((it) => (it.toolCallId || gateToolCallId(it.id || it.interruptId || '')).trim())
        .filter(Boolean)
      interrupted = false
      pending = []
      finished = false
      let accepted = false
      const attempt = await submitResumeCoveringAll({
        agentId: AGENT_ID,
        threadId,
        runId,
        answerId,
        payload: gatePayload(values, spec),
        signal: ctl.signal,
        onEvent: (ev) => {
          if (!accepted && runEventError(ev)) return
          handle(ev)
        },
        onAccepted: () => {
          accepted = true
          receipt.settle({ ok: true, reason: '' })
          agentClearWaiting('chat')
          for (const tc of answeredTools) void removePendingInterrupt(AGENT_ID, threadId, tc).catch(() => {})
        },
        /* 撞 409（上一轮续跑还在跑）时排队等空闲再补发，别把失败甩给用户 */
        waitForIdle: (deadline) =>
          waitForIdle(threadId, () => !ctl.signal.aborted && Date.now() < deadline, {
            onWait: (secs) => {
              askWaitNote = secs > 0
                ? `上一轮还在后台跑（已排队 ${secs} 秒），闸门提交会在它收尾后自动补发`
                : '上一轮还在后台跑，闸门提交已排队，等它收尾后自动补发…'
            },
          }),
      }).catch((e: unknown) => ({
        error: e instanceof Error ? e.message : '闸门续跑失败',
        repaired: false,
        degraded: false,
      }))
      askWaitNote = ''
      degradedProbe = attempt.degraded
      if (attempt.error) {
        if (!accepted) {
          receipt.settle({ ok: false, reason: humanizeFailure(attempt.error) + degradedHintFor(attempt.error, degradedProbe) })
          if (!ctl.signal.aborted) {
            pending = submitted
            interrupted = finished = true
            streamError = ''
            gates -= 1
            continue
          }
        }
        streamError = attempt.error
        break
      }
    }

    liveClose(liveBox)
    if (streamError) {
      /* 模型流中断：后端可能仍在跑，先跟随再判失败 */
      if (isTransportFailure(streamError) && !state.skipped && !ctl.signal.aborted) {
        state.harvesting = true
        agentBackground('chat', '模型流中断，正在跟随后台推进…')
        try {
          await followSession({
            caseId: ref.caseId,
            threadId,
            since: Date.now() - 5000,
            isStopped: () => state.skipped || ctl.signal.aborted,
            liveBox,
            onEvent: (ev) => handle(ev),
            maxWaitMs: TRANSPORT_FOLLOW_MS,
          })
        } catch {
          /* 只关心是否收到正文 */
        } finally {
          if (!scopeSignal.aborted) state.harvesting = false
        }
        if (scopeSignal.aborted) return { ok: false, text: out, note: '本页已停止接收' }
        liveClose(liveBox)
        if (out.trim()) {
          agentDone('chat', '模型流中断后，后台继续输出已完成')
          return { ok: true, text: out, note: '' }
        }
      }
      const poisoned = isUnresolvedInterruptsError(streamError)
      const tail = state.gate
        ? '右栏「闸门」里那张卡还在，先把它提交或取消，再发这一句。'
        : ''
      const note = (poisoned ? '智能体还有未处理的确认，这句话没有发出。请先检查右栏闸门；若卡片没有显示，请刷新后核对这条会话。' : humanizeFailure(streamError)) + (tail ? '（' + tail + '）' : '') + degradedHintFor(streamError, degradedProbe)
      agentFailed('chat', note)
      if (!state.skipped && !ctl.signal.aborted && liveBox) reconnectConversation(ref, liveBox, undefined, { preserveFailed: true })
      return {
        ok: false,
        text: out,
        note,
      }
    }
    if (interrupted) {
      agentWaiting('chat', '智能体需要人工确认，等待你在右栏处理')
      return { ok: false, text: out, note: '智能体需要人工确认，但这次确认没有完成' }
    }
    if (!out.trim() && toolCalls === 0) {
      agentFailed('chat', '智能体没有回话')
      return { ok: false, text: '', note: '智能体没有回话，稍后再发一次' }
    }

    /* 流关了 ≠ 活干完：它这一轮里可能刚派了子智能体（「继续」「重做问题二」都会），
       后台还要跑一阵。跟着它，直到收尾或挂出闸门 —— 事件照旧画进这条气泡。 */
    if (options.follow !== false) {
      state.harvesting = true
      agentBackground('chat', '模型已交回，正在跟随后台推进')
      try {
        await followSession({
          caseId: ref.caseId,
          threadId,
          since: Date.now() - 5000,
          isStopped: () => state.skipped || ctl.signal.aborted,
          liveBox,
          onEvent: handle,
        })
      } finally {
        if (!scopeSignal.aborted) state.harvesting = false
      }
    }
    if (scopeSignal.aborted) return { ok: false, text: out, note: '本页已停止接收' }
    if (finished && !interrupted && !streamError && !ctl.signal.aborted && !state.gate
      && hasDsmlFormInvocation(out.slice(replyStart))) {
      const note = '智能体未发出可提交的闸门。你可以重新请求表单。'
      agentFailed('chat', note)
      return { ok: false, text: out, note, retryGate: true }
    }
    agentDone('chat', '这一轮完成')
    return { ok: true, text: out, note: '' }
  } catch (e) {
    if (scopeSignal.aborted) return { ok: false, text: '', note: '本页已停止接收或账号已切换' }
    if (options.signal?.aborted) {
      liveClose(liveBox)
      return { ok: false, text: out, note: '本次接收已停止 已完成的动作仍保留' }
    }
    liveClose(liveBox)
    const raw = e instanceof Error ? e.message : '调用失败'
    const transportFailed = e instanceof ApiError && [0, 408, 502, 503, 504].includes(e.status)
    if ((receiptTimedOut || transportFailed || isTransportFailure(raw)) && !ctl.signal.aborted && !state.skipped) {
      const note = '连接中断 正在自动核对原消息的受理情况并同步后台输出 请勿重复发送'
      reconnectConversation(ref, liveBox, { runId, onAccepted: () => {
        if (!scopeSignal.aborted && !options.signal?.aborted) options.onAccepted?.()
      } })
      return { ok: false, text: out, note, pending: true }
    }
    const note = humanizeFailure(raw)
    agentFailed('chat', note)
    if (!state.skipped && !ctl.signal.aborted && liveBox) reconnectConversation(ref, liveBox, undefined, { preserveFailed: true })
    return { ok: false, text: out, note }
  } finally {
    clearReceiptTimer()
    if (scopeSignal.aborted) liveClose(liveBox)
    if (!scopeSignal.aborted) askWaitNote = ''
    if (taskHandle && isTaskHandleCurrent(taskHandle)) void refreshTaskExecution(taskHandle.taskId)
    scopeSignal.removeEventListener('abort', stopOnScopeChange)
    options.signal?.removeEventListener('abort', stopOnScopeChange)
    /* 半路抛错 / 被取消时槽位可能还挂着 —— 放掉它，别让页面停留在「等你填表」 */
    const held = slotRef.current
    if (held && state.gate === held) {
      state.gate = null
      held.resolve(null)
    }
  }
}

/** 这道题现在能不能走真实通道 */
export function available(protoId: string | null, title: string, fromDetail: boolean): boolean {
  if (ANALYSIS_MODE !== 'real') return false
  if (!AGENT_ID) return false
  if (!getAccessToken()) return false
  return resolveCase(protoId, title, fromDetail) !== null
}

export function status(): AnalysisStatus {
  return state.status
}

export function currentCase(): CaseRef | null {
  return state.current
}

export function failureText(): string {
  return state.failure
}

export function progressText(): string {
  const bits: string[] = [elapsedLine(state.startedAt)]
  if (state.harvesting) {
    bits.push('模型已交回，正在跟随后台推进（实测这类题要 20–40 分钟；稍后刷新会自动接回已落盘的产物）')
  }
  /* 平台台账是智能体自己那句「阶段=… 状态=…」的镜像 —— 比站点猜的要准 */
  if (ledger.phase) bits.push(`阶段 ${ledger.phase}${ledger.nextAction ? `（${NEXT_ACTION_CN[ledger.nextAction] ?? ledger.nextAction}）` : ''}`)
  if (state.progress.toolCalls) bits.push(`工具调用 ${state.progress.toolCalls} 次`)
  if (state.progress.lastTool) bits.push(`最近：${state.progress.lastTool}`)
  if (state.progress.textLength) bits.push(`输出 ${state.progress.textLength} 字`)
  return bits.join(' · ')
}

/* ── 交给对话区的三个数（core.ts 只取数，不猜）───────────────────────────── */

/** 六步进度条走到第几步（0=全局分析 … 5=论文） */
export function step(): number {
  return state.step
}

/** 产物签名变更计数 —— 变了说明有新东西落盘，对话区该重拉产物卡 */
export function artifactStamp(): number {
  return state.artifactStamp
}

/** 排队等待的说明（空 = 没在排队）—— 后端忙时发言要排队，用户得看得见它在等什么 */
export function askWaitNoteText(): string {
  return askWaitNote
}

/** 用户点「跳过等待」——立刻回落内置剧本 */
export function skip(): void {
  stopConversationRecovery()
  if (state.status !== 'running') return
  state.skipped = true
  state.failure = '你选择了跳过等待'
  state.status = 'failed'
  agentSkip('analysis', '已跳过等待，后台可能仍在运行')
  /* 正卡在闸门上等填表时也要放掉，否则这条 run 挂着不走 */
  if (state.gate) closeGate(null)
}

/**
 * 用户在工作台点了「暂停任务」：停止本地这一轮的等待。
 *
 * 与 {@link skip} 的区别只在**话术**与**谁去停后端**：
 *   - skip 是「不等了，先跳过这一步」（后端 run 仍在跑）；
 *   - suspend 是「这个任务先停住」—— 调用方**已经**先调了后端的 interrupt 端点，
 *     那边会把在跑的 run 按中断路径收尾（状态照落，产物目录保留）。
 *
 * 本地这一侧必须跟着收手：否则流关掉之后 harvestUntil 会照旧空转最多 40 分钟
 * （它靠 state.skipped 这个出口退出）。会话与产物都不动 —— 用户「继续」时
 * 在原会话上再发一条消息就是新一轮 run，上一轮已落盘的产物照旧读得到。
 */
export function suspend(): void {
  stopConversationRecovery()
  stopLocalRuns()
  state.skipped = true
  if (state.status === 'running') {
    state.failure = '你暂停了这个任务'
    state.status = 'failed'
  }
  /* 卡在闸门上等填表的 run 也要放掉，否则那条 promise 一直挂着、对话区永远在转圈 */
  clearGate()
  const runs = peekAgentRuns()
  const hadChat = runs.some((r) => r.id === 'chat' && isActiveAgentState(r.state))
  const hadAnalysis = runs.some((r) => r.id === 'analysis' && isActiveAgentState(r.state))
  if (hadChat) agentPaused('chat', '已打断当前对话，可随时在下方继续提问')
  if (hadAnalysis || !hadChat) agentPaused('analysis', '任务已暂停，可随时在下方继续')
}

/**
 * 顶栏状态机的「取消」：主动停止本地这一轮（后端由页面外壳调用 interrupt 端点）。
 *
 * 与 suspend 的差别只在话术与出口：suspend 是任务仓的「暂停」，这条是监控面板上
 * 对某一条智能体运行的「取消」。两者收手方式一致 —— 置 skipped 让 harvestUntil /
 * followSession 的等待循环退出，再放掉挂起的闸门。
 */
export function cancelRun(reason = '你取消了这次运行'): void {
  stopConversationRecovery()
  stopLocalRuns()
  state.skipped = true
  if (state.status === 'running') {
    state.failure = reason
    state.status = 'failed'
  }
  clearGate()
  agentSkip('analysis', reason)
  agentSkip('chat', reason)
}

/**
 * 工作台的一条任务 → 它在平台后端那边的会话 id。
 *
 * 为什么让页面外壳来问、而不是把 threadId 存进任务仓：
 *   会话映射（`caseId → threadId`）的 owner 是本模块（见 threadOf / rotateThread），
 *   两边各存一份必然分叉（比如换账号触发的 rotateThread 只会更新这里那份）。
 *   本函数是**纯函数式**的：同一条任务问几次都是同一个 id（首次调用会把它写进映射，
 *   与随后 start() 用的正是同一条 —— 因为 resolveCase 对同一入参是确定性的）。
 *
 * 返回空串 = 这条任务当前不该有会话（题面太短、或只有题目文件时题面在文件里，
 * 这种任务的「暂停/删除」就只作用于本地）。
 */
export function threadIdForTask(protoId: string, title: string, fromDetail: boolean): string {
  const caseId = resolveCaseIdFor(protoId, title, fromDetail)
  if (!caseId) return ''
  /* ⚠ 只读，**不建会话**（2026-10-09 修）。
     原先是 `threadOf(caseId)`：它顺手把 caseId 写进映射表并生成一条新 threadId。于是
     `start()` 里 `ownedThreadForRun` 读到的 previous 恒为非空，对这条**刚建、后端还不认识**
     的会话探活必然 404，判成「别人的会话」而 `rotateThread` —— 每开一道新题都白建一条死会话，
     而任务仓里记的正是它（暂停/删除打上去必然 404，实测见 probe-pause）。 */
  return taskForCase(caseId)?.threadId || ''
}

/**
 * 这条任务该用哪个 caseId —— **纯计算，不碰会话**。
 *
 * 给页面外壳在「开题那一刻」算一次、存进任务仓用：那一刻附件暂存区一定是对的，
 * 之后无论刷新还是切视图都还能按它查出会话（2026-10-09 修）。
 * 算不出（题面太短、或只有题目文件但暂存区已空）返回空串。
 */
export function resolveCaseIdFor(
  protoId: string,
  title: string,
  fromDetail: boolean,
  paperNamesFallback: string[] = [],
): string {
  const c = resolveCase(
    protoId || null,
    title || '',
    !!fromDetail,
    !fromDetail && hasProblemFile('home'),
    paperNamesFallback,
  )
  return c ? c.caseId : ''
}

/**
 * 某个 caseId 在后端**已经存在**的会话 id（0 或 1 条）。
 *
 * 一道题只有一条分析会话；这里只查映射表里已有的，绝不 `threadOf()` 新建 ——
 * 那会凭空造出一条没人认领的会话，中断接口只能拿到 404，反倒把真失败掩盖成
 * 含糊提示。入口是 **caseId 本身**（而不是题面）：不重算、不看内存暂存区，
 * 因此刷新之后暂停/删除照样查得动。
 */
export function threadIdsForCase(caseId: string): string[] {
  if (!caseId) return []
  const tid = taskForCase(caseId)?.threadId || readThreadMap()[caseId]
  return tid ? [tid] : []
}

export function threadIdsForTask(protoId: string, title: string, fromDetail: boolean): string[] {
  return threadIdsForCase(resolveCaseIdFor(protoId, title, fromDetail))
}

/**
 * 「这一轮真正落地用了哪座会话」的回写口。
 *
 * 为什么需要：会话 id 的最终决定权在 `start()` 里（`ownedThreadForRun` 可能换过），
 * 而任务仓是**页面外壳**的地盘。两边各存一份必然分叉 —— 实测任务仓那份是一条
 * 后端从未登记过的死会话，暂停/删除打上去 404（见 probe-pause）。
 * 由本模块在拿到落地会话后回调一次，外壳据此把任务仓纠正过来。
 */
let onThreadLanded: ((caseId: string, threadId: string, handle: TaskHandle | null) => void) | null = null

export function setThreadLandedSink(fn: ((caseId: string, threadId: string, handle: TaskHandle | null) => void) | null): void {
  onThreadLanded = fn
}

/**
 * 发起一次分析（幂等）。
 *
 * - 同一道题已经有结果 → 什么都不做
 * - 正在跑 → 复用同一个 promise，不会并发起两次
 * - 之前失败过 → 允许重试（重新生成按钮走这里）
 */
export function start(c: CaseRef): Promise<void> {
  stopConversationRecovery()
  const task = taskForCase(c.caseId)
  const taskHandle = task ? captureTask(task.id) : null
  const scopeSignal = localRunSignal()
  if (state.status === 'done' && state.current?.caseId === c.caseId && state.taskId === (task?.id || '')) return Promise.resolve()
  if (state.inflight) return state.inflight
  state.taskId = task?.id || ''
  if (taskHandle) setTaskExecution(taskHandle, 'running')

  state.current = c
  state.status = 'running'
  state.failure = ''
  state.attachFailure = ''
  state.skipped = false
  state.progress = { textLength: 0, toolCalls: 0, lastTool: '' }
  state.startedAt = Date.now()
  state.harvesting = false
  /* 新的一轮：进度条回到起点、产物签名作废（否则上一轮的签名会让新产物卡不刷新） */
  state.step = 0
  state.artifactStamp += 1
  lastArtSig = ''
  Object.assign(ledger, { taskId: '', phase: '', nextAction: '', progressLine: '' })
  /* 新的一轮：清空实时对话块（上一轮的内容由桥接层定格在对话区里了）。
     liveBegin 交回「这一轮的宿主容器」，后面的事件与收尾都认它 ——
     用户中途切到别的任务时，这一轮的输出不会跟着改道 */
  const liveBox = liveBegin()

  const runId = `run-${createUuid()}`
  /* 顶栏状态机：从「连接中」起跑（准备会话、传附件、拼请求都算连接阶段） */
  agentConnect('analysis', {
    label: '题目分析',
    detail: '正在准备会话与题面…',
    runId,
  })
  /* 本轮的起跑时刻：等产物时用它把「上一轮留下的同名产物」挡在外面 */
  const startedAt = state.startedAt

  /* 首页选的附件：先登记会话再上传，然后才拼请求 —— 提示词里写「已提供」
     还是「未提供」，取决于这一步真的成了没有。单个文件传失败时仍保留已传的文件。 */
  let gateDetached = false
  let analysisSubmitted = false
  const p = ownedThreadForRun(c.caseId, taskHandle)
    .then(({ threadId, rotated }) => {
      scopeSignal.throwIfAborted()
      return prepareAttachments(c.caseId, threadId,
        task?.displayTitle || agentOpening(c.title, c.source === 'user' ? c.text : ''), rotated, taskHandle, scopeSignal)
    })
    .then(async (prep) => {
      scopeSignal.throwIfAborted()
      if (taskHandle && !isTaskHandleCurrent(taskHandle)) throw new Error('任务身份已变化')
      /* 会话 id 到这里才真正定下来（`ownedThreadForRun` / `prepareAttachments` 都可能换过）——
         回写一次，让任务仓别再抱着一条后端不认的死会话 */
      onThreadLanded?.(c.caseId, prep.threadId, taskHandle)
      state.artifactStamp += 1
      const extractedTitle = taskForCase(c.caseId, taskHandle?.taskId)?.displayTitle
      if (taskHandle && extractedTitle) {
        await syncProblemTitle(c, taskHandle, prep.threadId, extractedTitle)
        scopeSignal.throwIfAborted()
        if (!isTaskHandleCurrent(taskHandle)) throw new Error('任务身份已变化')
      }
      /* 会话一旦落地就盯上：流收尾之后，后端唤醒产生的闸门只能靠守望层扫回来 */
      watchSession(prep.threadId, c.caseId)
      if (prep.failed.length) state.attachFailure = prep.failed.join('；')
      const withAtt: CaseRef = {
        ...c,
        attachments: [...c.attachments, ...uploadedOf('home'), ...uploadedOf('work')],
      }
      state.current = withAtt
      /* 记下这一轮真正带出去的附件 —— 之后在工作台里补传的就能据此认出「本轮读不到」 */
      state.sentIds = withAtt.attachments.filter((a) => a.uploaded).map((a) => a.attachment_id)
      state.lateIds = []
      agentDetail('analysis', '会话已就绪，正在把题面交给智能体…')
      analysisSubmitted = true
      return runProblemAnalysis(buildRequest(withAtt), {
        signal: scopeSignal,
        /* 会话可能刚被换过（旧 threadId 属于别的账号）——用真正落地的那个，
           否则 run 又落回别人的会话，产物本账号读不到 */
        threadId: prep.threadId,
        runId,
        timeoutMs: MAX_WAIT_MS,
        since: startedAt - 2000,
        /* 闸门提交撞 409 时排队等空闲再补发（那一刻多半是上一轮续跑还没收尾） */
        waitIdle: (threadId, deadline) =>
          waitForIdle(threadId, () => !scopeSignal.aborted && Date.now() < deadline, { note: false }),
        onProgress: (prog) => {
          if (scopeSignal.aborted) return
          if (taskHandle && !isTaskHandleCurrent(taskHandle)) return
          state.progress = prog
          agentActivity('analysis', prog)
        },
        /* 事件流原样交给 live 模块 —— 对话区靠它实时画思考/工具/正文 */
        onEvent: (ev) => {
          if (scopeSignal.aborted) return
          if (taskHandle && !isTaskHandleCurrent(taskHandle)) return
          liveFeed(ev, liveBox)
          agentStreamEvent('analysis', ev)
        },
        /* 智能体发闸门时把表单交给对话区渲染，等用户填完再按同一 runId 续跑 */
        onGate: (spec, receipt) => new Promise((resolve) => {
          if (scopeSignal.aborted || !watched.has(prep.threadId) || (taskHandle && !isTaskHandleCurrent(taskHandle))) {
            gateDetached = true
            resolve(GATE_DETACHED)
            return
          }
          if (taskHandle) setTaskExecution(taskHandle, 'waiting', prep.threadId)
          agentWaiting('analysis', '等待你确认：' + (spec.title || '人工确认'))
          state.gate = { spec, receipt, owner: 'analysis', threadId: prep.threadId, resolve: (response) => {
            gateDetached = response === GATE_DETACHED
            resolve(response)
          } }
          /* 这张卡已经画在界面上 —— 让守望层知道，别在提交后又把同一张扫回来 */
          shownGates.set(prep.threadId, gateToolCallId(spec.interruptId))
        }),
      }).then(async (outcome) => {
        if (scopeSignal.aborted) return outcome
        if (gateDetached || (taskHandle && !isTaskHandleCurrent(taskHandle))) return outcome
        /* 流已经读完 —— 把还开着的块收掉，别让它们一直转圈。
           注意：**这不代表活干完了**，异步编排型智能体才刚把 S1 派出去（见下） */
        liveClose(liveBox)
        /* 用户点了跳过 → 不跟随，如实收尾 */
        if (state.skipped) return outcome
        /* 模型流中断时后端可能仍在跑，先跟随产物；其余错误直接收尾 */
        const transport = isTransportFailure(outcome.failureNote || '')
        if (outcome.failureNote && !transport) return outcome
        /* 流关了才是正经的「跟随」起点。
           ⚠ 2026-10-14 前这里有一句 `if (outcome.result || …) return outcome` ——
           只要流收尾时手里已经有一份产物就直接收工，比 `harvestUntil` 更早退出。
           现在一律跟着走，产物只是「顺手收」，不再当结束信号。 */
        state.harvesting = true
        agentBackground('analysis', transport
          ? '模型流中断，正在跟随后台产物（已落盘的会接回来）'
          : '模型已交回，正在等后台子任务落盘产物')
        try {
          /* 前后各留 5 秒余量：产物可能就落在我们发请求的那一两秒里，
             掐得太死会把刚写好的那份当成「上一轮的」而白等满 40 分钟 */
          const follow = await followSession({
            caseId: withAtt.caseId,
            threadId: prep.threadId,
            since: startedAt - 5000,
            isStopped: () => state.skipped || scopeSignal.aborted,
            liveBox,
            maxWaitMs: transport ? TRANSPORT_FOLLOW_MS : undefined,
            onEvent: (ev) => {
              liveFeed(ev, liveBox)
              agentStreamEvent('analysis', ev)
            },
          })
          if (follow.outcome) {
            /* 跟到了产物 = 这一轮其实接上了：流错误不再往下传 */
            return { ...follow.outcome, replyText: follow.outcome.replyText || outcome.replyText, failureNote: undefined }
          }
          if (follow.idle && !outcome.failureNote && (outcome.replyText || '').trim()) {
            return outcome
          }
          /* 没收到产物 —— 原因照实说：停机原因不同说法不同（见 followNote），
             再也别写「会话已空闲」—— 那会在子智能体还在跑时被事实打脸 */
          return {
            ...outcome,
            failureNote: outcome.failureNote || followNote(follow, transport ? TRANSPORT_FOLLOW_MS : undefined),
          }
        } finally {
          if (!scopeSignal.aborted) state.harvesting = false
        }
      })
    })
    .then(async (outcome) => {
      if (scopeSignal.aborted) return
      if (gateDetached || (taskHandle && !isTaskHandleCurrent(taskHandle))) return
      state.outcome = outcome
      if (taskHandle && outcome.contract?.title) {
        await syncProblemTitle(c, taskHandle, threadOf(c.caseId, taskHandle.taskId), outcome.contract.title)
      }
      if (scopeSignal.aborted) return
      if (taskHandle && !isTaskHandleCurrent(taskHandle)) return
      if (!outcome.result && !outcome.contract && !outcome.solutionMap && !outcome.report
        && !outcome.failureNote && (outcome.replyText || '').trim()) {
        state.status = 'idle'
        state.failure = ''
        if (!state.skipped) agentDone('analysis', '本轮回复已结束，请查看对话说明')
        return
      }
      /* PARTIAL 也算「有内容」：产物能读就直接用，页内另行标注状态 */
      settle(state, outcome)
      /* 用户主动跳过/取消的这一轮：状态机已经按「取消中」收尾，不覆盖成失败 */
      if (state.skipped) return
      if (state.status === 'done') agentDone('analysis', '分析完成，产物已落盘')
      else agentFailed('analysis', state.failure || outcome.failureNote || '分析没有返回可用结果')
    })
    .catch((e: unknown) => {
      if (scopeSignal.aborted) return
      if (taskHandle && !isTaskHandleCurrent(taskHandle)) return
      state.status = 'failed'
      state.failure = e instanceof Error ? e.message : '智能体调用失败'
      if (!state.skipped) agentFailed('analysis', state.failure)
    })
    .finally(() => {
      if (state.inflight === p) state.inflight = null
      if (scopeSignal.aborted) { liveClose(liveBox); return }
      if (gateDetached) return
      if (taskHandle && !isTaskHandleCurrent(taskHandle)) return
      if (taskHandle) void refreshTaskExecution(taskHandle.taskId)
      state.harvesting = false
      if (state.skipped) state.status = 'failed'
      if (!analysisSubmitted) liveClose(liveBox)
      else if (!state.skipped && liveBox) reconnectConversation(c, liveBox, undefined, { preserveFailed: state.status === 'failed' })
    })

  state.inflight = p
  return p
}

/**
 * 刷新后用已有产物把结果接回来，避免重跑一次模型。
 *
 * 只在「本地没有结果」时调用。产物不在（或后端不可用）就返回 false，
 * 由调用方决定是否重跑。
 */
export async function reuse(c: CaseRef): Promise<boolean> {
  const scopeSignal = localRunSignal()
  const task = taskForCase(c.caseId)
  const titleHandle = task ? captureTask(task.id) : null
  /* 进工作台就先盯上这个会话（幂等）。
     为什么放在最前面而不是「有产物才盯」：刷新后本地没有任何 run 在跑，而后台可能
     正挂着一张闸门 —— 这时候**恰恰没有产物**，若等产物才登记就永远扫不到它。
     这条通路自己不发 run，守望层只是借它知道「该盯哪个会话」。 */
  const reuseThread = threadOf(c.caseId)
  watchSession(reuseThread, c.caseId)
  void rebuildGateFor(reuseThread)

  const knownTitle = task?.displayTitle || problemTitleFromInput(task?.title || '')
  if (titleHandle && knownTitle) {
    await syncProblemTitle(c, titleHandle, reuseThread, knownTitle)
    if (scopeSignal.aborted) return false
  }

  if (state.status === 'running') return false
  /* 用户点了重跑：会话里的旧产物是上一轮留下的，接回来就等于没重跑 */
  if (state.reuseBlocked) {
    state.reuseBlocked = false
    return false
  }
  /* 静默接回已有产物与阶段校准：不再用硬编码「题目分析」抢占顶栏主状态 */
  try {
    const threadId = threadOf(c.caseId)
    const files = flattenArtifacts(await fetchArtifactTree(AGENT_ID, threadId))
    if (scopeSignal.aborted) return false
    if (!files.length) return false
    /* 接回产物时把进度条 / 产物卡 / 阶段一起接回来：否则刷新之后盘上明明有产物，
       顶上的进度条还停在「全局分析」，产物卡也要等用户手点刷新 */
    syncStep(files)
    void refreshLedger(threadId)
    const outcome = await readAnalysisSnapshot(c.caseId, threadId, files, { signal: scopeSignal })
    if (scopeSignal.aborted) return false
    if (!outcome || (!outcome.contract && !outcome.result)) return false
    if (titleHandle && isTaskHandleCurrent(titleHandle) && outcome.contract?.title) {
      await syncProblemTitle(c, titleHandle, threadId, outcome.contract.title)
      if (scopeSignal.aborted) return false
    }

    state.current = c
    state.outcome = {
      ...outcome,
      artifacts: files.map((f) => f.path),
    }
    state.status = 'done'
    state.failure = ''
    return true
  } catch {
    return false
  }
}

/** 清掉结果，强制重新生成 */
export function reset(): void {
  stopConversationRecovery()
  stopLocalRuns()
  state.status = 'idle'
  state.outcome = null
  state.failure = ''
  state.attachFailure = ''
  state.progress = { textLength: 0, toolCalls: 0, lastTool: '' }
  state.step = 0
  askWaitNote = ''
  Object.assign(ledger, { taskId: '', phase: '', nextAction: '', progressLine: '' })
  /* 结果被主动清掉 = 这一轮不再代表当前任务：顶栏状态机里也一并撤掉，
     免得监控面板挂着一条早已不存在的“思考中/完成”记录。 */
  agentClearChannel('analysis')
  agentClearChannel('chat')
}

/**
 * 清掉结果 —— 工作台**在多条任务之间切换**时用。
 *
 * 这个模块是**模块级单例**（消费方是 core 那套同步渲染流程），一次只有一条任务是
 * 「当前」的；切到另一条之前必须把上一条的结果摘干净，否则渲染层会把**上一条任务**
 * 的分析贴进这一条的对话里。摘掉之后，若这条任务在会话里本来就有产物，由紧随其后的
 * reuse() 接回来。
 */
export function resetRuns(): void {
  reset()
  if (state.gate?.owner === 'analysis' && !state.gate.adopt) state.inflight = null
  clearGate(GATE_DETACHED)
  state.current = null
  state.taskId = ''
  state.startedAt = 0
  state.harvesting = false
  state.step = 0
  askWaitNote = ''
  Object.assign(ledger, { taskId: '', phase: '', nextAction: '', progressLine: '' })
  state.sentIds = []
  state.lateIds = []
  /* 停止守望：不进工作台就不该再拉着那条通知流连接（切回来时 reuse/start 会重新登记） */
  unwatchSession()
}

// 身份变更只撤下本地状态和订阅，不用新账号凭据去停止旧账号任务。
watch(taskScope, () => {
  state.skipped = true
  resetRuns()
  state.inflight = null
  resetHeld()
}, { flush: 'sync' })

/* ── 取内容 ─────────────────────────────────────────────────────────────── */

function ready(): boolean {
  return state.status === 'done' && !!state.outcome
}

/** 当前这一摊的结果；没就绪返回 null（调用方据此如实提示） */
function outcomeFor(): AnalysisOutcome | null {
  return ready() ? state.outcome : null
}

/** 代码那一步的标注 —— 分析走真实、代码仍走内置，这件事要如实写出来 */
export function codeNote(): string {
  const o = outcomeFor()
  if (!o) return ''
  return '<p class="src-note">说明：本步代码来自平台内置示例；分析部分（本研究由智能体生成）已按题面实际产出。</p>'
}

/** 产物抽屉里的真实文档；没有真实产物返回空串（抽屉回落到原有内容） */
export function liveDoc(type: string): string {
  if (type !== 'analysis') return ''
  const o = outcomeFor()
  if (!o) return ''
  /* 整份文档，不按当前进度裁剪 —— 否则回头点早先那张卡会看到别的问题的分析 */
  return renderLiveDoc(o)
}

/** 产物路径清单，用于「重新生成」后的提示 */
export function artifactPaths(): string[] {
  return state.outcome?.artifacts ?? []
}


