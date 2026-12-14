<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { Document, ArrowRight, FolderChecked, Refresh, Delete, ChatLineRound, Search } from '@element-plus/icons-vue'
import { extractCarryOverFiles, latestAchievementGroups, readSavedAchievement, savedCategoryLabels, type SavedAchievement } from '@/api/savedAchievements'
import { fetchAttachmentMaxBytes, uploadAttachment } from '@/api/attachment'
import { listSessions } from '@/api/session'
import SimplePager from '@/components/common/SimplePager.vue'
import { createAchievementLibrary, type AchievementSession } from '@/stores/achievementLibrary'
import { taskScope } from '@/stores/taskScope'
import { adoptRemoteSession, beginTask, loadTasks, patchTask, selectTask, setTaskThread, tasks as workTasks } from '@/stores/tasks'
import { useUserStore } from '@/stores/user'
import { preserveStickyNavScroll } from '@/utils/tabScroll'
import { TASK_TITLE_MAX_LENGTH } from '@/utils/achievementTitle'

const props = defineProps<{ deleteTask?: (localTaskId: string, sessionId: string) => Promise<boolean> }>()
const library = createAchievementLibrary()
const SavedAchievementPreview = defineAsyncComponent(() => import('@/components/SavedAchievementPreview.vue'))
const { sessions, loading, error, deletingId, savingId, trash } = library
const preview = ref<SavedAchievement | null>(null)
const openingId = ref('')
const toolbarEl = ref<HTMLElement | null>(null)
function switchTrash(value: boolean) {
  trash.value = value
  page.value = 0
  preview.value = null
  void nextTick(() => preserveStickyNavScroll(toolbarEl.value))
  void library.refresh()
}
const router = useRouter()
const userStore = useUserStore()
const actionError = ref('')
/* 重命名弹窗（对齐参考图）：renameTarget 为 null 表示未打开 */
const renameTarget = ref<AchievementSession | null>(null)
const renameValue = ref('')
const renaming = ref(false)
const renameInput = ref<HTMLInputElement | null>(null)
/* 删除确认弹窗 */
const deleteTarget = ref<{ session: AchievementSession; task: boolean } | null>(null)
const deletingTask = ref(false)
const deleteError = ref('')
const deleteBusy = computed(() => deletingTask.value || !!deletingId.value)

/* 搜索与本地分页：成果列表是前端拼装的全量数组（agent-platform 会话接口无分页参数），
   与佣金记录同口径——单用户成果量级有限，不值得为此改后端接口 */
const searchQuery = ref('')
const filteredSessions = computed(() => {
  const kw = searchQuery.value.trim().toLowerCase()
  if (!kw) return sessions.value
  return sessions.value.filter(session =>
    (session.title || '').toLowerCase().includes(kw)
    || (session.fullTitle || '').toLowerCase().includes(kw)
    || (session.sourceTag || '').toLowerCase().includes(kw)
    || stageLabel(session).toLowerCase().includes(kw))
})
const PAGE_SIZE = 10
const page = ref(0)
const pageCount = computed(() => Math.max(1, Math.ceil(filteredSessions.value.length / PAGE_SIZE)))
const pagedSessions = computed(() =>
  filteredSessions.value.slice(page.value * PAGE_SIZE, (page.value + 1) * PAGE_SIZE))
function gotoPage(next: number) {
  if (next < 0 || next >= pageCount.value) return
  page.value = next
}
watch(searchQuery, () => { page.value = 0 })
/* 删除/刷新让总页数变小时把页码拉回界内，避免停在空页 */
watch(pageCount, count => { if (page.value >= count) page.value = count - 1 })

function fullTitleOf(session: AchievementSession | null | undefined): string {
  if (!session) return '未命名赛题'
  return session.fullTitle || session.title || '未命名赛题'
}

/* ── 卡片摘要（对齐泰迪快课「我的教材」） ── */

/** 阶段徽章：进度台账 phase 映射成「阶段N·名称」，台账原文不参与展示 */
const STAGE_LABELS: Record<string, string> = {
  S0: '阶段一·审题',
  S1A: '阶段二·建模分析',
  S1B: '阶段三·求解分析',
  S2: '阶段四·动画演示',
  S3: '阶段五·代码求解',
  S5: '阶段六·论文交付',
}
function stageLabel(session: AchievementSession): string {
  if (!session.sourceAvailable && session.savedFiles.length) return '成果已归档'
  if (session.done) return '已完成'
  const phase = (session.phase || '').trim().toUpperCase()
  if (session.localOnly) return '草稿'
  const stage = STAGE_LABELS[phase]
  if (session.statusLabel === '运行中' && stage) return stage
  return session.statusLabel || stage || '状态待确认'
}

function timeOf(session: AchievementSession): string {
  return session.updatedAt ? new Date(session.updatedAt).toLocaleString('zh-CN', { hour12: false }) : '待同步'
}

function saveLabel(session: AchievementSession): string {
  if (savingId.value === session.sessionId) return '保存中'
  if (!session.savedFiles.length) return '尚未独立保存'
  const groups = latestAchievementGroups(session.files)
  const changed = [...groups].some(([category, files]) => {
    const saved = session.savedFiles.find(item => item.category === category)
    return !saved || files.some(file => file.updatedAt > Date.parse(saved.sourceUpdatedAt))
  })
  return changed ? '有更新待保存' : `已保存 ${session.savedFiles.length} 类成果`
}

/**
 * 继续编辑：进入开始演易的工作台，历史会话记录原样保留。
 *
 * 本机任务索引里有这条会话就直接选中；没有（换设备 / 清过站点数据）就
 * 登记一条新任务并绑回原会话 id，快照由 hydrateTasks 从后端
 * `smyy.workbench` 扩展拉回来 —— 后端是真相源，本地索引只是缓存。
 */
async function openEditor(session: AchievementSession) {
  if (!taskScope.value || openingId.value) return
  openingId.value = session.sessionId
  actionError.value = ''
  try {
  if (session.localOnly && session.localTaskId) {
    selectTask(session.localTaskId)
    await router.push('/work')
    return
  }
  const list = await listSessions(taskScope.value.agentId, true)
  if (!list.some(item => item.sessionId === session.sessionId)) {
    actionError.value = '原对话已清理，已保存成果仍可查看和下载。可以点击「带入新对话」继续创作'
    session.sourceAvailable = false
    return
  }
  loadTasks()
  const task = workTasks.value.find(item => item.threadId === session.sessionId)
  if (task) {
    selectTask(task.id)
  } else if (session.sessionId.startsWith('main-')) {
    await adoptRemoteSession(session.sessionId, session.title || '未命名赛题')
  }
  await router.push('/work')
  } catch (cause) { actionError.value = cause instanceof Error ? cause.message : '原对话读取失败，请重试' }
  finally { openingId.value = '' }
}

async function newConversation(session: AchievementSession) {
  if (!taskScope.value || openingId.value) return
  const scope = taskScope.value
  openingId.value = session.sessionId; actionError.value = ''
  try {
    const maxBytes = await fetchAttachmentMaxBytes()
    const files = await extractCarryOverFiles(
      session.savedFiles,
      item => readSavedAchievement(item, true),
      { maxBytes },
    )
    if (taskScope.value?.key !== scope.key) return
    if (!files.length) throw new Error('已保存成果中没有可带入新对话的文档、代码或网页文件')
    const thread = 'main-' + crypto.randomUUID()
    const attached = []
    for (const file of files) {
      const item = await uploadAttachment(scope.agentId, thread, file)
      if (taskScope.value?.key !== scope.key) return
      attached.push(item)
    }
    const title = fullTitleOf(session) || '已保存成果'
    const refs = attached.map(item => `- ${item.fileName}（${item.ref}）`).join('\n')
    const created = beginTask({
      title: `继续处理《${title}》\n已带入历史成果附件：\n${refs}\n请先查看附件，再根据我的后续要求继续`,
      protoId: '',
      fromDetail: false,
      paperNames: attached.map(item => item.fileName),
    })
    setTaskThread(created.id, thread)
    patchTask(created.id, { displayTitle: title, displayTitleSource: 'manual' })
    await router.push('/work')
  } catch (cause) { actionError.value = cause instanceof Error ? cause.message : '成果带入新对话失败，请重试' }
  finally { openingId.value = '' }
}

/* ── 重命名：弹窗改名，写会话标题（setSessionTitle），成功后本地即时更新 ── */
function askRename(session: AchievementSession) {
  deleteTarget.value = null
  renameTarget.value = session
  renameValue.value = fullTitleOf(session)
  void nextTick(() => { renameInput.value?.focus(); renameInput.value?.select() })
}
function closeRename() {
  if (!renaming.value) renameTarget.value = null
}
async function confirmRename() {
  const target = renameTarget.value
  const next = renameValue.value.trim()
  if (!target || !next || renaming.value) return
  renaming.value = true
  try {
    if (await library.rename(target.sessionId, next)) renameTarget.value = null
  } finally { renaming.value = false }
}

function askDelete(session: AchievementSession, task = false) {
  renameTarget.value = null
  deleteError.value = ''
  deleteTarget.value = { session, task }
}

function closeDelete() {
  if (!deleteBusy.value) deleteTarget.value = null
}

async function confirmDelete() {
  const target = deleteTarget.value
  const scope = taskScope.value
  if (!target || !scope || deleteBusy.value) return
  const { session, task } = target
  if (!task) {
    if (await library.remove(session.sessionId) && deleteTarget.value === target) deleteTarget.value = null
    return
  }

  if (!props.deleteTask) return
  deletingTask.value = true
  deleteError.value = ''
  try {
    const deleted = await props.deleteTask(session.localTaskId || '', session.localOnly ? '' : session.sessionId)
    if (taskScope.value !== scope || deleteTarget.value !== target) return
    if (!deleted) {
      deleteError.value = '删除未确认，请重试'
      return
    }
    deleteTarget.value = null
    await library.refresh()
  } catch {
    if (taskScope.value === scope && deleteTarget.value === target) deleteError.value = '删除未确认，请重试'
  } finally {
    if (taskScope.value === scope) deletingTask.value = false
  }
}

const stopScope = watch(taskScope, () => {
  renameTarget.value = null; deleteTarget.value = null; actionError.value = ''
  deletingTask.value = false; deleteError.value = ''
  void library.refresh()
}, { flush: 'sync' })
onMounted(() => void library.refresh())
onBeforeUnmount(() => { stopScope(); library.dispose() })
</script>

<template>
  <main class="mine achievement-library">
    <div class="mine-head">
      <h1>我的成果</h1>
    </div>
    <p class="mine-sub">只保留最新分析 代码 动画和论文 已保存成果不随原对话清理</p>
    <div ref="toolbarEl" class="ach-toolbar">
      <div class="ach-tabs" aria-label="成果视图">
        <button class="ach-btn" :class="{ primary: !trash }" type="button" :aria-pressed="!trash" @click="switchTrash(false)"><FolderChecked aria-hidden="true" />我的成果</button>
        <button class="ach-btn" :class="{ primary: trash }" type="button" :aria-pressed="trash" @click="switchTrash(true)"><Delete aria-hidden="true" />回收站</button>
      </div>
      <div class="ach-tools-right">
        <div class="ach-search">
          <Search class="ach-search-icon" aria-hidden="true" />
          <input
            v-model="searchQuery"
            type="search"
            class="ach-search-input"
            placeholder="搜索赛题或成果名称…"
            aria-label="搜索我的成果"
          />
          <button
            v-if="searchQuery"
            type="button"
            class="ach-search-clear"
            aria-label="清空搜索"
            @click="searchQuery = ''"
          >
            ×
          </button>
        </div>
        <button class="ach-btn" type="button" :disabled="loading" @click="library.refresh"><Refresh aria-hidden="true" />刷新</button>
      </div>
    </div>
    <p class="achievement-note">网页在线且收到稳定产物时自动保存 历史任务可手动补存 未保存成果仍依赖原会话</p>
    <p v-if="error || actionError" role="alert" class="achievement-error">{{ error || actionError }} <button class="btn-ghost" type="button" @click="library.refresh">重试</button></p>
    <p v-if="loading" role="status" class="achievement-note">正在同步成果</p>
    <TransitionGroup name="achievement" tag="div" class="achievement-list">
      <article v-for="(session, index) in pagedSessions" :key="session.sessionId" class="wcard ach-card">
        <div class="ach-main">
          <div class="ach-avatar" aria-hidden="true">{{ page * PAGE_SIZE + index + 1 }}</div>
          <div class="ach-info">
            <h3 class="ach-title" :title="fullTitleOf(session)">{{ fullTitleOf(session) }}</h3>
            <div class="ach-meta">
              <span class="ach-stage" :class="{ done: session.done }">{{ stageLabel(session) }}</span>
              <span v-if="userStore.displayName" class="ach-user">{{ userStore.displayName }}</span>
              <span v-if="session.sourceAvailable" class="ach-percent">{{ session.percent }}%</span>
              <span class="ach-save-state" role="status" :class="{ saved: session.savedFiles.length }">{{ saveLabel(session) }}</span>
            </div>
            <div v-if="session.sourceAvailable" class="ach-bar" role="progressbar" :aria-valuenow="session.percent" aria-valuemin="0" aria-valuemax="100" :aria-label="`进度 ${session.percent}%`">
              <i :style="{ width: `${session.percent}%` }"></i>
            </div>
            <p class="ach-time">更新于 {{ timeOf(session) }}</p>
            <p v-if="session.error" class="achievement-error" role="alert">{{ session.error }}</p>
            <p v-if="session.localOnly" class="achievement-note">尚未开始对话</p>
            <p v-else-if="session.sourceAvailable === false && !trash" class="achievement-note">原对话已清理{{ session.savedFiles.length ? ' 已保存成果仍可查看和下载' : '' }}</p>
            <div class="ach-files">
              <button v-for="file in session.savedFiles" :key="file.id" class="ach-btn" type="button" :aria-expanded="preview?.id === file.id" @click="preview = preview?.id === file.id ? null : file"><Document aria-hidden="true" />{{ savedCategoryLabels[file.category] }}</button>
            </div>
          </div>
        </div>
        <div class="ach-actions">
          <template v-if="!trash">
            <button v-if="session.sourceAvailable && !session.localOnly" class="ach-btn" type="button" :disabled="!!savingId" @click="library.save(session)">{{ savingId === session.sessionId ? '保存中' : session.savedFiles.length ? '更新成果' : '保存成果' }}</button>
            <button v-if="!session.localOnly" class="ach-btn" type="button" :aria-label="`重命名 ${session.title || '未命名赛题'}`" @click="askRename(session)">重命名</button>
            <button v-if="session.savedFiles.length" class="ach-btn" type="button" :disabled="deleteBusy" @click="askDelete(session)">移入回收站</button>
            <button v-if="props.deleteTask && (session.localTaskId || session.sourceAvailable === true)" class="ach-btn danger" type="button" :disabled="deleteBusy || !!savingId || !!openingId" :aria-label="`删除任务 ${fullTitleOf(session)}`" @click="askDelete(session, true)"><Delete aria-hidden="true" />删除任务</button>
            <button v-if="session.localOnly || session.sourceAvailable !== false" class="ach-btn primary" type="button" :disabled="!!openingId" @click="openEditor(session)"><ChatLineRound aria-hidden="true" />{{ session.localOnly ? '继续任务' : '返回原对话' }} <ArrowRight aria-hidden="true" /></button>
            <button v-else-if="session.savedFiles.length" class="ach-btn primary" type="button" :disabled="!!openingId" @click="newConversation(session)">{{ openingId === session.sessionId ? '正在带入成果' : '带入新对话' }} <ArrowRight aria-hidden="true" /></button>
          </template>
          <button v-else class="ach-btn primary" type="button" :disabled="!!deletingId" @click="library.remove(session.sessionId)">恢复成果</button>
        </div>
        <Transition name="achievement-content" mode="out-in">
          <div v-if="preview && session.savedFiles.some(file => file.id === preview?.id)" :key="preview.id" class="achievement-expansion">
            <div class="achievement-expansion-inner"><SavedAchievementPreview :item="preview" @close="preview = null" /></div>
          </div>
        </Transition>
      </article>
    </TransitionGroup>
    <SimplePager :page="page" :page-count="pageCount" :total="filteredSessions.length" @change="gotoPage" />
    <div v-if="!loading && !error && sessions.length && !filteredSessions.length" class="card">
      <div class="empty">
        <Search aria-hidden="true" />
        <h3>没有匹配的成果</h3>
        <p>没有找到包含「{{ searchQuery }}」的记录</p>
        <button class="btn-ghost" type="button" @click="searchQuery = ''">清空搜索</button>
      </div>
    </div>
    <div v-else-if="!loading && !error && !sessions.length" class="card"><div class="empty"><Document aria-hidden="true" /><h3>{{ trash ? '回收站为空' : '还没有保存成果' }}</h3><p v-if="!trash">创建建模任务后 可在这里保存和查看最新成果</p><RouterLink v-if="!trash" class="btn-ghost" to="/">新建建模任务</RouterLink></div></div>

    <!-- 重命名 / 删除弹窗（对齐参考图） -->
    <Teleport to="body">
      <Transition name="ach-modal">
        <div v-if="renameTarget" class="ach-mask" @click.self="closeRename">
          <div class="ach-modal" role="dialog" aria-modal="true" aria-labelledby="ach-rename-title">
            <button class="ach-modal-close" type="button" aria-label="关闭" @click="closeRename">×</button>
            <h3 id="ach-rename-title" class="ach-modal-title">重命名成果</h3>
            <p class="ach-modal-text">将《<span class="ach-modal-name" :title="fullTitleOf(renameTarget)">{{ fullTitleOf(renameTarget) }}</span>》重命名为：</p>
            <input
              ref="renameInput"
              v-model="renameValue"
              class="ach-modal-input"
              :maxlength="TASK_TITLE_MAX_LENGTH"
              placeholder="输入成果名称"
              aria-label="成果名称"
              @keyup.enter="confirmRename"
              @keyup.esc="closeRename"
            />
            <div class="ach-modal-actions">
              <button class="ach-btn" type="button" :disabled="renaming" @click="closeRename">取消</button>
              <button class="ach-btn primary" type="button" :disabled="!renameValue.trim() || renaming" @click="confirmRename">{{ renaming ? '保存中' : '重命名' }}</button>
            </div>
          </div>
        </div>
      </Transition>
      <Transition name="ach-modal">
        <div v-if="deleteTarget" class="ach-mask" @click.self="closeDelete" @keydown.esc.stop="closeDelete">
          <div class="ach-modal" role="dialog" aria-modal="true" aria-labelledby="ach-delete-title">
            <button class="ach-modal-close" type="button" aria-label="关闭" @click="closeDelete">×</button>
            <h3 id="ach-delete-title" class="ach-modal-title">{{ deleteTarget.task ? '删除任务' : '移入回收站' }}</h3>
            <p class="ach-modal-text">
              {{ deleteTarget.task ? '删除' : '将' }}《<span class="ach-modal-name" :title="fullTitleOf(deleteTarget.session)">{{ fullTitleOf(deleteTarget.session) }}</span>》{{ deleteTarget.task ? '？' : '移入回收站？' }}
              <span v-if="deleteTarget.task" class="ach-modal-hint">
                {{ deleteTarget.session.localOnly ? '删除后无法恢复此草稿' : '原对话、运行记录和未独立保存的成果将被删除，无法恢复' }}
                {{ deleteTarget.session.savedFiles.length ? '已独立保存的成果仍可查看' : '' }}
              </span>
              <span v-else class="ach-modal-hint">可以从回收站恢复 原对话和运行记录继续保留</span>
            </p>
            <p v-if="deleteTarget.task" class="ach-time">更新于 {{ timeOf(deleteTarget.session) }}</p>
            <p v-if="deleteError" class="achievement-error" role="alert">{{ deleteError }}</p>
            <div class="ach-modal-actions">
              <button class="ach-btn" type="button" :disabled="deleteBusy" @click="closeDelete">取消</button>
              <button class="ach-btn" :class="deleteTarget.task ? 'danger' : 'primary'" type="button" :disabled="deleteBusy" @click="confirmDelete">{{ deleteBusy ? '处理中' : deleteTarget.task ? '确认删除' : '移入回收站' }}</button>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>
  </main>
</template>

<style scoped>
.achievement-library { animation: achievement-in .22s ease backwards; }
.achievement-library svg { width: 15px; height: 15px; flex-shrink: 0; }
.achievement-library .btn-ghost { display: inline-flex; align-items: center; justify-content: center; gap: 6px; transition: background .18s, transform .18s, border-color .18s; }
.achievement-library .btn-ghost:hover { transform: translateY(-1px); }
.achievement-library button:disabled { opacity: .5; cursor: wait; }
.achievement-library :is(button,a):focus-visible { outline: 2px solid #12A594; outline-offset: 3px; }

/* ── 卡片（对齐泰迪快课「我的教材」列表） ── */
.ach-card {
  display: flex; flex-wrap: wrap; align-items: center; gap: 18px;
  margin: 0; padding: 20px 24px;
  border-radius: var(--radius-lg, 18px);
  border-color: var(--c-line);
  box-shadow: var(--shadow-card);
}
.ach-toolbar,.ach-tabs,.ach-files,.ach-tools-right { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.ach-toolbar { position: sticky; top: 66px; z-index: 30; justify-content: space-between; margin: 20px 0 12px; padding: 10px 0; background: var(--bg, var(--c-bg, #f3fafa)); }
.ach-search { position: relative; display: flex; align-items: center; width: 260px; max-width: 100%; }
.ach-search-icon { position: absolute; left: 12px; color: #8a9aad; pointer-events: none; width: 15px; height: 15px; }
.ach-search-input {
  width: 100%; height: 38px; padding: 0 32px 0 34px; border-radius: 999px;
  border: 1px solid var(--c-line); background: #fff; color: var(--ink, #17323b);
  font-size: 13px; font-family: inherit; outline: none; transition: border-color .16s, box-shadow .16s;
}
.ach-search-input::placeholder { color: #8a9aad; }
.ach-search-input:focus { border-color: #12a594; box-shadow: 0 0 0 3px rgba(18, 165, 148, .14); }
.ach-search-input::-webkit-search-cancel-button { -webkit-appearance: none; appearance: none; }
.ach-search-clear {
  position: absolute; right: 8px; width: 22px; height: 22px; border: 0; border-radius: 50%;
  background: transparent; color: #8a9aad; font-size: 16px; line-height: 1; cursor: pointer;
  display: inline-flex; align-items: center; justify-content: center;
}
.ach-search-clear:hover { background: #edf5f3; color: #0e8c7f; }
.ach-files { margin-top: 12px; }
.ach-files .ach-btn { font-size: 12px; padding: 6px 13px; }
.ach-files .ach-btn[aria-expanded="true"] {
  background: var(--c-primary-soft); border-color: var(--c-primary); color: var(--c-primary-ink);
  box-shadow: 0 2px 8px -2px rgb(18 165 148 / 22%);
}
.ach-save-state { font-size: 12px; color: #64748b; }
.ach-save-state.saved { color: #1d4ed8; }
.ach-card:hover { border-color: var(--c-primary); box-shadow: var(--shadow-float); }
.ach-main { display: flex; align-items: center; gap: 16px; flex: 1; min-width: 0; cursor: default; }
.ach-avatar {
  width: 54px; height: 54px; flex-shrink: 0; border-radius: 15px;
  background: linear-gradient(145deg, #effaf8, #dff4f0);
  box-shadow: inset 0 0 0 1px rgb(18 165 148 / 14%);
  color: #0b6e68; font-size: 21px; font-weight: 800;
  display: flex; align-items: center; justify-content: center; user-select: none;
}
.ach-info { flex: 1; min-width: 0; }
.ach-title {
  margin: 0 0 8px; font-size: 15.5px; font-weight: 700; color: var(--blue-900, #17323B);
  line-height: 1.4; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.ach-modal-name { cursor: help; border-bottom: 1px dashed rgba(18, 165, 148, .35); }
.ach-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; margin-bottom: 10px; }
.ach-stage { max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding: 3px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; background: #E7F5F2; color: #0E8C7F; }
.ach-stage.done { background: #E9F7EF; color: #1E7A4F; }
.ach-user { font-size: 12.5px; color: var(--ink-3, #8A9AAD); max-width: 160px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ach-percent { font-size: 12.5px; font-weight: 700; color: #12A594; font-variant-numeric: tabular-nums; }
.ach-bar { height: 7px; border-radius: 999px; background: var(--c-line-soft, #eaf5f4); overflow: hidden; }
.ach-bar i { display: block; height: 100%; border-radius: inherit; background: linear-gradient(90deg, var(--c-primary), var(--c-blue-light)); transition: width .3s ease; }
.ach-time { margin: 8px 0 0; font-size: 12px; color: var(--ink-3, #8A9AAD); }

/* ── 行级操作 ── */
.ach-actions { display: flex; align-items: center; gap: 10px; flex-shrink: 0; flex-wrap: wrap; justify-content: flex-end; }
.ach-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  padding: 9px 18px; border-radius: 999px; border: 1px solid var(--c-line);
  background: #fff; color: var(--ink-2, #3E5866); font-size: 13px; font-weight: 600;
  cursor: pointer; transition: opacity .18s, background .18s, border-color .18s, transform .18s, box-shadow .18s; white-space: nowrap;
}
@starting-style { .ach-files .ach-btn { opacity: 0; transform: translateY(3px); } }
.ach-btn:hover { border-color: #9FD9CF; color: #0E8C7F; background: #F5FBFA; transform: translateY(-1px); }
.ach-btn:active { transform: scale(.97); }
.ach-btn.danger:hover { border-color: #F3B6B6; color: #D64545; background: #FDF6F6; }
.ach-btn.primary {
  border-color: #12A594; background: #12A594; color: #fff;
  box-shadow: 0 4px 12px rgba(18, 165, 148, .28);
}
.ach-btn.primary:hover { background: #0E8C7F; border-color: #0E8C7F; color: #fff; }
.ach-btn.primary svg { width: 14px; height: 14px; }

/* ── 重命名 / 删除弹窗（对齐参考图） ── */
.ach-mask {
  position: fixed; inset: 0; z-index: 3000;
  display: flex; align-items: center; justify-content: center;
  padding: 24px; background: rgba(18, 34, 45, .38); backdrop-filter: blur(4px);
}
.ach-modal {
  position: relative; width: 560px; max-width: 100%;
  background: #fff; border-radius: var(--radius-xl, 20px); padding: 26px 30px 24px;
  border: 1px solid var(--c-line);
  box-shadow: 0 24px 60px rgba(15, 45, 55, .22);
}
.ach-modal-close {
  position: absolute; top: 14px; right: 16px; width: 30px; height: 30px;
  border: 0; background: transparent; color: #9AAAB6; font-size: 22px; line-height: 1;
  border-radius: 8px; cursor: pointer; transition: background .15s, color .15s;
}
.ach-modal-close:hover { background: #F1F6F8; color: #3E5866; }
.ach-modal-title { margin: 0 0 14px; font-size: 19px; font-weight: 700; color: var(--blue-900, #17323B); }
.ach-modal-text { margin: 0 0 16px; font-size: 14px; color: var(--ink-2, #3E5866); line-height: 1.7; overflow-wrap: anywhere; }
.ach-modal-hint { display: block; margin-top: 6px; font-size: 12.5px; color: var(--ink-3, #8A9AAD); }
.ach-modal-input {
  width: 100%; box-sizing: border-box; padding: 12px 14px;
  border: 1.5px solid #12A594; border-radius: 12px; font-size: 14px;
  color: var(--ink-1, #17323B); background: #fff; outline: none;
  transition: box-shadow .18s, border-color .18s;
}
.ach-modal-input:focus { box-shadow: 0 0 0 3px rgba(18, 165, 148, .16); }
.ach-modal-actions { display: flex; justify-content: flex-end; gap: 12px; margin-top: 22px; }
.ach-modal-actions .ach-btn { min-width: 88px; }
.ach-modal-enter-active, .ach-modal-leave-active { transition: opacity .18s ease; }
.ach-modal-enter-active .ach-modal, .ach-modal-leave-active .ach-modal { transition: transform .18s ease, opacity .18s ease; }
.ach-modal-enter-from, .ach-modal-leave-to { opacity: 0; }
.ach-modal-enter-from .ach-modal, .ach-modal-leave-to .ach-modal { opacity: 0; transform: translateY(8px) scale(.98); }

.achievement-note { color: var(--ink-3, #8A9AAD); font-size: 12.5px; }
.achievement-library > .achievement-note { margin-bottom: 14px; }
.achievement-error { color: var(--red-500, #D64545); font-size: 13px; margin-bottom: 12px; }
.empty > svg { width: 46px; height: 46px; margin: 0 auto 14px; }
.empty .btn-ghost { margin-top: 14px; }

.achievement-list { position: relative; display: flex; flex-direction: column; gap: 14px; }
.achievement-enter-active,.achievement-leave-active,.achievement-move { transition: opacity .18s, transform .22s var(--ease-ui); }
.achievement-leave-active { position: absolute; width: 100%; }
.achievement-enter-from,.achievement-leave-to { opacity: 0; transform: translateY(5px); }
.achievement-expansion { display: grid; grid-template-rows: 1fr; flex: 0 0 100%; min-width: 0; }
.achievement-expansion-inner { min-height: 0; overflow: hidden; }
.achievement-content-enter-active { transition: grid-template-rows .24s var(--ease-ui), opacity .2s; }
.achievement-content-leave-active { transition: grid-template-rows .16s ease-in, opacity .12s; }
.achievement-content-enter-from,.achievement-content-leave-to { grid-template-rows: 0fr; opacity: 0; }
@keyframes achievement-in { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }

@media(max-width:820px) {
  .ach-toolbar { top: 60px; }
}
@media(max-width:860px) {
  .ach-card { flex-wrap: wrap; }
  .ach-actions { width: 100%; justify-content: flex-end; }
}
@media(max-width:640px) {
  .mine-head h1 { font-size: 23px; }
  .ach-main { gap: 12px; }
  .ach-avatar { width: 44px; height: 44px; border-radius: 11px; font-size: 18px; }
  .ach-title { font-size: 14px; }
  .ach-actions .ach-btn { padding: 8px 13px; font-size: 12.5px; }
}
@media(prefers-reduced-motion:reduce) { .achievement-library,.achievement-library * { animation: none !important; transition: none !important; } }
</style>
