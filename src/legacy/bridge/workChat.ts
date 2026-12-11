import { createMessageOutbox } from '@/utils/analysis/messageOutbox'
import { getAnalysisHooks } from '@/legacy/prototype/hooks'
import { analysisRef } from '@/legacy/prototype/workbench/analysis'
import { intentAsk } from '@/legacy/prototype/workbench/chat'
import { workHost } from '@/legacy/prototype/workbench/session'
import { runtime, state } from '@/legacy/prototype/shared/state'
import { threadIdOf, suspend, isGateConsumed } from '@/stores/analysis'
import { currentTask, currentId, captureTask, isTaskHandleCurrent, setPaused } from '@/stores/tasks'
import { uploadAttachment } from '@/api/attachment'
import { fetchSessionWorkState } from '@/api/session'
import { probePendingInterruptIds } from '@/api/interruptRelease'
import { interruptSession } from '@/api/taskSync'
import { ApiError } from '@/api/http'
import { AGENT_ID } from '@/config'
import type { CaseRef } from '@/stores/analysis'
import { reactive } from 'vue'
import { taskScope } from '@/stores/taskScope'
import { fetchInputQueue, commandInputQueue } from '@/api/inputQueue'
import { createServerInputQueue } from '@/utils/analysis/serverInputQueue'

export function createWorkChatOutbox() {
  const remote = reactive({ busy: false, note: '', queue: null as ReturnType<typeof createServerInputQueue>['state'] | null })
  let queue: ReturnType<typeof createServerInputQueue> | undefined
  let disposed = false
  let pendingAccepted: (() => void) | undefined
  function serverQueue() {
    if (!queue) {
      const { threadId } = resolveContext()
      queue = createServerInputQueue({
        read: () => fetchInputQueue(AGENT_ID, threadId),
        command: command => commandInputQueue(AGENT_ID, threadId, command),
        storage: localStorage,
        key: `smyy:input-queue:${taskScope.value?.key}:${AGENT_ID}:${threadId}`,
      })
      remote.queue = queue.state
    }
    return queue
  }
  let context: { ref: CaseRef; threadId: string } | undefined
  function resolveContext() {
    if (!context) {
      const ref = analysisRef(state.workTitle, runtime.analysisFromDetail) as CaseRef | null
      if (!ref) throw new Error('当前题面不可用 请先补充题目文件或重新打开任务')
      context = { ref, threadId: currentTask()?.threadId || threadIdOf(ref.caseId) }
    }
    return context
  }
  const outbox = createMessageOutbox({
    async ready(signal) {
      const { threadId } = resolveContext()
      if (getAnalysisHooks()?.gate?.()) return 'gate'
      try {
        const work = await fetchSessionWorkState(AGENT_ID, threadId, () => !signal.aborted)
        remote.busy = work.busy === true || work.foregroundRunning
        if (work.foregroundRunning) return 'ready'
        const pending = await probePendingInterruptIds(AGENT_ID, threadId)
        if (pending.ids.some((id) => !isGateConsumed(threadId, id))) return 'gate'
        return 'ready'
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return 'ready'
        throw error
      }
    },
    async upload(file, signal) {
      return uploadAttachment(AGENT_ID, resolveContext().threadId, file, signal)
    },
    async send(text, signal, onAccepted) {
      const work = await fetchSessionWorkState(AGENT_ID, resolveContext().threadId, () => !signal.aborted)
        .catch(error => { if (error instanceof ApiError && error.status === 404) return null; throw error })
      if (signal.aborted || disposed) return { ok: false, note: '发送已取消' }
      const pending = work && currentTask()?.threadId ? serverQueue() : undefined
      if (pending) await pending.refresh()
      if (work?.busy || work?.foregroundRunning || pending?.state.snapshot?.items.length) {
        const target = serverQueue()
        if (target.state.uncertain) throw new Error('请先核对上一条提交 避免重复发送')
        try {
          await target.run('enqueue', { blocks: [{ type: 'text', text }], deliveryRequested: 'queue' })
        } catch (error) {
          if (target.state.uncertain) pendingAccepted = onAccepted
          throw error
        }
        onAccepted()
        return { ok: true, note: '已加入服务端队列 本轮结束后处理' }
      }
      const task = currentTask()
      // Release the composer on acceptance; the original stream keeps rendering in the store.
      return new Promise<{ ok: boolean; note: string; pending?: boolean }>(resolve => {
        void Promise.resolve(intentAsk(text, { ref: resolveContext().ref, signal, fromOutbox: true, onAccepted: () => {
          onAccepted()
          if (task && !signal.aborted) setPaused(task.id, false)
          resolve({ ok: true, note: '智能体已受理' })
        }, follow: false })).then(result => resolve(result || { ok: false, note: '消息未发出 请检查题面和登录状态' }),
          error => resolve({ ok: false, note: error instanceof Error ? error.message : '发送失败' }))
      })
    },
    async interrupt() {
      if (getAnalysisHooks()?.gate?.()) throw new Error('请先提交或取消右侧确认卡')
      const task = currentTask()
      const handle = task ? captureTask(task.id) : null
      await interruptSession(resolveContext().threadId)
      if (handle && (!isTaskHandleCurrent(handle) || currentId.value !== handle.taskId)) return
      suspend()
      if (task) setPaused(task.id, true)
    },
  })
  return {
    ...outbox,
    remote,
    get queue() { return remote.queue },
    async refresh(): Promise<void> {
      if (!currentTask()?.threadId) return
      try {
        const work = await fetchSessionWorkState(AGENT_ID, resolveContext().threadId)
        if (disposed) return
        remote.busy = work.busy === true || work.foregroundRunning
        const target = serverQueue()
        const prior = target.state.snapshot?.items.length || 0
        await target.refresh()
        if (!disposed && prior > (target.state.snapshot?.items.length || 0)) {
          const host = workHost()
          if (host) getAnalysisHooks()?.reconnect?.(resolveContext().ref, host)
        }
        if (!disposed) remote.note = ''
      } catch (error) {
        if (!disposed) remote.note = error instanceof Error ? error.message : '无法同步服务端队列'
      }
    },
    async queueCommand(type: string, payload: Record<string, unknown> = {}): Promise<void> {
      await serverQueue().run(type, payload)
    },
    async verifyQueue(): Promise<void> {
      await serverQueue().verify()
      pendingAccepted?.(); pendingAccepted = undefined
    },
    dispose() { disposed = true; queue?.dispose(); outbox.dispose() },
    async reconnect(): Promise<void> {
      const task = currentTask()
      if (!task?.threadId) throw new Error('当前还没有可恢复的会话 请先发送任务')
      const handle = captureTask(task.id)
      if (!handle) throw new Error('当前任务已不可用 请重新打开任务')
      await fetchSessionWorkState(AGENT_ID, task.threadId)
      if (!isTaskHandleCurrent(handle) || currentId.value !== handle.taskId) return
      const hooks = getAnalysisHooks()
      const host = workHost()
      if (!hooks?.reconnect || !host) throw new Error('当前对话尚未就绪 请重新打开任务')
      hooks.reconnect(resolveContext().ref, host)
    },
  }
}
