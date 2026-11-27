<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import JSZip from 'jszip'
import { Download, Close } from '@element-plus/icons-vue'
import { readSavedAchievement, savedCategoryLabels, type SavedAchievement } from '@/api/savedAchievements'

const props = defineProps<{ item: SavedAchievement }>()
const emit = defineEmits<{ close: [] }>()
const loading = ref(false)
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

function cleanup() { for (const value of urls.splice(0)) URL.revokeObjectURL(value) }
function objectUrl(blob: Blob): string { const value = URL.createObjectURL(blob); urls.push(value); return value }
async function selectEntry() {
  cleanup(); text.value = ''; url.value = ''; html.value = ''; mode.value = ''
  const file = zip?.file(entry.value)
  if (!file) return
  const blob = await file.async('blob')
  if (/\.pdf$/i.test(entry.value)) {
    mode.value = 'pdf'; url.value = objectUrl(new Blob([blob], { type: 'application/pdf' }))
  } else if (/\.html?$/i.test(entry.value)) {
    mode.value = 'html'
    const page = await file.async('string')
    const resources = new Map<string, string>()
    for (const name of Object.keys(zip!.files)) {
      if (zip!.files[name].dir || name === entry.value) continue
      const mime = /\.css$/i.test(name) ? 'text/css' : /\.js$/i.test(name) ? 'text/javascript' :
        /\.svg$/i.test(name) ? 'image/svg+xml' : /\.png$/i.test(name) ? 'image/png' :
        /\.jpe?g$/i.test(name) ? 'image/jpeg' : 'application/octet-stream'
      resources.set(name, objectUrl(new Blob([await zip!.files[name].async('uint8array')], { type: mime })))
    }
    const base = entry.value.split('/').slice(0, -1)
    html.value = page.replace(/(["'])([^"']+)\1/g, (match, quote: string, ref: string) => {
      if (/^(?:[a-z]+:|\/|#)/i.test(ref)) return match
      const parts = [...base]
      for (const part of ref.split('/')) {
        if (part === '..') parts.pop()
        else if (part && part !== '.') parts.push(part)
      }
      const replacement = resources.get(parts.join('/'))
      return replacement ? quote + replacement + quote : match
    })
  } else if (/\.(?:md|markdown|txt|py|ipynb|js|ts|r|m|tex|json|css|java|cpp)$/i.test(entry.value)) {
    mode.value = 'text'; text.value = await file.async('string')
  }
}

async function load() {
  controller?.abort(); controller = new AbortController()
  const request = controller
  loading.value = true; error.value = ''; entries.value = []; cleanup()
  try {
    archive = await readSavedAchievement(props.item, true, request.signal)
    if (request.signal.aborted) return
    zip = await JSZip.loadAsync(archive)
    if (request.signal.aborted) return
    entries.value = Object.keys(zip.files).filter(name => !zip!.files[name].dir)
    entry.value = props.item.mainEntry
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
watch(() => props.item.id + props.item.savedAt, () => void load(), { immediate: true })
onBeforeUnmount(() => { controller?.abort(); cleanup() })
</script>

<template>
  <section class="saved-preview" aria-label="已保存成果预览">
    <header>
      <div><strong>{{ savedCategoryLabels[item.category] }}</strong><span>已独立保存 · {{ new Date(item.savedAt).toLocaleString('zh-CN') }}</span></div>
      <button type="button" @click="download"><Download aria-hidden="true" />下载成果包</button>
      <button type="button" aria-label="关闭成果预览" @click="emit('close')"><Close aria-hidden="true" /></button>
    </header>
    <p v-if="loading" role="status">正在读取已保存成果</p>
    <p v-else-if="error" role="alert">{{ error }} <button type="button" @click="load">重试</button></p>
    <template v-else>
      <label>文件 <select v-model="entry" @change="selectEntry"><option v-for="name in entries" :key="name" :value="name">{{ name.split('/').pop() }}</option></select></label>
      <iframe v-if="mode === 'html'" :srcdoc="html" sandbox="allow-scripts" title="动画成果预览" />
      <iframe v-else-if="mode === 'pdf'" :src="url" title="论文成果预览" />
      <pre v-else-if="mode === 'text'">{{ text }}</pre>
      <p v-else>此格式请下载成果包后打开</p>
      <p class="preview-note">成果包包含最新主文件和可解析的本地静态引用 外部资源仍需联网 动态加载的资源请下载后核对</p>
    </template>
  </section>
</template>

<style scoped>
.saved-preview { width: 100%; border: 1px solid #dce5ef; border-radius: 12px; background: #f8fafc; padding: 16px; box-sizing: border-box; }
header { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; margin-bottom: 16px; }
header div { flex: 1; min-width: 180px; display: grid; gap: 4px; }
header span,.preview-note { color: #64748b; font-size: 12px; line-height: 1.7; }
button,select { border: 1px solid #dce5ef; background: white; color: #1e3a5f; border-radius: 8px; padding: 8px 10px; font: inherit; }
button { display: inline-flex; align-items: center; gap: 5px; cursor: pointer; transition: transform .18s, background .18s; }
button:hover { background: #eff6ff; transform: translateY(-1px); }
button:active { transform: scale(.97); }
button:focus-visible,select:focus-visible { outline: 2px solid #2563eb; outline-offset: 2px; }
svg { width: 16px; height: 16px; }
label { display: flex; gap: 12px; align-items: center; font-size: 13px; margin-bottom: 12px; }
select { max-width: 90%; }
iframe { width: 100%; height: 480px; background: white; border: 0; border-radius: 8px; }
pre { margin: 0; max-height: 480px; padding: 18px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; background: white; border-radius: 8px; font-size: 13px; line-height: 1.8; }
@media(max-width:640px) { iframe { height: 340px; } }
@media(prefers-reduced-motion:reduce) { * { transition: none !important; } }
</style>
