<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { Download, Refresh, Document, ChatLineSquare, Plus, ArrowDown, Delete } from '@element-plus/icons-vue'
import { achievementLabels, createAchievementLibrary, type AchievementFile, type AchievementKind } from '@/stores/achievementLibrary'
import { createSessionHistoryReader } from '@/stores/sessionHistory'
import { taskScope } from '@/stores/taskScope'
import { fetchArtifactContent, fetchArtifactObjectUrl } from '@/api/artifact'

const library = createAchievementLibrary()
const { sessions, loading, error, deletingId } = library
const deleteAsk = ref('')
const history = createSessionHistoryReader()
const { messages, loadingMessages, messageError, canLoadEarlier } = history
const openId = ref('')
const activeKind = ref<AchievementKind>('analysis')
const selectedPath = ref('')
const tabs = { analysis: '分析', animation: '动画', code: '代码', paper: '论文', other: '其他文件' } as const
const activeSession = computed(() => sessions.value.find(session => session.sessionId === openId.value))
const activeFiles = computed(() => activeSession.value?.files.filter(file => file.kind === activeKind.value) ?? [])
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
      link.href = url; link.download = file.name; link.click()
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
  selectKind('analysis')
}

function selectKind(kind: AchievementKind) {
  clearPreview()
  activeKind.value = kind
  selectedPath.value = ''
  const session = activeSession.value
  if (!session) return
  const file = session.files.find(item => item.kind === kind)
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
    <p class="mine-sub">完整生成至论文并通过核验的成果会收录在这里 点开赛题查看分析 动画 代码和论文</p>
    <p v-if="error || actionError" role="alert" class="achievement-error">{{ error || actionError }} <button class="btn-ghost" type="button" @click="library.refresh">重试</button></p>
    <p v-if="loading" role="status" class="achievement-note">正在同步成果</p>
    <TransitionGroup name="achievement" tag="div" class="achievement-list">
      <article v-for="(session, index) in sessions" :key="session.sessionId" class="wcard" :class="{ open: openId === session.sessionId }" @keydown.esc.stop="deleteAsk = ''">
        <div class="achievement-card-head">
        <button class="wrow achievement-row" type="button" :aria-expanded="openId === session.sessionId" :aria-controls="`achievement-${index}`" @click="toggleSession(session.sessionId)">
          <span class="wico"><Document aria-hidden="true" /></span>
          <span class="wm"><h3>{{ session.title || '未命名赛题' }}<span v-if="session.archivedAt" class="tag-c">已归档</span></h3>
            <span class="meta"><span>更新于 {{ session.updatedAt ? new Date(session.updatedAt).toLocaleString('zh-CN') : '待同步' }}</span><span>已完整生成</span><span>{{ openId === session.sessionId ? '收起内容' : '展开查看全部内容' }}</span></span>
          </span>
          <ArrowDown class="expand-arrow" :class="{ expanded: openId === session.sessionId }" aria-hidden="true" />
        </button>
        <button class="btn-ghost achievement-delete" type="button" :disabled="!!deletingId" :aria-label="`删除成果 ${session.title}`" :aria-expanded="deleteAsk === session.sessionId" @click="deleteAsk = deleteAsk === session.sessionId ? '' : session.sessionId"><Delete aria-hidden="true" />删除</button>
        </div>
        <Transition name="achievement-content">
          <div v-if="deleteAsk === session.sessionId" class="achievement-delete-confirm" role="group" aria-label="确认删除成果">
            <p>从我的成果中删除这项成果吗 <span>工作台对话和原始文件会保留</span></p>
            <button class="btn-ghost" type="button" :disabled="!!deletingId" @click="deleteAsk = ''">取消</button>
            <button class="btn-ghost achievement-delete" type="button" :disabled="!!deletingId" @click="confirmDelete(session.sessionId)">{{ deletingId === session.sessionId ? '删除中' : '确认删除' }}</button>
          </div>
        </Transition>
        <Transition name="achievement-expand">
          <div v-if="openId === session.sessionId" :id="`achievement-${index}`" class="wmore achievement-expand"><div class="achievement-clip"><div class="wm-in">
            <div class="achievement-heading"><b>成果全部内容</b><span class="achievement-note">{{ session.title }}</span></div>
            <p v-if="session.error" role="alert" class="achievement-error">文件读取失败 {{ session.error }} <button class="btn-ghost" type="button" :disabled="loading" @click="library.refresh">重试</button></p>
            <nav class="mini-tabs" aria-label="成果内容"><button v-for="(label, key) in tabs" :key="key" class="mini-tab" :class="{ on: activeKind === key }" type="button" :aria-pressed="activeKind === key" @click="selectKind(key)">{{ label }}<span v-if="session.files.some(file => file.kind === key)" class="achievement-count">{{ session.files.filter(file => file.kind === key).length }}</span></button></nav>
            <Transition name="achievement-content" mode="out-in">
              <div :key="activeKind" class="achievement-content">
                <div v-if="activeFiles.length" class="achievement-files" aria-label="当前分类文件">
                  <div v-for="file in activeFiles" :key="file.path" class="achievement-file">
                    <button class="btn-ghost achievement-file-name" :class="{ selected: selectedPath === file.path }" type="button" :title="file.path" @click="preview(session.sessionId, file)"><Document aria-hidden="true" />{{ file.name }}</button>
                    <button class="btn-ghost" type="button" :disabled="downloading === `${session.sessionId}:${file.path}`" :aria-label="`下载 ${file.name}`" @click="download(session.sessionId, file)"><Download aria-hidden="true" />{{ downloading === `${session.sessionId}:${file.path}` ? '下载中' : '下载' }}</button>
                  </div>
                </div>
                <button v-if="activeKind === 'analysis' && activeFiles.length" class="btn-ghost analysis-link" type="button" @click="readAnalysis(session.sessionId, '对话分析')"><ChatLineSquare aria-hidden="true" />查看对话分析</button>
                <p v-if="!activeFiles.length && activeKind !== 'analysis'" class="achievement-empty">尚未生成{{ achievementLabels[activeKind] }}成果</p>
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
    <div v-if="!loading && !error && !sessions.length" class="card"><div class="empty"><Document aria-hidden="true" /><h3>还没有完整成果</h3><p>工作台任务完整生成至论文并通过核验后 会自动收录在这里</p><RouterLink class="btn-ghost" to="/">新建建模任务</RouterLink></div></div>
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
.achievement-card-head { display: flex; align-items: center; padding-right: 18px; }
.achievement-card-head .achievement-row { flex: 1; min-width: 0; }
.achievement-library .achievement-delete { color: var(--red-500); flex-shrink: 0; }
.achievement-delete-confirm { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; padding: 14px 20px; border-top: 1px solid var(--line-2); background: var(--blue-50); }
.achievement-delete-confirm p { flex: 1; font-size: 13px; }
.achievement-delete-confirm p span { display: block; font-size: 12px; color: var(--ink-3); margin-top: 3px; }
.wico svg { width: 23px; height: 23px; }
.expand-arrow { color: var(--ink-3); transition: transform .25s; }
.expand-arrow.expanded { transform: rotate(180deg); }
.achievement-heading { display: flex; align-items: center; flex-wrap: wrap; gap: 12px; margin-bottom: 14px; }
.achievement-heading b { font-size: 14px; }
.achievement-note { color: var(--ink-3); font-size: 12.5px; }
.achievement-library > .achievement-note { margin-bottom: 14px; }
.achievement-error { color: var(--red-500); font-size: 13px; margin-bottom: 12px; }
.achievement-count { margin-left: 6px; font-size: 11px; color: var(--ink-3); }
.achievement-files { display: flex; gap: 10px; flex-wrap: wrap; margin-bottom: 16px; }
.achievement-file { display: flex; gap: 4px; min-width: 0; max-width: 100%; }
.achievement-file-name { min-width: 0; overflow-wrap: anywhere; text-align: left; }
.achievement-library .selected { background: var(--blue-100); color: var(--blue-800); border-color: var(--blue-300); }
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
@media(max-width:640px) {
  .mine-head { flex-wrap: wrap; }
  .mine-head h1 { font-size: 23px; }
  .mine-head .btn-ghost { padding: 7px 10px; }
  .achievement-row { gap: 10px; padding: 16px 12px; }
  .wrow .wm h3 { font-size: 14px; overflow-wrap: anywhere; }
  .wrow .wm .meta { gap: 4px 10px; font-size: 11.5px; }
  .wmore .wm-in { padding: 16px 12px; }
  .achievement-preview { padding: 12px; }
  .achievement-heading > span { display: none; }
  .mini-tab { padding: 9px 10px; }
}
@media(prefers-reduced-motion:reduce) { .achievement-library,.achievement-library * { animation: none !important; transition: none !important; } }
</style>
