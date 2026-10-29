<template>
  <Teleport to="body">
    <div class="demo-widget" @keydown.esc.stop="closePanel">
      <Transition name="demo-fade" appear>
        <button ref="launcher" class="demo-launch" type="button" :class="{ dragging }"
          :style="{ left: `${position.x}px`, top: `${position.y}px` }"
          aria-label="本地演示 拖动可移动 点击查看存档" :aria-expanded="visible" aria-controls="demo-archives"
          @pointerdown="startDrag" @pointermove="moveDrag" @pointerup="endDrag" @pointercancel="cancelDrag"
          @click="togglePanel">
          <FolderChecked aria-hidden="true" /> 本地演示<span v-if="demoBackups.length" class="demo-count">{{ demoBackups.length }}</span>
        </button>
      </Transition>
      <Transition name="demo-fade">
        <section v-if="visible" id="demo-archives" ref="panel" class="demo-panel" role="dialog" aria-label="本地演示存档"
          :style="panelStyle" tabindex="-1">
          <header class="demo-header" @pointerdown="startDrag" @pointermove="moveDrag" @pointerup="endDrag" @pointercancel="cancelDrag">
            <strong>对话存档 <small>{{ demoBackups.length }}</small></strong>
            <button class="demo-icon" type="button" aria-label="关闭存档" @pointerdown.stop @click="closePanel"><Close /></button>
          </header>
          <p class="demo-caption">拖动入口或标题可移动</p>
          <TransitionGroup name="demo-fade" tag="div" class="demo-list" aria-label="选择存档">
            <button v-for="backup in demoBackups" :key="backup.task.id" class="demo-record" type="button"
              :class="{ selected: selectedId === backup.task.id }" :aria-pressed="selectedId === backup.task.id"
              @click="selectedId = backup.task.id">
              <strong>{{ shortTitle(backup.task.title) }}</strong>
              <span>步骤 {{ backup.task.step + 1 }} · {{ new Date(backup.savedAt).toLocaleString('zh-CN', { hour12: false }) }}</span>
            </button>
          </TransitionGroup>
          <p v-if="!demoBackups.length" class="demo-empty">还没有存档 保存当前对话即可</p>
          <p class="demo-note">仅保存在当前浏览器和账号<br>附件与生成文件仍需原后端可用</p>
          <Transition name="demo-fade" mode="out-in">
            <p v-if="error || demoBackupError" :key="error || demoBackupError" class="demo-error" role="alert">{{ error || demoBackupError }}</p>
            <p v-else-if="notice" :key="notice" class="demo-notice" role="status">{{ notice }}</p>
          </Transition>
          <footer class="demo-actions">
            <button type="button" :disabled="route.name !== 'work' || !currentId" @click="saveCurrent">{{ currentSaved ? '更新当前对话' : '保存当前对话' }}</button>
            <button class="demo-primary" type="button" :disabled="!selectedBackup" @click="continueTask">打开所选</button>
            <button class="demo-delete" type="button" :disabled="!selectedBackup" @click="deleteSelected"><Delete aria-hidden="true" />删除所选存档</button>
          </footer>
        </section>
      </Transition>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Close, Delete, FolderChecked } from '@element-plus/icons-vue'
import { demoBackups, demoBackupError, demoBackupInitialized, removeDemoBackup, saveDemoBackup } from '@/stores/demoBackup'
import { currentId, getTask, restoreDemoTask, shortTitle } from '@/stores/tasks'
import { runtime } from '@/legacy/prototype/shared/state'
import { workMountedId, workSessionResume } from '@/legacy/prototype/workbench/session'

const route = useRoute()
const router = useRouter()
const visible = ref(false)
const error = ref('')
const notice = ref('')
const selectedId = ref(demoBackups.value[0]?.task.id ?? '')
const selectedBackup = computed(() => demoBackups.value.find(item => item.task.id === selectedId.value))
const currentSaved = computed(() => demoBackups.value.some(item => item.task.id === currentId.value))
const launcher = ref<HTMLButtonElement>()
const panel = ref<HTMLElement>()
const viewport = ref({ width: window.innerWidth, height: window.innerHeight })
const position = ref({ x: 18, y: window.innerHeight - (window.innerWidth <= 680 ? 126 : 56) })
const dragging = ref(false)
let drag: { x: number; y: number; left: number; top: number } | undefined
let moved = false
const panelStyle = computed(() => {
  const width = Math.min(300, viewport.value.width - 16)
  const above = position.value.y > viewport.value.height / 2
  return { width: `${width}px`, left: `${Math.max(8, Math.min(position.value.x, viewport.value.width - width - 8))}px`,
    ...(above ? { bottom: `${viewport.value.height - position.value.y + 8}px` } : { top: `${position.value.y + 44}px` }),
    maxHeight: `${Math.min(430, above ? position.value.y - 16 : viewport.value.height - position.value.y - 52)}px` }
})

function startDrag(event: PointerEvent) {
  if (event.button !== 0) return
  moved = false
  drag = { x: event.clientX, y: event.clientY, left: position.value.x, top: position.value.y }
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
}
function moveDrag(event: PointerEvent) {
  if (!drag) return
  const dx = event.clientX - drag.x, dy = event.clientY - drag.y
  if (!moved && Math.hypot(dx, dy) < 5) return
  moved = true
  dragging.value = true
  position.value = { x: drag.left + dx, y: drag.top + dy }
  clampPosition()
}
function endDrag(event: PointerEvent) {
  drag = undefined
  dragging.value = false
  if (event.currentTarget !== launcher.value) moved = false
}
function cancelDrag(event: PointerEvent) { endDrag(event); moved = false }
function clampPosition() {
  viewport.value = { width: window.innerWidth, height: window.innerHeight }
  position.value = { x: Math.max(8, Math.min(position.value.x, viewport.value.width - (launcher.value?.offsetWidth ?? 130) - 8)),
    y: Math.max(8, Math.min(position.value.y, viewport.value.height - 44)) }
}
async function togglePanel() {
  if (moved) { moved = false; return }
  visible.value = !visible.value
  if (visible.value) { await nextTick(); panel.value?.focus() }
}
function closePanel() { visible.value = false; launcher.value?.focus() }

function saveCurrent() {
  error.value = ''
  notice.value = ''
  try {
    const host = Array.from(document.querySelectorAll<HTMLElement>('#stream-in [data-work-task]'))
      .find(el => el.dataset.workTask === currentId.value)
    if (route.name !== 'work' || workMountedId() !== currentId.value || !host) {
      throw new Error('请等待当前任务对话显示后再保存')
    }
    saveDemoBackup({ taskId: currentId.value, stream: host.innerHTML,
      rail: document.getElementById('rail-gate-list')?.innerHTML || '', step: runtime.curStep,
      draft: (document.getElementById('work-input') as HTMLTextAreaElement | null)?.value || '' })
    selectedId.value = currentId.value
    notice.value = `已保存 ${new Date().toLocaleTimeString('zh-CN', { hour12: false })}`
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '保存失败 本地空间可能已满'
  }
}
function deleteSelected() {
  const backup = selectedBackup.value
  if (!backup) return
  error.value = ''
  notice.value = ''
  try {
    removeDemoBackup(backup.task.id)
    clearTimeout(initialSave)
    notice.value = '已删除本地存档 当前对话仍保留'
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '删除存档失败 请重试'
  }
}
async function continueTask() {
  const backup = selectedBackup.value
  if (!backup) return
  error.value = ''
  try {
    const sameTask = currentId.value === backup.task.id
    const existed = !!getTask(backup.task.id)
    const task = restoreDemoTask(backup.task)
    await router.push('/work')
    await nextTick()
    if (workMountedId() !== task.id) workSessionResume(task)
    const input = document.getElementById('work-input') as HTMLTextAreaElement | null
    if (input && (!existed || !sameTask || !input.value)) {
      input.value = backup.draft
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    closePanel()
  } catch (reason) {
    error.value = reason instanceof Error ? reason.message : '恢复任务失败'
  }
}
let initialSave: ReturnType<typeof setTimeout> | undefined
watch([() => route.name, currentId], () => {
  clearTimeout(initialSave)
  if (route.name === 'work' && currentId.value && !demoBackupInitialized.value && !demoBackupError.value) {
    initialSave = setTimeout(saveCurrent, 800)
  }
}, { immediate: true, flush: 'post' })
watch(demoBackups, records => {
  if (!records.some(item => item.task.id === selectedId.value)) selectedId.value = records[0]?.task.id ?? ''
})
onMounted(() => { clampPosition(); window.addEventListener('resize', clampPosition) })
onBeforeUnmount(() => { clearTimeout(initialSave); window.removeEventListener('resize', clampPosition) })
</script>

<style scoped>
.demo-widget { font: 13px/1.5 system-ui, sans-serif; color: #172033; }
.demo-widget * { box-sizing: border-box; }
.demo-launch { position: fixed; z-index: 2200; display: flex; align-items: center; gap: 6px; width: max-content; white-space: nowrap; height: 36px; padding: 0 12px; color: #1d4ed8; background: white; border: 1px solid #dbeafe; border-radius: 22px; box-shadow: 0 4px 16px #17255414; touch-action: none; cursor: grab; user-select: none; }
.demo-launch.dragging, .demo-header:active { cursor: grabbing; }
.demo-panel { position: fixed; z-index: 2201; display: flex; flex-direction: column; max-height: calc(100dvh - 64px); padding: 12px; border: 1px solid #dbeafe; border-radius: 16px; background: #fff; box-shadow: 0 12px 44px #17255426; outline: none; }
.demo-panel > :not(.demo-list) { flex-shrink: 0; }
.demo-header { display: flex; align-items: center; justify-content: space-between; cursor: grab; touch-action: none; user-select: none; }
.demo-header strong { font-size: 14px; }
.demo-header small { margin-left: 4px; font-size: 11px; color: #64748b; }
button { font: inherit; cursor: pointer; transition: background .18s ease, color .18s ease, transform .18s ease, box-shadow .18s ease; }
button:hover:not(:disabled) { background: #eff6ff; transform: translateY(-1px); }
button:active:not(:disabled) { transform: scale(.97); }
button:disabled { cursor: default; opacity: .45; }
button:focus-visible { outline: 2px solid #2563eb; outline-offset: 2px; }
svg { width: 16px; height: 16px; flex-shrink: 0; }
.demo-count { min-width: 16px; padding: 0 4px; font-size: 10px; border-radius: 8px; background: #eff6ff; }
.demo-icon { display: grid; place-items: center; width: 26px; height: 26px; background: transparent; border: 0; border-radius: 8px; color: #64748b; }
.demo-caption, .demo-note, .demo-empty { margin: 6px 0 10px; color: #64748b; font-size: 11px; }
.demo-list { display: grid; gap: 6px; overflow-y: auto; min-height: 0; overscroll-behavior: contain; }
.demo-record { display: grid; flex-shrink: 0; gap: 4px; width: 100%; text-align: left; padding: 9px 10px; border: 1px solid #e2e8f0; border-radius: 9px; background: white; color: #172033; }
.demo-record.selected { background: #eff6ff; border-color: #93b4fb; }
.demo-record strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
.demo-record span { color: #64748b; font-size: 10px; }
.demo-note { margin: 10px 0 8px; }
.demo-error, .demo-notice { margin: 0 0 8px; font-size: 12px; overflow-wrap: anywhere; }
.demo-error { color: #b91c1c; }
.demo-notice { color: #1d4ed8; }
.demo-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.demo-actions button { flex: 1; padding: 7px 8px; color: #1d4ed8; background: white; border: 1px solid #bfdbfe; border-radius: 8px; }
.demo-actions .demo-primary { background: #2563eb; color: white; border-color: #2563eb; }
.demo-actions .demo-primary:hover:not(:disabled) { background: #1d4ed8; }
.demo-actions .demo-delete { display: flex; align-items: center; justify-content: center; gap: 6px; flex-basis: 100%; color: #b91c1c; border-color: #fecaca; }
.demo-actions .demo-delete:hover:not(:disabled) { background: #fef2f2; }
.demo-fade-enter-active, .demo-fade-leave-active, .demo-fade-move { transition: opacity .18s ease, transform .18s ease; }
.demo-fade-enter-from, .demo-fade-leave-to { opacity: 0; transform: translateY(6px) scale(.98); }
@media (prefers-reduced-motion: reduce) { * { transition-duration: .01ms !important; } }
</style>
