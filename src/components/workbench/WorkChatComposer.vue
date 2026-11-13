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
        <textarea id="work-input" ref="input" rows="1" placeholder="说说你的想法 也可以拖入文件或粘贴图片" aria-label="对话消息" @keydown="onKeydown" @paste="onPaste" />
        <div class="cbar">
          <input ref="picker" class="file-picker" type="file" multiple :accept="accept" @change="onPick" />
          <button class="btn-ghost" type="button" aria-label="添加文件" @click="picker?.click()"><Paperclip /><span class="file-label">添加文件</span></button>
          <span class="hint">Enter 发送 · Shift+Enter 换行</span>
          <div class="spacer" />
          <button class="btn-ghost stop-button" type="button" aria-label="停止当前任务" title="停止当前任务" :disabled="outbox.state.stopping" @click="stop"><VideoPause /><span class="stop-label">{{ outbox.state.stopping ? '正在停止' : '停止' }}</span></button>
          <button class="btn-ghost interrupt-button" type="button" :disabled="outbox.state.stopping || checkingFiles > 0" @click="submit(true)">打断并发送</button>
          <button class="btn-send" type="button" :disabled="outbox.state.stopping || checkingFiles > 0" @click="submit(false)">{{ checkingFiles ? '检查附件中' : '发送' }}<Position /></button>
        </div>
      </div>
      <!-- 2026-11-10：常驻小字提示已删（用户定版）；这行只在队列暂停、可点「继续发送队列」时出现 -->
      <div v-if="outbox.state.paused" class="composer-caption"><button type="button" @click="outbox.resume()">继续发送队列</button></div>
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
import { fetchAttachmentMaxBytes, precheckFiles } from '@/api/attachment'
import { ALLOWED_EXTENSIONS } from '@/types/sandbox'
import { currentId } from '@/stores/tasks'
import { taskScope } from '@/stores/taskScope'
import type { OutboxMessage, DeliveryStatus } from '@/utils/analysis/messageOutbox'

const outbox = shallowRef(createWorkChatOutbox())
const pendingMessages = computed(() => outbox.value.state.items.filter(item => item.status !== 'sent'))
const route = useRoute()
const files = ref<File[]>([])
const input = ref<HTMLTextAreaElement | null>(null)
const picker = ref<HTMLInputElement | null>(null)
const dragging = ref(false)
const error = ref('')
const checkingFiles = ref(0)
const editing = ref('')
const editText = ref('')
const accept = ALLOWED_EXTENSIONS.map(ext => `.${ext}`).join(',')
const statusLabel: Record<DeliveryStatus, string> = { queued: '待发送', uploading: '上传中', sending: '发送中', sent: '已发送', failed: '未完成', stopped: '已停止' }

function submit(interrupt = false): void {
  if (checkingFiles.value) return
  const text = input.value?.value.trim() || ''
  if (!text && !files.value.length) { error.value = '写一句话或添加文件后再发送'; return }
  error.value = ''
  if (interrupt) outbox.value.state.paused = true
  const id = outbox.value.enqueue(text, [...files.value])
  files.value = []
  if (input.value) { input.value.value = ''; input.value.style.height = 'auto' }
  if (interrupt) void outbox.value.interruptAndSend(id)
}
async function addFiles(incoming: File[]): Promise<void> {
  if (!incoming.length) return
  const composer = outbox.value
  checkingFiles.value++
  const maxBytes = await fetchAttachmentMaxBytes()
  if (outbox.value !== composer || !input.value) return
  checkingFiles.value--
  const result = precheckFiles(incoming, maxBytes)
  error.value = result.rejected.map(item => item.message).join('；')
  for (const file of result.accepted) {
    if (!files.value.some(item => item.name === file.name && item.size === file.size && item.lastModified === file.lastModified)) files.value.push(file)
  }
}
function onPick(event: Event): void {
  const target = event.target as HTMLInputElement
  void addFiles(Array.from(target.files || []))
  target.value = ''
}
function onDrop(event: DragEvent): void { dragging.value = false; void addFiles(Array.from(event.dataTransfer?.files || [])) }
function onPaste(event: ClipboardEvent): void {
  const pasted = Array.from(event.clipboardData?.files || [])
  if (pasted.length) { event.preventDefault(); void addFiles(pasted) }
}
function onKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return
  event.preventDefault()
  if (!outbox.value.state.stopping) submit()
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
  files.value = []; error.value = ''; editing.value = ''; checkingFiles.value = 0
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

<style scoped>
.work-chat-composer { flex-shrink: 0; }
.work-chat-composer .cw { width: 100%; }
.work-chat-composer svg { width: 15px; height: 15px; flex-shrink: 0; }
.work-chat-composer button { display: inline-flex; align-items: center; justify-content: center; gap: 5px; cursor: pointer; transition: transform .16s ease, background .16s ease, opacity .16s ease; }
.work-chat-composer button:hover:not(:disabled) { transform: translateY(-1px); }
.work-chat-composer button:active:not(:disabled) { transform: scale(.97); }
.work-chat-composer button:focus-visible { outline: 2px solid #2563eb; outline-offset: 3px; }
.work-chat-composer button:disabled { opacity: .45; cursor: wait; }
.work-chat-composer .composer { transition: border-color .2s, box-shadow .2s; }
/* 聚焦只补一圈青绿描边，大阴影交给原型那条「云」规则，别叠成两层 */
.work-chat-composer .composer:focus-within, .work-chat-composer .composer.dragging { border-color: #12a594; box-shadow: 0 0 0 3px #12a5941f; }
.file-picker { display: none; }
.outbox-list { max-height: 230px; overflow: auto; display: grid; gap: 8px; margin-bottom: 8px; }
.outbox-list:empty { display: none; }
.outbox-item { padding: 10px 12px; border: 1px solid #dbe4f0; border-radius: 12px; background: #fff; }
.outbox-item[data-status='failed'] { border-color: #f3b3b3; }
.delivery-head { display: flex; align-items: baseline; gap: 10px; color: #2563eb; font-size: 12px; }
.delivery-head small { color: #64748b; overflow-wrap: anywhere; }
.queued-text { margin: 5px 0; font-size: 13px; color: #172033; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 72px; overflow: auto; }
.queue-actions { display: flex; justify-content: flex-end; gap: 10px; }
.queue-actions button, .composer-caption button { border: 0; background: transparent; color: #2563eb; padding: 3px; font-size: 12px; }
.draft-files, .queue-files { display: flex; flex-wrap: wrap; gap: 6px; }
.draft-files:not(:empty) { padding: 10px 12px 0; }
.draft-file, .queue-files > span { display: inline-flex; align-items: center; gap: 5px; max-width: 100%; background: #f0f5ff; color: #23457b; border: 1px solid #dbe7fc; border-radius: 8px; padding: 5px 7px; font-size: 12px; }
.draft-file > span { max-width: 200px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.draft-file small { color: #64748b; }
.draft-file button { border: 0; background: transparent; color: inherit; padding: 1px; }
.queue-files > span { overflow-wrap: anywhere; }
.queue-files small { color: #b42318; }
.edit-input { width: 100%; min-height: 55px; margin-top: 8px; padding: 8px; font: inherit; border: 1px solid #93b4ed; border-radius: 8px; }
.composer-note { color: #475569; font-size: 12px; margin: 7px 0; }
.composer-note.error { color: #b42318; }
.composer-caption { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-top: 7px; color: #7b8797; font-size: 11px; }
.work-chat-composer .interrupt-button { color: #2563eb; }
.work-chat-composer .btn-send { background: #2563eb; color: #fff; }
.work-chat-composer .btn-send:hover:not(:disabled) { background: #1d4ed8; }
.outbox-enter-active, .outbox-leave-active, .outbox-move { transition: opacity .18s ease, transform .18s ease; }
.outbox-enter-from, .outbox-leave-to { opacity: 0; transform: translateY(8px) scale(.98); }
@media (max-width: 700px) {
  #view-work .work-chat-composer .cbar { display: grid; grid-template-columns: 32px 32px minmax(0, 1fr) auto; gap: 4px; padding-left: 112px; }
  .work-chat-composer .hint, .file-label, .stop-label, .work-chat-composer .spacer { display: none; }
  .work-chat-composer .btn-ghost { padding: 7px 4px; font-size: 12px; white-space: nowrap; }
  .work-chat-composer .btn-send { padding: 7px 8px; font-size: 12px; }
  .composer-caption { align-items: flex-start; }
  .outbox-list { max-height: 140px; }
}
@media (prefers-reduced-motion: reduce) { .work-chat-composer *, .outbox-enter-active, .outbox-leave-active, .outbox-move { transition: none !important; } .work-chat-composer button:hover, .work-chat-composer button:active { transform: none; } }
</style>
