<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import type JSZip from 'jszip'
import { Download, Close, ArrowRight, FullScreen, ScaleToOriginal } from '@element-plus/icons-vue'
import { readSavedAchievement, savedCategoryLabels, type SavedAchievement } from '@/api/savedAchievements'
import { savedHtmlDocument, savedMime, savedRelativePath, savedWordBody } from '@/utils/savedArchivePreview'

const props = defineProps<{ item: SavedAchievement }>()
const emit = defineEmits<{ close: [] }>()
const loading = ref(false)
const expanded = ref(false)
const fullscreen = ref(false)
const surface = ref<HTMLDialogElement | null>(null)
const disclosure = ref<HTMLDetailsElement | null>(null)
const error = ref('')
const text = ref('')
const url = ref('')
const html = ref('')
const entry = ref('')
const entries = ref<string[]>([])
const mode = ref('')
const urls: string[] = []
let zip: JSZip | null = null
let archive: Blob | null = null
let controller: AbortController | null = null

function enterFullscreen() {
  const dialog = surface.value
  if (!dialog) return
  dialog.removeAttribute('open')
  dialog.showModal()
  fullscreen.value = true
  if (disclosure.value) disclosure.value.open = true
}
function restoreInline() {
  fullscreen.value = false
  if (surface.value?.isConnected) surface.value.show()
}

function cleanup() { for (const value of urls.splice(0)) URL.revokeObjectURL(value) }
function releasePreview() {
  controller?.abort(); controller = null
  cleanup(); zip = null; archive = null
  text.value = ''; url.value = ''; html.value = ''; entries.value = []; mode.value = ''
  loading.value = false; error.value = ''
}
function toggleContent(event: Event) {
  expanded.value = (event.currentTarget as HTMLDetailsElement).open
  if (expanded.value) void load()
  else releasePreview()
}
function objectUrl(blob: Blob): string { const value = URL.createObjectURL(blob); urls.push(value); return value }
async function selectEntry() {
  const request = controller
  const source = zip
  cleanup(); text.value = ''; url.value = ''; html.value = ''; mode.value = ''
  const file = zip?.file(entry.value)
  if (!file) return
  const blob = await file.async('blob')
  if (request?.signal.aborted) return
  if (/\.pdf$/i.test(entry.value)) {
    const { registerCasePdfReader } = await import('@/legacy/prototype/detail/casePdfReader')
    if (request?.signal.aborted) return
    registerCasePdfReader()
    mode.value = 'pdf'; url.value = objectUrl(new Blob([blob], { type: 'application/pdf' }))
  } else if (/\.html?$/i.test(entry.value)) {
    const page = await savedHtmlDocument(source!, entry.value, request?.signal)
    if (request?.signal.aborted) return
    url.value = objectUrl(new Blob([page], { type: 'text/html' }))
    mode.value = 'html'
  } else if (/\.(?:md|markdown)$/i.test(entry.value)) {
    const { renderDocumentPreview } = await import('@/utils/analysis/documentPreview')
    const document = await renderDocumentPreview(await file.async('string'), async ref => {
      if (/^https?:/i.test(ref)) return ref
      const path = savedRelativePath(entry.value, ref)
      const image = path ? source!.file(path) : null
      if (!image || !path) throw new Error('成果包内缺少图片')
      const bytes = await image.async('uint8array')
      request?.signal.throwIfAborted()
      return objectUrl(new Blob([bytes], { type: savedMime(path) }))
    })
    if (request?.signal.aborted) return
    html.value = document.html; mode.value = 'document'
  } else if (/\.docx$/i.test(entry.value)) {
    const body = await savedWordBody(blob)
    if (request?.signal.aborted) return
    html.value = body; mode.value = 'document'
  } else if (/\.(?:md|markdown|txt|py|ipynb|js|ts|r|m|tex|json|css|java|cpp)$/i.test(entry.value)) {
    const content = await file.async('string')
    if (request?.signal.aborted) return
    mode.value = 'text'; text.value = content
  }
}

async function load() {
  controller?.abort(); controller = new AbortController()
  const request = controller
  loading.value = true; error.value = ''; entries.value = []; cleanup()
  try {
    const [blob, JSZip] = await Promise.all([
      readSavedAchievement(props.item, true, request.signal),
      import('jszip').then(mod => mod.default),
    ])
    if (request.signal.aborted) return
    const parsed = await JSZip.loadAsync(blob)
    if (request.signal.aborted) return
    archive = blob; zip = parsed
    entries.value = Object.keys(zip.files).filter(name => !zip!.files[name].dir)
    const companion = props.item.mainEntry.replace(/(?:_source)?\.(?:tex|docx|zip)$/i, '.pdf')
    entry.value = zip.file(companion) ? companion : props.item.mainEntry
    await selectEntry()
  } catch (cause) {
    if (!request.signal.aborted) error.value = cause instanceof Error ? cause.message : '读取失败'
  } finally { if (!request.signal.aborted) loading.value = false }
}
async function download() {
  try {
    const blob = archive ?? await readSavedAchievement(props.item, true, controller?.signal)
    const link = document.createElement('a')
    link.href = objectUrl(blob)
    link.download = `${props.item.title}-${savedCategoryLabels[props.item.category]}.zip`
    link.click()
  } catch (cause) { error.value = cause instanceof Error ? cause.message : '下载失败' }
}
watch(() => props.item.id + props.item.savedAt, () => { expanded.value = false; releasePreview() })
onBeforeUnmount(releasePreview)
</script>

<template>
  <dialog ref="surface" open class="saved-preview" aria-label="已保存成果预览" @close="restoreInline">
    <header>
      <div><strong>{{ savedCategoryLabels[item.category] }}</strong><span>已独立保存 · {{ new Date(item.savedAt).toLocaleString('zh-CN') }}</span></div>
      <button type="button" data-preview-fullscreen :data-preview-exit-fullscreen="fullscreen ? '' : undefined" @click="fullscreen ? surface?.close() : enterFullscreen()"><ScaleToOriginal v-if="fullscreen" aria-hidden="true" /><FullScreen v-else aria-hidden="true" />{{ fullscreen ? '退出全屏' : '全屏查看' }}</button>
      <button type="button" @click="download"><Download aria-hidden="true" />下载成果包</button>
      <button type="button" aria-label="关闭成果预览" @click="emit('close')"><Close aria-hidden="true" /></button>
    </header>
    <details ref="disclosure" :key="item.id + item.savedAt" @toggle="toggleContent">
      <summary><ArrowRight aria-hidden="true" />{{ expanded ? '收起内容' : '展开内容' }}</summary>
    <div v-if="expanded" class="preview-body">
    <p v-if="loading" role="status">正在读取已保存成果</p>
    <p v-else-if="error" role="alert">{{ error }} <button type="button" @click="load">重试</button></p>
    <template v-else>
      <label>文件 <select v-model="entry" @change="selectEntry().catch(cause => error = cause.message)"><option v-for="name in entries" :key="name" :value="name">{{ name.split('/').pop() }}</option></select></label>
      <iframe v-if="mode === 'html'" :key="url" :src="url" loading="lazy" sandbox="allow-scripts allow-forms allow-downloads" referrerpolicy="no-referrer" title="HTML 成果预览" />
      <div v-else-if="mode === 'pdf'" class="paper-reader"><component :is="'case-pdf-reader'" :key="url" :src="url" :file-name="entry.split('/').pop()" /></div>
      <div v-else-if="mode === 'document'" class="paper-document" tabindex="0" role="region" aria-label="成果正文" v-html="html"></div>
      <pre v-else-if="mode === 'text'" tabindex="0" role="region" aria-label="成果源文件">{{ text }}</pre>
      <p v-else>此格式请下载成果包后打开</p>
      <p v-if="/\.docx$/i.test(entry)" class="preview-note">Word 正文预览 完整版式请查看 PDF 或下载原文</p>
      <p v-if="/\.tex$/i.test(entry)" class="preview-note">当前为 LaTeX 源码 包内没有同名 PDF 时无法显示论文排版</p>
      <p class="preview-note">成果包包含最新主文件和可解析的本地静态引用 外部资源仍需联网 动态加载的资源请下载后核对</p>
    </template>
    </div>
    </details>
  </dialog>
</template>

<style scoped>
.saved-preview { position: relative; margin: 14px 0 0; width: 100%; max-width: none; max-height: none; border: 1px solid var(--c-line); border-radius: 16px; background: linear-gradient(180deg, #f8fcfb 0%, #f3f9f8 100%); padding: 18px; box-sizing: border-box; color: var(--c-ink); }
.saved-preview[open] { display: block; }
.saved-preview:modal { position: fixed; inset: 0; width: 100vw; height: 100dvh; margin: 0; border: 0; border-radius: 0; padding: clamp(12px, 2vw, 28px); overflow: auto; overscroll-behavior: contain; animation: preview-entry .18s ease both; }
.saved-preview::backdrop { background: #f7faf9; overflow: hidden; overscroll-behavior: contain; }
.saved-preview:modal > header { position: sticky; top: 0; z-index: 1; background: #f7faf9; padding-block: 8px; }
.saved-preview:modal iframe { height: calc(100dvh - 210px); min-height: 300px; }
.saved-preview:modal :is(.paper-reader,.paper-document,pre) { max-height: calc(100dvh - 210px); }
header { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 16px; }
header div { flex: 1; min-width: 180px; display: grid; gap: 4px; }
header span,.preview-note { color: var(--c-muted); font-size: .75rem; line-height: 1.7; }
button,select { border: 1px solid var(--c-line); background: white; color: var(--c-primary-ink); border-radius: 999px; padding: 7px 13px; font: inherit; }
button { display: inline-flex; align-items: center; gap: 5px; cursor: pointer; transition: transform .18s, background .18s; }
button:hover { background: var(--c-primary-soft); transform: translateY(-1px); }
button:active { transform: scale(.97); }
button:focus-visible,select:focus-visible { outline: 2px solid var(--c-primary-ink); outline-offset: 2px; }
svg { width: 16px; height: 16px; }
summary { display: flex; align-items: center; gap: 6px; list-style: none; width: fit-content; padding: 8px 0; color: var(--c-primary-ink); cursor: pointer; font-size: .8125rem; }
summary::-webkit-details-marker { display: none; }
summary svg { transition: transform .18s; }
details[open] > summary svg { transform: rotate(90deg); }
summary:focus-visible { outline: 2px solid var(--c-primary-ink); outline-offset: 3px; border-radius: 4px; }
.preview-body { padding-top: 10px; animation: preview-entry .18s ease both; }
details::details-content { interpolate-size: allow-keywords; overflow: clip; contain: layout; transition: block-size .2s ease, content-visibility .2s; transition-behavior: allow-discrete; }
details:not([open])::details-content { block-size: 0; }
@keyframes preview-entry { from { opacity: 0; transform: translateY(-3px); } to { opacity: 1; transform: translateY(0); } }
label { display: flex; gap: 12px; align-items: center; font-size: 13px; margin-bottom: 12px; }
select { max-width: 90%; }
iframe { width: 100%; height: 480px; background: white; border: 0; border-radius: 12px; }
.paper-reader { max-height: 680px; overflow: auto; }
.paper-document { max-height: 600px; overflow: auto; padding: clamp(16px, 3vw, 32px); background: white; border: 1px solid var(--c-line); border-radius: 12px; }
.paper-document :deep(img) { max-width: 100%; height: auto; }
.paper-document :deep(table) { border-collapse: collapse; }
.paper-document :deep(th),.paper-document :deep(td) { border: 1px solid #dce5ef; padding: 8px 12px; }
pre { margin: 0; max-height: 480px; max-width: 100%; box-sizing: border-box; padding: 18px; overflow: auto; white-space: pre; overflow-wrap: normal; tab-size: 4; background: #f4f8f6; border: 1px solid var(--c-line); border-radius: 12px; color: #244249; font: .8125rem/1.8 var(--font-mono); }
.paper-document:focus-visible,pre:focus-visible { outline: 2px solid var(--c-primary-ink); outline-offset: -2px; }
@media(max-width:640px) { iframe { height: 340px; } }
@media(prefers-reduced-motion:reduce) { *,details::details-content { transition: none !important; animation: none !important; } }
</style>
