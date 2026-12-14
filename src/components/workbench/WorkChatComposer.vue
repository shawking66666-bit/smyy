<template>
  <Transition name="outbox" appear>
  <div class="composer-bar work-chat-composer" :inert="deleting || undefined" :aria-busy="deleting" @dragover.prevent="dragging = true" @dragleave.self="dragging = false" @drop.prevent="onDrop">
    <div class="cw">
      <TransitionGroup name="outbox" tag="div" class="outbox-list" aria-live="polite">
        <article v-for="item in serverMessages" :key="item.queueItemId" class="outbox-item server-queue-item">
          <div class="delivery-head"><span>{{ item.dispatchState === 'queued' ? '已排队' : '正在交给智能体' }}</span><small>已保存到服务端</small></div>
          <textarea v-if="editing === item.queueItemId" v-model="editText" class="edit-input" aria-label="编辑排队消息" />
          <p v-else class="queued-text">{{ item.text }}</p>
          <div v-if="item.dispatchState === 'queued'" class="queue-actions">
            <button v-if="editing === item.queueItemId" type="button" :disabled="queueSaving" @click="saveServerEdit(item.queueItemId)">保存</button>
            <button v-else type="button" :disabled="queueSaving" @click="editing = item.queueItemId; editText = item.text"><EditPen />编辑</button>
            <button type="button" :disabled="queueSaving" @click="queueAction('remove', { queueItemId: item.queueItemId })"><Close />取消发送</button>
          </div>
        </article>
        <article v-for="item in pendingMessages" :key="item.id" class="outbox-item" :data-status="item.status">
          <div class="delivery-head"><span>{{ statusLabel[item.status] }}</span><small>{{ item.note }}</small></div>
          <textarea v-if="editing === item.id" v-model="editText" class="edit-input" aria-label="编辑待发送消息" />
          <p v-else class="queued-text">{{ item.text || '读取附件' }}</p>
          <div v-if="item.files.length" class="queue-files"><span v-for="attachment in item.files" :key="attachment.file.name"><Document />{{ attachment.file.name }}<small v-if="attachment.error">{{ attachment.error }}</small></span></div>
          <div class="queue-actions">
            <template v-if="item.status === 'queued' || item.status === 'failed'">
              <button v-if="editing === item.id" type="button" @click="saveEdit(item.id)">保存</button>
              <button v-else type="button" @click="edit(item)"><EditPen />编辑</button>
              <button v-if="item.status === 'failed'" type="button" @click="retry(item.id)"><RefreshRight />重试</button>
              <button type="button" @click="outbox.remove(item.id)"><Close />取消发送</button>
            </template>
            <button v-else-if="item.status === 'stopped'" type="button" @click="outbox.remove(item.id)">收起</button>
          </div>
        </article>
      </TransitionGroup>
      <Transition name="outbox"><p v-if="outbox.state.note || error" class="composer-note" :class="{ error }" role="status">{{ error || outbox.state.note }}</p></Transition>
      <div class="composer" :class="{ dragging }">
        <TransitionGroup name="outbox" tag="div" class="draft-files">
          <span v-for="(file, index) in files" :key="`${file.name}-${file.size}-${file.lastModified}`" class="draft-file">
            <Document /><span>{{ file.name }}</span><small>{{ formatSize(file.size) }}</small>
            <button type="button" :aria-label="`移除 ${file.name}`" @click="files.splice(index, 1)"><Close /></button>
          </span>
        </TransitionGroup>
        <textarea id="work-input" ref="input" rows="2" @input="draft = ($event.target as HTMLTextAreaElement).value" placeholder="说说你的想法 也可以拖入文件或粘贴图片" aria-label="对话消息" @keydown="onKeydown" @paste="onPaste" />
        <div class="cbar">
          <input ref="picker" class="file-picker" type="file" multiple :accept="accept" @change="onPick" />
          <button class="btn-ghost" type="button" aria-label="添加文件" @click="picker?.click()"><Paperclip /><span class="file-label">添加文件</span></button>
          <span class="hint">Enter 发送 · Shift+Enter 换行</span>
          <div class="spacer" />
          <button class="btn-send primary-action" :class="{ 'stop-button': showStop, 'icon-only': isWorking }" type="button" :aria-label="showStop ? '暂停当前任务' : '发送消息'" :title="showStop ? '停止当前运行' : '忙时加入服务端队列 不打断当前任务'" :disabled="outbox.state.stopping || queueSaving || (!showStop && !hasDraft) || outbox.queue?.uncertain" @click="showStop ? stop() : submit()">
            <Transition name="action-icon" mode="out-in"><VideoPause v-if="showStop" key="pause" /><Top v-else-if="isWorking" key="queue" class="queued-send-icon" aria-hidden="true" /><Position v-else key="send" /></Transition>
            <span v-if="!isWorking">发送</span>
          </button>
        </div>
      </div>
      <div class="composer-caption">
        <div class="recovery-actions">
          <button v-if="outbox.queue?.uncertain" type="button" :disabled="queueSaving" @click="verifyQueue">核对提交</button>
          <button v-if="outbox.queue?.snapshot?.pauseReason" type="button" :disabled="queueSaving" @click="queueAction('resume')">继续服务端队列</button>
          <Transition name="outbox"><button v-if="outbox.state.paused && pendingMessages.some(item => item.status === 'queued' || item.status === 'failed')" type="button" @click="outbox.resume()">继续发送队列</button></Transition>
          <button class="reconnect-button" type="button" :disabled="reconnecting || outbox.state.stopping" :aria-busy="reconnecting" title="同步原会话输出 保留后台任务和输入草稿" @click="reconnect"><RefreshRight />{{ reconnecting ? '正在连接' : '恢复连接' }}</button>
        </div>
      </div>
      <Transition name="outbox"><p v-if="outbox.remote.note || outbox.queue?.note" class="composer-note error" role="status">{{ outbox.remote.note || outbox.queue?.note }}</p></Transition>
      <Transition name="outbox"><p v-if="recoveryNote" class="composer-note" role="status">{{ recoveryNote }}</p></Transition>
    </div>
  </div>
  </Transition>
</template>

<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useRoute } from 'vue-router'
import { Close, Document, EditPen, Paperclip, Position, RefreshRight, Top, VideoPause } from '@element-plus/icons-vue'
import { createWorkChatOutbox } from '@/legacy/bridge/workChat'
import { status as analysisStatus } from '@/stores/analysis'
import { RETRY_GATE_PROMPT } from '@/utils/analysis/turnHandoff'
import { precheckFiles } from '@/api/attachment'
import { ALLOWED_EXTENSIONS } from '@/types/sandbox'
import { currentId } from '@/stores/tasks'
import { taskScope } from '@/stores/taskScope'
import { handleChatEnter } from '@/utils/chatEnter'
import type { OutboxMessage, DeliveryStatus } from '@/utils/analysis/messageOutbox'

const props = defineProps<{ deleting?: boolean }>()
const outbox = shallowRef(createWorkChatOutbox())
const pendingMessages = computed(() => outbox.value.state.items.filter(item => item.status !== 'sent'))
const serverMessages = computed(() => outbox.value.queue?.snapshot?.items || [])
const queueSaving = computed(() => !!outbox.value.queue?.saving)
const draft = ref('')
const hasDraft = computed(() => !!draft.value.trim() || files.value.length > 0)
const isWorking = computed(() => outbox.value.remote.busy || analysisStatus() === 'running')
const showStop = computed(() => !hasDraft.value && isWorking.value)
let syncTimer: ReturnType<typeof setTimeout> | undefined
let mounted = true
const route = useRoute()
const files = ref<File[]>([])
const input = ref<HTMLTextAreaElement | null>(null)
const picker = ref<HTMLInputElement | null>(null)
const dragging = ref(false)
const error = ref('')
const editing = ref('')
const editText = ref('')
const reconnecting = ref(false)
const recoveryNote = ref('')
const accept = ALLOWED_EXTENSIONS.map(ext => `.${ext}`).join(',')
const statusLabel: Record<DeliveryStatus, string> = { queued: '待发送', uploading: '上传中', sending: '发送中', confirming: '正在核对受理', sent: '已发送', failed: '发送失败', stopped: '已停止' }

function submit(): void {
  if (props.deleting) return
  const text = input.value?.value.trim() || ''
  if (!text && !files.value.length) { error.value = '写一句话或添加文件后再发送'; return }
  error.value = ''
  void outbox.value.submit(text, [...files.value], 'queue')
  files.value = []; draft.value = ''
  if (input.value) { input.value.value = ''; input.value.style.height = 'auto' }
}
function addFiles(incoming: File[]): void {
  const result = precheckFiles(incoming)
  error.value = result.rejected.map(item => item.message).join('；')
  for (const file of result.accepted) {
    if (!files.value.some(item => item.name === file.name && item.size === file.size && item.lastModified === file.lastModified)) files.value.push(file)
  }
}
function onPick(event: Event): void {
  const target = event.target as HTMLInputElement
  addFiles(Array.from(target.files || []))
  target.value = ''
}
function onDrop(event: DragEvent): void { dragging.value = false; addFiles(Array.from(event.dataTransfer?.files || [])) }
function onPaste(event: ClipboardEvent): void {
  const pasted = Array.from(event.clipboardData?.files || [])
  if (pasted.length) { event.preventDefault(); addFiles(pasted) }
}
function onKeydown(event: KeyboardEvent): void {
  handleChatEnter(event, () => { if (!outbox.value.state.stopping) submit() })
}
function edit(item: OutboxMessage): void {
  // Freeze delivery while the user changes a queued instruction.
  outbox.value.state.paused = true
  editing.value = item.id; editText.value = item.text
}
function saveEdit(id: string): void {
  const item = outbox.value.state.items.find(item => item.id === id)
  if (!editText.value.trim() && !item?.files.length) { error.value = '消息不能为空'; return }
  outbox.value.update(id, editText.value); editing.value = ''; outbox.value.resume()
}
function retry(id: string): void {
  const item = outbox.value.state.items.find(item => item.id === id)
  if (item) { outbox.value.update(id, item.text); outbox.value.resume() }
}
async function stop(): Promise<void> { await outbox.value.stop(); await outbox.value.refresh() }
async function queueAction(type: string, payload: Record<string, unknown> = {}): Promise<void> {
  const target = outbox.value
  try { await target.queueCommand(type, payload); if (target === outbox.value) editing.value = '' }
  catch (cause) { if (target === outbox.value) error.value = cause instanceof Error ? cause.message : '队列操作失败' }
}
async function saveServerEdit(id: string): Promise<void> {
  if (!editText.value.trim()) { error.value = '消息不能为空'; return }
  await queueAction('edit', { queueItemId: id, text: editText.value })
}
async function verifyQueue(): Promise<void> {
  const target = outbox.value
  try { await target.verifyQueue(); if (target === outbox.value) error.value = '' }
  catch (cause) { if (target === outbox.value) error.value = cause instanceof Error ? cause.message : '核对失败' }
}
async function syncQueue(): Promise<void> {
  if (!props.deleting) await outbox.value.refresh()
  if (mounted) syncTimer = setTimeout(() => { void syncQueue() }, 2000)
}
async function reconnect(): Promise<void> {
  if (props.deleting) return
  const target = outbox.value
  reconnecting.value = true
  recoveryNote.value = ''; error.value = ''
  try {
    await target.refresh()
    await target.reconnect()
    if (target === outbox.value) recoveryNote.value = '正在同步原会话 请查看对话区的恢复状态'
  } catch (cause) {
    if (target === outbox.value) error.value = cause instanceof Error ? cause.message : '恢复连接失败 请稍后重试'
  } finally {
    if (target === outbox.value) reconnecting.value = false
  }
}
function formatSize(size: number): string { return size >= 1024 * 1024 ? `${(size / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(size / 1024)} KB` }
function onLegacySubmit(): void { submit() }
function onGateRetry(event: MouseEvent): void {
  if (props.deleting) return
  const button = (event.target as Element).closest<HTMLButtonElement>('[data-retry-gate]')
  if (!button || button.disabled) return
  button.disabled = true
  outbox.value.enqueue(RETRY_GATE_PROMPT, [], { next: true })
  outbox.value.resume()
}
watch(() => props.deleting, deleting => {
  outbox.value.dispose()
  if (!deleting) outbox.value = createWorkChatOutbox()
}, { flush: 'sync' })
watch(() => [currentId.value, taskScope.value?.key, route.path], () => {
  outbox.value.dispose(); outbox.value = createWorkChatOutbox()
  files.value = []; error.value = ''; editing.value = ''
  reconnecting.value = false; recoveryNote.value = ''; draft.value = ''
  if (input.value) input.value.value = ''
}, { flush: 'sync' })
onMounted(() => {
  void syncQueue()
  input.value?.addEventListener('smyy:chat-submit', onLegacySubmit)
  document.getElementById('stream-in')?.addEventListener('click', onGateRetry)
})
onBeforeUnmount(() => {
  mounted = false
  clearTimeout(syncTimer)
  input.value?.removeEventListener('smyy:chat-submit', onLegacySubmit)
  document.getElementById('stream-in')?.removeEventListener('click', onGateRetry)
  outbox.value.dispose()
})
</script>

<style scoped lang="scss">
@use '@/styles/chatComposer.scss' as chat;
.work-chat-composer { flex-shrink: 0; container-type: inline-size; }
.work-chat-composer .cw { width: 100%; }
.work-chat-composer svg { width: 15px; height: 15px; flex-shrink: 0; }
.work-chat-composer button { @include chat.action; cursor: pointer; }
.work-chat-composer button:hover:not(:disabled) { transform: translateY(-1px); }
.work-chat-composer button:active:not(:disabled) { transform: scale(.97); }
.work-chat-composer button:focus-visible { outline-color: var(--c-primary-ink); }
.work-chat-composer button:disabled { opacity: .45; cursor: wait; }
.work-chat-composer .composer { @include chat.surface; }
.work-chat-composer .composer textarea { @include chat.field; }
.work-chat-composer .composer.dragging { border-color: var(--c-primary); box-shadow: 0 0 0 3px rgb(18 165 148 / 12%); }
.file-picker { display: none; }
.outbox-list { max-height: 230px; overflow: auto; display: grid; gap: 8px; margin-bottom: 8px; }
.outbox-list:empty { display: none; }
.outbox-item { padding: 11px 14px; border: 1px solid var(--c-line); border-radius: 14px; background: var(--c-surface); box-shadow: var(--shadow-card); }
.outbox-item[data-status='failed'] { border-color: var(--c-error); }
.delivery-head { display: flex; align-items: baseline; gap: 10px; color: var(--c-primary-ink); font-size: 12px; }
.delivery-head span { padding: 2px 8px; border-radius: 999px; background: var(--c-primary-soft); font-weight: 700; }
.delivery-head small { color: var(--c-muted); overflow-wrap: anywhere; }
.queued-text { margin: 6px 0; font-size: 13px; color: var(--c-ink); white-space: pre-wrap; overflow-wrap: anywhere; max-height: 72px; overflow: auto; }
.queue-actions { display: flex; justify-content: flex-end; gap: 10px; }
.queue-actions button, .composer-caption button { border: 0; background: transparent; color: var(--c-primary-ink); padding: 3px; font-size: 12px; }
.draft-files, .queue-files { display: flex; flex-wrap: wrap; gap: 6px; }
.draft-files:not(:empty) { padding: 10px 14px 0; }
.draft-file, .queue-files > span { display: inline-flex; align-items: center; gap: 5px; max-width: 100%; background: var(--c-primary-soft); color: var(--c-primary-ink); border: 1px solid var(--c-line); border-radius: 999px; padding: 4px 10px; font-size: 12px; }
.draft-file > span { max-width: 200px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.draft-file small { color: var(--c-muted); }
.draft-file button { border: 0; background: transparent; color: inherit; padding: 1px; }
.queue-files > span { overflow-wrap: anywhere; }
.queue-files small { color: var(--c-error); }
.edit-input { width: 100%; min-height: 55px; margin-top: 8px; padding: 8px 10px; font: inherit; border: 1px solid var(--c-line-strong); border-radius: 10px; }
.composer-note { color: var(--c-ink-2); font-size: 12px; margin: 7px 0; }
.composer-note.error { color: var(--c-error); }
.composer-caption { display: flex; justify-content: flex-end; align-items: center; gap: 8px; margin-top: 7px; color: var(--c-muted); font-size: 11px; }
.recovery-actions { display: flex; align-items: center; gap: 10px; flex-shrink: 0; }
.composer-caption .reconnect-button { min-height: 32px; padding: 4px 6px; }
.work-chat-composer .cbar { flex-wrap: wrap; }
.primary-action { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-width: 88px; }
.action-icon-enter-active, .action-icon-leave-active { transition: opacity .12s ease, transform .12s ease; }
.action-icon-enter-from, .action-icon-leave-to { opacity: 0; transform: scale(.7); }
.work-chat-composer .btn-ghost { border-radius: 999px; min-height: 36px; padding: 6px 13px; }
.work-chat-composer .stop-button:hover:not(:disabled) { border-color: #f0b5b2; background: #fff6f5; color: #c0392b; }
.work-chat-composer .btn-send { min-height: 36px; padding: 7px 18px; border-radius: 999px; background: linear-gradient(125deg, #12a594 0%, #1e9fc4 100%); color: #fff; box-shadow: 0 4px 14px -3px rgb(18 165 148 / 38%); }
.work-chat-composer .btn-send.icon-only { width: 36px; min-width: 36px; padding: 7px; }
.work-chat-composer .btn-send:hover:not(:disabled) { filter: brightness(1.04); box-shadow: 0 6px 18px -3px rgb(18 165 148 / 46%); }
.outbox-enter-active, .outbox-leave-active, .outbox-move { transition: opacity .18s ease, transform .18s ease; }
.outbox-enter-from, .outbox-leave-to { opacity: 0; transform: translateY(8px) scale(.98); }
@media (max-width: 700px) {
  #view-work .work-chat-composer .cbar { display: flex; gap: 8px; padding: 6px 8px; }
  .work-chat-composer .hint, .file-label, .stop-label, .work-chat-composer .spacer { display: none; }
  .work-chat-composer .btn-ghost { padding: 7px 4px; font-size: 12px; white-space: nowrap; }
  .work-chat-composer .btn-send { padding: 7px 8px; font-size: 12px; }
  .composer-caption { flex-wrap: wrap; }
  .outbox-list { max-height: 140px; }
}
@container (max-width: 520px) {
  .work-chat-composer .hint { display: none; }
  .work-chat-composer .cbar { gap: 6px; padding: 6px 8px 8px; }
}
@container (max-width: 380px) {
  .work-chat-composer .file-label, .work-chat-composer .stop-label { display: none; }
}
@media (prefers-reduced-motion: reduce) { .work-chat-composer *, .outbox-enter-active, .outbox-leave-active, .outbox-move, .action-icon-enter-active, .action-icon-leave-active { transition-property: color, background-color, border-color !important; } .work-chat-composer button:hover, .work-chat-composer button:active { transform: none; } }
</style>
