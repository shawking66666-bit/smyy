/**
 * 「可视化演示」通道的状态机（对接**同一个**智能体、**同一个**会话的 S2 阶段）
 *
 * 2026-10-13 改口径：动画不再走「独立的数模动画生成助手」（现役 java 后端里根本
 * 没有这个 agent，旧链路必然报 `Agent not found: bfd1e86e-…`）。按 10-10 的合并口径，
 * 动画能力在 `数学建模解答助手` 的 `skills/mm-2-*` 里 —— 所以这条链现在是：
 *
 *   同一 agentId（`AGENT_ID`）+ **S1 的同一个 threadId**（`threadIdOf`）
 *   → 发 S2 请求（`buildAnimationPrompt`：派发「分析动画智能体」）
 *   → 产物落在同一会话空间的 `artifacts/<case_id>/animation/*.html`
 *
 * 三条硬约束（都踩过）：
 *   1. **会话必须与 S1 同一条**：智能体只能在本会话空间内按相对路径读到 S1 的
 *      分析产物（`analysis_result.json` / `truth/*`）。自己另开映射＝会话分叉，
 *      S2 进去也读不到上游，产物不会对。故只经 `threadIdOf` 取，不再自建映射。
 *   2. **闸门 1 必须被消费掉才发 run**：S1 收尾时智能体会挂 `ui_form_advanced`
 *      （分析与模型确认）。框架对「线程上还有未决中断」的**裸 run** 一律拒
 *      （`Thread has unresolved interrupts…`）。而且这道闸门按契约**必须真人提交**
 *      ——这里绝不自动应答。所以发 S2 前先查 `pendingInterruptIds`：有未决中断
 *      就只显示「等你确认」，等它被消费掉再发。
 *   3. **流关闭 ≠ 活干完**：总控把 S2 派给子智能体后本轮流就关了，渲染要再跑十几
 *      分钟。完成判据是产物（`animation/*.html` 逐档落盘 + `qa/qa_animation.json`）。
 *
 * 失败语义：不抛错。失败一律落 'failed' + 原因，由右栏/浮窗如实显示，
 * 绝不回落内置演示冒充真实结果。
 */

import type { CaseRef } from '@/stores/analysis'
import { threadIdOf } from '@/stores/analysis'
import { currentId, taskForCase } from '@/stores/tasks'
import { taskScope } from '@/stores/taskScope'
import { collectAnimationFiles, collectAnimations, runAnimationStage } from '@/api/animRun'
import type { RealAnimation } from '@/api/animRun'
import { pendingInterruptIds } from '@/api/interruptRelease'
import { AGENT_ID } from '@/config'
import { createUuid } from '@/utils/uuid'
import {
  agentActivity,
  agentBackground,
  agentClearChannel,
  agentConnect,
  agentDone,
  agentFailed,
  agentRecover,
  agentRecoverMiss,
  agentSkip,
  agentStreamEvent,
  agentWaiting,
} from '@/stores/workbenchAgent'
import {
  liveBeginChannel,
  liveBind,
  liveCloseChannel,
  liveFeedChannel,
  liveRender as liveRenderOn,
} from '@/utils/analysis/live'

export type AnimationStatus = 'idle' | 'running' | 'done' | 'failed'
export type { RealAnimation } from '@/api/animRun'

/** 进度摘要（浮窗「已用时 / 工具调用」那行读它） */
export interface AnimProgress {
  textLength: number
  toolCalls: number
  lastTool: string
}

/**
 * 最长等待（毫秒）。动画流水线 = 派发 + scene_map + 逐档渲染 + 验收，
 * 实测量级与 S1 相当，给同样的 40 分钟；到点按失败收尾（后台可能仍在跑）。
 *
 * 注意：**从真正发出 S2 那一刻起算**，不含「等用户确认分析（闸门 1）」那段 ——
 * 用户看分析要多久是他的事，不该记在动画头上。
 */
const MAX_WAIT_MS = 40 * 60 * 1000

/** 两次「看产物」之间的间隔。收产物是轻请求（一棵产物树），10 秒足够跟手 */
const POLL_MS = 10 * 1000

/** S2 还没发出去（闸门 1 未消费）时浮窗显示的提示 */
const WAIT_CONFIRM_HINT = '等你在对话区确认分析后开始'

interface AnimationOwner {
  key: string
  caseId: string
  taskId: string
  scopeKey: string
  threadId: string
}

const state = {
  owner: null as AnimationOwner | null,
  current: null as CaseRef | null,
  status: 'idle' as AnimationStatus,
  anims: [] as RealAnimation[],
  failure: '',
  progress: { textLength: 0, toolCalls: 0, lastTool: '' } as AnimProgress,
  /** 通道起跑时刻（浮窗「已用时」用它；闸门等待也算在内，用户看得见在等什么） */
  startedAt: 0,
  /** 真正发出 S2 的时刻；0 = 还没发（在等闸门 1）。超时判据以它为基准 */
  firedAt: 0,
  /** 流是否已经关掉（关掉只说明本轮结束，完成与否看验收产物） */
  streamDone: false,
  /** 被动跟随中（站点不发 S2） */
  watching: false,
  inflight: null as Promise<void> | null,
  controller: null as AbortController | null,
  generation: 0,
  listeners: [] as (() => void)[],
}

export function status(): AnimationStatus {
  return ownerCurrent(state.owner) ? state.status : 'idle'
}

export function currentCase(): CaseRef | null {
  // 同题任务共享 caseId，恢复层必须把非当前任务的单例状态视为空。
  return ownerCurrent(state.owner) ? state.current : null
}

function ownerOf(ref: CaseRef): AnimationOwner {
  const task = taskForCase(ref.caseId)
  const threadId = threadIdOf(ref.caseId, task?.id)
  const scopeKey = taskScope.value?.key || ''
  const taskId = task?.id || ''
  return { key: JSON.stringify([scopeKey, taskId, ref.caseId, threadId]),
    caseId: ref.caseId, taskId, scopeKey, threadId }
}

function ownerCurrent(owner: AnimationOwner | null): boolean {
  if (!owner || owner.scopeKey !== (taskScope.value?.key || '')) return false
  const task = taskForCase(owner.caseId)
  return owner.taskId ? currentId.value === owner.taskId && task?.id === owner.taskId && task.threadId === owner.threadId :
    !task && threadIdOf(owner.caseId) === owner.threadId
}

function selectOwner(ref: CaseRef): AnimationOwner {
  const owner = ownerOf(ref)
  if (state.owner?.key !== owner.key) {
    reset({ preserveCache: true })
    state.owner = owner
    state.current = ref
  }
  return state.owner!
}

function alive(owner: AnimationOwner, generation: number): boolean {
  return state.owner === owner && state.generation === generation && ownerCurrent(owner)
}

export function failureText(): string {
  return state.failure
}

export function progressText(): string {
  /* 跟随模式没有本方 run，只报已出档数 */
  if (state.watching && !state.firedAt) return `已出 ${state.anims.length} 档 · 智能体生成中`
  const secs = state.startedAt ? Math.round((Date.now() - state.startedAt) / 1000) : 0
  const bits = [`已用时 ${secs} 秒`, `已出 ${state.anims.length} 档`]
  if (state.progress.toolCalls) bits.push(`工具调用 ${state.progress.toolCalls} 次`)
  if (state.progress.lastTool) bits.push(`最近：${state.progress.lastTool}`)
  return bits.join(' · ')
}

/** 合并新档位，按文件路径排序并重编 k（先到的档不占错位）。 */
function pathRank(p: string): number {
  const name = p.replace(/\\/g, '/').split('/').pop() ?? ''
  const n = Number(name.match(/^(\d+)/)?.[1] ?? 'NaN')
  return Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER
}

function merge(anims: RealAnimation[]): boolean {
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

/** 当前已收到的档位（running 期间也在长）——右栏「边跑边出」读这里 */
export function knownAnims(): RealAnimation[] {
  return ownerCurrent(state.owner) ? state.anims : []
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
  return status() === 'done' && state.anims.length ? state.anims : null
}

/* ── 实时区（浮窗里的进展明细，2026-10-13）───────────────────────────────── */

/**
 * 通道名。浮窗只有一个，所以是常量 —— 与工作台对话区（按任务分桶）不同，
 * 动画这条链路全局只有一条在跑。
 */
const LIVE_CH = 'anim'

/**
 * 浮窗把它的 `.lv-stream` 交进来（传 null 表示浮窗已摘下）。
 *
 * 为什么要这么绕（core 登记 → store 投递，而不是 store 直接拿容器）：
 * 浮窗是**在跑的时候才存在**的（收起 / 完成 / 失败都会被摘掉），而 run 是
 * store 发起的 —— 让 store 抓 DOM 会在「先起跑、后建浮窗」时抓空。
 */
export function liveAttach(el: HTMLElement | null): void {
  liveBind(LIVE_CH, el)
  if (el) liveRenderOn(el)
}

/** 增量刷新浮窗实时区（core 的 900ms 轮询 + 事件到达时都会调） */
export function liveRender(el?: HTMLElement | null): void {
  if (el) liveRenderOn(el)
}

/** 清掉结果（重新开始一道题时由桥接层调用） */
export function reset(opts: { preserveCache?: boolean } = {}): void {
  stopWatch()
  state.generation += 1
  state.controller?.abort()
  state.controller = null
  /* 重新开始一道题 = 这套产物要重做：这一题的档位缓存必须作废，
     否则下一次 reuse 会把刚被作废的旧动画又贴回来（2026-10-23） */
  if (!opts.preserveCache && state.owner) animCache.delete(state.owner.key)
  state.status = 'idle'
  state.anims = []
  state.failure = ''
  state.progress = { textLength: 0, toolCalls: 0, lastTool: '' }
  state.current = null
  state.owner = null
  state.startedAt = 0
  state.firedAt = 0
  state.streamDone = false
  state.inflight = null
  /* 顶栏状态机里这条通道的记录一并撤掉（换题 / 重开题） */
  agentClearChannel('animation')
}

/**
 * 取消这一轮动画生成（顶栏监控面板的「取消」）。
 *
 * 后端那条 run 由调用方先行 interrupt；这里只负责本地收手：
 * 停轮询、断流，已收到的档位留在右栏（已经生成好的东西不该被取消动作吞掉）。
 */
export function cancel(reason = '你取消了这次动画生成'): void {
  if (state.status !== 'running') return
  state.generation += 1
  state.controller?.abort()
  state.controller = null
  state.inflight = null
  state.streamDone = true
  state.status = 'failed'
  state.failure = reason
  agentSkip('animation', reason)
  liveCloseChannel(LIVE_CH)
  notify()
}

/**
 * 发起一次动画生成（幂等，后台跑）。
 *
 * - 正在跑 → 复用同一个 promise，不会并发起两次
 * - 同一道题已经有结果 → 什么都不做
 * - 之前失败过 → 允许重试（右栏的「重试」走这里）
 *
 * 进不进入「发 run」这一步由轮询决定：先接回会话里已存在的动画产物，
 * 再等闸门 1 被消费掉，最后才发 S2 请求。详见文件头的三条硬约束。
 */
export function start(ref: CaseRef): Promise<void> {
  const owner = selectOwner(ref)
  if (state.status === 'running' && state.inflight) return state.inflight
  if (state.status === 'done' && state.current?.caseId === ref.caseId) return Promise.resolve()

  /* 手动发起接管这条链，停掉被动跟随 */
  stopWatch()

  state.current = ref
  state.status = 'running'
  state.failure = ''
  state.progress = { textLength: 0, toolCalls: 0, lastTool: '' }
  state.streamDone = false
  state.startedAt = Date.now()
  state.firedAt = 0

  /* S1 的那条会话 —— 只此一个来源，不许自建映射（见文件头约束 1） */
  const threadId = owner.threadId
  // createUuid：http 的 ip 访问下 crypto.randomUUID 取不到，须走带兜底的实现
  const runId = `run-anim-${createUuid()}`
  /* 顶栏状态机：动画一上来先查会话里有没有现成产物 ⇒ 恢复中 */
  agentRecover('animation', {
    label: '动画生成',
    detail: '正在检查本会话已有的动画产物…',
    runId,
  })
  const since = Date.now() - 2000
  const generation = ++state.generation
  const controller = new AbortController()
  state.controller = controller

  /* 浮窗若已登记，先把上一轮的内容清掉；没登记就什么也不做（事件会按
     「现在没人在看」丢弃，绝不落进工作台对话区那条流里） */
  liveBeginChannel(LIVE_CH)

  const isAlive = (): boolean => alive(owner, generation) && !controller.signal.aborted

  const poller = (async () => {
    let idleRounds = 0
    /** S2 是否已经发出去 —— 只发一次；发过之后不再查中断（那条 run 自己也管闸门） */
    let fired = false
    for (;;) {
      await new Promise((r) => window.setTimeout(r, POLL_MS))
      if (!isAlive()) return

      let qaReady = false
      try {
        const got = await collectAnimations(threadId, fired ? since : 0, controller.signal)
        if (!isAlive()) return
        qaReady = got.qaReport != null
        if (merge(got.anims)) {
          idleRounds = 0
          state.failure = ''
          notify()
        } else {
          idleRounds += 1
        }
        if (!fired && !got.anims.length && got.paths.some(path => /\.html?$/i.test(path))) {
          state.failure = '已找到动画文件，但暂时无法读取，请检查产物后重试'
          state.status = 'failed'
          agentFailed('animation', state.failure)
          notify()
          return
        }
      } catch {
        if (!isAlive()) return
        idleRounds += 1
        if (!fired) {
          state.failure = '无法检查已有动画，请检查连接后重试'
          state.status = 'failed'
          agentFailed('animation', state.failure)
          notify()
          return
        }
      }

      /* 完成判据是**验收报告落盘**（它整条流水线的收尾产物），不是流关没关 ——
         总控派发子智能体后本轮流就关了，渲染要再跑十几分钟 */
      if (qaReady) {
        if (state.anims.length) {
          state.status = 'done'
          state.failure = ''
          cachePut(owner, state.anims)
          agentDone('animation', `动画已生成 ${state.anims.length} 档`)
        } else if (state.firedAt && Date.now() - state.firedAt > 3 * 60 * 1000) {
          state.status = 'failed'
          state.failure = state.failure || '动画流水线走到了验收，但没有产出任何动画档位'
          agentFailed('animation', state.failure)
        }
        notify()
        return
      }

      /* 会话里已经有动画产物（重进工作台 / 上一轮跑过）→ 直接接回，不再发 run */
      if (!fired && state.anims.length) {
        state.status = 'done'
        cachePut(owner, state.anims)
        agentDone('animation', '已接回本会话已有的动画产物')
        notify()
        return
      }

      if (!fired) {
        /* 约束 2：线程上还有未决中断（＝闸门 1 没确认）→ 一个请求都不发。
           `pendingInterruptIds` 两个来源都失败时返回空数组 ⇒ 退化成「照发」，
           那种情况下后端会如实拒，错误一样看得见。 */
        let blocked = false
        try {
          blocked = (await pendingInterruptIds(AGENT_ID, threadId)).length > 0
        } catch {
          blocked = false
        }
        if (!isAlive()) return
        if (blocked) {
          state.progress = { ...state.progress, lastTool: WAIT_CONFIRM_HINT }
          agentWaiting('animation', WAIT_CONFIRM_HINT)
          continue
        }

        fired = true
        state.firedAt = Date.now()
        state.progress = { ...state.progress, lastTool: '已发起分析动画' }
        agentConnect('animation', {
          label: '动画生成',
          detail: '正在发起分析动画流水线…',
          runId,
        })
        void runAnimationStage(
          { case_id: ref.caseId, title: ref.title },
          {
            threadId,
            runId,
            /* 超时从发出 S2 起算（轮询里另有 MAX_WAIT 兜底） */
            timeoutMs: MAX_WAIT_MS,
            signal: controller.signal,
            onProgress: (p: AnimProgress) => {
              if (!isAlive()) return
              state.progress = p
              agentActivity('animation', p)
              if (p.lastTool === '等待后台动画产物') {
                agentBackground('animation', '动画流水线在后台渲染，正在等产物落盘')
              }
            },
            /* 事件流实时画进浮窗（思考 / 工具 / 正文）—— 与工作台对话区同一套归约与渲染 */
            onEvent: (ev) => {
              if (!isAlive()) return
              liveFeedChannel(LIVE_CH, ev)
              agentStreamEvent('animation', ev)
            },
          },
        )
          .then((outcome) => {
            if (!isAlive()) return
            if (outcome.status === 'COMPLETED') {
              state.streamDone = true
              if (merge(outcome.anims)) notify()
              agentBackground('animation', '动画流水线在后台渲染，正在等验收报告')
              return
            }
            state.streamDone = true
            /* 并发被拒：这条会话上另有一条活跃 run（多半是智能体自己把 S2 派出去了）
               → 不当失败，继续按「后台在跑」轮询产物 */
            if (/正在执行|已在执行|已有.{0,6}任务|concurrent/i.test(outcome.failureNote || '')) {
              state.progress = { ...state.progress, lastTool: '等待后台动画任务' }
              agentBackground('animation', '会话上还有一条动画任务在跑，继续等产物')
              return
            }
            /* 真失败：原因如实记下；已收到的档位保留，收尾交给轮询判据 */
            state.failure = outcome.failureNote || '动画通道没有返回可用的结果'
            if (state.anims.length) agentBackground('animation', '动画流提前收尾，仍在等已派出的档位落盘')
            else agentFailed('animation', state.failure)
            notify()
          })
          .catch((e: unknown) => {
            if (!isAlive()) return
            state.streamDone = true
            if (!state.anims.length) {
              state.status = 'failed'
              state.failure = e instanceof Error ? e.message : '动画通道调用失败'
              agentFailed('animation', state.failure)
              notify()
            } else {
              agentBackground('animation', '动画流断开，已收到的档位保留，继续等后台验收')
            }
          })
          .finally(() => {
            /* 流已收（或断了）：把打字机缓冲结清，别让正文缺个尾巴 —— 浮窗随后会被摘掉 */
            if (isAlive()) liveCloseChannel(LIVE_CH)
          })
        continue
      }

      /* 流已关但什么都没出：再宽限 3 分钟（后台可能仍在跑），到点如实报失败 */
      if (state.streamDone && !state.anims.length && state.failure &&
        state.firedAt && Date.now() - state.firedAt > 3 * 60 * 1000) {
        state.status = 'failed'
        agentFailed('animation', state.failure || '动画通道没有返回可用的结果')
        notify()
        return
      }
      if (state.firedAt && Date.now() - state.firedAt > MAX_WAIT_MS) {
        state.status = 'failed'
        state.failure = state.anims.length
          ? '等待超时：已收到的档位保留，后续档位可能没有生成完'
          : '等待动画产物超时，后台可能仍在运行'
        agentFailed('animation', state.failure)
        notify()
        return
      }
    }
  })()

  state.inflight = poller.then(() => {
    if (!isAlive()) return
    state.controller = null
    state.inflight = null
  })
  return state.inflight
}

/* ── 被动跟随 ─────────────────────────────────────────────────────────
   S2 由智能体在 S1b 通过后自己派发，站点只盯本会话的 animation/*.html；
   qa/qa_animation.json 落盘即完成。轻量探针避免反复下载整档 HTML。 */

/** 产物树探针间隔（动画一档要几分钟，15 秒足够跟手） */
const WATCH_POLL_MS = 15 * 1000

const watchState = {
  generation: 0,
  timer: null as number | null,
}

function stopWatch(): void {
  watchState.generation += 1
  if (watchState.timer != null) {
    window.clearTimeout(watchState.timer)
    watchState.timer = null
  }
  state.watching = false
}

export function isWatching(): boolean {
  return state.watching
}

/** 跟随本 case 的动画产物；idle → running → done，缺席不算失败。 */
export function watch(ref: CaseRef, opts: { isPaused?: () => boolean } = {}): void {
  const owner = selectOwner(ref)
  if (state.current?.caseId === ref.caseId && state.watching) return
  /* 已有真实 S2 run 在收，不要开两套轮询 */
  if (state.status === 'running' && state.inflight) return

  stopWatch()
  if (state.current?.caseId !== ref.caseId) {
    state.anims = []
    state.status = 'idle'
    state.failure = ''
  }
  state.current = ref
  state.watching = true
  state.startedAt = 0
  state.firedAt = 0
  state.progress = { textLength: 0, toolCalls: 0, lastTool: '' }

  const generation = watchState.generation
  const ownerGeneration = state.generation
  const isAlive = (): boolean => generation === watchState.generation && alive(owner, ownerGeneration)

  const schedule = (): void => {
    if (!isAlive()) return
    watchState.timer = window.setTimeout(tick, WATCH_POLL_MS)
  }

  const tick = async (): Promise<void> => {
    watchState.timer = null
    if (!isAlive()) return
    /* 离开工作台时暂停轮询 */
    if (opts.isPaused?.()) {
      schedule()
      return
    }
    /* 已被手动发起 / 重置接管 */
    if (state.status === 'running' && state.inflight) {
      stopWatch()
      return
    }
    try {
      const light = await collectAnimationFiles(owner.threadId)
      if (!isAlive()) return
      const fresh = light.paths.filter((p) => !state.anims.some((a) => a.path === p))
      if (fresh.length || (light.qaReady && state.anims.length)) {
        const got = await collectAnimations(owner.threadId)
        if (!isAlive()) return
        if (merge(got.anims)) {
          if (state.status === 'idle') state.status = 'running'
          state.failure = ''
          notify()
        }
        if (got.qaReport != null && state.anims.length) {
          state.status = 'done'
          state.failure = ''
          state.watching = false
          cachePut(owner, state.anims)
          notify()
          return
        }
      }
    } catch {
      /* 接口抖动静默重试 */
    }
    schedule()
  }

  void tick()
}

/**
 * 刷新后用本会话里已有的动画产物接回，避免重跑一次模型。
 * 会话里没有动画产物（或后端不可用）返回 false，由调用方决定是否重跑。
 */
export async function reuse(ref: CaseRef): Promise<boolean> {
  const owner = selectOwner(ref)
  const generation = state.generation
  /* 同一道题正在跑（切走又切回来）：面板该原样续着画，不能当成「没有产物」
     返回 false —— 那会让调用方把 runtime.animRealOn 落成假、右栏演示退回空态（2026-10-23） */
  if (state.status === 'running') return state.current?.caseId === ref.caseId
  /* 缓存命中：先把档位贴回来，再在后台对一次产物树。
     切走再切回不该重新下载几 MB 的动画文档（每一档都是一个完整 HTML）。 */
  const hit = animCache.get(owner.key)?.anims
  if (hit && hit.length) {
    state.current = ref
    state.anims = hit
    state.status = 'done'
    state.failure = ''
    agentDone('animation', '已从缓存接回动画产物')
    notify()
    refreshInBackground(owner, generation)
    return true
  }
  agentRecover('animation', {
    label: '动画生成',
    detail: '正在接回本会话已有的动画产物…',
  })
  try {
    const { anims, qaReport } = await collectAnimations(owner.threadId)
    if (!alive(owner, generation)) return false
    if (!anims.length) {
      agentRecoverMiss('animation')
      return false
    }
    state.current = ref
    state.anims = anims
    /* 无验收报告 = 流水线仍在跑 */
    state.status = qaReport != null ? 'done' : 'running'
    state.failure = ''
    if (qaReport != null) cachePut(owner, anims)
    if (qaReport != null) agentDone('animation', '已接回本会话已有的动画产物')
    else agentBackground('animation', '已接回已出档位，动画流水线仍在后台渲染')
    notify()
    return true
  } catch {
    if (!alive(owner, generation)) return false
    agentRecoverMiss('animation')
    return false
  }
}

/* ── 档位缓存（2026-10-23）─────────────────────────────────────────────────
   一档动画就是一个完整 HTML（几十 KB ~ 几百 KB）。切到别条任务再切回来时，
   reuse() 原本要重拉一次产物树 + 每档正文 —— 那几秒里右栏是空的，
   用户看到的就是「切回来动画没了、等一会儿又出来」。

   只留最近 3 个任务会话：留多了等于把十几 MB 的文档一直压在内存里。
   blob URL 不在这里缓存 —— 从 html 重建 createObjectURL 是一次内存操作，
   而握着 URL 更危险（revoke 之后就是失效地址）。 */

const animCache = new Map<string, { owner: AnimationOwner; anims: RealAnimation[] }>()
const ANIM_CACHE_MAX = 3

function cachePut(owner: AnimationOwner, list: RealAnimation[]): void {
  if (!list.length) return
  animCache.delete(owner.key)
  animCache.set(owner.key, { owner, anims: list })
  while (animCache.size > ANIM_CACHE_MAX) {
    const first = animCache.keys().next().value
    if (first === undefined) break
    animCache.delete(first)
  }
}

/** 后台对一次产物树：命中缓存先贴旧的那一份，新落盘的档位再补进来 */
function refreshInBackground(owner: AnimationOwner, generation: number): void {
  void (async () => {
    try {
      const { anims, qaReport } = await collectAnimations(owner.threadId)
      if (!alive(owner, generation)) return
      if (!anims.length) {
        /* 会话里已经没有动画产物了（任务被删 / 重新生成过）：卡片被清掉之后
           不能还拿着缓存硬撑，那样用户会看到「删掉的任务动画又回来了」 */
        if (state.anims.length) {
          state.anims = []
          state.status = 'idle'
          notify()
        }
        animCache.delete(owner.key)
        return
      }
      state.anims = anims
      state.status = qaReport != null ? 'done' : 'running'
      if (qaReport != null) cachePut(owner, anims)
      notify()
    } catch {
      /* 后台对账失败不影响已经贴回来的那一份 */
    }
  })()
}

/** 删任务 / 清会话时把这道题的档位缓存一起丢掉（同一题面会算出同一个 caseId） */
export function forget(caseId: string): void {
  for (const [key, entry] of animCache) {
    if (entry.owner.caseId === caseId) animCache.delete(key)
  }
}
