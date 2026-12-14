<template>
  <button class="history-launch" type="button" @click="openHistory">
    <Clock aria-hidden="true" /> 历史对话
  </button>
  <ElDialog v-model="visible" title="历史对话" width="min(1080px, 94vw)" top="8vh" append-to-body
    class="session-history-dialog" @closed="reader.reset()">
    <p class="history-caption">选择历史任务查看对话 原对话已清理的成果可在我的成果中查看</p>
    <div class="history-layout">
      <aside class="history-sidebar" aria-label="会话列表">
        <div class="history-toolbar">
          <input v-model="query" aria-label="搜索历史对话" placeholder="搜索标题或会话编号" />
          <button type="button" :disabled="loadingList" title="刷新会话列表" aria-label="刷新会话列表" @click="reader.loadSessions()">
            <Refresh aria-hidden="true" />
          </button>
        </div>
        <p v-if="listError" class="history-error" role="alert">{{ listError }}</p>
        <p v-else-if="loadingList" class="history-empty" role="status">正在读取会话列表</p>
        <p v-else-if="!filteredSessions.length" class="history-empty">{{ query ? '没有匹配的会话' : '当前账号暂无会话记录' }}</p>
        <TransitionGroup name="history-row" tag="div" class="history-list">
          <button v-for="session in filteredSessions" :key="session.sessionId" type="button"
            class="history-session" :class="{ selected: selectedId === session.sessionId }"
            :aria-pressed="selectedId === session.sessionId" @click="reader.readSession(session.sessionId)">
            <strong :title="session.title || session.summary || session.sessionId">{{ session.title || session.summary || session.sessionId }}</strong>
            <span>{{ formatTime(session.updatedAt) }}<span v-if="session.archivedAt"> · 已归档</span></span>
          </button>
        </TransitionGroup>
      </aside>
      <section class="history-detail" aria-label="历史消息" :aria-busy="loadingMessages">
        <template v-if="selectedId">
          <div class="history-detail-head">
            <div>
              <strong>{{ selectedSession?.title || '对话记录' }}</strong>
              <small>{{ selectedId }}</small>
            </div>
            <button type="button" :disabled="loadingMessages" @click="reader.readSession(selectedId)">刷新消息</button>
          </div>
          <p v-if="messageError" class="history-error" role="alert">{{ messageError }}</p>
          <p v-if="notice" class="history-notice" role="status">{{ notice }}</p>
          <div class="history-messages">
            <button v-if="canLoadEarlier" class="history-earlier" type="button" :disabled="loadingMessages"
              @click="reader.readSession(selectedId, true)">{{ loadingMessages ? '正在读取' : '加载更早消息' }}</button>
            <p v-else-if="loadingMessages" class="history-empty" role="status">正在读取对话</p>
            <p v-if="!loadingMessages && !messageError && !notice && !messages.length" class="history-empty">平台未返回这条会话的消息</p>
            <Transition name="history-content" mode="out-in">
              <div :key="selectedId">
                <article v-for="message in displayMessages" :key="message.id" class="history-message" :class="{ user: message.role === 'user' }">
                  <header>{{ message.role === 'user' ? '我' : message.role === 'assistant' ? '智能体' : '系统' }}
                    <time v-if="message.createdAt">{{ formatTime(message.createdAt) }}</time>
                  </header>
                  <div class="history-text">{{ message.text }}</div>
                </article>
              </div>
            </Transition>
            <p v-if="!loadingMessages && messages.length && !displayMessages.length" class="history-empty">已加载的记录仅含工具事件或内部消息 暂无对话正文</p>
          </div>
          <small class="history-count">已加载 {{ messages.length }} / {{ total }} 条记录</small>
        </template>
        <p v-else class="history-empty history-placeholder">从左侧选择一条历史对话</p>
      </section>
    </div>
  </ElDialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { ElDialog } from 'element-plus'
import { Clock, Refresh } from '@element-plus/icons-vue'
import { createSessionHistoryReader } from '@/stores/sessionHistory'

const visible = ref(false)
const query = ref('')
const reader = createSessionHistoryReader()
const { sessions, selectedId, messages, total, canLoadEarlier, loadingList, loadingMessages,
  listError, messageError, notice, selectedSession } = reader
const filteredSessions = computed(() => {
  const needle = query.value.trim().toLocaleLowerCase()
  return sessions.value.filter(item => `${item.title || ''} ${item.summary || ''} ${item.sessionId}`.toLocaleLowerCase().includes(needle))
})
const displayMessages = computed(() => messages.value
  .filter(message => message.role === 'user' || message.role === 'assistant' || message.role === 'system')
  .map(message => ({ ...message, text: message.content.filter(block => block.type === 'text').map(block => block.text || '').join('') }))
  .filter(message => message.text))

function openHistory() {
  visible.value = true
  query.value = ''
  void reader.loadSessions()
}

function formatTime(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('zh-CN', { hour12: false })
}

onBeforeUnmount(reader.dispose)
</script>

<style scoped>
.history-launch { position: fixed; left: 18px; bottom: 18px; z-index: 100; display: flex; align-items: center; gap: 7px; padding: 10px 16px; color: #1d4ed8; background: white; border: 1px solid #dbeafe; border-radius: 24px; box-shadow: 0 4px 16px #17255414; animation: history-appear .2s ease both; }
button { cursor: pointer; font: inherit; transition: background .18s ease, color .18s ease, transform .18s ease, box-shadow .18s ease; }
button:hover:not(:disabled) { background: #eff6ff; transform: translateY(-1px); }
button:active:not(:disabled) { transform: scale(.98); }
button:disabled { cursor: wait; opacity: .55; }
button:focus-visible, input:focus-visible { outline: 2px solid #2563eb; outline-offset: 2px; }
svg { width: 17px; height: 17px; }
.history-caption { margin: 0 0 16px; color: #64748b; font-size: 13px; }
.history-layout { display: grid; grid-template-columns: 270px minmax(0, 1fr); height: min(65vh, 650px); color: #172033; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; }
.history-sidebar { overflow: auto; background: #f8fafc; border-right: 1px solid #e2e8f0; }
.history-toolbar { display: flex; gap: 8px; padding: 12px; }
.history-toolbar input { width: 100%; min-width: 0; padding: 9px; border: 1px solid #e2e8f0; border-radius: 8px; background: white; font: inherit; font-size: 12px; }
.history-toolbar button, .history-detail-head button, .history-earlier { flex-shrink: 0; padding: 8px; color: #1d4ed8; border: 1px solid #dbeafe; border-radius: 8px; background: white; }
.history-toolbar button { display: grid; place-items: center; }
.history-list { padding: 0 8px 12px; }
.history-session { display: flex; flex-direction: column; gap: 7px; width: 100%; text-align: left; padding: 12px; margin-bottom: 6px; color: #334155; background: transparent; border: 1px solid transparent; border-radius: 9px; }
.history-session.selected { background: #eff6ff; border-color: #bfdbfe; color: #1d4ed8; }
.history-session strong { width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; }
.history-session span { color: #64748b; font-size: 11px; }
.history-detail { display: flex; flex-direction: column; min-height: 0; min-width: 0; background: white; }
.history-detail-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 14px 18px; border-bottom: 1px solid #f1f5f9; }
.history-detail-head div { min-width: 0; }
.history-detail-head strong, .history-detail-head small { display: block; overflow-wrap: anywhere; }
.history-detail-head strong { font-size: 14px; }
.history-detail-head small { margin-top: 5px; color: #64748b; font-size: 10px; }
.history-detail-head button { font-size: 12px; white-space: nowrap; }
.history-messages { flex: 1; min-height: 0; overflow: auto; padding: 16px 18px; }
.history-earlier { display: block; margin: 0 auto 18px; font-size: 12px; }
.history-message { padding: 14px; margin: 0 0 14px; border: 1px solid #e2e8f0; border-radius: 12px; animation: history-appear .18s ease both; }
.history-message.user { background: #eff6ff; border-color: #dbeafe; }
.history-message header { display: flex; flex-wrap: wrap; gap: 8px; justify-content: space-between; margin-bottom: 9px; font-size: 12px; color: #64748b; }
.history-message time { font-size: 10px; }
.history-text { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.8; font-size: 13px; }
.history-empty { padding: 18px; text-align: center; color: #64748b; font-size: 13px; }
.history-placeholder { margin: auto; }
.history-error { padding: 10px 14px; color: #b91c1c; background: #fef2f2; font-size: 12px; }
.history-notice { padding: 8px 14px; color: #1d4ed8; background: #eff6ff; font-size: 12px; }
.history-count { padding: 10px 18px; border-top: 1px solid #f1f5f9; color: #64748b; font-size: 11px; }
.history-row-enter-active, .history-row-leave-active, .history-row-move, .history-content-enter-active, .history-content-leave-active { transition: opacity .18s ease, transform .18s ease; }
.history-row-enter-from, .history-row-leave-to, .history-content-enter-from, .history-content-leave-to { opacity: 0; transform: translateY(6px); }
@keyframes history-appear { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: translateY(0); } }
@media (max-width: 680px) {
  .history-layout { grid-template-columns: 1fr; grid-template-rows: 150px minmax(0, 1fr); height: 70vh; }
  .history-sidebar { border-right: none; border-bottom: 1px solid #e2e8f0; }
  .history-launch { left: 10px; bottom: 86px; padding: 8px 12px; font-size: 12px; }
  .history-detail-head { padding: 10px; }
  .history-messages { padding: 10px; }
}
@media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation-duration: .01ms !important; transition-duration: .01ms !important; } }
</style>
