<template>
  <Transition name="wp">
    <div v-if="open" class="wp-mask" @click.self="close">
      <div class="wp" :class="{ 'wp-wide': previewing }" role="dialog" aria-modal="true" aria-labelledby="wp-title" @keydown="onKeydown">
        <header class="wp-head">
          <div class="wp-title">
            <el-icon><FolderOpened /></el-icon>
            <div>
              <h2 id="wp-title">{{ previewing ? '产物预览' : '本站产物' }}</h2>
              <p v-if="previewing">
                <span class="wp-mono">{{ previewPath }}</span>
              </p>
              <p v-else>
                <template v-if="caseName">{{ caseName }} · </template>
                存在平台，下一次在这个案例里运行会自动读回
              </p>
            </div>
          </div>
          <button class="wp-icon" type="button" aria-label="关闭" title="关闭" @click="close">
            <el-icon><Close /></el-icon>
          </button>
        </header>

        <!-- 预览模式：占满面板，返回按钮回列表 -->
        <template v-if="previewing">
          <div class="pv-toolbar">
            <button class="wp-btn ghost" type="button" @click="closePreview">
              <el-icon><Back /></el-icon>
              返回列表
            </button>
            <span class="pv-grow" />
            <button class="wp-btn" type="button" :disabled="busy" @click="downloadPreview">下载</button>
          </div>

          <div class="pv-body">
            <div v-if="previewLoading" class="wp-empty" aria-busy="true"><div class="wp-loading-bar" role="progressbar" aria-label="正在读取预览"><span /></div><span>正在读取…</span></div>

            <div v-else-if="previewError" class="wp-empty error" role="alert">
              <strong>打不开这个文件</strong>
              <span>{{ previewError }}</span>
              <button class="wp-btn" type="button" @click="downloadPreview">下载到本机查看</button>
            </div>

            <div v-else-if="previewKind === 'image'" class="pv-image">
              <img :src="objectUrl" :alt="previewName" />
            </div>

            <div v-else-if="previewKind === 'pdf'" class="pv-frame">
              <iframe :src="objectUrl" :title="previewName" />
            </div>

            <!-- 表格：xlsx 与 csv 都渲染成表，第一行当表头 -->
            <div v-else-if="previewKind === 'sheet' || previewKind === 'table'" class="pv-sheet">
              <div v-if="sheetTabs.length > 1" class="pv-tabs" role="tablist">
                <button
                  v-for="(sheet, index) in sheetTabs"
                  :key="sheet.name"
                  type="button"
                  role="tab"
                  :aria-selected="index === sheetIndex"
                  :class="{ active: index === sheetIndex }"
                  @click="sheetIndex = index"
                >{{ sheet.name }}</button>
              </div>
              <p v-if="sheetNote" class="pv-note-line">{{ sheetNote }}</p>
              <div v-if="!currentSheet?.rows.length" class="wp-empty"><span>这张表是空的</span></div>
              <div v-else class="pv-table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th class="pv-rowno" />
                      <th v-for="(_, col) in currentSheet.cols" :key="col">{{ colLabel(col) }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="(row, r) in currentSheet.rows" :key="r">
                      <td class="pv-rowno">{{ r + 1 }}</td>
                      <td v-for="(cell, c) in padRow(row)" :key="c">{{ cell }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <pre v-else-if="previewKind === 'text'" class="pv-text">{{ previewText }}</pre>

            <div v-else class="wp-empty">
              <strong>这个格式不支持预览</strong>
              <span>{{ previewReason }}</span>
              <button class="wp-btn" type="button" @click="downloadPreview">下载到本机打开</button>
            </div>
          </div>
        </template>

        <template v-else>
          <div v-if="!protoId" class="wp-empty">
            <strong>这个页面没有关联案例</strong>
            <span>产物只留在本次浏览器会话里，刷新就没了。从案例对话进入沙箱才能存到本站。</span>
          </div>

          <template v-else>
            <div v-if="loading" class="wp-empty" aria-busy="true"><div class="wp-loading-bar" role="progressbar" aria-label="正在读取产物列表"><span /></div><span>正在读取…</span></div>

            <div v-else-if="error" class="wp-empty error" role="alert">
              <strong>读取失败</strong>
              <span>{{ error }}</span>
              <button class="wp-btn" type="button" @click="reload">重试</button>
            </div>

            <div v-else-if="!files.length" class="wp-empty">
              <strong>还没有存过产物</strong>
              <span>在这个案例里跑一次代码，生成的文件会自动存到这里，下一步运行就能接着读。</span>
            </div>

            <template v-else>
              <p v-if="actionError" class="wp-action-err" role="alert">{{ actionError }}</p>
              <p v-if="allowSaveSupport && saveMessage" class="wp-save-message" role="status">{{ saveMessage }}</p>
              <div class="wp-stat">
                <span><strong>{{ count }}</strong> 个文件</span>
                <span class="wp-dot" />
                <span>{{ formatSize(totalBytes) }}</span>
                <div class="wp-bar" :title="`已用 ${formatSize(totalBytes)} / 上限 ${formatSize(QUOTA_BYTES)}`">
                  <i :style="{ width: Math.min(100, (totalBytes / QUOTA_BYTES) * 100) + '%' }" />
                </div>
                <span class="wp-quota">上限 {{ formatSize(QUOTA_BYTES) }}</span>
              </div>

              <div class="wp-select-bar">
                <label><input type="checkbox" :checked="allSelected" :disabled="busy" @change="toggleAll" /> 全选</label>
                <span>已选 {{ selectedPaths.length }} 个</span>
              </div>

              <ul class="wp-list">
                <li v-for="file in files" :key="file.path">
                  <input v-model="selectedPaths" type="checkbox" :value="file.path" :disabled="busy"
                    :aria-label="`选择 ${file.path}`" />
                  <!-- 整行可点：产物存到本站之后，最常做的是「看看里面是什么」 -->
                  <button class="wp-open" type="button" :title="`预览 ${file.path}`" :disabled="busy" @click="openPreview(file)">
                    <el-icon class="wp-file-icon"><component :is="iconOf(file.path)" /></el-icon>
                    <span class="wp-file-main">
                      <span class="wp-file-path">{{ fileName(file.path) }}</span>
                      <span class="wp-file-meta">{{ resultQuestion(file.path) != null ? `第 ${resultQuestion(file.path)} 问结果 · ` : '' }}{{ formatSize(file.size) }} · {{ formatTime(file.updatedAt) }} · 点击预览</span>
                    </span>
                  </button>
                  <select v-if="allowSaveSupport" v-model="categories[file.path]" :disabled="busy" :aria-label="`${file.path} 的支撑材料分类`">
                    <option v-for="category in SUPPORT_CATEGORIES" :key="category.value" :value="category.value">{{ category.label }}</option>
                  </select>
                  <button
                    class="wp-icon"
                    type="button"
                    :disabled="busy"
                    :title="`下载 ${file.path}`"
                    :aria-label="`下载 ${file.path}`"
                    @click="downloadOne(file)"
                  >
                    <el-icon><Download /></el-icon>
                  </button>
                </li>
              </ul>
            </template>
          </template>
        </template>

        <footer v-if="!previewing" class="wp-foot">
          <span class="wp-hint">{{ hint }}</span>
          <div class="wp-actions">
            <button v-if="allowSaveSupport && files.length" class="wp-btn secondary" type="button"
              :disabled="busy || !selectedPaths.length" @click="saveSupport">
              {{ saving ? '保存中…' : '保存到支撑材料' }}
            </button>
            <button
              v-if="files.length"
              class="wp-btn danger-ghost"
              type="button"
              :disabled="busy || !selectedPaths.length"
              @click="askDeleteSelected"
            >{{ deletingSelected ? '删除中…' : confirmDelete ? `确认删除所选 ${selectedPaths.length} 个？` : '删除所选' }}</button>
            <button
              v-if="files.length"
              class="wp-btn danger"
              type="button"
              :disabled="busy"
              @click="askClear"
            >{{ clearing ? '清空中…' : confirmClear ? `确认清空全部 ${files.length} 个？` : '清空全部' }}</button>
            <button
              v-if="files.length"
              class="wp-btn primary"
              type="button"
              :disabled="busy"
              @click="downloadAll"
            >{{ downloading ? '打包中…' : '全部下载' }}</button>
          </div>
        </footer>
      </div>
    </div>
  </Transition>
</template>

<script setup lang="ts">
/**
 * 本站产物面板（2026-10-27，2026-10-28 加预览、去掉本机副本）
 *
 * 产物统一存平台之后，这里就是唯一的出入口：列表、预览、单个下载、打包下载、清空。
 *
 * 「本机副本」（选本机文件夹把产物再同步一份）已经撤掉 —— 它只在 Chromium + https
 * 可用，其余环境是死按钮，而产物既然已经在平台上，需要拿走时下载即可，多一套
 * 目录授权反而让人误以为产物存在自己电脑上。
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { ElIcon } from 'element-plus'
import {
  Back,
  Close,
  Document,
  Download,
  FolderOpened,
  Grid,
  Picture,
} from '@element-plus/icons-vue'
import JSZip from 'jszip'
import { saveAs } from 'file-saver'
import { sandboxWorkspaceApi, type SandboxWorkspaceFile } from '@/api/sandboxWorkspace'
import { ApiError } from '@/api/http'
import { refreshCaseMaterials } from '@/stores/outsourcedCases'
import { SUPPORT_CATEGORIES, supportCategory, type SupportCategory } from '@/utils/sandbox/supportMaterials'
import { compareResultFiles, resultQuestion } from '@/utils/sandbox/resultFiles'
import {
  parseDelimited,
  readXlsxPreview,
  type SheetTable,
} from '@/utils/sandbox/sheetPreview'

const props = withDefaults(defineProps<{
  open: boolean
  /** 案例编号；为空说明这个页面没挂案例，产物不落平台 */
  protoId?: string
  /** 面板副标题里显示的案例名 */
  caseName?: string
  /**
   * 打开面板时直接预览这个文件（`output/...`）。
   *
   * 产物流程图的 chip 点下去要能看东西 —— 那些文件只存在本站、不在会话产物树里，
   * 总不能让用户先在流程里看见、再自己翻进列表找同一个名字（2026-10-28）。
   */
  initialPath?: string
  /** 是否允许将产物保存到案例支撑材料（从案例进入的沙箱关闭，工作台进入保持开启） */
  allowSaveSupport?: boolean
}>(), {
  allowSaveSupport: true,
})

const emit = defineEmits<{
  close: []
  /** 产物已清空，父组件同步清除本次生成列表 */
  cleared: [count: number]
  deleted: [paths: string[]]
}>()

/** 与后端单案例容量上限对齐（64 MB） */
const QUOTA_BYTES = 64 * 1024 * 1024

const files = ref<SandboxWorkspaceFile[]>([])
const count = ref(0)
const totalBytes = ref(0)
const loading = ref(false)
/** 列表读取失败 —— 会替换整块内容，只能重试 */
const error = ref('')
/** 下载 / 清空这类操作的失败 —— 列表还在，只在顶部提示一行，不能把列表顶掉 */
const actionError = ref('')
const saveMessage = ref('')
const saving = ref(false)
const selectedPaths = ref<string[]>([])
const categories = ref<Record<string, SupportCategory>>({})
const allSelected = computed(() => files.value.length > 0 && selectedPaths.value.length === files.value.length)
const downloading = ref(false)
const clearing = ref(false)
const confirmClear = ref(false)
const deletingSelected = ref(false)
const confirmDelete = ref(false)
const busy = computed(() => downloading.value || clearing.value || deletingSelected.value || loading.value || saving.value)
const hint = computed(() => {
  if (!props.protoId) return '未关联案例 · 产物不保存'
  if (confirmClear.value) return '再点一次确认：删除全部产物，包括未勾选的文件'
  if (confirmDelete.value) return '再点一次确认：只删除已勾选的产物和沙箱副本'
  return '产物按账号隔离，别人看不到你的文件'
})

function resetDeleteConfirmation(): void {
  confirmClear.value = false
  confirmDelete.value = false
}
watch(selectedPaths, resetDeleteConfirmation, { flush: 'sync' })

let requestSeq = 0

function toggleAll(): void {
  selectedPaths.value = allSelected.value ? [] : files.value.map(file => file.path)
}

async function saveSupport(): Promise<void> {
  const protoId = props.protoId
  if (!props.allowSaveSupport || !protoId || busy.value || !selectedPaths.value.length) return
  const seq = requestSeq
  const selections = selectedPaths.value.map(path => ({ path, category: categories.value[path] || supportCategory(path) }))
  saving.value = true
  actionError.value = ''
  saveMessage.value = ''
  try {
    const result = await sandboxWorkspaceApi.saveSupport(protoId, selections)
    if (seq !== requestSeq || props.protoId !== protoId) return
    saveMessage.value = `已保存 ${result.saved} 个文件到当前案例「成果 → 支撑材料」。`
    selectedPaths.value = []
    try {
      await refreshCaseMaterials(protoId)
    } catch {
      if (seq === requestSeq) saveMessage.value += ' 案例信息刷新失败，请重新打开案例查看。'
    }
  } catch (e) {
    if (seq === requestSeq) actionError.value = e instanceof ApiError && e.status === 403
      ? '保存支撑材料需要现有的案例编辑权限（case:update），请使用有权限的账号。' : explain(e)
  } finally {
    saving.value = false
  }
}

/**
 * 把接口异常翻成能照着做的一句话。
 *
 * 404 不是「出错」而是「服务端还没这组接口」—— 产物接口是随新版 jar 一起上的，
 * 在老服务端上打开这个面板必然 404。这时候说「读取失败」会让人以为是自己网络问题。
 */
function explain(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 401) return '登录状态已失效，重新登录后再打开这个面板'
    if (e.status === 403) return '没有权限访问这个案例的产物'
    if (e.status === 404) return '当前服务端还没有产物接口，需要部署新版后端后才有这个功能'
  }
  return e instanceof Error ? e.message : '读取产物失败'
}

async function reload(): Promise<void> {
  const protoId = props.protoId
  if (!protoId) return
  const seq = ++requestSeq
  loading.value = true
  error.value = ''
  actionError.value = ''
  try {
    const data = await sandboxWorkspaceApi.list(protoId)
    if (seq !== requestSeq) return
    files.value = [...data.files].sort(compareResultFiles)
    selectedPaths.value = []
    categories.value = Object.fromEntries(files.value.map(file => [file.path, supportCategory(file.path)]))
    count.value = data.count ?? data.files.length
    totalBytes.value = data.totalBytes ?? data.files.reduce((sum, file) => sum + file.size, 0)
  } catch (e) {
    if (seq !== requestSeq) return
    files.value = []
    error.value = explain(e)
  } finally {
    if (seq === requestSeq) loading.value = false
  }
}

watch(
  () => [props.open, props.protoId] as const,
  ([open]) => {
    ++requestSeq
    files.value = []
    selectedPaths.value = []
    categories.value = {}
    count.value = 0
    totalBytes.value = 0
    loading.value = false
    error.value = ''
    resetDeleteConfirmation()
    actionError.value = ''
    saveMessage.value = ''
    closePreview()
    if (open) void reload().then(focusInitial)
  },
)

/** 打开即预览指定文件；列表里没有这个路径就退回列表（不报错） */
function focusInitial(): void {
  const target = props.initialPath
  if (!target) return
  const name = fileName(target)
  const hit = files.value.find((file) => file.path === target) ?? files.value.find((file) => fileName(file.path) === name)
  if (hit) void openPreview(hit)
}

/* 面板已经开着时又点了另一个 chip：换文件而不是重开面板 */
watch(
  () => props.initialPath,
  (path) => {
    if (!props.open || !path) return
    if (files.value.length) focusInitial()
    else void reload().then(focusInitial)
  },
)

function close(): void {
  if (downloading.value || saving.value || clearing.value || deletingSelected.value) return
  resetDeleteConfirmation()
  closePreview()
  emit('close')
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return
  if (previewPath.value) closePreview()
  else close()
}

function displayPath(path: string): string {
  return path.replace(/^output\//, '')
}

function fileName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1) || 'artifact.bin'
}

function formatSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function formatTime(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getMonth() + 1}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function toBlob(bytes: Uint8Array, type = ''): Blob {
  return new Blob([bytes as unknown as BlobPart], type ? { type } : undefined)
}

function extOf(path: string): string {
  const index = path.lastIndexOf('.')
  return index < 0 ? '' : path.slice(index + 1).toLowerCase()
}

const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg']
const TEXT_EXT = [
  'txt', 'log', 'json', 'py', 'md', 'yml', 'yaml', 'js', 'mjs', 'ts', 'html', 'htm',
  'css', 'scss', 'xml', 'ini', 'cfg', 'conf', 'tex', 'sql', 'sh', 'bat', 'r',
]

const MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  pdf: 'application/pdf',
}

function iconOf(path: string): typeof Document {
  const ext = extOf(path)
  if (IMAGE_EXT.includes(ext)) return Picture
  if (['xlsx', 'xls', 'csv', 'tsv'].includes(ext)) return Grid
  return Document
}

/* ── 预览 ─────────────────────────────────────────────────────────
   产物存在服务端，预览必须先把字节取回来：图片/PDF 走 objectURL，
   表格在本地解析成表，文本直接解码。全部走同一份 download 结果，
   避免「能下载但打不开」。 */

type PreviewKind = 'image' | 'pdf' | 'sheet' | 'table' | 'text' | 'unsupported'

const previewPath = ref('')
const previewing = computed(() => previewPath.value !== '')
const previewName = computed(() => fileName(previewPath.value))
const previewLoading = ref(false)
const previewError = ref('')
const previewKind = ref<PreviewKind>('unsupported')
const previewReason = ref('')
const previewText = ref('')
const objectUrl = ref('')
/** 表格预览：解析后的工作表（xlsx 多表 / csv 单表） */
const sheetTabs = ref<SheetTable[]>([])
const sheetIndex = ref(0)
const sheetTruncated = ref(false)

const currentSheet = computed(() => {
  const sheet = sheetTabs.value[sheetIndex.value]
  if (!sheet) return null
  const cols = Math.max(1, ...sheet.rows.map((row) => row.length))
  return { ...sheet, cols: Array.from({ length: cols }, (_, i) => i) }
})

const sheetNote = computed(() => {
  if (!sheetTruncated.value) return ''
  return '内容较多，只显示前 300 行 / 40 列；完整数据请下载查看。'
})

function colLabel(index: number): string {
  let n = index + 1
  let label = ''
  while (n > 0) {
    const rem = (n - 1) % 26
    label = String.fromCharCode(65 + rem) + label
    n = Math.floor((n - 1) / 26)
  }
  return label
}

function padRow(row: string[]): string[] {
  const width = currentSheet.value?.cols.length ?? row.length
  if (row.length === width) return row
  const out = row.slice(0, width)
  while (out.length < width) out.push('')
  return out
}

function revokeUrl(): void {
  if (objectUrl.value) {
    URL.revokeObjectURL(objectUrl.value)
    objectUrl.value = ''
  }
}

function resetPreview(): void {
  revokeUrl()
  previewLoading.value = false
  previewError.value = ''
  previewKind.value = 'unsupported'
  previewReason.value = ''
  previewText.value = ''
  sheetTabs.value = []
  sheetIndex.value = 0
  sheetTruncated.value = false
}

function closePreview(): void {
  resetPreview()
  previewPath.value = ''
}

/** 需要下载时提示超大文件：download 接口本身有 20MB 上限 */
async function openPreview(file: SandboxWorkspaceFile): Promise<void> {
  const protoId = props.protoId
  if (!protoId) return
  resetPreview()
  previewPath.value = file.path
  previewLoading.value = true
  const ext = extOf(file.path)
  try {
    const bytes = await sandboxWorkspaceApi.download(protoId, file.path)
    if (previewPath.value !== file.path) return

    if (IMAGE_EXT.includes(ext) || ext === 'pdf') {
      previewKind.value = ext === 'pdf' ? 'pdf' : 'image'
      objectUrl.value = URL.createObjectURL(toBlob(bytes, MIME[ext] ?? ''))
      return
    }

    /* xlsx 本质是 zip，用 jszip 直接读 OOXML，不引新依赖 */
    if (ext === 'xlsx') {
      const preview = await readXlsxPreview(bytes)
      if (previewPath.value !== file.path) return
      sheetTabs.value = preview.sheets
      sheetTruncated.value = preview.truncated
      previewKind.value = 'sheet'
      return
    }

    if (ext === 'csv' || ext === 'tsv') {
      const text = new TextDecoder('utf-8').decode(bytes)
      const parsed = parseDelimited(text, ext === 'tsv' ? '\t' : ',')
      sheetTabs.value = [{ name: ext.toUpperCase(), rows: parsed.rows }]
      sheetTruncated.value = parsed.truncated
      previewKind.value = 'table'
      return
    }

    if (TEXT_EXT.includes(ext) || ext === '') {
      /* fatal 用来区分「其实是二进制但扩展名写成 txt」 */
      previewText.value = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      previewKind.value = 'text'
      return
    }

    previewKind.value = 'unsupported'
    previewReason.value = `.${ext} 是二进制格式，浏览器里没法直接渲染。`
  } catch (e) {
    if (previewPath.value !== file.path) return
    if (e instanceof TypeError) {
      /* TextDecoder 抛的是 TypeError —— 说明不是 UTF-8 文本 */
      previewKind.value = 'unsupported'
      previewReason.value = '这个文件不是 UTF-8 文本，无法直接显示。'
      return
    }
    /* 下载通道对单文件有 20MB 上限（那是给「装回沙箱」定的）。预览撞上就说清楚，
       别把「未装回沙箱」这种内部说法抛给用户。 */
    const text = e instanceof Error ? e.message : String(e)
    previewError.value = /超过 20 MB/.test(text)
      ? '文件超过 20 MB，这里不做在线预览，请下载后用本地软件打开。'
      : explain(e)
  } finally {
    if (previewPath.value === file.path) previewLoading.value = false
  }
}

function downloadPreview(): void {
  const target = files.value.find((file) => file.path === previewPath.value)
  if (target) void downloadOne(target)
}

onBeforeUnmount(revokeUrl)

/* ── 下载 / 清空 ────────────────────────────────────────────────── */

async function downloadOne(file: SandboxWorkspaceFile): Promise<void> {
  const protoId = props.protoId
  if (!protoId || busy.value) return
  downloading.value = true
  try {
    actionError.value = ''
    saveAs(toBlob(await sandboxWorkspaceApi.download(protoId, file.path)), fileName(file.path))
  } catch (e) {
    actionError.value = explain(e)
  } finally {
    downloading.value = false
  }
}

async function downloadAll(): Promise<void> {
  const protoId = props.protoId
  if (!protoId || busy.value || !files.value.length) return
  downloading.value = true
  try {
    const zip = new JSZip()
    for (const file of files.value) {
      const bytes = await sandboxWorkspaceApi.download(protoId, file.path)
      zip.file(displayPath(file.path), bytes)
    }
    actionError.value = ''
    saveAs(await zip.generateAsync({ type: 'blob' }), `产物-${props.caseName || protoId}.zip`)
  } catch (e) {
    actionError.value = explain(e)
  } finally {
    downloading.value = false
  }
}

/** Only the explicit selection goes to this endpoint; there is no bulk fallback. */
async function askDeleteSelected(): Promise<void> {
  const protoId = props.protoId
  const paths = [...selectedPaths.value]
  if (!protoId || busy.value || !paths.length) return
  confirmClear.value = false
  if (!confirmDelete.value) {
    confirmDelete.value = true
    return
  }
  confirmDelete.value = false
  const seq = requestSeq
  deletingSelected.value = true
  actionError.value = ''
  saveMessage.value = ''
  try {
    const removed = await sandboxWorkspaceApi.deleteSelected(protoId, paths)
    if (seq !== requestSeq || props.protoId !== protoId) return
    const removedSet = new Set(removed)
    files.value = files.value.filter(file => !removedSet.has(file.path))
    count.value = files.value.length
    totalBytes.value = files.value.reduce((sum, file) => sum + file.size, 0)
    selectedPaths.value = selectedPaths.value.filter(path => !removedSet.has(path))
    emit('deleted', removed)
  } catch (e) {
    if (seq === requestSeq) actionError.value = explain(e)
  } finally {
    deletingSelected.value = false
  }
}

/** 清空是不可逆操作，第一次点击只切到「确认」，第二次才真删。 */
async function askClear(): Promise<void> {
  const protoId = props.protoId
  if (!protoId || busy.value) return
  confirmDelete.value = false
  if (!confirmClear.value) {
    confirmClear.value = true
    return
  }
  confirmClear.value = false
  const seq = requestSeq
  clearing.value = true
  actionError.value = ''
  try {
    const removed = await sandboxWorkspaceApi.clear(protoId)
    if (seq !== requestSeq || props.protoId !== protoId) return
    files.value = []
    selectedPaths.value = []
    categories.value = {}
    count.value = 0
    totalBytes.value = 0
    emit('cleared', removed)
  } catch (e) {
    if (seq === requestSeq) actionError.value = explain(e)
  } finally {
    clearing.value = false
  }
}
</script>

<style scoped lang="scss">
.wp-mask {
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
  background: #0f172a55;
  backdrop-filter: blur(4px);
}

.wp {
  display: flex;
  flex-direction: column;
  width: min(640px, calc(100vw - 32px));
  max-height: min(76vh, 720px);
  border: 1px solid var(--c-line);
  border-radius: 20px;
  background: var(--c-surface);
  box-shadow: var(--shadow-float);
  overflow: hidden;

  /* 预览态尤其需要宽度：表格 10 列以上在 640px 里会挤成一团 */
  &.wp-wide {
    width: min(960px, calc(100vw - 32px));
    max-height: min(84vh, 820px);
  }
}

.wp-head {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 20px 22px 14px;
  border-bottom: 1px solid var(--c-line);
}

.wp-title {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  flex: 1;
  min-width: 0;

  .el-icon {
    margin-top: 2px;
    font-size: 20px;
    color: var(--c-primary);
  }

  h2 {
    margin: 0;
    font-size: 16px;
    color: var(--c-ink);
  }

  p {
    margin: 5px 0 0;
    font-size: 12px;
    line-height: 1.5;
    color: var(--c-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.wp-mono {
  font-family: var(--font-mono, ui-monospace, monospace);
}

.wp-action-err {
  margin: 0;
  padding: 8px 22px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--c-error);
  background: var(--c-error-soft);
  border-bottom: 1px solid var(--c-line);
}

.wp-stat {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 22px;
  font-size: 12px;
  color: var(--c-ink-2);
  border-bottom: 1px solid var(--c-line);

  strong {
    font-size: 14px;
    color: var(--c-ink);
  }
}

.wp-dot {
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: var(--c-line-strong);
}

.wp-bar {
  flex: 1;
  min-width: 60px;
  height: 5px;
  border-radius: 3px;
  background: var(--c-bg);
  overflow: hidden;

  i {
    display: block;
    height: 100%;
    border-radius: 3px;
    background: var(--c-primary);
  }
}

.wp-quota {
  color: var(--c-muted);
}

.wp-select-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  padding: 8px 22px;
  background: var(--c-bg);
  border-bottom: 1px solid var(--c-line);
  color: var(--c-muted);
  font-size: 12px;

  label {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
    color: var(--c-ink-2);
  }

  input[type='checkbox'] {
    accent-color: var(--c-primary);
    cursor: pointer;
  }
}

.wp-save-message {
  margin: 0;
  padding: 8px 22px;
  font-size: 12px;
  line-height: 1.6;
  color: var(--c-primary-ink);
  background: var(--c-primary-soft);
  border-bottom: 1px solid var(--c-line);
}

.wp-list {
  flex: 1;
  margin: 0;
  padding: 8px 14px;
  list-style: none;
  overflow-y: auto;

  li {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 8px;
    border-radius: 10px;

    &:hover {
      background: var(--c-bg);
    }

    input[type='checkbox'] {
      flex: none;
      accent-color: var(--c-primary);
      cursor: pointer;
    }
  }

  select {
    max-width: 96px;
    padding: 4px 8px;
    border: 1px solid var(--c-line-strong);
    border-radius: 6px;
    background: var(--c-surface);
    color: var(--c-ink-2);
    font-size: 12px;
    cursor: pointer;
    transition: border-color 0.16s ease;

    &:hover:not(:disabled) {
      border-color: var(--c-primary);
    }

    &:focus-visible {
      outline: 2px solid var(--c-primary);
      outline-offset: 1px;
    }

    &:disabled {
      opacity: 0.55;
      cursor: not-allowed;
    }
  }
}

.wp-open {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: 1;
  min-width: 0;
  padding: 6px 8px;
  border: none;
  border-radius: 10px;
  background: transparent;
  text-align: left;
  cursor: pointer;

  &:hover:not(:disabled) {
    background: var(--c-primary-soft);
  }

  &:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }
}

.wp-file-icon {
  flex: none;
  font-size: 15px;
  color: var(--c-muted);
}

.wp-file-main {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.wp-file-path {
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 12.5px;
  color: var(--c-ink);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.wp-file-meta {
  font-size: 11px;
  color: var(--c-muted);
}

.wp-empty {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 40px 28px;
  text-align: center;
  font-size: 12.5px;
  color: var(--c-muted);

  strong {
    font-size: 13.5px;
    color: var(--c-ink);
  }

  span {
    max-width: 420px;
    line-height: 1.6;
  }

  .wp-btn {
    margin-top: 8px;
  }

  &.error strong {
    color: var(--c-error);
  }
}

.wp-loading-bar {
  position: relative;
  width: 136px;
  height: 4px;
  border-radius: 999px;
  background: var(--c-primary-soft);
  overflow: hidden;

  span {
    position: absolute;
    inset: 0 auto 0 0;
    width: 42%;
    border-radius: inherit;
    background: linear-gradient(90deg, var(--c-primary), var(--c-blue-light));
    animation: wp-load-slide 1.15s ease-in-out infinite;
  }
}

@keyframes wp-load-slide {
  0% { transform: translateX(-100%); }
  100% { transform: translateX(260%); }
}

.wp-foot {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  padding: 12px 22px;
  border-top: 1px solid var(--c-line);
  background: var(--c-bg);
}

.wp-hint {
  flex: 1;
  min-width: 0;
  font-size: 11.5px;
  color: var(--c-muted);
}

.wp-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  max-width: 100%;
}

.wp-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 6px 14px;
  border: 1px solid var(--c-line);
  border-radius: 999px;
  background: var(--c-surface);
  color: var(--c-ink-2);
  font-size: 12.5px;
  cursor: pointer;
  transition: background-color 0.16s ease, border-color 0.16s ease, color 0.16s ease;

  &:hover:not(:disabled) {
    border-color: var(--c-line-strong);
    background: var(--c-bg);
  }

  &:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  &.ghost {
    border-color: transparent;
    color: var(--c-muted);

    &:hover:not(:disabled) {
      color: var(--c-primary-ink);
      background: var(--c-primary-soft);
    }
  }

  &.secondary {
    border-color: var(--c-primary);
    background: var(--c-primary-soft);
    color: var(--c-primary-ink);
    font-weight: 600;

    &:hover:not(:disabled) {
      background: color-mix(in srgb, var(--c-primary) 16%, var(--c-surface));
    }
  }

  &.primary {
    border-color: var(--c-primary);
    background: var(--c-primary);
    color: #fff;
    font-weight: 600;
    box-shadow: 0 3px 10px -2px rgb(18 165 148 / 32%);

    &:hover:not(:disabled) {
      border-color: var(--c-primary-ink);
      background: var(--c-primary-ink);
    }
  }

  &.danger {
    border-color: var(--c-error);
    color: var(--c-error);

    &:hover:not(:disabled) {
      background: var(--c-error-soft);
    }
  }

  &.danger-ghost {
    border-color: transparent;
    background: transparent;
    color: var(--c-error);

    &:hover:not(:disabled) {
      background: var(--c-error-soft);
    }
  }
}

.wp-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 26px;
  height: 26px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--c-muted);
  cursor: pointer;

  &:hover:not(:disabled) {
    background: var(--c-primary-soft);
    color: var(--c-primary-ink);
  }

  &:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }
}

/* ── 预览 ── */

.pv-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 18px;
  border-bottom: 1px solid var(--c-line);
  background: var(--c-bg);
}

.pv-grow {
  flex: 1;
}

.pv-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.pv-image {
  flex: 1;
  min-height: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 14px;
  overflow: auto;
  background: var(--c-bg);

  img {
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
    border-radius: 6px;
    box-shadow: 0 2px 12px #0f172a22;
    background: #fff;
  }
}

.pv-frame {
  flex: 1;
  min-height: 0;
  padding: 10px;

  iframe {
    width: 100%;
    height: 100%;
    border: 1px solid var(--c-line);
    border-radius: 8px;
    background: #fff;
  }
}

.pv-text {
  flex: 1;
  min-height: 0;
  margin: 0;
  padding: 14px 18px;
  overflow: auto;
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: 12px;
  line-height: 1.65;
  color: var(--c-ink);
  white-space: pre-wrap;
  word-break: break-word;
}

.pv-sheet {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.pv-tabs {
  display: flex;
  gap: 4px;
  padding: 8px 18px 0;
  overflow-x: auto;

  button {
    padding: 5px 12px;
    border: 1px solid var(--c-line);
    border-bottom: none;
    border-radius: 7px 7px 0 0;
    background: var(--c-bg);
    color: var(--c-muted);
    font-size: 12px;
    cursor: pointer;
    white-space: nowrap;

    &.active {
      background: var(--c-surface);
      color: var(--c-primary-ink);
      border-color: var(--c-line-strong);
    }
  }
}

.pv-note-line {
  margin: 0;
  padding: 8px 18px;
  font-size: 11.5px;
  color: var(--c-muted);
  border-bottom: 1px solid var(--c-line);
}

.pv-table-wrap {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 0 18px 14px;

  table {
    border-collapse: collapse;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }

  th,
  td {
    max-width: 260px;
    padding: 5px 9px;
    border: 1px solid var(--c-line);
    text-align: left;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  thead th {
    position: sticky;
    top: 0;
    z-index: 1;
    background: var(--c-bg);
    color: var(--c-ink-2);
    font-weight: 600;
  }

  tbody tr:nth-child(even) {
    background: color-mix(in srgb, var(--c-bg) 60%, transparent);
  }

  .pv-rowno {
    position: sticky;
    left: 0;
    background: var(--c-bg);
    color: var(--c-muted);
    text-align: right;
    font-size: 11px;
    min-width: 40px;
  }
}

.wp-enter-active,
.wp-leave-active {
  transition: opacity 0.18s;

  .wp {
    transition: transform 0.18s;
  }
}

.wp-enter-from,
.wp-leave-to {
  opacity: 0;

  .wp {
    transform: scale(0.97) translateY(6px);
  }
}

@media (prefers-reduced-motion: reduce) {
  .wp-loading-bar span {
    animation: none;
  }

  .wp-enter-active,
  .wp-leave-active,
  .wp-enter-from,
  .wp-leave-to {
    transition: none;

    .wp {
      transition: none;
    }
  }
}
</style>
