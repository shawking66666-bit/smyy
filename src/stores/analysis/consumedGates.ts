import { taskScope } from '@/stores/taskScope'
import { gateToolCallId } from '@/utils/analysis/gate'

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
export const consumedGates = new Map<string, Set<string>>()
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
export function markGateConsumed(threadId: string, interruptId: string): void {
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

export function unmarkGateConsumed(threadId: string, interruptId: string): void {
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
export function gateConsumed(threadId: string, ...ids: string[]): boolean {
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
