<template>
  <aside class="code-assistant" aria-labelledby="code-assistant-title" @keydown.esc.stop="emit('close')">
    <header class="assistant-head">
      <el-icon><ChatDotRound /></el-icon>
      <h2 id="code-assistant-title">代码助手</h2>
      <button type="button" class="assistant-icon" title="收起代码助手" aria-label="收起代码助手" @click="emit('close')">
        <el-icon><ArrowRight /></el-icon>
      </button>
    </header>

    <div ref="log" class="assistant-log" aria-label="代码助手消息" @scroll.passive="updateScroll">
      <TransitionGroup name="assistant-message">
        <div v-if="!visibleMessages.length && !sending && !working" key="empty" class="assistant-empty">
          <el-icon><ChatDotRound /></el-icon>
          <p>描述你想修改的代码，或粘贴运行报错</p>
        </div>
        <article v-for="message in visibleMessages" :key="message.id" class="assistant-message" :class="message.role">
          <span class="message-author">{{ message.role === 'user' ? '我' : '代码助手' }}</span>
          <div class="message-text">{{ message.text }}</div>
        </article>
      </TransitionGroup>
    </div>

    <Transition name="assistant-message">
      <p v-if="sending || working" key="working" class="assistant-status" role="status">
        <span v-if="!replyStarted || !sending" class="thinking-dots" aria-hidden="true"><i /><i /><i /></span>
        {{ sending && replyStarted ? '代码助手正在回复' : '代码助手思考中' }}
      </p>
      <p v-else-if="error" key="error" class="assistant-status error" role="alert">{{ error }}</p>
      <p v-else-if="noReply" key="no-reply" class="assistant-status" role="status">本轮没有收到回复正文</p>
    </Transition>
    <form class="assistant-compose" @submit.prevent="send">
      <textarea ref="input" v-model="draft" rows="3" aria-label="给代码助手的消息"
        placeholder="输入修改要求或粘贴报错" @keydown.enter="onEnter" />
      <div class="compose-footer">
        <button v-if="currentFile" type="button" class="file-reference" :title="currentFile" @click="referenceCurrentFile">引用当前文件</button>
        <span>Shift + Enter 换行</span>
        <button type="submit" :disabled="sending || !draft.trim()">
          <el-icon><Promotion /></el-icon>发送
        </button>
      </div>
    </form>
  </aside>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { ElIcon } from 'element-plus'
import { ArrowRight, ChatDotRound, Promotion } from '@element-plus/icons-vue'
import { parseAguiStream, runAgui, runEventError, userMessage } from '@/api/agui'
import { ApiError } from '@/api/http'
import { fetchSessionRunStatus, fetchSessionTranscript, mergeTranscript, sessionHasWork, type SyncedChatMessage } from '@/api/session'
import { CODE_ASSISTANT_AGENT_ID } from '@/config'
import { newRunId } from '@/stores/problemSession'
import { createUuid } from '@/utils/uuid'
import { locateCodeFiles } from '@/utils/sandbox/locateCodeFiles'

const props = defineProps<{ open: boolean; threadId: string; currentFile: string; workspacePaths: string[] }>()
const emit = defineEmits<{ close: [] }>()
const draft = ref('')
const messages = ref<SyncedChatMessage[]>([])
const visibleMessages = computed(() => messages.value.filter(message => message.text.trim()))
const sending = ref(false)
const working = ref(false)
const replyStarted = ref(false)
const noReply = ref(false)
const error = ref('')
const input = ref<HTMLTextAreaElement>()
const log = ref<HTMLElement>()
const controller = new AbortController()
let hasSession = false
let syncing = false
let followLatest = true

function updateScroll() {
  const el = log.value
  if (el) followLatest = el.scrollHeight - el.scrollTop - el.clientHeight < 48
}

watch(() => visibleMessages.value.map(message => message.text), async () => {
  if (!followLatest) return
  await nextTick()
  if (log.value) log.value.scrollTop = log.value.scrollHeight
})

async function syncTranscript() {
  if (syncing || sending.value || controller.signal.aborted) return
  syncing = true
  try {
    const transcript = await fetchSessionTranscript(CODE_ASSISTANT_AGENT_ID, props.threadId, undefined, {
      signal: controller.signal,
    })
    if (controller.signal.aborted || sending.value || transcript.stale) return
    hasSession = true
    messages.value = mergeTranscript(messages.value, transcript.messages)
    if (!transcript.running && visibleMessages.value.at(-1)?.role === 'user') {
      const status = await fetchSessionRunStatus(CODE_ASSISTANT_AGENT_ID, props.threadId,
        () => !controller.signal.aborted && !sending.value)
      if (controller.signal.aborted || sending.value) return
      const active = sessionHasWork(status)
      working.value = active === true
      noReply.value = active === false
    } else {
      working.value = transcript.running === true
      noReply.value = false
    }
  } catch (cause) {
    if (!controller.signal.aborted && !hasSession && !sending.value && !(cause instanceof ApiError && cause.status === 404)) {
      error.value = '暂时无法读取代码助手对话，可以尝试发送消息'
    }
  } finally {
    syncing = false
  }
}

watch(() => props.open, (open, _, onCleanup) => {
  if (!open) return
  void nextTick(() => input.value?.focus())
  void syncTranscript()
  const timer = window.setInterval(() => { if (hasSession) void syncTranscript() }, 5000)
  onCleanup(() => window.clearInterval(timer))
}, { immediate: true })

onBeforeUnmount(() => controller.abort())

function onEnter(event: KeyboardEvent) {
  if (event.shiftKey || event.isComposing || event.keyCode === 229) return
  event.preventDefault()
  void send()
}

function referenceCurrentFile() {
  const reference = `当前文件：${props.currentFile}`
  if (!draft.value.split('\n').includes(reference)) {
    draft.value = [draft.value.trimEnd(), reference].filter(Boolean).join('\n')
  }
  input.value?.focus()
}

async function send() {
  const text = draft.value.trim()
  if (!text || sending.value) return
  const hints = locateCodeFiles(text, props.workspacePaths)
  const messageText = hints.length
    ? [text, '工作区文件定位线索（待核对）', ...hints.map(hint => `${hint.reference} → ${hint.candidates.join('、')}`)].join('\n')
    : text
  const id = createUuid()
  const runId = newRunId()
  let accepted = false
  let finished = false
  let streamError = ''
  draft.value = ''
  error.value = ''
  working.value = false
  replyStarted.value = false
  noReply.value = false
  sending.value = true
  followLatest = true
  messages.value.push({ id, role: 'user', text: messageText, at: Date.now(), local: true, userAuthored: true })
  try {
    const response = await runAgui(CODE_ASSISTANT_AGENT_ID, {
      threadId: props.threadId,
      runId,
      messages: [userMessage(id, messageText)],
    }, controller.signal)
    await parseAguiStream(response, event => {
      streamError ||= runEventError(event)
      if (event.type === 'RUN_STARTED') accepted = true
      if (event.type === 'RUN_FINISHED') finished = true
      if (event.type !== 'TEXT_MESSAGE_CONTENT' && event.type !== 'TEXT_MESSAGE_DELTA') return
      const delta = typeof event.delta === 'string' ? event.delta : event.text
      if (typeof delta !== 'string' || !delta) return
      accepted = true
      const messageId = typeof event.messageId === 'string' ? event.messageId : runId
      const message = messages.value.find(item => item.role === 'assistant' && item.id === messageId)
      if (message) message.text += delta
      else messages.value.push({ id: messageId, role: 'assistant', text: delta, at: Date.now(), local: true })
      if (delta.trim()) replyStarted.value = true
    }, controller.signal)
    if (streamError) throw new Error(streamError)
    if (!finished) throw new Error('回复连接中断，请查看对话是否已收到消息')
    accepted = true
  } catch (cause) {
    if (controller.signal.aborted) return
    const detail = cause instanceof Error ? cause.message : '消息发送失败'
    error.value = (cause instanceof ApiError && cause.status === 404) || /agent not found/i.test(detail)
      ? '代码助手尚未在智能体平台注册'
      : detail
    if (!accepted) {
      messages.value = messages.value.filter(message => message.id !== id)
      if (!draft.value.trim()) draft.value = text
    }
  } finally {
    if (!controller.signal.aborted) {
      sending.value = false
      if (accepted) {
        hasSession = true
        void syncTranscript()
      }
    }
  }
}
</script>

<style scoped>
.code-assistant { display: flex; flex-direction: column; height: 100%; min-height: 0; background: var(--c-surface); border-left: 1px solid var(--c-line); }
.assistant-head { flex: none; display: flex; align-items: center; gap: 8px; min-height: 40px; padding: 0 12px; background: var(--c-bg); border-bottom: 1px solid var(--c-line); }
.assistant-head > .el-icon, .assistant-empty > .el-icon { color: var(--c-primary); font-size: 16px; }
.assistant-head h2 { margin: 0; font-size: 13px; flex: 1; }
.assistant-icon { display: grid; place-items: center; width: 28px; height: 28px; padding: 0; background: transparent; border: 0; border-radius: 6px; color: var(--c-muted); cursor: pointer; transition: transform .16s, background .16s; }
.assistant-icon:hover { background: var(--c-surface); color: var(--c-primary); }
.assistant-icon:active, .compose-footer button:active { transform: scale(.95); }
.assistant-log { flex: 1; min-height: 0; overflow: auto; padding: 14px 12px; }
.assistant-empty { display: grid; justify-items: center; padding: 30px 4px; color: var(--c-muted); text-align: center; }
.assistant-message { margin-bottom: 14px; min-width: 0; }
.message-author { display: block; margin-bottom: 4px; color: var(--c-muted); font-size: 11px; }
.message-text { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.65; }
.user { margin-left: 20px; }
.user .message-author { text-align: right; }
.user .message-text { padding: 9px 10px; border-radius: 8px; background: var(--c-bg); }
.assistant-status { margin: 0 12px 8px; color: var(--c-muted); overflow-wrap: anywhere; }
.thinking-dots { display: inline-flex; gap: 3px; margin-right: 5px; vertical-align: middle; color: var(--c-primary); }
.thinking-dots i { width: 4px; height: 4px; border-radius: 50%; background: currentColor; animation: assistant-thinking 1.2s ease-in-out infinite; }
.thinking-dots i:nth-child(2) { animation-delay: .14s; }
.thinking-dots i:nth-child(3) { animation-delay: .28s; }
@keyframes assistant-thinking { 0%, 60%, 100% { opacity: .4; } 30% { opacity: 1; } }
.assistant-status.error { color: var(--c-error); }
.assistant-compose { flex: none; margin: 0 12px 12px; padding: 8px; border: 1px solid var(--c-line); border-radius: 8px; transition: border-color .16s; }
.assistant-compose:focus-within { border-color: var(--c-primary); }
.assistant-compose textarea { display: block; width: 100%; max-height: 22vh; min-height: 46px; resize: vertical; box-sizing: border-box; border: 0; outline: 0; background: transparent; color: var(--c-ink); font: inherit; }
.compose-footer { display: flex; align-items: center; justify-content: space-between; gap: 8px; color: var(--c-muted); font-size: 11px; }
.compose-footer button { display: inline-flex; align-items: center; gap: 5px; padding: 6px 10px; border: 0; border-radius: 6px; color: white; background: var(--c-primary); cursor: pointer; transition: transform .16s, opacity .16s; }
.compose-footer .file-reference { padding: 5px 0; color: var(--c-primary); background: transparent; }
.compose-footer .file-reference:hover { text-decoration: underline; }
.compose-footer button:disabled { opacity: .45; cursor: default; }
.assistant-message-enter-active, .assistant-message-leave-active { transition: opacity .18s, transform .18s; }
.assistant-message-enter-from, .assistant-message-leave-to { opacity: 0; transform: translateY(4px); }
@media (prefers-reduced-motion: reduce) { *, *::before, *::after { transition: none !important; } .thinking-dots i { animation: none; } }
</style>
