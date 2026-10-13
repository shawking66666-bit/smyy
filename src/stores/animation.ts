import { createUuid } from '@/utils/uuid'
/**
 * 「S2 分析动画」通道的状态机（与 `@/stores/analysis` 同构）
 *
 * 职责边界：
 *   - 发起一次动画生成（后台并行，不阻塞对话流）、缓存结果
 *   - 刷新后先把会话里已有的动画产物接回来（reuse），读到就不重跑
 *   - 把结果（RealAnimation[]）交给 core 的桥接层挂载
 *
 * 与 S1 的关键关系：
 *   - **同一会话**：threadId 经 `threadIdOf(caseId)` 取，与 S1 相同 ——
 *     智能体要在本会话空间里读 S1 的分析产物。
 *   - **前置条件**：S1 done 才允许 start（上游没产出，S2 无从谈起）；
 *     这个判断由 core 的桥接层把关（它知道 S1 的状态），本模块只管跑。
 *
 * 失败语义：不抛错。失败一律落 'failed' + 原因，由浮窗如实显示，
 * 绝不回落内置演示冒充真实结果（真实通道接管期间内置剧本被抑制）。
 */

import type { CaseRef } from '@/stores/analysis'
import { artifactPaths, threadIdOf } from '@/stores/analysis'
import { collectAnimations, runAnimationStage } from '@/api/animRun'
import type { AnimationProgress, RealAnimation } from '@/api/animRun'

export type AnimationStatus = 'idle' | 'running' | 'done' | 'failed'
export type { RealAnimation, AnimationProgress } from '@/api/animRun'

const state = {
  current: null as CaseRef | null,
  status: 'idle' as AnimationStatus,
  anims: [] as RealAnimation[],
  failure: '',
  progress: { textLength: 0, toolCalls: 0, lastTool: '' } as AnimationProgress,
  startedAt: 0,
  inflight: null as Promise<void> | null,
  controller: null as AbortController | null,
  generation: 0,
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
  const bits = [`已用时 ${secs} 秒`]
  if (state.progress.toolCalls) bits.push(`工具调用 ${state.progress.toolCalls} 次`)
  if (state.progress.lastTool) bits.push(`最近：${state.progress.lastTool}`)
  if (state.progress.textLength) bits.push(`输出 ${state.progress.textLength} 字`)
  return bits.join(' · ')
}

/** 动画就绪时返回档位列表；未就绪返回 null */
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
  state.inflight = null
}

/**
 * 发起一次动画生成（幂等，后台并行）。
 *
 * - 正在跑 → 复用同一个 promise，不会并发起两次
 * - 同一道题已经有结果 → 什么都不做
 * - 之前失败过 → 允许重试（浮窗的「重试」走这里）
 */
export function start(ref: CaseRef): Promise<void> {
  if (state.status === 'running' && state.inflight) return state.inflight
  if (state.status === 'done' && state.current?.caseId === ref.caseId) return Promise.resolve()

  state.current = ref
  state.status = 'running'
  state.failure = ''
  state.progress = { textLength: 0, toolCalls: 0, lastTool: '' }
  state.startedAt = Date.now()

  const threadId = threadIdOf(ref.caseId)
  const runId = `run-anim-${createUuid()}`
  const generation = ++state.generation
  const controller = new AbortController()
  state.controller = controller

  const p = runAnimationStage(
    { case_id: ref.caseId, title: ref.title },
    {
      threadId,
      runId,
      // S1 的产物路径原样转发：总控按它定位上游（跨子会话路径口径见其交接协议）
      upstreamPaths: artifactPaths(),
      signal: controller.signal,
      onProgress: (prog) => {
        if (state.generation !== generation) return
        state.progress = prog
      },
    },
  )
    .then((outcome) => {
      if (state.generation !== generation) return
      if (outcome.anims.length) {
        state.anims = outcome.anims
        state.status = 'done'
        state.failure = ''
        return
      }
      state.status = 'failed'
      state.failure = outcome.failureNote || (outcome.replyText ? '智能体没有写出动画产物文件' : '动画通道没有返回可用的动画')
    })
    .catch((e: unknown) => {
      if (state.generation !== generation) return
      state.status = 'failed'
      state.failure = e instanceof Error ? e.message : '动画通道调用失败'
    })
    .finally(() => {
      if (state.generation !== generation) return
      state.controller = null
      state.inflight = null
    })

  state.inflight = p
  return p
}

/**
 * 刷新后用已有产物接回，避免重跑一次模型。
 * 会话里没有动画产物（或后端不可用）返回 false，由调用方决定是否重跑。
 */
export async function reuse(ref: CaseRef): Promise<boolean> {
  if (state.status === 'running') return false
  try {
    const threadId = threadIdOf(ref.caseId)
    const { anims } = await collectAnimations(threadId)
    if (!anims.length) return false
    state.current = ref
    state.anims = anims
    state.status = 'done'
    state.failure = ''
    return true
  } catch {
    return false
  }
}
