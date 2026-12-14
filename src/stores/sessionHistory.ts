import { computed, ref, shallowRef, watch } from 'vue'
import { fetchSessionTranscript, type SessionTextMessage } from '@/api/session'
import { taskScope } from '@/stores/taskScope'
import { refreshTaskDirectory, taskDirectory, directoryError, type DirectoryTask } from '@/stores/taskDirectory'

/** 只读历史窗口，不加入任务仓，也不触发会话运行。 */
export function createSessionHistoryReader() {
  const sessions = shallowRef<DirectoryTask[]>([])
  const selectedId = ref('')
  const messages = shallowRef<SessionTextMessage[]>([])
  const total = ref(0)
  const canLoadEarlier = ref(false)
  const loadingList = ref(false)
  const loadingMessages = ref(false)
  const listError = ref('')
  const messageError = ref('')
  const notice = ref('')
  let listRequest: AbortController | null = null
  let messageRequest: AbortController | null = null

  async function loadSessions() {
    if (!taskScope.value) return
    listRequest?.abort()
    const request = listRequest = new AbortController()
    loadingList.value = true
    listError.value = ''
    try {
      await refreshTaskDirectory()
      const result = taskDirectory.value.map(item => ({ ...item, title: item.fullTitle }))
      if (request.signal.aborted) return
      sessions.value = result
      listError.value = directoryError.value
      if (selectedId.value && !result.some(item => item.sessionId === selectedId.value)) clearSelection()
    } catch (error) {
      if (!request.signal.aborted) listError.value = errorMessage(error)
    } finally {
      if (!request.signal.aborted) loadingList.value = false
    }
  }

  async function readSession(sessionId: string, earlier = false) {
    if (!taskScope.value) return
    const before = earlier ? messages.value[0]?.id : undefined
    messageRequest?.abort()
    const request = messageRequest = new AbortController()
    const agentId = taskScope.value.agentId
    if (!earlier) {
      selectedId.value = sessionId
      messages.value = []
      total.value = 0
      canLoadEarlier.value = false
    }
    loadingMessages.value = true
    messageError.value = ''
    notice.value = ''
    const entry = sessions.value.find(item => item.sessionId === sessionId)
    if (entry?.localOnly || entry?.sourceAvailable === false) {
      loadingMessages.value = false
      notice.value = entry.localOnly ? '这条任务尚未开始对话' : '原对话已清理，已保存成果可在我的成果中查看'
      return
    }
    try {
      const result = await fetchSessionTranscript(agentId, sessionId,
        { limit: 50, ...(before ? { before } : {}) },
        { signal: request.signal, isCurrent: () => !request.signal.aborted })
      if (request.signal.aborted) return
      // 游标失效时平台回尾页，不能把尾页冒充更早内容拼到开头。
      const previous = earlier && !result.stale ? messages.value : []
      const merged = new Map([...result.messages, ...previous].map(item => [item.id, item]))
      messages.value = [...merged.values()]
      total.value = result.total ?? messages.value.length
      canLoadEarlier.value = result.messages.length > 0 && messages.value.length < total.value
      if (result.stale) notice.value = '历史记录已变化，已重新载入最近消息'
    } catch (error) {
      if (!request.signal.aborted) messageError.value = errorMessage(error)
    } finally {
      if (!request.signal.aborted) loadingMessages.value = false
    }
  }

  function clearSelection() {
    messageRequest?.abort()
    selectedId.value = ''
    messages.value = []
    total.value = 0
    canLoadEarlier.value = false
    loadingMessages.value = false
    messageError.value = ''
    notice.value = ''
  }

  function reset() {
    listRequest?.abort()
    clearSelection()
    sessions.value = []
    loadingList.value = false
    listError.value = ''
  }

  const stopWatching = watch(taskScope, reset, { flush: 'sync' })
  function dispose() { reset(); stopWatching() }

  return { sessions, selectedId, messages, total, canLoadEarlier, loadingList, loadingMessages,
    listError, messageError, notice, loadSessions, readSession, reset, dispose,
    selectedSession: computed(() => sessions.value.find(item => item.sessionId === selectedId.value)) }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '读取失败，请稍后重试'
}
