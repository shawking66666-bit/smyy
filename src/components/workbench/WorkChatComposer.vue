<template>
  <Transition name="outbox" appear>
  <div class="composer-bar work-chat-composer" @dragover.prevent="dragging = true" @dragleave.self="dragging = false" @drop.prevent="onDrop">
    <div class="cw">
      <TransitionGroup name="outbox" tag="div" class="outbox-list" aria-live="polite">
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
        <textarea id="work-input" ref="input" rows="2" placeholder="说说你的想法 也可以拖入文件或粘贴图片" aria-label="对话消息" @keydown="onKeydown" @paste="onPaste" />
        <div class="cbar">
          <input ref="picker" class="file-picker" type="file" multiple :accept="accept" @change="onPick" />
          <button class="btn-ghost" type="button" aria-label="添加文件" @click="picker?.click()"><Paperclip /><span class="file-label">添加文件</span></button>
          <span class="hint">Enter 发送 · Shift+Enter 换行</span>
          <div class="spacer" />
          <button class="btn-ghost stop-button" type="button" aria-label="停止当前任务" title="停止当前任务" :disabled="outbox.state.stopping" @click="stop"><VideoPause /><span class="stop-label">{{ outbox.state.stopping ? '正在停止' : '停止' }}</span></button>
          <button class="btn-send" type="button" :disabled="outbox.state.stopping" @click="submit()">发送<Position /></button>
        </div>
      </div>
      <div v-if="outbox.state.paused && pendingMessages.some(item => item.status === 'queued' || item.status === 'failed')" class="composer-caption"><button type="button" @click="outbox.resume()">继续发送队列</button></div>
    </div>
  </div>
  </Transition>
</template>

<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { useRoute } from 'vue-router'
import { Close, Document, EditPen, Paperclip, Position, RefreshRight, VideoPause } from '@element-plus/icons-vue'
import { createWorkChatOutbox } from '@/legacy/bridge/workChat'
import { RETRY_GATE_PROMPT } from '@/utils/analysis/turnHandoff'
import { precheckFiles } from '@/api/attachment'
import { ALLOWED_EXTENSIONS } from '@/types/sandbox'
import { currentId } from '@/stores/tasks'
import { taskScope } from '@/stores/taskScope'
import { handleChatEnter } from '@/utils/chatEnter'
import type { OutboxMessage, DeliveryStatus } from '@/utils/analysis/messageOutbox'

const outbox = shallowRef(createWorkChatOutbox())
const pendingMessages = computed(() => outbox.value.state.items.filter(item => item.status !== 'sent'))
const route = useRoute()
const files = ref<File[]>([])
const input = ref<HTMLTextAreaElement | null>(null)
const picker = ref<HTMLInputElement | null>(null)
const dragging = ref(false)
const error = ref('')
const editing = ref('')
const editText = ref('')
const accept = ALLOWED_EXTENSIONS.map(ext => `.${ext}`).join(',')
const statusLabel: Record<DeliveryStatus, string> = { queued: '待发送', uploading: '上传中', sending: '发送中', confirming: '正在核对受理', sent: '已发送', failed: '发送失败', stopped: '已停止' }

function submit(): void {
  const text = input.value?.value.trim() || ''
  if (!text && !files.value.length) { error.value = '写一句话或添加文件后再发送'; return }
  error.value = ''
  void outbox.value.submit(text, [...files.value])
  files.value = []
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
async function stop(): Promise<void> { await outbox.value.stop() }
function formatSize(size: number): string { return size >= 1024 * 1024 ? `${(size / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(size / 1024)} KB` }
function onLegacySubmit(): void { submit() }
function onGateRetry(event: MouseEvent): void {
  const button = (event.target as Element).closest<HTMLButtonElement>('[data-retry-gate]')
  if (!button || button.disabled) return
  button.disabled = true
  outbox.value.enqueue(RETRY_GATE_PROMPT, [], { next: true })
  outbox.value.resume()
}
watch(() => [currentId.value, taskScope.value?.key, route.path], () => {
  outbox.value.dispose(); outbox.value = createWorkChatOutbox()
  files.value = []; error.value = ''; editing.value = ''
  if (input.value) input.value.value = ''
}, { flush: 'sync' })
onMounted(() => {
  input.value?.addEventListener('smyy:chat-submit', onLegacySubmit)
  document.getElementById('stream-in')?.addEventListener('click', onGateRetry)
})
onBeforeUnmount(() => {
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
.composer-caption { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-top: 7px; color: var(--c-muted); font-size: 11px; }
.work-chat-composer .btn-ghost { border-radius: 999px; min-height: 36px; padding: 6px 13px; }
.work-chat-composer .stop-button:hover:not(:disabled) { border-color: #f0b5b2; background: #fff6f5; color: #c0392b; }
.work-chat-composer .btn-send { min-height: 36px; padding: 7px 18px; border-radius: 999px; background: linear-gradient(125deg, #12a594 0%, #1e9fc4 100%); color: #fff; box-shadow: 0 4px 14px -3px rgb(18 165 148 / 38%); }
.work-chat-composer .btn-send:hover:not(:disabled) { filter: brightness(1.04); box-shadow: 0 6px 18px -3px rgb(18 165 148 / 46%); }
.outbox-enter-active, .outbox-leave-active, .outbox-move { transition: opacity .18s ease, transform .18s ease; }
.outbox-enter-from, .outbox-leave-to { opacity: 0; transform: translateY(8px) scale(.98); }
@media (max-width: 700px) {
  #view-work .work-chat-composer .cbar { display: grid; grid-template-columns: 32px 32px minmax(0, 1fr); gap: 4px; padding-left: 112px; }
  .work-chat-composer .hint, .file-label, .stop-label, .work-chat-composer .spacer { display: none; }
  .work-chat-composer .btn-ghost { padding: 7px 4px; font-size: 12px; white-space: nowrap; }
  .work-chat-composer .btn-send { padding: 7px 8px; font-size: 12px; }
  .composer-caption { align-items: flex-start; }
  .outbox-list { max-height: 140px; }
}
@container (max-width: 520px) {
  .work-chat-composer .hint { display: none; }
  .work-chat-composer .cbar { gap: 6px; padding: 6px 8px 8px; }
}
@container (max-width: 380px) {
  .work-chat-composer .file-label, .work-chat-composer .stop-label { display: none; }
}
@media (prefers-reduced-motion: reduce) { .work-chat-composer *, .outbox-enter-active, .outbox-leave-active, .outbox-move { transition: none !important; } .work-chat-composer button:hover, .work-chat-composer button:active { transform: none; } }
</style>
