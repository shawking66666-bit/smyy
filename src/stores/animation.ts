import { createUuid } from '@/utils/uuid'
/**
 * 「可视化演示」并行通道的状态机（对接独立的「数模动画生成助手」）
 *
 * 与旧版（解答助手跑完 S1 再自派动画子智能体）的关键差别：
 *   - **并行**：解答助手一开始跑，本通道同时被叫起来 —— 不等 S1 done。
 *     动画智能体自带完整流水线，题面直接从站点请求里拿。
 *   - **增量**：它的 `animation/*.html` 是逐档落盘的（全局档最先出）。
 *     这里边跑边收，每出一档就通知订阅者 —— 工作台右栏「解答做到哪一步，
 *     右边就出哪一步的演示」靠的就是这份增量列表。
 *   - **独立会话**：threadId 走本模块自己的映射（`smyy.anim_thread_map`），
 *     与解答助手的会话分叉 —— 两个智能体互不读对方的产物。
 *
 * 失败语义：不抛错。失败一律落 'failed' + 原因，由右栏/浮窗如实显示，
 * 绝不回落内置演示冒充真实结果。
 */

import type { CaseRef } from '@/stores/analysis'
import { autoResolvePendingGates, collectAgentAnimations, runAnimationAgent } from '@/api/animAgent'
import type { AnimAgentProgress } from '@/api/animAgent'
import type { RealAnimation } from '@/api/animRun'

export type AnimationStatus = 'idle' | 'running' | 'done' | 'failed'
export type { RealAnimation } from '@/api/animRun'
export type { AnimAgentProgress } from '@/api/animAgent'

/**
 * 最长等待（毫秒）。动画流水线 = 盘点 + scene_map + 逐档渲染 + 验收，
 * 实测量级与 S1 相当，给同样的 40 分钟；到点按失败收尾（后台可能仍在跑）。
 */
const MAX_WAIT_MS = 40 * 60 * 1000

/** 两次「看产物」之间的间隔。收产物是轻请求（一棵产物树），10 秒足够跟手 */
const POLL_MS = 10 * 1000

const state = {
  current: null as CaseRef | null,
  status: 'idle' as AnimationStatus,
  anims: [] as RealAnimation[],
  failure: '',
  progress: { textLength: 0, toolCalls: 0, lastTool: '' } as AnimAgentProgress,
  startedAt: 0,
  /** 流是否已经关掉（关掉只说明本轮结束，完成与否看验收产物） */
  streamDone: false,
  inflight: null as Promise<void> | null,
  controller: null as AbortController | null,
  generation: 0,
  listeners: [] as (() => void)[],
}

export function status(): AnimationStatus {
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
  const bits = [`已用时 ${secs} 秒`, `已出 ${state.anims.length} 档`]
  if (state.progress.toolCalls) bits.push(`工具调用 ${state.progress.toolCalls} 次`)
  if (state.progress.lastTool) bits.push(`最近：${state.progress.lastTool}`)
  return bits.join(' · ')
}

/** 当前已收到的档位（running 期间也在长）——右栏「边跑边出」读这里 */
export function knownAnims(): RealAnimation[] {
  return state.anims
}

/** 档位有新增时通知订阅者（右栏重画、登记进全屏列表） */
export function onUpdate(cb: () => void): () => void {
  state.listeners.push(cb)
  return () => {
    state.listeners = state.listeners.filter((x) => x !== cb)
  }
}

function notify(): void {
  for (const cb of [...state.listeners]) {
    try {
      cb()
    } catch {
      /* 订阅者出错不拖垮通道 */
    }
  }
}

/** 动画全部就绪时返回档位列表；未就绪返回 null（兼容旧调用方） */
export function takeAnims(): RealAnimation[] | null {
  return state.status === 'done' && state.anims.length ? state.anims : null
}

/** 清掉结果（重新开始一道题时由桥接层调用） */
export function reset(): void {
  state.generation += 1
  state.controller?.abort()
  state.controller = null
  state.status = 'idle'
  state.anims = []
  state.failure = ''
  state.progress = { textLength: 0, toolCalls: 0, lastTool: '' }
  state.current = null
  state.streamDone = false
  state.inflight = null
}

/* ── 动画会话映射（与解答助手的会话分叉，但同样按登录用户隔离） ─────────── */

const THREAD_KEY = 'smyy.anim_thread_map'

function threadKey(): string {
  try {
    const uid = localStorage.getItem('user_id')
    return uid ? `${THREAD_KEY}.${uid}` : THREAD_KEY
  } catch {
    return THREAD_KEY
  }
}

function readMap(): Record<string, string> {
  try {
    const raw = localStorage.getItem(threadKey())
    const parsed = raw ? (JSON.parse(raw) as unknown) : null
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, string>
  } catch {
    // 坏掉就重建
  }
  return {}
}

/** 前缀必须是 main-：后端按它识别「前端新建的会话」 */
function animThreadIdOf(caseId: string): string {
  const map = readMap()
  if (map[caseId]) return map[caseId]
  const tid = `main-${createUuid()}`
  try {
    localStorage.setItem(threadKey(), JSON.stringify({ ...map, [caseId]: tid }))
  } catch {
    // 隐私模式：本次会话仍能用，只是刷新后换会话
  }
  return tid
}

/**
 * 发起一次动画生成（幂等，后台并行）。
 *
 * - 正在跑 → 复用同一个 promise，不会并发起两次
 * - 同一道题已经有结果 → 什么都不做
 * - 之前失败过 → 允许重试（右栏的「重试」走这里）
 */
export function start(ref: CaseRef): Promise<void> {
  if (state.status === 'running' && state.inflight) return state.inflight
  if (state.status === 'done' && state.current?.caseId === ref.caseId) return Promise.resolve()

  state.current = ref
  state.status = 'running'
  state.failure = ''
  state.progress = { textLength: 0, toolCalls: 0, lastTool: '' }
  state.streamDone = false
  state.startedAt = Date.now()

  const threadId = animThreadIdOf(ref.caseId)
  const runId = `run-anim-agent-${createUuid()}`
  const since = Date.now() - 2000
  const generation = ++state.generation
  const controller = new AbortController()
  state.controller = controller

  const alive = (): boolean => state.generation === generation && !controller.signal.aborted

  /* 边跑边收：每轮把新落盘的档位并进来。k（站点步骤号）不能按当轮收集序号定 ——
     那样先到的档占错位、后到的档会撞号。统一按文件路径全序排好再重编 k，
     与 collectAgentAnimations 的排序口径（文件名序号前缀）一致。 */
  const pathRank = (p: string): number => {
    const name = p.replace(/\\/g, '/').split('/').pop() ?? ''
    const n = Number(name.match(/^(\d+)/)?.[1] ?? 'NaN')
    return Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER
  }
  const merge = (anims: RealAnimation[]): boolean => {
    let added = false
    for (const a of anims) {
      if (state.anims.some((x) => x.path === a.path)) continue
      state.anims.push(a)
      added = true
    }
    if (added) {
      state.anims.sort((x, y) => pathRank(x.path) - pathRank(y.path) || x.path.localeCompare(y.path))
      state.anims.forEach((a, i) => {
        a.k = String(i)
      })
    }
    return added
  }

  const poller = (async () => {
    let idleRounds = 0
    const gateResolved = new Set<string>()
    for (;;) {
      await new Promise((r) => window.setTimeout(r, POLL_MS))
      if (!alive()) return
      // 唤醒后的交付确认（闸门 2）没人读流，轮询时顺手自动应答
      await autoResolvePendingGates(threadId, gateResolved).catch(() => undefined)
      let qaReady = false
      try {
        const got = await collectAgentAnimations(threadId, since)
        qaReady = got.qaReady
        if (merge(got.anims)) {
          idleRounds = 0
          state.failure = ''
          notify()
        } else {
          idleRounds += 1
        }
      } catch {
        idleRounds += 1
      }
      // 完成判据是**验收报告落盘**（它的流水线收尾产物），不是流关没关 ——
      // 总控派发子智能体后本轮流就关了，渲染要再跑十几分钟
      if (qaReady) {
        if (state.anims.length) {
          state.status = 'done'
          state.failure = ''
        } else if (Date.now() - state.startedAt > 3 * 60 * 1000) {
          state.status = 'failed'
          state.failure = state.failure || '动画流水线走到了验收，但没有产出任何动画档位'
        }
        notify()
        return
      }
      // 流已关但什么都没出：再宽限 3 分钟（后台可能仍在跑），到点如实报失败
      if (state.streamDone && !state.anims.length && state.failure &&
        Date.now() - state.startedAt > 3 * 60 * 1000) {
        state.status = 'failed'
        notify()
        return
      }
      if (state.startedAt && Date.now() - state.startedAt > MAX_WAIT_MS) {
        state.status = 'failed'
        state.failure = state.anims.length
          ? '等待超时：已收到的档位保留，后续档位可能没有生成完'
          : '等待动画产物超时，后台可能仍在运行'
        notify()
        return
      }
    }
  })()

  const run = runAnimationAgent({
    threadId,
    runId,
    req: {
      case_id: ref.caseId,
      title: ref.title,
      text: ref.text,
      attachments: ref.attachments.map((a) => ({ name: a.name })),
    },
    signal: controller.signal,
    onProgress: (p: AnimAgentProgress) => {
      if (!alive()) return
      state.progress = p
    },
  })
    .then((outcome) => {
      if (!alive()) return
      if (outcome.ok) {
        state.streamDone = true
        return
      }
      // 并发被拒：同一动画会话已有活跃 run（多半是刷新前发起的那次还在后台跑）
      // → 不当失败，streamDone 保持 false，继续按「后台在跑」轮询产物
      if (/正在执行|已在执行|已有.{0,6}任务|concurrent/i.test(outcome.failureNote || '')) {
        state.progress = { ...state.progress, lastTool: '等待后台动画任务' }
        return
      }
      // 真失败：原因如实记下；已收到的档位保留，收尾交给轮询判据
      state.streamDone = true
      state.failure = outcome.failureNote || '动画通道没有返回可用的结果'
      notify()
    })
    .catch((e: unknown) => {
      if (!alive()) return
      state.streamDone = true
      if (!state.anims.length) {
        state.status = 'failed'
        state.failure = e instanceof Error ? e.message : '动画通道调用失败'
        notify()
      }
    })

  state.inflight = Promise.allSettled([run, poller]).then(() => {
    if (!alive()) return
    state.controller = null
    state.inflight = null
  })
  return state.inflight
}

/**
 * 刷新后用动画智能体会话里已有的产物接回，避免重跑一次模型。
 * 会话里没有动画产物（或后端不可用）返回 false，由调用方决定是否重跑。
 */
export async function reuse(ref: CaseRef): Promise<boolean> {
  if (state.status === 'running') return false
  try {
    const threadId = animThreadIdOf(ref.caseId)
    const { anims } = await collectAgentAnimations(threadId)
    if (!anims.length) return false
    state.current = ref
    state.anims = anims
    state.status = 'done'
    state.failure = ''
    notify()
    return true
  } catch {
    return false
  }
}
