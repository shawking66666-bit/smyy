/**
 * 「数模动画生成助手」并行通道：站点自动发起 + 自动应答闸门 + 增量收动画产物
 *
 * 与 `@/api/animRun`（解答助手自派的 S2）不同，这条通道对接的是**另一个独立
 * 智能体**（workspace/agents/数模动画生成助手）：它与解答助手同时被叫起来，
 * 各跑各的会话。它自带完整动画流水线（盘点 → scene_map → 渲染分档 HTML →
 * 静态验收），产物落在**它自己会话**的 `animation/*.html`。
 *
 * 两个关键差异：
 *   1. **闸门自动应答**：它的状态机里有两道闸门（结构确认 / 交付确认）。站点
 *      是无人值守的自动发起，run 一挂起就按「全局+每问一档 / 只用文本层 / 通过」
 *      自动续跑 —— 不弹表单、不等用户。
 *   2. **产物边跑边收**：总控派发子智能体后本轮 SSE 就会关掉（异步编排），真正
 *      的完成信号是产物树里陆续出现的 `animation/*.html`。这里只提供收集函数，
 *      轮询节奏由 `stores/animation` 驱动 —— 每出一档，右栏就多一张演示。
 *
 * 这条链只做「发请求、收产物」，不渲染、不碰 DOM。
 */

import { extractInterrupts, parseAguiStream, runAgui, userMessage, runEventError } from '@/api/agui'
import { fetchArtifactContent, fetchArtifactTree } from '@/api/artifact'
import { flattenArtifacts } from '@/api/analysisRun'
import { collectAnimationPaths } from '@/api/animRun'
import { listPendingInterrupts } from '@/api/formInterrupt'
import { gateFromInterrupts, gatePayload, type GateSpec } from '@/utils/analysis/gate'
import { createUuid } from '@/utils/uuid'
import { ANIM_AGENT_ID } from '@/config'
import type { AguiEvent, AguiInterrupt } from '@/types/agui'
import type { RealAnimation } from '@/api/animRun'

/** 一次动画生成的题面输入（与解答助手那份题面同源） */
export interface AnimAgentRequest {
  /** 站点会话键，仅作建议值 —— 智能体按自己的规范另编 case_id */
  case_id: string
  title: string
  /** 题面全文（本会话没有 PDF 上传通道，题面靠它承担） */
  text: string
  /** 附件只有名字、内容未随请求提供 */
  attachments: { name: string }[]
}

export interface AnimAgentProgress {
  textLength: number
  toolCalls: number
  lastTool: string
}

export interface AnimAgentRunOptions {
  threadId: string
  runId: string
  req: AnimAgentRequest
  signal?: AbortSignal
  onProgress?: (p: AnimAgentProgress) => void
}

export interface AnimAgentRunResult {
  /** 流是否正常走完（含闸门被自动应答）；false 时 failureNote 说明原因 */
  ok: boolean
  replyText: string
  failureNote?: string
}

/** 自动应答闸门的次数上限（它的状态机正常就两道，留余量） */
const MAX_GATES = 6

/**
 * S0 请求 → 给动画智能体的用户消息。
 *
 * 它的硬约束是「缺输入即停」，所以消息必须把两件事说死：
 * 题面全文就在这里（没有 PDF 是常态不是缺件）、附件没内容要标示意 ——
 * 否则它会按自己的规矩回 NEEDS_INPUT 然后停住，动画就永远不会来。
 */
export function buildAnimAgentPrompt(req: AnimAgentRequest): string {
  return [
    '这是站点「数模演易」**自动发起**的一次动画生成请求：同一道题正在解答助手的会话里并行分析，用户不会在这个会话里打字，请按下面的既定口径一路推进到交付。',
    '',
    '## 题面（全文如下 —— 本会话没有 PDF 上传通道，这段文本就是题目输入，不要因缺 PDF 停下）',
    req.text?.trim() || `（题面标题：${req.title}）`,
    '',
    '## 附件',
    req.attachments.length
      ? req.attachments.map((a, i) => `${i + 1}. ${a.name}（只有名字，内容未随本请求提供）`).join('\n')
      : '（本题没有附件）',
    '附件内容拿不到：图表数组引用不到真实数据时，按你的规范标注示意或省略该图表，**不要编造数据**，也不要因此输出 NEEDS_INPUT。',
    '',
    '## 已确认的执行口径（相当于结构闸门已通过，不要再问）',
    '- 档数方案：**全局问题分析 1 档 + 每问一档**（档数按题面问数定）。',
    '- 页码图：**只用文本层**（本会话没有可读的 PDF 页码图）。',
    '- 全程**不要发闸门 / 表单**：确需拍板的事项按上面的既定口径推进，并把选择理由写进产物说明。',
    '',
    '## 期望产物（放在你会话空间的 `artifacts/<case_id>/` 下）',
    '- `analysis/scene_map.json`',
    '- `animation/NN_*.html`（**文件名带序号前缀**：第一档固定「全局问题分析」，之后每问一档按问题顺序编号）',
    '- `qa/qa_animation.json`',
    '',
    '## 关于 case_id',
    `建议用 \`${req.case_id}\`；你按自己的命名规范另起也可以 —— 站点按产物文件名取，不依赖这个值。`,
    '',
    '## 结构化请求',
    '```json',
    JSON.stringify({ case_id: req.case_id, title: req.title, source: 'site-auto-parallel' }, null, 2),
    '```',
  ].join('\n')
}

/**
 * 一张挂起闸门 → 自动应答值。
 *
 * 关键词匹配按它的闸门规范来：档数方案认「全局」、页码图认「文本层」、
 * 审批（ui_gate 的 decision）认「通过」。认不出就取第一个候选 ——
 * 宁可按推荐默认值往前走，也不能把 run 永远挂在表单上。
 */
export function autoGateValues(gate: GateSpec | null): Record<string, unknown> {
  const values: Record<string, unknown> = {}
  if (!gate) return values
  for (const f of gate.fields) {
    const hay = `${f.key} ${f.label}`
    if (f.kind === 'radio-group' || f.kind === 'select') {
      const pick =
        f.options.find((o) => /通过/.test(o) && !/不通过|未通过/.test(o)) ||
        (/(档数|档位|结构)/.test(hay) ? f.options.find((o) => /全局/.test(o)) : undefined) ||
        (/(页码|图层)/.test(hay) ? f.options.find((o) => /文本层|文本/.test(o)) : undefined) ||
        f.options[0]
      if (pick != null) values[f.key] = pick
    } else if (f.kind === 'checkbox-group') {
      const hit = f.options.find((o) => /全局/.test(o))
      values[f.key] = hit ? [hit] : f.options.length ? [f.options[0]] : []
    } else if (f.kind === 'number') {
      values[f.key] = f.initialValue ?? f.min ?? 0
    } else {
      values[f.key] =
        typeof f.initialValue === 'string' && f.initialValue
          ? f.initialValue
          : /反馈|意见/.test(hay)
            ? '站点自动确认：按既定口径（全局+每问一档、只用文本层）推进'
            : ''
    }
  }
  return values
}

/** 从 SSE 事件里取工具名（与 analysisRun 同款，字段名有版本差异） */
function toolNameOf(ev: AguiEvent): string {
  const candidates = ['toolCallName', 'toolName', 'name']
  for (const k of candidates) {
    const v = ev[k]
    if (typeof v === 'string' && v) return v
  }
  const meta = ev['metadata']
  if (meta && typeof meta === 'object' && !Array.isArray(meta)) {
    const n = (meta as Record<string, unknown>)['toolName']
    if (typeof n === 'string') return n
  }
  return ''
}

/**
 * 跑一次动画智能体：发请求 → 读流 → 闸门自动应答续跑，直到流正常关闭。
 *
 * 注意：流关闭 ≠ 活干完。它派发子智能体后本轮就会收尾，真正的产物要靠
 * `collectAgentAnimations` 轮询 —— 本函数只保证「请求发出去了、闸门没挂住」。
 */
export async function runAnimationAgent(opts: AnimAgentRunOptions): Promise<AnimAgentRunResult> {
  const ctl = new AbortController()
  const onOuterAbort = (): void => ctl.abort()
  opts.signal?.addEventListener('abort', onOuterAbort, { once: true })
  if (opts.signal?.aborted) ctl.abort()

  let text = ''
  let toolCalls = 0
  let lastTool = ''
  let streamError = ''
  const onEvent = (ev: AguiEvent): void => {
    const type = String(ev['type'] ?? '')
    if (/TEXT_MESSAGE_CONTENT/i.test(type)) {
      const delta = typeof ev['delta'] === 'string' ? ev['delta'] : ''
      if (delta) text += delta
    }
    if (/TOOL_CALL_START/i.test(type)) toolCalls += 1
    const n = toolNameOf(ev)
    if (n) lastTool = n
    streamError ||= runEventError(ev)
    opts.onProgress?.({ textLength: text.length, toolCalls, lastTool })
  }

  let failureNote = ''
  let pending: AguiInterrupt[] = []
  let interrupted = false
  let finished = false

  try {
    const first = await runAgui(
      ANIM_AGENT_ID,
      {
        threadId: opts.threadId,
        runId: opts.runId,
        // id 不是可选项：后端 RunAgentInput 反序列化缺 id 直接 400
        messages: [userMessage(`u-${opts.runId}`, buildAnimAgentPrompt(opts.req))],
      },
      ctl.signal,
    )
    await parseAguiStream(first, (ev) => {
      const type = String(ev['type'] ?? '')
      if (type === 'RUN_FINISHED') {
        finished = true
        const outcome = ev['outcome']
        if (outcome && typeof outcome === 'object' && (outcome as Record<string, unknown>)['type'] === 'interrupt') {
          interrupted = true
        }
      }
      const forms = extractInterrupts(ev)
      if (forms.length) {
        pending = forms
        interrupted = true
      }
      onEvent(ev)
    }, ctl.signal)

    // 闸门循环：挂起 → 自动应答 → 同一 (threadId, runId) 续跑
    let gateCount = 0
    while (interrupted && finished && !streamError && !ctl.signal.aborted && gateCount < MAX_GATES) {
      gateCount += 1
      const gate = gateFromInterrupts(pending)
      const values = autoGateValues(gate)
      // 站点无人值守：不往待确认存储登记副本（没有 UI 会显示它），直接应答续跑
      const resume = pending
        .map((it) => ({
          interruptId: (it.id || it.interruptId || '').trim(),
          status: 'resolved' as const,
          payload: gatePayload(values),
        }))
        .filter((r) => !!r.interruptId)
      if (!resume.length) {
        failureNote = '动画智能体要人工确认，但没有给出可自动应答的表单'
        break
      }
      interrupted = false
      pending = []
      finished = false
      const next = await runAgui(
        ANIM_AGENT_ID,
        { threadId: opts.threadId, runId: opts.runId, messages: [], resume },
        ctl.signal,
      )
      await parseAguiStream(next, (ev) => {
        const type = String(ev['type'] ?? '')
        if (type === 'RUN_FINISHED') {
          finished = true
          const outcome = ev['outcome']
          if (outcome && typeof outcome === 'object' && (outcome as Record<string, unknown>)['type'] === 'interrupt') {
            interrupted = true
          }
        }
        const forms = extractInterrupts(ev)
        if (forms.length) {
          pending = forms
          interrupted = true
        }
        onEvent(ev)
      }, ctl.signal)
    }
    if (interrupted && !failureNote) failureNote = '动画智能体连续多次等待确认，已停止自动应答'
  } catch (e) {
    failureNote = streamError ||
      (ctl.signal.aborted ? '动画通道调用已取消' : e instanceof Error ? e.message : '动画通道调用失败')
  } finally {
    opts.signal?.removeEventListener('abort', onOuterAbort)
  }

  if (streamError && !failureNote) failureNote = streamError
  return { ok: !failureNote && !ctl.signal.aborted, replyText: text, failureNote: failureNote || undefined }
}

const normPath = (p: string): string => p.replace(/\\/g, '/')
const fileNameOf = (p: string): string => normPath(p).slice(normPath(p).lastIndexOf('/') + 1)

/** `02_问题一分析.html` → 「问题一分析」 */
function titleFromFileName(name: string): string {
  return name.replace(/\.html?$/i, '').replace(/^\d+[_-]/, '') || '分析动画'
}

/**
 * 收集动画智能体当前已落盘的动画档位（增量口径：`since` 之前的忽略）。
 *
 * 与 animRun.collectAnimations 的差别只在会话归属（它自己的 agentId/threadId）；
 * 排序、命名、容错口径完全一致 —— 序号前缀即站点步骤号（0=全局，1..=问题一…）。
 * `qaReady` = 验收报告已落盘：这是它整条流水线的收尾产物，比「流关没关」可靠 ——
 * 总控派发子智能体后本轮流就关了，真正的完成信号在这里。
 */
export async function collectAgentAnimations(
  threadId: string,
  since = 0,
): Promise<{ anims: RealAnimation[]; paths: string[]; qaReady: boolean }> {
  let files: ReturnType<typeof flattenArtifacts> = []
  try {
    files = flattenArtifacts(await fetchArtifactTree(ANIM_AGENT_ID, threadId))
  } catch {
    return { anims: [], paths: [], qaReady: false }
  }
  const fresh = files.filter((f) => !since || (f.updatedAt != null && f.updatedAt >= since))
  const paths = collectAnimationPaths(fresh)
  const qaReady = files.some((f) => normPath(f.path).endsWith('/qa/qa_animation.json'))

  const anims: RealAnimation[] = []
  for (let i = 0; i < paths.length; i += 1) {
    const path = paths[i]
    let html = ''
    try {
      html = (await fetchArtifactContent(ANIM_AGENT_ID, threadId, path))?.content ?? ''
    } catch {
      html = ''
    }
    if (!html) continue
    anims.push({
      k: String(i),
      title: titleFromFileName(fileNameOf(path)),
      sub: '动画生成助手按题面生成',
      html,
      path,
    })
  }
  return { anims, paths, qaReady }
}

/**
 * 自动应答「唤醒后」挂起的闸门。
 *
 * 背景：总控在闸门 1 之后派发子智能体，本轮流就关了；子智能体跑完平台唤醒它
 * 继续走交付确认（闸门 2）—— 那个中断发生时**没有任何人在读流**，只会躺在
 * 平台的 form-interrupts 待确认存储里。这里每轮轮询时看一眼，有就自动应答。
 *
 * 已应答过的 interruptId 记在集合里，防止平台侧条目没清掉导致重复 resume。
 */
export async function autoResolvePendingGates(
  threadId: string,
  resolved: Set<string>,
): Promise<void> {
  let items: Awaited<ReturnType<typeof listPendingInterrupts>> = []
  try {
    items = await listPendingInterrupts(ANIM_AGENT_ID, threadId)
  } catch {
    return
  }
  const fresh = items.filter((it) => {
    const id = (it.id || it.interruptId || '').trim()
    return id && !resolved.has(id)
  })
  if (!fresh.length) return
  const gate = gateFromInterrupts(fresh)
  const values = autoGateValues(gate)
  const runId = fresh.find((it) => it.metadata?.runId)?.metadata?.runId
  for (const it of fresh) {
    const id = (it.id || it.interruptId || '').trim()
    resolved.add(id)
  }
  try {
    await runAgui(
      ANIM_AGENT_ID,
      {
        threadId,
        runId: typeof runId === 'string' && runId ? runId : `run-anim-resume-${createUuid()}`,
        messages: [],
        resume: fresh.map((it) => ({
          interruptId: (it.id || it.interruptId || '').trim(),
          status: 'resolved' as const,
          payload: gatePayload(values),
        })),
      },
      undefined,
    )
  } catch {
    /* 应答失败下一轮再试（interruptId 已记入集合的除外） */
  }
}
