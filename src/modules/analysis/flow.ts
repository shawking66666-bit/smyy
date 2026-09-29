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

import { getAccessToken } from '@/modules/sandbox/api/http'
import { AGENT_ID } from '@/modules/sandbox/config'
import { sandboxIdOf } from '@/modules/sandbox/data/problemMap'
import { fetchArtifactContent, fetchArtifactTree } from '@/modules/sandbox/api/artifact'
import {
  flattenArtifacts,
  findArtifactByTail,
  parseJsonLoose,
  pickReport,
  runProblemAnalysis,
} from '@/modules/analysis/api/analysisRun'
import { builtinProblem, type BuiltinAttachment } from '@/modules/analysis/data/problemStatement'
import {
  buildPicks,
  orderedTasks,
  picksNote as renderPicksNote,
  renderGlobal,
  renderLiveDoc,
  renderQuestion,
  statusHint,
  type AnalysisArt,
  type AnalysisPick,
  type AnalysisSlice,
  type LiveScope,
} from '@/modules/analysis/render'
import type {
  AnalysisOutcome,
  AnalysisResult,
  ProblemAnalysisRequest,
  ProblemContract,
  SolutionMap,
} from '@/modules/analysis/types'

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

/** 最长等待（毫秒）。超时按失败回落，不无限期挂着 */
const MAX_WAIT_MS = 8 * 60 * 1000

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
  attachments: BuiltinAttachment[]
}

export interface AnalysisContent {
  html: string
  chips: string[]
}

/* ── 会话映射（独立于沙箱那条，互不干扰） ─────────────────────────────── */

const THREAD_KEY = 'smyy.analysis_thread_map'

function readThreadMap(): Record<string, string> {
  try {
    const raw = localStorage.getItem(THREAD_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as unknown
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, string>
  } catch {
    // 坏掉就重建，不影响本次会话
  }
  return {}
}

function threadOf(caseId: string): string {
  const map = readThreadMap()
  if (map[caseId]) return map[caseId]
  // 前缀必须是 main-：后端按它识别「前端新建的会话」
  const tid = `main-${crypto.randomUUID()}`
  try {
    localStorage.setItem(THREAD_KEY, JSON.stringify({ ...map, [caseId]: tid }))
  } catch {
    // 隐私模式：本次会话仍能用，只是刷新后换会话
  }
  return tid
}

/**
 * 用户自己输入的那道题也要一个合规的 case_id。
 *
 * 这里用的是一个**纯前端、只需稳定**的短哈希 —— 它不参与任何跨语言一致性校验，
 * 只要求「同一段题面得到同一个目录名」。所以可以就地算，不必像 agentId 那样
 * 写成常量 + 校验脚本（那类值的纪律见 modules/sandbox/config/index.ts 的注释）。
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
 * 三种情况：
 *   1. 题库里登记了内置题面的真题 → 用内置题面（真实公开材料）
 *   2. 用户从首页输入框自己写的题 → 用用户那段文本
 *   3. 其余（题库真题但没有内置题面 / 输入太短）→ 返回 null，流程走内置剧本
 */
export function resolveCase(protoId: string | null, title: string, fromDetail: boolean): CaseRef | null {
  const builtin = builtinProblem(protoId)
  if (builtin) {
    return {
      protoId: builtin.protoId,
      caseId: sandboxIdOf(builtin.protoId) || 'builtin-case',
      title: builtin.title,
      text: builtin.text,
      source: 'builtin',
      attachments: builtin.attachments,
    }
  }

  const typed = (title || '').trim()
  if (fromDetail) return null
  if (typed.length < MIN_USER_TEXT) return null
  return {
    protoId: protoId ?? '',
    caseId: `user-${shortHash(typed)}`,
    title: typed.slice(0, 40),
    text: typed,
    source: 'user',
    attachments: [],
  }
}

/* ── 运行态 ─────────────────────────────────────────────────────────────── */

const state = {
  current: null as CaseRef | null,
  status: 'idle' as AnalysisStatus,
  outcome: null as AnalysisOutcome | null,
  failure: '',
  progress: { textLength: 0, toolCalls: 0, lastTool: '' },
  startedAt: 0,
  scope: { kind: 'global', qi: 0 } as LiveScope,
  skipped: false,
  inflight: null as Promise<void> | null,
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
  const secs = state.startedAt ? Math.round((Date.now() - state.startedAt) / 1000) : 0
  const bits: string[] = []
  bits.push(`已用时 ${secs} 秒`)
  if (state.progress.toolCalls) bits.push(`工具调用 ${state.progress.toolCalls} 次`)
  if (state.progress.lastTool) bits.push(`最近：${state.progress.lastTool}`)
  if (state.progress.textLength) bits.push(`输出 ${state.progress.textLength} 字`)
  return bits.join(' · ')
}

/** 用户点「跳过等待」——立刻回落内置剧本 */
export function skip(): void {
  if (state.status !== 'running') return
  state.skipped = true
  state.failure = '你选择了跳过等待'
  state.status = 'failed'
}

/**
 * 发起一次分析（幂等）。
 *
 * - 同一道题已经有结果 → 什么都不做
 * - 正在跑 → 复用同一个 promise，不会并发起两次
 * - 之前失败过 → 允许重试（重新生成按钮走这里）
 */
export function start(c: CaseRef): Promise<void> {
  if (state.status === 'done' && state.current?.caseId === c.caseId) return Promise.resolve()
  if (state.inflight) return state.inflight

  state.current = c
  state.status = 'running'
  state.failure = ''
  state.skipped = false
  state.progress = { textLength: 0, toolCalls: 0, lastTool: '' }
  state.startedAt = Date.now()
  if (state.scope.kind !== 'global') state.scope = { kind: 'global', qi: 0 }

  const threadId = threadOf(c.caseId)
  const runId = `run-${crypto.randomUUID()}`
  const req: ProblemAnalysisRequest = {
    schema_version: '1.0',
    case_id: c.caseId,
    problem: {
      title: c.title,
      text: c.text,
      source: c.source === 'builtin' ? '竞赛题面原文（站点内置）' : '用户在站点输入的题目',
    },
    attachments: c.attachments.map((a) => ({
      attachment_id: a.attachment_id,
      name: a.name,
      media_type: a.media_type,
    })),
    user_constraints: [
      '附件内容本次未随请求提供，请按未读取处理，不要根据文件名推测其中的数据',
      '只做题意分析与建模路线，不求解、不写代码、不生成动画',
    ],
    output_preferences: { language: 'zh-CN' },
  }

  const p = runProblemAnalysis(req, {
    threadId,
    runId,
    timeoutMs: MAX_WAIT_MS,
    onProgress: (prog) => {
      state.progress = prog
    },
  })
    .then((outcome) => {
      state.outcome = outcome
      if (outcome.result) {
        state.status = 'done'
        // PARTIAL 也是「有内容」：产物齐全就直接用，页内另行标注状态
        return
      }
      if (outcome.contract || outcome.solutionMap || outcome.report) {
        state.status = 'done'
        return
      }
      state.status = 'failed'
      state.failure = state.failure || (outcome.replyText ? '智能体没有写出约定的产物文件' : '智能体没有返回可用的分析结果')
    })
    .catch((e: unknown) => {
      state.status = 'failed'
      state.failure = e instanceof Error ? e.message : '智能体调用失败'
    })
    .finally(() => {
      state.inflight = null
      if (state.skipped) state.status = 'failed'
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
  if (state.status === 'running') return false
  try {
    const threadId = threadOf(c.caseId)
    const files = flattenArtifacts(await fetchArtifactTree(AGENT_ID, threadId))
    if (!files.length) return false
    const hasResult = !!findArtifactByTail(files, c.caseId, 'analysis_result.json')
    const hasContract = !!findArtifactByTail(files, c.caseId, 'truth/problem_contract.json')
    if (!hasResult && !hasContract) return false

    const read = async (tail: string): Promise<string> => {
      const node = findArtifactByTail(files, c.caseId, tail)
      if (!node) return ''
      try {
        return (await fetchArtifactContent(AGENT_ID, threadId, node.path))?.content ?? ''
      } catch {
        return ''
      }
    }
    const contract = parseJsonLoose<ProblemContract>(await read('truth/problem_contract.json'))
    const solutionMap = parseJsonLoose<SolutionMap>(await read('truth/solution_map.json'))
    const result = parseJsonLoose<AnalysisResult>(await read('analysis_result.json'))
    /* 报告名带版本号，由 analysis_result.json 的 primary_artifacts 指路 */
    const reportNode = pickReport(files, c.caseId, result)
    let report = ''
    if (reportNode) {
      try {
        report = (await fetchArtifactContent(AGENT_ID, threadId, reportNode.path))?.content ?? ''
      } catch {
        report = ''
      }
    }
    if (!contract && !result) return false

    state.current = c
    state.outcome = {
      status: result?.status ?? 'PARTIAL',
      caseId: c.caseId,
      contract,
      solutionMap,
      result,
      report,
      replyText: '',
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
  state.status = 'idle'
  state.outcome = null
  state.failure = ''
  state.progress = { textLength: 0, toolCalls: 0, lastTool: '' }
}

/* ── 取内容 ─────────────────────────────────────────────────────────────── */

type Scope = 'global' | 'question'

interface TakeOpts {
  /** 步骤号（用于消息分组） */
  step?: number
  /** 四问的中文序号映射（一/二/三/四），由调用方给 */
  cnAt?: (i: number) => string
}

function ready(): boolean {
  return state.status === 'done' && !!state.outcome
}

/** 有内容就返回，没有返回 null（调用方据此回落内置剧本） */
export function takeContent(scope: Scope, qi: number, opts: TakeOpts = {}): AnalysisContent | null {
  if (!ready() || !state.outcome) return null
  const o = state.outcome
  /* PARTIAL / BLOCKED 必须在内容前面说清楚 —— 不能把部分分析当完整分析读 */
  const hint = statusHint(o)

  if (scope === 'global') {
    const slice = renderGlobal(o, 'agent', opts)
    if (!slice) return null
    state.scope = { kind: 'global', qi: 0 }
    return { html: hint + slice.html, chips: slice.chips ?? [] }
  }

  const slice = renderQuestion(o, qi, 'agent', opts)
  if (!slice) return null
  state.scope = { kind: 'question', qi }
  return { html: hint + slice.html, chips: slice.chips ?? [] }
}

/** 候选模型；没有则 null */
export function takePicks(qi: number, opts: TakeOpts = {}): AnalysisPick[] | null {
  if (!ready() || !state.outcome) return null
  return buildPicks(state.outcome, qi, opts)
}

/** picks 卡片上方的来源说明 */
export function picksNote(): string {
  return renderPicksNote()
}

/** 代码那一步的标注 —— 分析走真实、代码仍走内置，这件事要如实写出来 */
export function codeNote(): string {
  if (!ready()) return ''
  return '<p class="src-note">说明：本步代码来自平台内置示例；分析部分（本研究由智能体生成）已按题面实际产出。</p>'
}

/** 产物抽屉里的真实文档；没有真实产物返回空串（抽屉回落到原有内容） */
export function liveDoc(type: string): string {
  if (type !== 'analysis' || !ready() || !state.outcome) return ''
  /* 整份文档，不按当前进度裁剪 —— 否则回头点早先那张卡会看到别的问题的分析 */
  return renderLiveDoc(state.outcome)
}

/** 产物路径清单，用于「重新生成」后的提示 */
export function artifactPaths(): string[] {
  return state.outcome?.artifacts ?? []
}

/** 供调试与自检：四问对齐情况 */
export function questionCount(): number {
  return Math.max(orderedTasks(state.outcome?.contract ?? null).length, state.outcome?.solutionMap?.routes?.length ?? 0)
}
