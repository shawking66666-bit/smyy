/**
 * 把「没人回答的中断」从后端线程上摘掉。
 *
 * ── 为什么非有这一步不可 ──────────────────────────────────────────────────
 * 平台框架（`AguiResumeCoordinator`）对 HITL 中断的契约是硬的：
 *   ① 线程上还挂着**未决**中断时，任何**不带 resume** 的 run 一律被拒 ——
 *      报 `Thread has unresolved interrupts; RunAgentInput.resume must address all of them`；
 *   ② 带 resume 时，`resume[]` 的 interruptId 集合必须与线程上的未决集合**精确相等**
 *      （少一条、多一条都拒，报 `resume does not match` 并列出差集）。
 * 而中断登记在框架的**进程内存**里（重启才清）。所以「用户取消 / 表单认不出 /
 * 连问太多次」这些**不提交**的收尾，如果不主动发一次 `status:'cancelled'` 的 resume
 * 把它消费掉，这条会话上**之后每一次 run 都会被拒** —— 用户看到的就是对话区一句
 * 英文报错 +「这次没有拿到分析结果」，右栏「闸门」里却什么都没有，无从下手。
 *
 * 取消是合法答案：框架 `validateResumeStatuses` 只接受 `resolved` / `cancelled` 两种。
 * 平台侧对 cancelled 的语义是「这个 external 工具的结果 = 用户没答」，模型据此
 * 收尾或换一种问法，不会再挂同一个中断。
 *
 * ⚠️ 只清「确定没人会答」的中断。右栏还画着的卡片（用户正准备提交）不在清理范围里 ——
 * 调用方负责判断，本模块只负责把给定的 id 准确地回答掉。
 */

import { parseAguiStream, runAgui } from '@/api/agui'
import { listLiveInterruptIds, listPendingInterrupts } from '@/api/formInterrupt'
import type { AguiResumeItem } from '@/types/agui'

/** 清理请求自己的超时：中断不是产物，不该陪着等十几分钟 */
const RELEASE_TIMEOUT_MS = 20_000

/** 取消一条中断时给框架的载荷（平台按 external 工具的结果处理） */
const CANCELLED_PAYLOAD = { approved: false }

/** 后端「线程上还有未决中断」的那句报错（两种形状：整体拒绝 / 差集不匹配） */
export function isUnresolvedInterruptsError(text: string): boolean {
  return /unresolved interrupts|resume does not match/i.test(text || '')
}

/** 给用户看的中文说法 —— 英文原文对用户没有可操作性 */
export const UNRESOLVED_HINT =
  '这条会话上还挂着一张没处理完的确认卡片（平台因此拒绝了新的请求）。' +
  '请到右栏「闸门」里把它提交或取消，再发一次；若右栏什么都没有，说明是上一次留下的残留，刷新页面重试即可。'

/** 把英文原文换成人话（其余原样带出） */
export function humanizeFailure(note: string): string {
  if (!note) return note
  if (isUnresolvedInterruptsError(note)) return UNRESOLVED_HINT
  return note
}

/** 中断的 id（v2 是 `id`，老版本是 `interruptId`） */
function idOf(item: { id?: string; interruptId?: string }): string {
  return (item.id || item.interruptId || '').trim()
}

/**
 * 这条线程上还没被回答的中断 id —— **两个来源取并集**。
 *
 * | 来源 | 是什么 | 缺点 |
 * |---|---|---|
 * | `GET /interrupts` | 框架 `pendingInterruptsByThread` 的**权威快照** | 后端 2026-10-12 才有，老后端 404 |
 * | `GET /form-interrupts` | 平台登记表（HITL 白名单 ∩ 框架映射） | **枚举不全**：框架持锁但登记表没有的中断永远看不到 |
 *
 * 只用登记表会漏（后端 2026-10-12 实测：主编没看到闸门卡片、直接发新消息即报
 * `Thread has unresolved interrupts`，而前端枚举为空、无法解锁）；只用快照则在不含
 * 该接口的旧后端上直接失效。故并集，且**各自独立兜错** —— 一个源失败不影响另一个，
 * 两个都失败才返回空数组（本函数是自愈路径，拿不到就什么都不做，绝不把正常流程拖下水）。
 */
export async function pendingInterruptIds(agentId: string, threadId: string): Promise<string[]> {
  if (!threadId) return []
  const [live, registered] = await Promise.all([
    listLiveInterruptIds(agentId, threadId).catch(() => [] as string[]),
    listPendingInterrupts(agentId, threadId)
      .then((list) => list.map(idOf).filter(Boolean))
      .catch(() => [] as string[]),
  ])
  return [...new Set([...live, ...registered])]
}

/**
 * 按 `status:'cancelled'` 把给定的中断全部回答掉，让线程回到「能正常发新 run」。
 *
 * 只求消费掉：**事件全部丢弃**（不渲染、不进对话区），失败也不抛 ——
 * 调用方拿返回值决定要不要提示用户。
 */
export async function releaseInterrupts(
  agentId: string,
  threadId: string,
  runId: string,
  interruptIds: string[],
): Promise<boolean> {
  const ids = [...new Set((interruptIds || []).map((s) => (s || '').trim()).filter(Boolean))]
  if (!threadId || !ids.length) return false
  const resume: AguiResumeItem[] = ids.map((interruptId) => ({
    interruptId,
    status: 'cancelled' as const,
    payload: CANCELLED_PAYLOAD,
  }))
  const ctl = new AbortController()
  const timer = window.setTimeout(() => ctl.abort(), RELEASE_TIMEOUT_MS)
  try {
    const res = await runAgui(
      agentId,
      {
        threadId,
        runId: runId || `release-${Date.now()}`,
        messages: [],
        resume,
      },
      ctl.signal,
    )
    await parseAguiStream(res, () => {}, ctl.signal)
    return true
  } catch {
    return false
  } finally {
    window.clearTimeout(timer)
  }
}

/**
 * 一步到位：查回这条线程上的**全部**未决中断并全部取消。
 * 返回清掉了几条（0 = 本来就没有 / 查不到）。
 */
export async function releasePendingInterrupts(
  agentId: string,
  threadId: string,
  runId = '',
): Promise<number> {
  const ids = await pendingInterruptIds(agentId, threadId)
  if (!ids.length) return 0
  await releaseInterrupts(agentId, threadId, runId, ids)
  return ids.length
}

/**
 * 按「要答的那一条 + 其余一并取消」拼 resume 列表。
 *
 * 用途：转录重建出来的闸门只对应**一张**卡片，可线程上未必只有这一条未决中断
 * （登记表回灌、超时重发都会留下第二条）。而框架要求 resume 集合与未决集合精确
 * 相等 —— 只答一条必然被拒。所以提交时把要答的那条按用户填的值 resolved，
 * 其余没有卡片可填的按 cancelled 一起交掉。
 *
 * @param answerId 用户真正答的那条；不在 live 里也算数（照旧发出去）
 * @param live     线程上的全部未决 id
 * @param payload  用户答案（`gatePayload(values)`）
 */
export function resumeCoveringAll(
  answerId: string,
  live: string[],
  payload: { output: string },
): AguiResumeItem[] {
  const ids = [...new Set([...(live || []), (answerId || '').trim()].filter(Boolean))]
  return ids.map((interruptId) => ({
    interruptId,
    status: interruptId === answerId ? ('resolved' as const) : ('cancelled' as const),
    payload: interruptId === answerId ? payload : CANCELLED_PAYLOAD,
  }))
}
