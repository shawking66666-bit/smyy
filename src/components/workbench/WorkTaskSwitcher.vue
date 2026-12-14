<template>
  <div ref="root" class="task-switcher" @keydown.esc.stop="close(true)">
    <h1 id="w-title" class="task-title-a11y">{{ currentTitle }}</h1>
    <button ref="trigger" type="button" class="task-trigger" :class="{ open }"
      :aria-expanded="open" aria-controls="work-task-panel" :title="currentFullTitle + ' · 切换历史任务'" @click="open = !open">
      <span class="task-trigger-title" :title="currentFullTitle">{{ currentTitle }}</span>
      <ArrowDown class="caret" :class="{ rotated: open }" aria-hidden="true" />
    </button>
    <Transition name="task-panel" @after-leave="resetActions">
      <section v-if="open" id="work-task-panel" class="task-panel" aria-label="历史任务">
        <header><strong>历史任务 <span>{{ switchableEntries.length }}</span></strong>
          <button type="button" class="icon-button" aria-label="关闭任务列表" @click="close(true)"><Close /></button>
        </header>
        <p v-if="archivedCount > 0" class="task-archived-hint">
          另有 {{ archivedCount }} 条原对话已清理，可在<button type="button" class="task-archived-link" @click="goMine">我的成果</button>中查看
        </p>
        <div class="task-list">
          <p v-if="!switchableEntries.length && !directoryLoading" class="empty">还没有任务 回首页开始一道题</p>
          <p v-if="directoryLoading" class="empty" role="status">正在同步任务</p>
          <p v-if="directoryError || selectionError" class="empty" role="alert">{{ directoryError || selectionError }}</p>
          <TransitionGroup name="task-row">
            <div v-for="entry in switchableEntries" :key="entry.sessionId" class="task-row" :class="{ selected: entry.taskId === currentId }">
              <div class="task-summary">
                <button type="button" class="task-select" :disabled="busyTask === entry.taskId || selectingId === entry.taskId" :aria-current="entry.taskId === currentId ? 'true' : undefined" @click="select(entry)">
                  <i class="status-dot" :class="{ live: (entry.localTask && taskLive(entry.localTask)), paused: entry.localTask?.paused }" aria-hidden="true"></i>
                  <span class="task-copy"><strong :title="entry.fullTitle">{{ entry.title }}</strong><small>{{ entryMeta(entry) }}</small></span>
                  <Check v-if="entry.taskId === currentId" class="check" aria-label="当前任务" />
                </button>
                <button v-if="entry.localTask" type="button" class="icon-button" :aria-label="entry.title + ' 更多操作'" :aria-expanded="actionsId === entry.taskId"
                  @click="toggleActions(entry.taskId)"><MoreFilled /></button>
              </div>
              <Transition name="task-actions">
                <div v-if="actionsId === entry.taskId" class="task-actions">
                  <template v-if="dropAsk !== entry.taskId">
                    <button type="button" class="danger" :disabled="!!busyTask" :aria-busy="busyTask === entry.taskId" @click="emit('delete', entry.taskId)"><Delete />{{ busyTask === entry.taskId ? '正在删除' : deleteFailures?.[entry.taskId] ? '重试删除' : '删除任务' }}</button>
                  </template>
                  <template v-else>
                    <p class="delete-warning">删除将停止后台任务并清理关联会话和产物 无法恢复</p>
                    <button type="button" :disabled="!!busyTask" @click="emit('cancel-delete')">取消</button>
                    <button type="button" class="danger" :disabled="!!busyTask" :aria-busy="busyTask === entry.taskId" @click="emit('delete', entry.taskId)">{{ busyTask === entry.taskId ? '正在删除' : deleteFailures?.[entry.taskId] ? '重试删除' : '确认删除' }}</button>
                  </template>
                </div>
              </Transition>
            </div>
          </TransitionGroup>
        </div>
      </section>
    </Transition>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowDown, Check, Close, Delete, MoreFilled } from '@element-plus/icons-vue'
import { adoptRemoteSession, relTime, type WorkTask } from '@/stores/tasks'
import { taskDirectory as entries, refreshTaskDirectory, directoryLoading, directoryError, type DirectoryTask } from '@/stores/taskDirectory'
import { resolveFullAchievementTitle } from '@/utils/achievementTitle'
import { workTaskTitle as titleOf } from '@/utils/workTaskTitle'

const props = defineProps<{
  tasks: WorkTask[]
  currentId: string
  busyTask: string
  dropAsk: string
  deleteFailures?: Record<string, string>
  taskMeta: (task: WorkTask) => string
  taskLive: (task: WorkTask) => boolean
}>()
const emit = defineEmits<{
  select: [id: string]
  delete: [id: string]
  'cancel-delete': []
}>()
const route = useRoute()
const router = useRouter()
const root = ref<HTMLElement | null>(null)
const trigger = ref<HTMLButtonElement | null>(null)
const open = ref(false)
const actionsId = ref('')
const selectingId = ref('')
const selectionError = ref('')
const switchableEntries = computed(() => entries.value.filter(entry => entry.localOnly || entry.sourceAvailable !== false))
const archivedCount = computed(() => entries.value.length - switchableEntries.value.length)
const currentTaskItem = computed(() => props.tasks.find(task => task.id === props.currentId) ?? null)
const currentTitle = computed(() => (currentTaskItem.value ? titleOf(currentTaskItem.value) : '历史任务'))
const currentFullTitle = computed(() => (currentTaskItem.value ? fullTitleOf(currentTaskItem.value) : '历史任务'))

function fullTitleOf(task: WorkTask): string {
  return resolveFullAchievementTitle(titleOf(task), task.title, task.displayTitle)
}

function entryMeta(entry: DirectoryTask): string {
  if (entry.localTask) return props.taskMeta(entry.localTask)
  const status = entry.sourceAvailable === null ? '对话状态待核实' : entry.savedFiles.length ? '已保存成果' : '历史对话'
  const ts = Date.parse(entry.updatedAt)
  return Number.isNaN(ts) ? status : `${status} · ${relTime(ts)}`
}

function goMine(): void {
  close()
  void router.push('/mine')
}

function close(focus = false): void {
  open.value = false
  if (focus) trigger.value?.focus()
}

function resetActions(): void {
  actionsId.value = ''
  emit('cancel-delete')
}

async function select(entry: DirectoryTask): Promise<void> {
  if (selectingId.value) return
  selectingId.value = entry.taskId
  selectionError.value = ''
  try {
    const task = entry.localTask || await adoptRemoteSession(entry.sessionId, entry.fullTitle)
    if (!task) return
    emit('select', task.id)
    close(true)
  } catch (cause) {
    selectionError.value = cause instanceof Error ? cause.message : '任务读取失败，请重试'
  } finally { selectingId.value = '' }
}

function toggleActions(id: string): void {
  actionsId.value = actionsId.value === id ? '' : id
  emit('cancel-delete')
}

function onOutside(event: MouseEvent): void {
  // 确认区替换按钮后，原点击目标可能已离开 DOM；事件路径仍保留点击时的归属。
  if (open.value && root.value && !event.composedPath().includes(root.value)) close()
}

watch(open, value => { if (value) void refreshTaskDirectory() })
watch(() => route.fullPath, () => close())
onMounted(() => document.addEventListener('click', onOutside))
onBeforeUnmount(() => document.removeEventListener('click', onOutside))
</script>

<style scoped>
.task-switcher { position: relative; min-width: 0; max-width: 440px; }
.task-title-a11y { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip: rect(0 0 0 0); clip-path: inset(50%); border: 0; white-space: nowrap; }
button { font: inherit; cursor: pointer; transition: background .18s ease, color .18s ease, transform .18s ease; }
button:active:not(:disabled) { transform: scale(.97); }
button:focus-visible { outline: 2px solid #12a594; outline-offset: 2px; }
button:disabled { opacity: .5; cursor: wait; }
svg { width: 16px; height: 16px; flex-shrink: 0; }
.task-trigger { display: flex; align-items: center; gap: 10px; max-width: 100%; padding: 6px 14px; border: 1px solid var(--c-line); border-radius: 999px; background: #fff; color: #0b6e68; text-align: left; box-shadow: var(--shadow-card); }
.task-trigger:hover, .task-trigger.open { background: #effaf8; border-color: var(--c-primary); }
.task-trigger-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14.5px; font-weight: 800; }
.caret { transition: transform .2s ease; }
.caret.rotated { transform: rotate(180deg); }
.task-panel { position: absolute; top: calc(100% + 10px); left: 0; width: 380px; max-width: calc(100vw - 32px); padding: 12px; border: 1px solid var(--c-line); border-radius: var(--radius-lg, 18px); background: white; color: #0b2e36; box-shadow: var(--shadow-float), 0 18px 48px #0b2e361f; transform-origin: top left; }
header { display: flex; align-items: center; justify-content: space-between; padding: 2px 4px 10px; font-size: 13px; }
header strong span { margin-left: 5px; padding: 2px 8px; background: #effaf8; border-radius: 999px; color: #0b6e68; font-size: 11px; }
.task-archived-hint { margin: 0 2px 8px; padding: 6px 10px; border-radius: 9px; background: #f5faf9; color: #5a7b84; font-size: 11.5px; line-height: 1.4; }
.task-archived-link { padding: 0 2px; border: 0; background: transparent; color: #0b6e68; font-weight: 700; text-decoration: underline; text-underline-offset: 2px; }
.task-archived-link:hover { color: #12a594; }
.icon-button { display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; flex-shrink: 0; padding: 5px; border: 0; border-radius: 50%; background: transparent; color: #6e8b94; }
.icon-button:hover { background: #dff4f1; color: #0b6e68; transform: scale(1.05); }
.task-list { position: relative; max-height: min(460px, 65vh); overflow-y: auto; }
.task-row { position: relative; margin-bottom: 6px; border: 1px solid transparent; border-radius: 12px; transition: background .18s ease, border-color .18s ease; }
.task-row:hover { background: #f5faf9; }
.task-row.selected { background: #effaf8; border-color: #a9dfd7; box-shadow: inset 3px 0 0 #12a594; }
.task-summary { display: flex; align-items: center; padding-right: 5px; }
.task-select { display: flex; align-items: center; gap: 10px; flex: 1; min-width: 0; padding: 11px 9px; border: 0; border-radius: 10px; background: transparent; text-align: left; color: inherit; }
.task-copy { display: flex; flex: 1; flex-direction: column; gap: 5px; min-width: 0; }
.task-copy strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; }
.task-copy small { color: #7899a3; font-size: 11px; }
.status-dot { width: 7px; height: 7px; flex-shrink: 0; border-radius: 50%; background: #adc4c9; }
.status-dot.live { background: #12a594; box-shadow: 0 0 0 3px rgb(18 165 148 / 20%); }
.status-dot.paused { background: #c4964a; }
.check { width: 14px; color: #0e8f84; }
.task-actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 6px; padding: 0 8px 9px; overflow: hidden; }
.task-actions button { display: inline-flex; align-items: center; gap: 5px; padding: 6px 12px; border: 1px solid var(--c-line); border-radius: 999px; background: white; color: #426773; font-size: 12px; }
.task-actions button:hover { background: #dff4f1; }
.task-actions button.danger { color: #bd3e45; }
.task-actions button.danger:hover { background: #fff0f0; border-color: #ecc5c5; }
.delete-warning { width: 100%; margin: 0 0 4px; padding: 8px; border-radius: 7px; background: #fff3f3; color: #a94349; font-size: 12px; line-height: 1.6; }
.empty { padding: 18px 8px; font-size: 13px; color: #7899a3; }
.task-panel-enter-active, .task-panel-leave-active { transition: opacity .18s ease, transform .18s ease; }
.task-panel-enter-from, .task-panel-leave-to { opacity: 0; transform: translateY(-6px) scale(.97); }
.task-actions-enter-active, .task-actions-leave-active { transition: opacity .18s ease, max-height .18s ease; max-height: 160px; }
.task-actions-enter-from, .task-actions-leave-to { opacity: 0; max-height: 0; }
.task-row-move, .task-row-enter-active, .task-row-leave-active { transition: opacity .18s ease, transform .18s ease; }
.task-row-enter-from, .task-row-leave-to { opacity: 0; transform: translateX(-8px); }
.task-row-leave-active { position: absolute; width: 100%; }
@media (max-width: 640px) {
  .task-panel { position: fixed; top: 122px; left: 16px; width: calc(100vw - 32px); box-sizing: border-box; }
  .task-trigger { padding: 6px 2px; gap: 5px; }
}
@media (prefers-reduced-motion: reduce) {
  *, .task-row { transition-duration: .01ms !important; }
}
</style>
