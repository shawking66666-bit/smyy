/**
 * 调智能体做「题目分析」，并把四个产物读回来
 *
 * 复用沙箱那一层（不重复造轮子）：
 *   api/agui.ts    —— AG-UI 的 SSE 客户端与纯函数解析器
 *   api/artifact.ts—— 产物树 / 内容读取
 *   config         —— agentId（数学建模解答助手）与模式开关
 *
 * 这条链只做一件事：把请求发出去、把产物收回来。**不做渲染、不碰 DOM**，
 * 这样它可以被单独跑（脚本里直接调），也不必担心样式问题。
 *
 * ⚠️ 产物路径不做 `artifacts/` 前缀硬编码：后端 artifacts-dir 是可配的，
 *    一律按「以 case_id 结尾的分段」去匹配树里的真实 path。
 */

import { parseAguiStream, runAgui } from '@/modules/sandbox/api/agui'
import { fetchArtifactContent, fetchArtifactTree } from '@/modules/sandbox/api/artifact'
import { AGENT_ID } from '@/modules/sandbox/config'
import type { AguiEvent } from '@/modules/sandbox/types/agui'
import type { ArtifactNode } from '@/modules/sandbox/types/sandbox'
import type {
  AnalysisOutcome,
  AnalysisResult,
  ProblemAnalysisRequest,
  ProblemContract,
  SolutionMap,
} from '@/modules/analysis/types'

/** 产物文件名（相对 case_id 目录） */
const FILE_RESULT = 'analysis_result.json'
const FILE_CONTRACT = 'truth/problem_contract.json'
const FILE_SOLUTION = 'truth/solution_map.json'
/**
 * 分析报告：**不写死版本号**。智能体按自己的修订节奏给 v1.0 / v1.1 …
 * （其 Skill 规定「当前版以 analysis_result.json.primary_artifacts 为准」，
 * 曾出现 v1.0 是首轮失败产物、v1.1 才是正确内容的情况）。
 * 这里只给目录与名字前缀，具体取哪一份见 pickReport()。
 */
const REPORT_DIR = 'analysis/'
const REPORT_PREFIX = 'analysis_v'

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}

/** 把产物树拍平成一维路径表（树形结构深浅不定，递归取叶子） */
export function flattenArtifacts(nodes: ArtifactNode[] | null | undefined): ArtifactNode[] {
  if (!Array.isArray(nodes)) return []
  const out: ArtifactNode[] = []
  const walk = (list: ArtifactNode[]): void => {
    for (const n of list) {
      if (!n) continue
      if (n.type === 'dir') {
        if (n.children) walk(n.children)
        continue
      }
      if (typeof n.path === 'string') out.push(n)
    }
  }
  walk(nodes)
  return out
}

const normPath = (p: string): string => p.replace(/\\/g, '/')

/**
 * 在产物树里找产物文件。两级匹配，宽严有序：
 *
 *   1. `.../{caseId}/<tail>` —— 精确，路径里真的带 case_id 分段
 *   2. `.../<tail>`         —— 回退，只认结尾
 *
 * 为什么必须有回退：case_id 是**调用方建议、智能体可以自行改写**的。
 * 「数学建模解答助手」按自己的口径生成 `YYYYMMDD_题目标识_短随机码`
 * （实测 `20260928_C_a7k3`，与站点注入的值并不相同），只认第一级会全盘落空。
 * 会话是一题一会话（threadId 按 caseId 分配），所以退到「按结尾认文件」不会串题。
 *
 * 同样不拼 `artifacts/` 前缀：后端 `artifacts-dir` 可配，且子会话产物在
 * 树里的前缀是 `<subSessionId>/artifacts/`，写死前缀必失配。
 */
export function findArtifactByTail(files: ArtifactNode[], caseId: string, tail: string): ArtifactNode | null {
  const want = `/${tail}`
  const exact = files.find((f) => normPath(f.path).endsWith(`/${caseId}${want}`))
  if (exact) return exact
  return files.find((f) => normPath(f.path).endsWith(want)) ?? null
}

/** 从 analysis_result.json 的 primary_artifacts 里取产物名（结构宽松，字符串或对象都吃） */
function primaryNames(result: AnalysisResult | null): string[] {
  const raw = isRecord(result) ? result['primary_artifacts'] : undefined
  if (!Array.isArray(raw)) return []
  return raw
    .map((x) => {
      if (typeof x === 'string') return x
      if (isRecord(x)) {
        const v = x['path'] ?? x['name'] ?? x['file']
        return typeof v === 'string' ? v : ''
      }
      return ''
    })
    .filter((s) => s.length > 0)
}

/**
 * 找分析报告那一份 Markdown。
 *
 * 优先级：
 *   1. `analysis_result.json.primary_artifacts` 点名的那个 —— 智能体自己的权威版本指针
 *   2. 会话里任意 `analysis/analysis_v*.md` —— 多个时取路径排序最后一个（版本号最大）
 *   3. 都没有 → null，上层按「只有 JSON、没有正文」降级展示
 */
export function pickReport(
  files: ArtifactNode[],
  caseId: string,
  result: AnalysisResult | null,
): ArtifactNode | null {
  for (const name of primaryNames(result)) {
    const hit = findArtifactByTail(files, caseId, name)
    if (hit) return hit
  }
  const candidates = files
    .filter((f) => {
      const t = normPath(f.path)
      const seg = t.slice(t.lastIndexOf('/') + 1)
      return t.includes(`/${REPORT_DIR}`) && seg.startsWith(REPORT_PREFIX) && seg.endsWith('.md')
    })
    .sort((a, b) => normPath(a.path).localeCompare(normPath(b.path)))
  return candidates.length ? candidates[candidates.length - 1] : null
}

/** 宽松解析 JSON —— 智能体可能给出带 ``` 围栏的文本 */
export function parseJsonLoose<T>(raw: string): T | null {
  if (!raw) return null
  let text = raw.trim()
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fence) text = fence[1].trim()
  try {
    return JSON.parse(text) as T
  } catch {
    // 没解析出来就当缺失 —— 上层会降级展示，不抛错
    return null
  }
}

/** 进度回调：让页面能显示「智能体在第几步」 */
export interface AnalysisProgress {
  /** 已收到的文本长度（近似进度感） */
  textLength: number
  /** 已发出的工具调用次数 */
  toolCalls: number
  /** 最近一次工具名 */
  lastTool: string
}

export interface RunAnalysisOptions {
  threadId: string
  runId: string
  /** 最长等待（毫秒）。超时按失败处理，由上层回落内置剧本 */
  timeoutMs?: number
  signal?: AbortSignal
  onProgress?: (p: AnalysisProgress) => void
}

/**
 * 把请求拼成给智能体的用户消息。
 *
 * 对接对象是 **smyy 自带的「数学建模解答助手」**——一个**总控型**智能体：
 * 它自己会派发「题目解析智能体」去做 S1，产物按它自己的
 * `mm-0-路径与会话隔离` / `mm-0-产物交接协议` 落盘。所以这条消息只给三样：
 *   1. 题面与附件清单（它的 S0 输入）
 *   2. 期望的产物名与目录（它的 S1 出口）
 *   3. 「附件内容没提供」这件事实（它的硬约束「缺件即停」明令不得用示例数据顶替）
 *
 * **不**替它定 case_id（它会按 `YYYYMMDD_题目标识_短随机码` 自编，站点靠文件名取产物），
 * 也**不**要它发闸门 —— 本站点是自动发起的一次 run，不是人机来回。
 */
export function buildAnalysisPrompt(req: ProblemAnalysisRequest): string {
  const attachLines = req.attachments.length
    ? req.attachments
        .map((a, i) => `${i + 1}. ${a.name}（attachment_id: ${a.attachment_id}，本次未随请求提供内容）`)
        .join('\n')
    : '（本题没有附件）'
  return [
    '这是一道数学建模赛题，请做**题目分析**（S1 阶段）：题目契约、子问题依赖与模型路线。',
    '',
    '## 题面',
    req.problem.text,
    '',
    '## 附件清单（只有名字，内容未随本次请求提供）',
    attachLines,
    '',
    '## 本次的边界',
    '- 只做题意分析与建模路线，**不求解、不写代码、不生成动画**。',
    '- 附件内容没有提供：按你的规范如实记为未读取／缺件，**不要**用示意数据顶替。',
    '- 本次由站点自动发起，**不需要发闸门表单**；确有需要用户拍板的事，写进产物里说明即可。',
    '',
    '## 期望产物（放在你会话空间的 `artifacts/<case_id>/` 下）',
    '- `analysis/analysis_v1.0.md`（版本号按你的修订节奏）',
    '- `truth/problem_contract.json`',
    '- `truth/solution_map.json`',
    '- `analysis_result.json`（含 `primary_artifacts` 权威版本指针）',
    '',
    '## 关于 case_id',
    `建议用 \`${req.case_id}\`；你按自己的命名规范另起也可以 —— 站点按产物文件名取，不依赖这个值。`,
    '',
    '## 结构化请求',
    '```json',
    JSON.stringify(req, null, 2),
    '```',
  ].join('\n')
}

/** 从 SSE 事件里取工具名（不同版本字段名有差异，挨个试） */
function toolNameOf(ev: AguiEvent): string {
  const candidates = ['toolCallName', 'toolName', 'name']
  for (const k of candidates) {
    const v = ev[k]
    if (typeof v === 'string' && v) return v
  }
  const meta = ev['metadata']
  if (isRecord(meta) && typeof meta['toolName'] === 'string') return meta['toolName'] as string
  return ''
}

/**
 * 跑一次分析：发请求 → 读流 → 收产物。
 *
 * 失败（网络、401、超时、产物全缺）一律返回 `status: 'BLOCKED'` 的结果，
 * **不抛错** —— 调用方（站点那条对话）拿到 BLOCKED 就回落内置剧本，
 * 不需要再写 try/catch，也就不会因为一个异常把整页弄崩。
 */
export async function runProblemAnalysis(
  req: ProblemAnalysisRequest,
  opts: RunAnalysisOptions,
): Promise<AnalysisOutcome> {
  const caseId = req.case_id
  const timeoutMs = opts.timeoutMs ?? 8 * 60 * 1000

  const empty: AnalysisOutcome = {
    status: 'BLOCKED',
    caseId,
    contract: null,
    solutionMap: null,
    result: null,
    report: '',
    replyText: '',
    artifacts: [],
  }

  const ctl = new AbortController()
  const onOuterAbort = (): void => ctl.abort()
  opts.signal?.addEventListener('abort', onOuterAbort, { once: true })
  const timer = window.setTimeout(() => ctl.abort(), timeoutMs)

  let text = ''
  let toolCalls = 0
  let lastTool = ''
  let interrupted = false

  try {
    const res = await runAgui(
      AGENT_ID,
      {
        threadId: opts.threadId,
        runId: opts.runId,
        // id 不是可选项：后端 RunAgentInput 反序列化缺 id 直接 400
        messages: [{ id: `u-${opts.runId}`, role: 'user', content: buildAnalysisPrompt(req) }],
      },
      ctl.signal,
    )

    await parseAguiStream(
      res,
      (ev) => {
        const type = String(ev['type'] ?? '')
        if (/TEXT_MESSAGE_CONTENT/i.test(type)) {
          const delta = typeof ev['delta'] === 'string' ? ev['delta'] : ''
          if (delta) text += delta
        }
        if (/TOOL_CALL_START|TOOL_CALL_ARGS/i.test(type)) {
          if (/TOOL_CALL_START/i.test(type)) toolCalls += 1
          const n = toolNameOf(ev)
          if (n) lastTool = n
        }
        if (/RUN_FINISHED/i.test(type)) {
          const outcome = ev['outcome']
          if (isRecord(outcome) && outcome['type'] === 'interrupt') interrupted = true
        }
        opts.onProgress?.({ textLength: text.length, toolCalls, lastTool })
      },
      ctl.signal,
    )
  } catch {
    // 网络 / 401 / 超时：按失败回落，不把异常抛给页面
    window.clearTimeout(timer)
    opts.signal?.removeEventListener('abort', onOuterAbort)
    return { ...empty, replyText: text }
  } finally {
    window.clearTimeout(timer)
    opts.signal?.removeEventListener('abort', onOuterAbort)
  }

  /* ── 收产物 ───────────────────────────────────────────────── */
  const artifacts: string[] = []
  let contract: ProblemContract | null = null
  let solutionMap: SolutionMap | null = null
  let result: AnalysisResult | null = null
  let report = ''

  try {
    const tree = await fetchArtifactTree(AGENT_ID, opts.threadId)
    const files = flattenArtifacts(tree)
    const read = async (tail: string): Promise<string> => {
      const node = findArtifactByTail(files, caseId, tail)
      if (!node) return ''
      try {
        const got = await fetchArtifactContent(AGENT_ID, opts.threadId, node.path)
        artifacts.push(node.path)
        return got?.content ?? ''
      } catch {
        // 单个文件读不到不算整次失败 —— 其余产物照用
        return ''
      }
    }

    const rawContract = await read(FILE_CONTRACT)
    const rawSolution = await read(FILE_SOLUTION)
    const rawResult = await read(FILE_RESULT)

    contract = parseJsonLoose<ProblemContract>(rawContract)
    solutionMap = parseJsonLoose<SolutionMap>(rawSolution)
    result = parseJsonLoose<AnalysisResult>(rawResult)

    /* 报告文件名带版本号，得先拿到 analysis_result.json 才知道取哪一份 */
    const reportNode = pickReport(files, caseId, result)
    if (reportNode) {
      try {
        const got = await fetchArtifactContent(AGENT_ID, opts.threadId, reportNode.path)
        report = got?.content ?? ''
        if (report) artifacts.push(reportNode.path)
      } catch {
        // 正文读不到不算整次失败 —— JSON 契约还在，上层照样能渲染
        report = ''
      }
    }
  } catch {
    // 产物层不可用：只要流里有文本，就按 PARTIAL 交回去，至少不空手
  }

  const hasAny = !!(contract || solutionMap || result || report)
  let status: AnalysisOutcome['status'] = 'BLOCKED'
  if (result?.status === 'COMPLETED') status = 'COMPLETED'
  else if (result?.status === 'PARTIAL') status = 'PARTIAL'
  // FAILED 与 BLOCKED 一律按「没做成」处理：即便捡到零散产物，也不宣称完成
  else if (result?.status === 'BLOCKED' || result?.status === 'FAILED') status = 'BLOCKED'
  else if (hasAny || text) status = hasAny ? 'PARTIAL' : 'BLOCKED'

  // 中断没被处理掉时不能宣称完成 —— 那是「等用户确认」，不是「分析完了」
  if (interrupted && status === 'COMPLETED') status = 'PARTIAL'

  return { status, caseId, contract, solutionMap, result, report, replyText: text, artifacts }
}
