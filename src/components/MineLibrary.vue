<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { ElSwitch } from 'element-plus'
import 'element-plus/es/components/switch/style/css'
import { fmtSize } from '@/utils/analysis/artifact/render'
import { Download, Refresh, Document, ChatLineSquare, Plus, ArrowDown, Delete, Edit } from '@element-plus/icons-vue'
import SimplePager from '@/components/common/SimplePager.vue'
import { achievementLabels, createAchievementLibrary, type AchievementFile, type AchievementKind, type AchievementSession } from '@/stores/achievementLibrary'
import { createSessionHistoryReader } from '@/stores/sessionHistory'
import { taskScope } from '@/stores/taskScope'
import { fetchArtifactContent, fetchArtifactObjectUrl } from '@/api/artifact'
import { loadTasks, selectTask, tasks as workTasks } from '@/stores/tasks'

const library = createAchievementLibrary()
const { sessions, loading, error, deletingId } = library
const router = useRouter()
const sharingId = ref('')
const exportingId = ref('')
/* 重命名（泰迪快课同款交互）：renameId 为空表示无编辑中的行 */
const renameId = ref('')
const renameValue = ref('')
const deleteAsk = ref('')
const history = createSessionHistoryReader()
const { messages, loadingMessages, messageError, canLoadEarlier } = history
/* 本地分页：成果列表是前端拼装的全量数组（agent-platform 会话接口无分页参数），
   与佣金记录同口径——单用户成果量级有限，不值得为此改后端接口 */
const PAGE_SIZE = 10
const page = ref(0)
const pageCount = computed(() => Math.max(1, Math.ceil(sessions.value.length / PAGE_SIZE)))
const pagedSessions = computed(() =>
  sessions.value.slice(page.value * PAGE_SIZE, (page.value + 1) * PAGE_SIZE))
function gotoPage(next: number) {
  if (next < 0 || next >= pageCount.value) return
  page.value = next
  openId.value = ''
  clearPreview()
}
/* 删除/刷新让总页数变小时把页码拉回界内，避免停在空页 */
watch(pageCount, count => { if (page.value >= count) page.value = count - 1 })
const openId = ref('')
const activeKind = ref<AchievementKind | 'all'>('all')
const selectedPath = ref('')
const tabs = { all: '全部', ...achievementLabels }
const activeSession = computed(() => sessions.value.find(session => session.sessionId === openId.value))
const activeFiles = computed(() => activeSession.value?.files.filter(file => activeKind.value === 'all' || file.kind === activeKind.value) ?? [])
const title = ref('')
const previewType = ref('text')
const content = ref('')
const objectUrl = ref('')
const previewError = ref('')
const previewLoading = ref(false)
const actionError = ref('')
const downloading = ref('')
let previewRequest: AbortController | null = null
const downloads = new Set<AbortController>()

function clearPreview() {
  previewRequest?.abort()
  if (objectUrl.value) URL.revokeObjectURL(objectUrl.value)
  objectUrl.value = ''; content.value = ''; previewError.value = ''; previewLoading.value = false
  history.reset()
}

async function preview(sessionId: string, file: AchievementFile) {
  clearPreview()
  const scope = taskScope.value
  if (!scope) return
  const request = previewRequest = new AbortController()
  title.value = file.name
  selectedPath.value = file.path
  previewLoading.value = true
  const ext = file.path.split('.').pop()?.toLowerCase() || ''
  previewType.value = /^(png|jpg|jpeg|webp|gif|svg)$/.test(ext) ? 'image' :
    /^(mp4|webm|mov)$/.test(ext) ? 'video' : /^(html|htm)$/.test(ext) ? 'html' : 'text'
  try {
    if (previewType.value !== 'text') {
      const url = await fetchArtifactObjectUrl(scope.agentId, sessionId, file.path, request.signal)
      if (request.signal.aborted) { URL.revokeObjectURL(url); return }
      objectUrl.value = url
    } else {
      const result = await fetchArtifactContent(scope.agentId, sessionId, file.path, request.signal)
      if (request.signal.aborted) return
      content.value = result.content ?? ''
      if (result.content === null || result.truncated) previewError.value = result.reason || '此文件无法完整预览，请下载查看'
    }
  } catch (cause) {
    if (!request.signal.aborted) previewError.value = cause instanceof Error ? cause.message : '预览失败'
  } finally { if (!request.signal.aborted) previewLoading.value = false }
}

function readAnalysis(sessionId: string, name: string) {
  clearPreview()
  title.value = name
  previewType.value = 'conversation'
  selectedPath.value = ''
  void history.readSession(sessionId)
}

async function download(sessionId: string, file: AchievementFile) {
  const scope = taskScope.value
  if (!scope) return
  const request = new AbortController()
  downloads.add(request)
  const key = `${sessionId}:${file.path}`
  downloading.value = key
  actionError.value = ''
  try {
    const url = await fetchArtifactObjectUrl(scope.agentId, sessionId, file.path, request.signal)
    if (!request.signal.aborted) {
      const link = document.createElement('a')
      link.href = url; link.download = file.dlName; link.click()
    }
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  } catch (cause) {
    if (!request.signal.aborted) actionError.value = cause instanceof Error ? cause.message : '下载失败'
  } finally { downloads.delete(request); if (downloading.value === key) downloading.value = '' }
}

function toggleSession(sessionId: string) {
  clearPreview()
  if (openId.value === sessionId) { openId.value = ''; return }
  openId.value = sessionId
  selectKind('all')
}

/* ── 分享开关（原型 switch-box）：状态存会话扩展 KV，切设备不丢 ── */
async function toggleShare(session: AchievementSession) {
  if (sharingId.value) return
  sharingId.value = session.sessionId
  await library.setShare(session.sessionId, !session.share)
  if (sharingId.value === session.sessionId) sharingId.value = ''
}

/* ── 导出全部：空 path 让后端把整个产物目录打成 zip（SessionArtifactController） ── */
async function exportAll(session: AchievementSession) {
  const scope = taskScope.value
  if (!scope || exportingId.value) return
  exportingId.value = session.sessionId
  actionError.value = ''
  try {
    const url = await fetchArtifactObjectUrl(scope.agentId, session.sessionId, '')
    const link = document.createElement('a')
    link.href = url
    link.download = `${(session.title || '成果').replace(/[\\/:*?"<>|]/g, '').slice(0, 40)}-成果.zip`
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  } catch (cause) {
    actionError.value = cause instanceof Error ? cause.message : '导出失败'
  } finally { exportingId.value = '' }
}

/* ── 重命名：与会话标题同源（setSessionTitle），成功后本地即时更新 ── */
function askRename(session: AchievementSession) {
  deleteAsk.value = ''
  renameId.value = session.sessionId
  renameValue.value = session.title || ''
}
async function confirmRename() {
  if (!renameId.value) return
  if (await library.rename(renameId.value, renameValue.value)) renameId.value = ''
}

/* ── 在平台继续修改：本地任务索引里能按会话找到就选中，找不到就落到工作台列表 ── */
function continueEdit(session: AchievementSession) {
  loadTasks()
  const task = workTasks.value.find(item => item.threadId === session.sessionId)
  if (task) selectTask(task.id)
  openId.value = ''
  clearPreview()
  router.push('/work')
}

function selectKind(kind: AchievementKind | 'all') {
  clearPreview()
  activeKind.value = kind
  selectedPath.value = ''
  const session = activeSession.value
  if (!session) return
  const file = session.files.find(item => kind === 'all' || item.kind === kind)
  if (file) void preview(session.sessionId, file)
  else if (kind === 'analysis') readAnalysis(session.sessionId, '对话分析')
}

watch(loading, value => { if (!value && openId.value) selectKind(activeKind.value) })
async function confirmDelete(sessionId: string) {
  if (!await library.remove(sessionId)) return
  deleteAsk.value = ''
  if (openId.value === sessionId) { openId.value = ''; clearPreview() }
}

const stopScope = watch(taskScope, () => {
  openId.value = ''; deleteAsk.value = ''; clearPreview(); actionError.value = ''
  downloads.forEach(request => request.abort())
  void library.refresh()
}, { flush: 'sync' })
onMounted(() => void library.refresh())
onBeforeUnmount(() => { stopScope(); clearPreview(); downloads.forEach(request => request.abort()); library.dispose(); history.dispose() })
</script>

<template>
  <main class="mine achievement-library">
    <div class="mine-head">
      <h1>我的成果</h1><div class="grow"></div>
      <button class="btn-ghost" type="button" :disabled="loading" @click="library.refresh"><Refresh aria-hidden="true" />{{ loading ? '同步中' : '刷新' }}</button>
      <RouterLink class="btn-ghost" to="/"><Plus aria-hidden="true" />新建建模任务</RouterLink>
    </div>
    <p class="mine-sub">与工作台同步展示任务主要产物 点开任务查看分析 动画 代码 结果和论文</p>
    <p v-if="error || actionError" role="alert" class="achievement-error">{{ error || actionError }} <button class="btn-ghost" type="button" @click="library.refresh">重试</button></p>
    <p v-if="loading" role="status" class="achievement-note">正在同步成果</p>
    <TransitionGroup name="achievement" tag="div" class="achievement-list">
      <article v-for="session in pagedSessions" :key="session.sessionId" class="wcard" :class="{ open: openId === session.sessionId }" @keydown.esc.stop="deleteAsk = ''">
        <div class="achievement-card-head">
        <button class="wrow achievement-row" type="button" :aria-expanded="openId === session.sessionId" :aria-controls="`achievement-${session.sessionId}`" @click="toggleSession(session.sessionId)">
          <span class="wico"><Document aria-hidden="true" /></span>
          <span class="wm"><h3><span class="achievement-task-title" :title="session.title || '未命名赛题'">{{ session.title || '未命名赛题' }}</span><span v-if="session.sourceTag" class="tag-c">{{ session.sourceTag }}</span><span v-if="session.done" class="badge-done">已完成</span><span v-else-if="session.stageNow" class="badge-running">进行中 {{ session.stageNow }}/{{ session.stageTotal }}</span><span v-else class="badge-running">进行中</span><span v-if="session.archivedAt" class="tag-c">已归档</span></h3>
            <span class="meta"><span>更新于 {{ session.updatedAt ? new Date(session.updatedAt).toLocaleString('zh-CN') : '待同步' }}</span><span v-if="session.keywords.length">题型：{{ session.keywords.join(' / ') }}</span><span v-else-if="session.progressLine || session.phase">{{ session.progressLine || session.phase }}</span><span>{{ openId === session.sessionId ? '收起内容' : '展开查看全部内容' }}</span></span>
          </span>
          <ArrowDown class="expand-arrow" :class="{ expanded: openId === session.sessionId }" aria-hidden="true" />
        </button>
        <!-- 分享开关（原型 switch-box）：先写后端再翻转，失败保持原状 -->
        <div class="switch-box" @click.stop>
          <div class="st"><b>{{ session.share ? '公开中' : '仅自己可见' }}</b>{{ sharingId === session.sessionId ? '正在保存' : session.share ? '已开启成果分享' : '开启后分享成果' }}</div>
          <ElSwitch
            class="achievement-share-switch"
            :model-value="session.share"
            :loading="sharingId === session.sessionId"
            :disabled="!!sharingId"
            :aria-label="'公开分享成果 ' + (session.title || '未命名赛题')"
            @change="toggleShare(session)"
          />
        </div>
        <button class="btn-ghost achievement-rename" type="button" :aria-label="`重命名成果 ${session.title}`" @click.stop="askRename(session)"><Edit aria-hidden="true" />重命名</button>
        <button class="btn-ghost achievement-delete" type="button" :disabled="!!deletingId" :aria-label="`删除成果 ${session.title}`" :aria-expanded="deleteAsk === session.sessionId" @click="deleteAsk = deleteAsk === session.sessionId ? '' : session.sessionId"><Delete aria-hidden="true" />删除</button>
        </div>
        <Transition name="achievement-content">
          <div v-if="renameId === session.sessionId" class="achievement-delete-confirm" role="group" aria-label="重命名成果">
            <input
              v-model="renameValue"
              class="input rename-input"
              maxlength="80"
              placeholder="输入成果名称"
              aria-label="成果名称"
              @keyup.enter="confirmRename"
              @keyup.esc="renameId = ''"
            />
            <button class="btn-ghost" type="button" @click="renameId = ''">取消</button>
            <button class="btn-ghost" type="button" :disabled="!renameValue.trim()" @click="confirmRename">保存</button>
          </div>
        </Transition>
        <Transition name="achievement-content">
          <div v-if="deleteAsk === session.sessionId" class="achievement-delete-confirm" role="group" aria-label="确认删除成果">
            <p>从我的成果中删除这项成果吗 <span>工作台对话和原始文件会保留</span></p>
            <button class="btn-ghost" type="button" :disabled="!!deletingId" @click="deleteAsk = ''">取消</button>
            <button class="btn-ghost achievement-delete" type="button" :disabled="!!deletingId" @click="confirmDelete(session.sessionId)">{{ deletingId === session.sessionId ? '删除中' : '确认删除' }}</button>
          </div>
        </Transition>
        <Transition name="achievement-expand">
          <div v-if="openId === session.sessionId" :id="`achievement-${session.sessionId}`" class="wmore achievement-expand"><div class="achievement-clip"><div class="wm-in">
            <div class="achievement-heading">
              <b>任务主要产物</b><span class="achievement-note">{{ session.title }}</span>
              <span class="achievement-heading-actions">
                <button class="btn-ghost" type="button" :disabled="exportingId === session.sessionId" @click="exportAll(session)">
                  <Download aria-hidden="true" />{{ exportingId === session.sessionId ? '打包中' : '导出全部' }}
                </button>
                <RouterLink class="btn-ghost" to="/work" @click="continueEdit(session)">在平台继续修改</RouterLink>
              </span>
            </div>
            <p v-if="session.error" role="alert" class="achievement-error">文件读取失败 {{ session.error }} <button class="btn-ghost" type="button" :disabled="loading" @click="library.refresh">重试</button></p>
            <nav class="mini-tabs" aria-label="成果内容"><button v-for="(label, key) in tabs" :key="key" class="mini-tab" :class="{ on: activeKind === key }" type="button" :aria-pressed="activeKind === key" @click="selectKind(key)">{{ label }}<span v-if="key === 'all' || session.files.some(file => file.kind === key)" class="achievement-count">{{ key === 'all' ? session.files.length : session.files.filter(file => file.kind === key).length }}</span></button></nav>
            <Transition name="achievement-content" mode="out-in">
              <div :key="activeKind" class="achievement-content">
                <TransitionGroup v-if="activeFiles.length" name="achievement" tag="div" class="achievement-files" aria-label="当前分类文件" appear>
                  <div v-for="file in activeFiles" :key="file.path" class="achievement-file" :class="{ selected: selectedPath === file.path }">
                    <button class="achievement-file-name" type="button" :title="file.path" :aria-pressed="selectedPath === file.path" @click="preview(session.sessionId, file)">
                      <Document aria-hidden="true" />
                      <span class="achievement-file-copy"><b>{{ file.label }}</b><span>{{ file.name }}</span><small>{{ fmtSize(file.size) }}</small></span>
                    </button>
                    <button class="btn-ghost achievement-download" type="button" :disabled="downloading === session.sessionId + ':' + file.path" :aria-label="'下载 ' + file.label + ' ' + file.name" @click="download(session.sessionId, file)"><Download aria-hidden="true" />{{ downloading === session.sessionId + ':' + file.path ? '下载中' : '下载' }}</button>
                  </div>
                </TransitionGroup>
                <button v-if="activeKind === 'analysis' && activeFiles.length" class="btn-ghost analysis-link" type="button" @click="readAnalysis(session.sessionId, '对话分析')"><ChatLineSquare aria-hidden="true" />查看对话分析</button>
                <p v-if="!activeFiles.length && activeKind !== 'analysis'" class="achievement-empty">尚未生成{{ tabs[activeKind] }}成果</p>
                <div v-if="activeFiles.length || activeKind === 'analysis'" class="achievement-preview" :aria-label="title || tabs[activeKind]">
                  <p v-if="previewLoading || loadingMessages" role="status" class="achievement-note">正在读取</p>
                  <p v-if="previewError || messageError" role="alert" class="achievement-error">{{ previewError || messageError }}</p>
                  <template v-if="previewType === 'conversation'">
                    <button v-if="canLoadEarlier" class="btn-ghost" type="button" :disabled="loadingMessages" @click="history.readSession(history.selectedId.value, true)">加载更早对话</button>
                    <p v-if="!loadingMessages && !messageError && !messages.length" class="achievement-empty">暂无对话分析</p>
                    <article v-for="message in messages" :key="message.id" class="analysis-message"><b>{{ message.role === 'assistant' ? '分析助手' : message.role === 'user' ? '我' : '系统' }}</b><p v-for="(part, partIndex) in message.content.filter(item => item.type === 'text')" :key="partIndex">{{ part.text }}</p></article>
                  </template>
                  <img v-else-if="previewType === 'image' && objectUrl" :src="objectUrl" :alt="title" class="file-preview" />
                  <video v-else-if="previewType === 'video' && objectUrl" :src="objectUrl" controls class="file-preview" />
                  <iframe v-else-if="previewType === 'html' && objectUrl" :src="objectUrl" sandbox="allow-scripts" :title="title" class="animation-preview"></iframe>
                  <pre v-else class="text-preview">{{ content }}</pre>
                </div>
              </div>
            </Transition>
          </div></div></div>
        </Transition>
      </article>
    </TransitionGroup>
    <SimplePager :page="page" :page-count="pageCount" :total="sessions.length" @change="gotoPage" />
    <div v-if="!loading && !error && !sessions.length" class="card"><div class="empty"><Document aria-hidden="true" /><h3>还没有生成任何成果</h3><p>去首页输入一道题目，10 分钟后你就会拥有第一篇论文初稿</p><RouterLink class="btn-ghost" to="/">新建建模任务</RouterLink></div></div>
  </main>
</template>

<style scoped>
.achievement-library { animation: achievement-in .22s ease both; }
.achievement-library svg { width: 16px; height: 16px; flex-shrink: 0; }
.achievement-library .btn-ghost { display: inline-flex; align-items: center; justify-content: center; gap: 6px; transition: background .18s, transform .18s, border-color .18s; }
.achievement-library .btn-ghost:hover { transform: translateY(-1px); }
.achievement-library .btn-ghost:active { transform: scale(.97); }
.achievement-library button:disabled { opacity: .5; cursor: wait; }
.achievement-library :is(button,a):focus-visible { outline: 2px solid var(--blue-600); outline-offset: 3px; }
.achievement-row { width: 100%; text-align: left; font: inherit; color: inherit; background: transparent; border: 0; transition: background .2s; }
.achievement-row:hover { background: var(--blue-50); }
.achievement-card-head { display: flex; align-items: center; gap: 8px; padding-right: 18px; }
.achievement-card-head .achievement-row { flex: 1; min-width: 0; }
.achievement-library .achievement-delete { color: var(--red-500); flex-shrink: 0; }
.achievement-library .achievement-rename { flex-shrink: 0; }
.rename-input { flex: 1 1 240px; min-width: 0; }
.achievement-delete-confirm { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 14px 20px; border-top: 1px solid var(--line-2); background: var(--blue-50); }
.achievement-delete-confirm p { flex: 1; font-size: 13px; }
.achievement-delete-confirm p span { display: block; font-size: 12px; color: var(--ink-3); margin-top: 3px; }
.wico svg { width: 23px; height: 23px; }
.expand-arrow { color: var(--ink-3); transition: transform .25s; }
.expand-arrow.expanded { transform: rotate(180deg); }
.achievement-heading { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; margin-bottom: 14px; }
.achievement-heading b { font-size: 14px; }
.achievement-heading-actions { margin-left: auto; display: inline-flex; gap: 8px; flex-wrap: wrap; }
/* 卡片状态徽章：nextAction=DONE 才算交付完成，其余按进行中展示（对齐原型） */
.badge-done { padding: 2px 8px; border-radius: 6px; font-size: 11px; background: #E9F7EF; color: #1E7A4F; font-weight: 700; }
.badge-running { padding: 2px 8px; border-radius: 6px; font-size: 11px; background: #FFF3E0; color: #B25E00; font-weight: 700; }
/* 分享开关（对齐原型 .switch-box / .sw） */
.switch-box { display: flex; align-items: center; gap: 10px; flex-shrink: 0; padding-left: 14px; border-left: 1px solid var(--line-2); }
.switch-box .st { font-size: 12px; color: var(--ink-3); text-align: right; line-height: 1.35; white-space: nowrap; }
.switch-box .st b { display: block; color: var(--ink-2); font-size: 12.5px; }
.achievement-share-switch { --el-switch-on-color: var(--blue-600); --el-switch-off-color: #c8dddf; }
.achievement-note { color: var(--ink-3); font-size: 12.5px; }
.achievement-library > .achievement-note { margin-bottom: 14px; }
.achievement-error { color: var(--red-500); font-size: 13px; margin-bottom: 12px; }
.achievement-count { margin-left: 6px; font-size: 11px; color: var(--ink-3); }
.achievement-files { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 270px), 1fr)); gap: 12px; margin-bottom: 18px; }
.achievement-file { display: flex; align-items: center; min-width: 0; padding: 12px; gap: 10px; border: 1px solid var(--line); border-radius: 12px; background: var(--card); transition: background .2s, border-color .2s, box-shadow .2s, transform .2s; }
.achievement-file:hover { border-color: var(--blue-300); box-shadow: 0 4px 14px #0f172a08; transform: translateY(-2px); }
.achievement-file.selected { background: var(--blue-50); border-color: var(--blue-300); }
.achievement-file-name { display: flex; align-items: flex-start; gap: 10px; flex: 1; min-width: 0; padding: 0; border: 0; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; transition: color .2s; }
.achievement-file-name > svg { margin-top: 3px; color: var(--blue-700); }
.achievement-file-copy { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.achievement-file-copy b { font-size: 13px; }
.achievement-file-copy :is(b, span) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.achievement-file-copy :is(span, small) { color: var(--ink-3); font-size: 11px; }
.achievement-download { flex-shrink: 0; padding: 7px 9px; font-size: 12px; }
.achievement-task-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1 1 240px; }
.achievement-heading > .achievement-note { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mini-tab { transition: background .2s, color .2s, border-color .2s, transform .2s; }
.mini-tab:hover { background: var(--blue-50); }
.mini-tab:active { transform: scale(.97); }
.analysis-link { margin-bottom: 14px; }
.achievement-preview { padding: 18px; border: 1px solid var(--line); background: var(--card); border-radius: 10px; min-width: 0; }
.achievement-empty { padding: 34px 12px; text-align: center; color: var(--ink-3); }
.file-preview { display: block; max-width: 100%; max-height: 65vh; margin: auto; }
.animation-preview { width: 100%; height: 65vh; border: 0; }
.text-preview { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.8; font-size: 13px; max-height: 65vh; overflow: auto; }
.analysis-message { padding: 14px 0; border-bottom: 1px solid var(--line-2); }
.analysis-message:last-child { border-bottom: 0; }
.analysis-message b { font-size: 12px; color: var(--blue-800); }
.analysis-message p { white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.8; margin-top: 8px; }
.empty > svg { width: 46px; height: 46px; margin: 0 auto 14px; }
.empty .btn-ghost { margin-top: 14px; }
.achievement-expand { display: grid; grid-template-rows: 1fr; }
.achievement-clip { min-height: 0; overflow: hidden; }
.achievement-expand-enter-active,.achievement-expand-leave-active { transition: grid-template-rows .28s ease, opacity .28s ease; }
.achievement-expand-enter-from,.achievement-expand-leave-to { grid-template-rows: 0fr; opacity: 0; }
.achievement-enter-active,.achievement-leave-active,.achievement-move,.achievement-content-enter-active,.achievement-content-leave-active { transition: opacity .16s, transform .16s; }
.achievement-enter-from,.achievement-leave-to,.achievement-content-enter-from,.achievement-content-leave-to { opacity: 0; transform: translateY(5px); }
@keyframes achievement-in { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: translateY(0); } }
@media(max-width:1000px) {
  .achievement-card-head { flex-wrap: wrap; padding: 0 12px 12px; }
  .achievement-card-head .achievement-row { flex-basis: 100%; padding-left: 0; padding-right: 0; }
  .switch-box { margin-right: auto; border-left: 0; padding-left: 0; }
}
@media(max-width:640px) {
  .mine-head { flex-wrap: wrap; }
  .mine-head h1 { font-size: 23px; }
  .mine-head .btn-ghost { padding: 7px 10px; }
  /* 窄屏：开关独占一行靠右（对齐原型），删除按钮跟在旁边 */
  .achievement-card-head { flex-wrap: wrap; }
  .switch-box { border-left: none; padding-left: 0; width: 100%; justify-content: flex-end; }
  .achievement-row { gap: 10px; padding: 16px 12px; }
  .wrow .wm h3 { font-size: 14px; overflow-wrap: anywhere; }
  .wrow .wm .meta { gap: 4px 10px; font-size: 11.5px; }
  .wmore .wm-in { padding: 16px 12px; }
  .achievement-preview { padding: 12px; }
  .achievement-heading > .achievement-note { display: none; }
  .achievement-heading-actions { width: 100%; margin-left: 0; }
  .mini-tab { padding: 9px 10px; }
}
@media(prefers-reduced-motion:reduce) { .achievement-library,.achievement-library * { animation: none !important; transition: none !important; } }
</style>
