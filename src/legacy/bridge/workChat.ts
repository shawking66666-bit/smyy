import { createMessageOutbox } from '@/utils/analysis/messageOutbox'
import { getAnalysisHooks } from '@/legacy/prototype/hooks'
import { analysisRef } from '@/legacy/prototype/workbench/analysis'
import { intentAsk } from '@/legacy/prototype/workbench/chat'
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

export function createWorkChatOutbox() {
  let context: { ref: CaseRef; threadId: string } | undefined
  function resolveContext() {
    if (!context) {
      const ref = analysisRef(state.workTitle, runtime.analysisFromDetail) as CaseRef | null
      if (!ref) throw new Error('当前题面不可用 请先补充题目文件或重新打开任务')
      context = { ref, threadId: currentTask()?.threadId || threadIdOf(ref.caseId) }
    }
    return context
  }
  return createMessageOutbox({
    async ready(signal) {
      const { threadId } = resolveContext()
      if (getAnalysisHooks()?.gate?.()) return 'gate'
      try {
        const work = await fetchSessionWorkState(AGENT_ID, threadId, () => !signal.aborted)
        if (work.foregroundRunning) return 'busy'
        const pending = await probePendingInterruptIds(AGENT_ID, threadId)
        return pending.ids.some((id) => !isGateConsumed(threadId, id)) ? 'gate' : 'ready'
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return 'ready'
        throw error
      }
    },
    async upload(file, signal) {
      return uploadAttachment(AGENT_ID, resolveContext().threadId, file, signal)
    },
    async send(text, signal, onAccepted) {
      const task = currentTask()
      const result = await intentAsk(text, { ref: resolveContext().ref, signal, fromOutbox: true, onAccepted: () => {
        onAccepted()
        if (task && !signal.aborted) setPaused(task.id, false)
      }, follow: false })
      return result || { ok: false, note: '消息未发出 请检查题面和登录状态' }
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
}
