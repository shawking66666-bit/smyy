<template>
  <section class="panel artifact">
    <div class="p-head">
      <span>产物</span>
      <!-- 视图切换：流程（默认，看每一步的输入输出与代码）/ 文件（原来的树） -->
      <div class="view-switch" role="tablist" aria-label="产物视图">
        <button
          type="button"
          role="tab"
          :aria-selected="view === 'flow'"
          :class="{ on: view === 'flow' }"
          title="按解题步骤看输入输出与代码"
          @click="setView('flow')"
        >流程</button>
        <button
          type="button"
          role="tab"
          :aria-selected="view === 'files'"
          :class="{ on: view === 'files' }"
          title="按目录看全部文件"
          @click="setView('files')"
        >文件</button>
      </div>
      <div class="head-right">
        <button v-if="sandbox.selectedPath" class="btn tiny layout-toggle" type="button"
          :aria-pressed="paneMode === 'list'" @click="paneMode = paneMode === 'list' ? 'split' : 'list'"
        >{{ paneMode === 'list' ? '恢复分栏' : '展开列表' }}</button>
        <button v-if="sandbox.selectedPath" class="btn tiny layout-toggle" type="button"
          :aria-pressed="paneMode === 'preview'" @click="paneMode = paneMode === 'preview' ? 'split' : 'preview'"
        >{{ paneMode === 'preview' ? '恢复分栏' : '放大预览' }}</button>
        <span v-if="sandbox.tree?.length" class="count">{{ sandbox.tree.length }} 项</span>
        <!-- 产物是跑出来的，跑完不一定马上进树：给一个立刻拉一次的手动入口，
             比等 10s 轮询更符合「我刚跑完，产物呢」的使用节奏（2026-10-28） -->
        <button
          class="btn tiny refresh"
          type="button"
          :disabled="sandbox.treeLoading"
          title="重新读取产物清单"
          @click="refreshAll"
        >
          <el-icon :class="{ spin: sandbox.treeLoading }"><Refresh /></el-icon>
          {{ sandbox.treeLoading ? '读取中' : '刷新' }}
        </button>
        <!-- 产物原本只活在会话里，跑完就散；这里给一个打包出口，跑完能带走 -->
        <button
          v-if="leafCount"
          class="btn tiny dl"
          type="button"
          :disabled="downloading"
          :title="`把 ${leafCount} 个产物打成 zip 下载`"
          @click="downloadAll"
        >
          <el-icon><Download /></el-icon>
          {{ zipLabel }}
        </button>
      </div>
    </div>

    <IdeSplit class="artifact-split" direction="vertical" :initial="55" :min="12" :max="88"
      :collapsed="collapsedPane" storage-key="smyy.artifact.list-height" label="调整产物列表和预览高度">
    <template #first>
    <div class="p-body" :class="{ flow: view === 'flow' }">
      <!-- 只有「一次都还没读到」时才占位：轮询每 5~20s 会把 treeLoading 翻一次，
           照原来的写法流程图会被整块卸载重挂 —— 每次都重新取代码正文、滚动位置也丢 -->
      <div v-if="sandbox.treeLoading && !sandbox.tree" class="artifact-state" aria-busy="true">
        <div class="indeterminate-bar" role="progressbar" aria-label="正在读取产物清单"><span /></div>
        <strong>正在读取产物</strong><p>文件和运行结果将在这里显示</p>
      </div>

      <div v-else-if="sandbox.treeError" class="artifact-state" role="alert"><el-icon><Document /></el-icon><strong>暂时无法读取产物</strong><p>{{ sandbox.treeError }}</p><button class="btn tiny" :disabled="sandbox.treeLoading" @click="refreshAll">重试</button></div>

      <!-- 流程视图自己会去读「本站产物」：会话产物为空时也可能有东西可看，
           所以空状态只挡文件视图（2026-10-28） -->
      <ArtifactFlow
        v-else-if="view === 'flow'"
        ref="flowRef"
        @open-workspace="openWorkspace"
      />

      <!-- 空状态必须区分原因：没产物 vs 被清理 -->
      <div v-else-if="!sandbox.tree?.length" class="artifact-state">
        <el-icon><Folder /></el-icon>
        <template v-if="sandbox.emptyReason === 'cleaned'">
          <strong>产物已按策略清理</strong>
          <p>这个会话曾经产出过文件，但保留期已过</p>
          <span v-if="sandbox.retentionDays > 0">当前保留策略：{{ sandbox.retentionDays }} 天。</span>
        </template>
        <template v-else>
          <strong>这个会话还没有产物</strong>
          <p>运行解题代码后，可在这里预览和下载生成的文件</p>
        </template>
      </div>

      <template v-else>
        <!-- 下载失败可能发生在没打开预览的时候（直接点列表行下载），
             所以提示必须挂在列表层级，不能只放在预览块里 -->
        <p v-if="downloadError" class="dl-err" role="alert">
          {{ downloadError }}
          <button class="btn tiny" type="button" @click="downloadError = ''">知道了</button>
        </p>

        <p v-if="codeFileCount" class="code-note">
          已隐藏 {{ codeFileCount }} 个代码文件 · 看代码请在左侧「问题代码」或切到流程视图
        </p>

        <ul class="tree">
          <li v-for="{ node: n, depth } in visibleNodes" :key="n.path" class="row">
            <button type="button" class="node" :class="{ on: n.path === sandbox.selectedPath }"
              :style="{ paddingLeft: `${8 + depth * 16}px` }"
              :aria-pressed="n.type === 'file' ? n.path === sandbox.selectedPath : undefined"
              :aria-expanded="n.type === 'dir' ? !collapsed.has(n.path) : undefined"
              @click="open(n)">
              <ArrowRight v-if="n.type === 'dir'" class="chevron" :class="{ expanded: !collapsed.has(n.path) }" aria-hidden="true" />
              <component :is="iconOf(n)" class="ico" aria-hidden="true" />
              <span class="name" :title="n.path">{{ n.name }}</span>
              <span v-if="n.size != null" class="size">{{ fmtSize(n.size) }}</span>
            </button>
            <!-- 文件行直接给下载：不必先点开预览再下载（2026-10-27） -->
            <button
              v-if="n.type === 'file'"
              type="button"
              class="row-dl"
              :class="{ busy: pendingPath === n.path }"
              :disabled="downloading"
              :title="`下载 ${n.name}`"
              :aria-label="`下载 ${n.name}`"
              @click.stop="downloadOne(n)"
            ><el-icon><Download /></el-icon></button>
          </li>
        </ul>
      </template>
    </div>

    </template>
    <template #second>
    <!-- 内容预览 -->
    <div v-if="sandbox.selectedPath" class="preview">
      <div class="pv-head">
        <span class="pv-path" :title="sandbox.selectedPath">{{ sandbox.selectedPath }}</span>
        <!-- 代码文件：一键跳到编辑页去改与跑，闭环入口 -->
        <button
          v-if="runnable"
          class="btn tiny edit"
          title="打开编辑与运行页"
          @click="editAndRun"
        >
          编辑并运行
        </button>
        <button
          v-if="canCopyText"
          class="btn tiny"
          type="button"
          title="复制文本内容"
          @click="copyPreviewText"
        >{{ copied ? '已复制' : '复制' }}</button>
        <button
          class="btn tiny"
          type="button"
          :disabled="downloading"
          title="下载当前文件"
          @click="downloadCurrent"
        >{{ pendingPath === sandbox.selectedPath ? '下载中…' : '下载' }}</button>
        <button class="btn tiny" @click="sandbox.closeFile()">关闭</button>
      </div>
      <div v-if="sandbox.contentLoading || bytesLoading" class="artifact-state" aria-busy="true"><div class="indeterminate-bar" role="progressbar" aria-label="正在读取文件预览"><span /></div><strong>正在读取预览</strong><p>文件内容将在这里显示</p></div>
      <div v-else-if="sandbox.contentError" class="pv-note" role="alert">
        {{ sandbox.contentError }}
        <button class="btn tiny" type="button" @click="retryFile">重试</button>
      </div>
      <div v-else-if="bytesError" class="pv-note" role="alert">{{ bytesError }}</div>
      <!-- 图（含跑图脚本产出的 png）：走字节通道拿到真图，不再报「没有可预览的文本内容」 -->
      <div v-else-if="isImage" class="pv-img">
        <img v-if="objectUrl" :src="objectUrl" :alt="fileNameOf(sandbox.selectedPath)" />
        <div v-else class="empty-hint">图片加载中…</div>
      </div>
      <div v-else-if="isPdf" class="pv-frame">
        <iframe :src="objectUrl" :title="fileNameOf(sandbox.selectedPath)" />
      </div>
      <!-- 表格：xlsx / csv 都渲染成表，第一行当表头 -->
      <div v-else-if="isSheet || isDelimited" class="pv-sheet">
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
        <div v-if="!currentSheet?.rows.length" class="empty-hint">这张表是空的</div>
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
      <div v-else-if="unreadable" class="pv-note">
        {{ sandbox.content?.reason || '这个文件没有可预览的文本内容' }}
      </div>
      <div v-else-if="isMarkdown" class="pv-md lv-answer" v-html="markdownHtml" />
      <pre v-else class="pv-body">{{ sandbox.content?.content }}</pre>
    </div>

    </template>
    </IdeSplit>

    <!-- 本站产物：流程图里点「只存在本站」的文件，直接开到那个文件的预览。
         它同时是这些文件在沙箱页唯一的入口 —— 产物存在平台，不该只在一处能看到。 -->
    <WorkspacePanel
      :open="wsOpen"
      :proto-id="sandbox.problemId"
      :initial-path="wsPath"
      @close="wsOpen = false"
    />
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowRight, Document, Download, Folder, Grid, Picture, Refresh } from '@element-plus/icons-vue'
import JSZip from 'jszip'
import { saveAs } from 'file-saver'

import { fetchArtifactBytes, fetchArtifactObjectUrl } from '@/api/artifact'
import { AGENT_ID } from '@/config'
import { isRunnable } from '@/engine/runnable'
import { useSandboxStore } from '@/stores/sandbox'
import type { ArtifactNode } from '@/types/sandbox'
import { parseDelimited, readXlsxPreview, type SheetTable } from '@/utils/sandbox/sheetPreview'
import ArtifactFlow from './ArtifactFlow.vue'
import IdeSplit from './IdeSplit.vue'
import WorkspacePanel from './WorkspacePanel.vue'

const sandbox = useSandboxStore()
const paneMode = ref<'split' | 'list' | 'preview'>('split')
const collapsedPane = computed(() => !sandbox.selectedPath || paneMode.value === 'list'
  ? 'second' : paneMode.value === 'preview' ? 'first' : undefined)
watch(() => sandbox.selectedPath, () => { paneMode.value = 'split' })
const router = useRouter()
const route = useRoute()

/**
 * 视图：流程 / 文件（2026-10-28）
 *
 * 原来只有「文件树 + 纯文本预览」，一个多步案例跑完就是几十个文件平铺，
 * 读者看不出哪一步读了什么、写了什么。默认改成流程图，文件树退成备选。
 * 选择记在 localStorage，下次进来还是上次那个视图。
 */
type ViewMode = 'flow' | 'files'
const VIEW_KEY = 'smyy.artifact.view'
function readView(): ViewMode {
  try {
    return localStorage.getItem(VIEW_KEY) === 'files' ? 'files' : 'flow'
  } catch {
    return 'flow'
  }
}
const view = ref<ViewMode>(readView())
function setView(next: ViewMode): void {
  view.value = next
  try {
    localStorage.setItem(VIEW_KEY, next)
  } catch {
    /* 隐私模式下写不进去，不影响本次切换 */
  }
}

const collapsed = ref(new Set<string>())

/**
 * 「本站产物」面板 + 流程图联动（2026-10-28）
 *
 * 流程图里的文件有两个家：会话产物树（智能体跑的）和本站产物（编辑器里跑的）。
 * 后者点开时这里把它转给 WorkspacePanel 的预览 —— 两边同名不同路径，
 * 只有它知道该读哪个接口。
 */
const flowRef = ref<InstanceType<typeof ArtifactFlow> | null>(null)
const wsOpen = ref(false)
const wsPath = ref('')

function openWorkspace(path: string): void {
  wsPath.value = path
  if (!wsOpen.value) {
    wsOpen.value = true
    return
  }
  /* 面板已经开着、又点了同一个文件：关一次再开，别让人以为点了没反应 */
  wsOpen.value = false
  void nextTick(() => {
    wsOpen.value = true
  })
}

/** 顶部刷新：流程视图要连「本站产物」一起重拉，否则刚跑出来的文件还是暗的 */
function refreshAll(): void {
  if (view.value === 'flow' && flowRef.value) {
    void flowRef.value.refresh()
    return
  }
  void sandbox.refreshTree()
}

/**
 * 代码文件不算「产物」。
 *
 * 解题代码跑完也会落在工作区里，于是文件视图被 16 个 .py 占满，
 * 真正要看的 xlsx / png 反而被挤下去。这个面板只回答「跑出了什么」，
 * 要看代码去左边的「问题代码」或者流程视图里点代码按钮（2026-10-28）。
 */
const CODE_FILE = /\.(py|ipynb|mjs|cjs|jsx?|tsx?|sh|bat|r)$/i

const visibleNodes = computed(() => {
  const nodes: { node: ArtifactNode; depth: number }[] = []
  const visit = (items: ArtifactNode[], depth: number) => {
    for (const node of items) {
      if (node.type === 'file' && CODE_FILE.test(node.name)) continue
      nodes.push({ node, depth })
      if (node.type === 'dir' && !collapsed.value.has(node.path)) visit(node.children ?? [], depth + 1)
    }
  }
  visit(sandbox.tree ?? [], 0)
  return nodes
})

/** 当前预览的文件能否运行（决定是否给「编辑并运行」入口） */
const runnable = computed(() => (/\.py$/i.test(sandbox.selectedPath) || isRunnable(sandbox.selectedPath)))

/**
 * 内容不可预览（二进制 / 超限 / 非 UTF-8）。
 *
 * 后端这类情况**不抛错**，只把 `content` 置 null 并在 `reason` 里写明原因。
 * 早先这里认的是后端并不返回的 `binary` / `truncated`，结果这类文件既不提示原因，
 * `content: null` 还会被当成「空文件」塞进沙箱文件清单。
 */
const unreadable = computed(() => sandbox.content != null && sandbox.content.content == null)

/* ── 产物预览（2026-10-28）─────────────────────────────────────────
   这个面板是「看产物」的地方，不是看代码的地方。原来只认图片 + 纯文本，
   于是 xlsx / csv / pdf 点开只有一句「没有可预览的文本内容」——
   恰恰是解题最想看的三种结果。这里按类型分流：
     图片 / pdf → 字节通道转 objectURL
     xlsx       → jszip 读 OOXML，渲染成表（sheetPreview 与「本站产物」共用）
     csv / tsv  → 状态机切行，渲染成表
     其它文本   → 仍走后端 /content（代码、日志、json 都在这条路上） */

const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg']

function fileNameOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1) || path
}

function extOf(path: string): string {
  const index = path.lastIndexOf('.')
  return index < 0 ? '' : path.slice(index + 1).toLowerCase()
}

import { mdToHtml } from '@/utils/analysis/live/render'

const previewExt = computed(() => extOf(sandbox.selectedPath ?? ''))
const isImage = computed(() => IMAGE_EXT.includes(previewExt.value))
const isPdf = computed(() => previewExt.value === 'pdf')
const isSheet = computed(() => previewExt.value === 'xlsx')
const isDelimited = computed(() => previewExt.value === 'csv' || previewExt.value === 'tsv')
const isMarkdown = computed(() => previewExt.value === 'md' || previewExt.value === 'markdown')
const markdownHtml = computed(() => (
  isMarkdown.value && typeof sandbox.content?.content === 'string' ? mdToHtml(sandbox.content.content) : ''
))
/** 需要走字节通道的类型（后端 /content 只服务文本） */
const needsBytes = computed(() => isImage.value || isPdf.value || isSheet.value || isDelimited.value)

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

const objectUrl = ref('')
const bytesError = ref('')
const bytesLoading = ref(false)
const copied = ref(false)
let copyTimer: ReturnType<typeof setTimeout> | undefined

const canCopyText = computed(
  () =>
    !needsBytes.value &&
    !unreadable.value &&
    !sandbox.contentLoading &&
    !sandbox.contentError &&
    typeof sandbox.content?.content === 'string' &&
    sandbox.content.content.length > 0,
)

async function copyPreviewText(): Promise<void> {
  const text = sandbox.content?.content
  if (typeof text !== 'string' || !text) return
  try {
    await navigator.clipboard.writeText(text)
    copied.value = true
    if (copyTimer) clearTimeout(copyTimer)
    copyTimer = setTimeout(() => {
      copied.value = false
    }, 1800)
  } catch {
    /* 剪贴板不可用时静默忽略 */
  }
}

/* 表格预览（xlsx 多表 / csv 单表） */
const sheetTabs = ref<SheetTable[]>([])
const sheetIndex = ref(0)
const sheetTruncated = ref(false)

const currentSheet = computed(() => {
  const sheet = sheetTabs.value[sheetIndex.value]
  if (!sheet) return null
  const cols = Math.max(1, ...sheet.rows.map((row) => row.length))
  return { ...sheet, cols: Array.from({ length: cols }, (_, i) => i) }
})

const sheetNote = computed(() =>
  sheetTruncated.value ? '内容较多，只显示前 300 行 / 40 列；完整数据请下载查看。' : '',
)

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

function resetBytesView(): void {
  revokeUrl()
  bytesError.value = ''
  bytesLoading.value = false
  sheetTabs.value = []
  sheetIndex.value = 0
  sheetTruncated.value = false
}

watch(
  () => [sandbox.selectedPath, needsBytes.value] as const,
  async ([path, bytes]) => {
    resetBytesView()
    if (!bytes || !path) return
    const sid = sandbox.sessionId
    if (!sid) {
      bytesError.value = '当前会话没有标识，无法读取产物'
      return
    }
    bytesLoading.value = true
    try {
      if (isImage.value || isPdf.value) {
        const url = await fetchArtifactObjectUrl(AGENT_ID, sid, path)
        /* 取图期间用户可能又点了别的文件 —— 迟到的结果直接丢掉，别覆盖当前预览 */
        if (sandbox.selectedPath !== path) {
          URL.revokeObjectURL(url)
          return
        }
        objectUrl.value = url
        return
      }
      const raw = await fetchArtifactBytes(AGENT_ID, sid, path)
      if (sandbox.selectedPath !== path) return
      if (isSheet.value) {
        const preview = await readXlsxPreview(raw)
        if (sandbox.selectedPath !== path) return
        sheetTabs.value = preview.sheets
        sheetTruncated.value = preview.truncated
        return
      }
      const text = new TextDecoder('utf-8').decode(raw)
      const parsed = parseDelimited(text, isDelimited.value && previewExt.value === 'tsv' ? '\t' : ',')
      sheetTabs.value = [{ name: previewExt.value.toUpperCase(), rows: parsed.rows }]
      sheetTruncated.value = parsed.truncated
    } catch (e) {
      bytesError.value = `读取失败：${describe(e, '未知错误')}`
    } finally {
      if (sandbox.selectedPath === path) bytesLoading.value = false
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  revokeUrl()
  if (copyTimer) clearTimeout(copyTimer)
})

function open(n: ArtifactNode): void {
  if (n.type === 'dir') {
    const next = new Set(collapsed.value)
    if (next.has(n.path)) next.delete(n.path)
    else next.add(n.path)
    collapsed.value = next
    return
  }
  void sandbox.openFile(n)
}

function retryFile(): void {
  const node = sandbox.tree?.find((item) => item.path === sandbox.selectedPath)
  if (node) open(node)
}

/** 跳到编辑页 —— problemId 从当前路由取，保证进的是同一个会话 */
function editAndRun(): void {
  const pid = String(route.params.problemId ?? '')
  if (!pid) return
  void router.push(`/sandbox/editor/${pid}`)
}

function iconOf(n: ArtifactNode) {
  if (n.type === 'dir') return Folder
  const ext = n.name.slice(n.name.lastIndexOf('.') + 1).toLowerCase()
  if (['csv', 'tsv', 'xlsx', 'xls'].includes(ext)) return Grid
  if (['png', 'jpg', 'jpeg', 'pdf'].includes(ext)) return Picture
  return Document
}

/* ── 产物下载（2026-10-23）──────────────────────────────────────────────
   产物原本只能在这个面板里看，跑完就散在会话里，带不走。
   这里补两个出口：单文件下载、全部打包 zip。字节走 `artifacts/raw`，
   与预览同一条通道，不额外开后端接口。 */

const downloading = ref(false)
const downloadError = ref('')
/** 正在下载的单文件路径 —— 列表行与预览共用，避免同一个人连点两次 */
const pendingPath = ref('')
/** 打包进度：文件多时只写「打包中…」会像卡死 */
const zipProgress = ref({ done: 0, total: 0 })
const zipLabel = computed(() =>
  downloading.value && zipProgress.value.total > 1
    ? `打包中 ${zipProgress.value.done}/${zipProgress.value.total}`
    : downloading.value
      ? '打包中…'
      : '全部下载',
)

/** 树里所有文件（递归，不含目录） */
const leaves = computed(() => {
  const out: ArtifactNode[] = []
  const visit = (items: ArtifactNode[]) => {
    for (const node of items) {
      if (node.type === 'file') out.push(node)
      else visit(node.children ?? [])
    }
  }
  visit(sandbox.tree ?? [])
  return out
})
const leafCount = computed(() => leaves.value.length)

/** 被文件视图藏起来的代码文件数 —— 不写出来会让人以为产物丢了 */
const codeFileCount = computed(() => leaves.value.filter((node) => CODE_FILE.test(node.name)).length)

/** Uint8Array → Blob（复制一份，避免 SharedArrayBuffer 与 BlobPart 的类型冲突） */
function toBlob(bytes: Uint8Array): Blob {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return new Blob([copy.buffer])
}

function describe(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback
}

async function readBytes(path: string): Promise<Uint8Array> {
  const sid = sandbox.sessionId
  if (!sid) throw new Error('当前会话没有标识，无法读取产物')
  return fetchArtifactBytes(AGENT_ID, sid, path)
}

/**
 * 下载单个产物。
 *
 * 列表行和预览区走同一条路：文件名用树里的 `name`（保留原扩展名，含中文），
 * 内容走 `artifacts/raw`，与预览同一条通道，不额外开后端接口。
 */
async function downloadOne(node: ArtifactNode): Promise<void> {
  if (downloading.value) return
  downloading.value = true
  pendingPath.value = node.path
  downloadError.value = ''
  try {
    const name = node.name || node.path.split('/').pop() || 'artifact'
    saveAs(toBlob(await readBytes(node.path)), name)
  } catch (e) {
    downloadError.value = `「${node.name || node.path}」下载失败：${describe(e, '未知错误')}`
  } finally {
    downloading.value = false
    pendingPath.value = ''
  }
}

/** 下载当前预览的那个文件 —— 找不到树节点时按路径兜底，别让预览里的按钮失效 */
async function downloadCurrent(): Promise<void> {
  const path = sandbox.selectedPath
  if (!path) return
  const node = leaves.value.find((item) => item.path === path)
  await downloadOne(node ?? ({ path, name: path.split('/').pop() ?? 'artifact', type: 'file' } as ArtifactNode))
}

/** 全部产物打成一个 zip；个别文件读不到只跳过，不整体失败 */
async function downloadAll(): Promise<void> {
  const files = leaves.value
  if (!files.length || downloading.value) return
  downloading.value = true
  downloadError.value = ''
  zipProgress.value = { done: 0, total: files.length }
  try {
    const zip = new JSZip()
    const failed: string[] = []
    for (const file of files) {
      try {
        zip.file(file.path, await readBytes(file.path))
      } catch {
        failed.push(file.path)
      }
      zipProgress.value = { done: zipProgress.value.done + 1, total: files.length }
    }
    if (failed.length === files.length) throw new Error('所有产物都读取失败')
    saveAs(await zip.generateAsync({ type: 'blob' }), `产物-${sandbox.problemId || 'session'}.zip`)
    if (failed.length) downloadError.value = `${failed.length} 个文件读取失败已跳过：${failed.join('、')}`
  } catch (e) {
    downloadError.value = `打包失败：${describe(e, '未知错误')}`
  } finally {
    downloading.value = false
    zipProgress.value = { done: 0, total: 0 }
  }
}

function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes}B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}K`
  return `${(bytes / 1024 / 1024).toFixed(1)}M`
}
</script>

<style scoped lang="scss">
.panel {
  display: flex;
  flex-direction: column;
  /* 跟随父容器高度，让列表和预览分别在各自区域内滚动。 */
  height: 100%;
  max-height: 100%;
  min-height: 0;
  overflow: hidden;
  background: var(--c-surface);
  border: 1px solid var(--c-line);
  border-radius: 16px;
  box-shadow: var(--shadow-card);
}

/* 右侧「刷新 / N 项 / 全部下载」一组，避免 space-between 把按钮甩到中间 */
.head-right {
  display: flex;
  margin-left: auto;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;

  /* 头部这颗按钮不在 pv-head 的嵌套样式里，单独给一套 */
  .btn.dl {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px 11px;
    border-radius: 999px;
    font-size: 12px;
    white-space: nowrap;
    border-color: var(--c-primary);
    color: var(--c-surface);
    background: var(--c-primary);

    &:disabled {
      opacity: 0.6;
      cursor: progress;
    }
  }

  .btn.refresh {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 3px 10px;
    border-radius: 999px;
    font-size: 12px;
    white-space: nowrap;

    &:disabled { cursor: progress; }
  }

  .spin {
    animation: spin 0.9s linear infinite;
  }
}

@keyframes spin {
  to { transform: rotate(360deg); }
}

.p-head {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  justify-content: flex-start;
  padding: 9px 14px;
  background: #fafdfd;
  border-bottom: 1px solid var(--c-line);
  font-size: 14px;
  font-weight: 600;
  color: var(--c-ink-2);
  flex-shrink: 0;

  .btn.tiny { min-height: 28px; padding: 3px 10px; border-radius: 999px; font-size: 12px; line-height: 1.4; }
  .btn.dl:hover:not(:disabled) { background: var(--c-primary-ink); border-color: var(--c-primary-ink); color: var(--c-surface); }

  .count {
    padding: 0 6px;
    border-radius: 999px;
    background: var(--c-bg);
    color: var(--c-muted);
    font-size: 12px;
    font-weight: 400;
  }
}

/* 流程 / 文件 切换：分段控件，跟站点其它两段式入口同一套观感 */
.view-switch {
  position: relative;
  isolation: isolate;
  display: inline-flex;
  margin-left: 10px;
  padding: 1px;
  border: 1px solid var(--c-line);
  border-radius: 999px;
  background: var(--c-bg);

  &::before { content: ''; position: absolute; z-index: -1; inset: 1px auto 1px 1px; width: calc((100% - 2px) / 2); border-radius: inherit; background: var(--c-primary); }
  &:has(button:nth-child(2).on)::before { transform: translateX(100%); }
  @media (prefers-reduced-motion: no-preference) { &::before { transition: transform .18s ease; } }

  button {
    padding: 0 11px;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--c-muted);
    font-size: 12px;
    font-weight: 600;
    line-height: 21px;
    cursor: pointer;
    transition: background 0.14s ease, color 0.14s ease;

    &:hover {
      color: var(--c-primary-ink);
    }

    &.on {
      background: transparent;
      color: #fff;
    }

    &:focus-visible {
      outline: 2px solid var(--c-primary);
      outline-offset: 1px;
    }
  }
}

.artifact-split {
  flex: 1;
  min-height: 0;
  height: auto;
  --divider-size: 10px;

  :deep(.divider span) { width: 40px; height: 3px; }
}

.p-body {
  height: 100%;
  box-sizing: border-box;
  min-height: 0;
  overflow-y: auto;
  padding: 8px;

  /* 流程图自己管滚动与内边距，外层别再套一层 */
  &.flow {
    padding: 0;
    overflow: hidden;
  }
}

.notice {
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  font-size: 12px;

  &.warn {
    background: var(--c-warn-soft);
    color: var(--c-warn-ink);
  }
}

.artifact-state { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; min-height: 180px; padding: 28px 20px; text-align: center; color: var(--c-muted); font-size: 12px; }
.artifact-state > .el-icon { display: grid; place-items: center; width: 52px; height: 52px; border: 1px solid var(--c-line); border-radius: 16px; background: #fff; color: var(--c-primary); font-size: 23px; box-shadow: var(--shadow-card); }
.artifact-state strong { color: var(--c-ink); font-size: 14px; font-weight: 600; }
.artifact-state p { margin: 0; max-width: 400px; line-height: 1.7; overflow-wrap: anywhere; }
.indeterminate-bar { position: relative; width: 136px; height: 4px; border-radius: 999px; background: var(--c-primary-soft); overflow: hidden; }
.indeterminate-bar span { position: absolute; inset: 0 auto 0 0; width: 42%; border-radius: inherit; background: linear-gradient(90deg, var(--c-primary), var(--c-blue-light)); animation: art-load-slide 1.15s ease-in-out infinite; }
@keyframes art-load-slide { 0% { transform: translateX(-100%); } 100% { transform: translateX(260%); } }
.artifact-state .btn:focus-visible { outline: 2px solid var(--c-primary); outline-offset: 3px; }
@media (prefers-reduced-motion: no-preference) { .artifact-state { animation: state-in .18s ease both; } }
@keyframes state-in { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }

.tree {
  margin: 0;
  padding: 0;
  list-style: none;

  /* 每行 = 主按钮 + 行内下载，下载不占主按钮的可点区域 */
  .row {
    display: flex;
    align-items: center;
    gap: 2px;

    .node {
      flex: 1;
      min-width: 0;
      width: auto;
    }
  }
}

/* 行内下载：默认淡出，hover / 聚焦时出现；触屏没有 hover，所以常显半透明 */
.row-dl {
  flex: none;
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  margin-right: 4px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--c-muted);
  cursor: pointer;
  opacity: 0;
  transition: opacity 0.12s ease, color 0.12s ease, background 0.12s ease, border-color 0.12s ease;

  &:focus-visible {
    opacity: 1;
    outline: 2px solid var(--c-primary);
    outline-offset: -2px;
  }

  &:disabled { cursor: progress; }
  &.busy { opacity: 0.7; }
}

.row:hover .row-dl,
.row:focus-within .row-dl { opacity: 1; }

.row-dl:hover {
  color: var(--c-primary-ink);
  background: var(--c-primary-soft);
  border-color: var(--c-primary);
}

@media (hover: none) {
  .row-dl { opacity: 0.55; }
}

.code-note {
  margin: 2px 2px 8px;
  padding: 5px 9px;
  border-radius: var(--radius-sm);
  background: var(--c-bg);
  color: var(--c-muted);
  font-size: 12px;
  line-height: 1.5;
}

.dl-err {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: 0 0 6px;
  padding: 7px 9px;
  border-radius: var(--radius-sm);
  background: var(--c-error-soft);
  color: var(--c-error);
  font-size: 12.5px;
  line-height: 1.5;

  .btn {
    flex: none;
    margin-left: auto;
  }
}

.node {
  display: flex;
  align-items: center;
  width: 100%;
  gap: 7px;
  min-height: 44px;
  padding: 7px 8px;
  border: 0;
  border-radius: 10px;
  background: transparent;
  color: var(--c-ink-2);
  text-align: left;
  cursor: pointer;
  font-size: 13px;
  transition: background 0.12s ease, transform 0.12s ease;

  &:hover {
    background: var(--c-bg);
    transform: translateX(2px);
  }

  &:active { transform: scale(0.99); }
  &:focus-visible { outline: 2px solid var(--c-primary); outline-offset: -2px; }

  &.on {
    background: var(--c-primary-soft);
    color: var(--c-primary-ink);
    font-weight: 600;
  }

  .ico {
    width: 16px;
    height: 16px;
    color: var(--c-muted);
    text-align: center;
    flex-shrink: 0;
  }

  .chevron {
    width: 12px;
    height: 12px;
    flex-shrink: 0;
    transition: transform 0.12s ease;

    &.expanded { transform: rotate(90deg); }
  }

  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .size {
    color: var(--c-muted);
    font-size: 12px;
    flex-shrink: 0;
  }
}

.preview {
  border-top: 1px solid var(--c-line);
  height: 100%;
  box-sizing: border-box;
  min-height: 0;
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
  overflow: hidden;
}

.pv-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  background: var(--c-bg);
  border-bottom: 1px solid var(--c-line);

  .pv-path {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--font-mono);
    font-size: 12px;
    color: var(--c-ink-2);
  }

  flex-shrink: 0;
  flex-wrap: wrap;

  .btn.tiny {
    padding: 1px 9px;
    font-size: 12px;
  }

  .btn.edit {
    border-color: var(--c-primary);
    color: var(--c-primary-ink);
    background: var(--c-primary-soft);

    &:hover {
      background: var(--c-primary);
      color: #fff;
    }
  }
}

.pv-note {
  padding: 10px;
  font-size: 13px;
  line-height: 1.6;
  color: var(--c-muted);

  .btn { margin: 8px 0 0; display: block; }
}

@media (prefers-reduced-motion: reduce) {
  .node, .chevron { transition: none; }
  .node:hover, .node:active { transform: none; }
  .indeterminate-bar span { animation: none; }
}

.pv-md {
  flex: 1;
  min-height: 0;
  padding: 14px 18px;
  overflow: auto;
  background: #fff;
  font-size: 13.5px;
  line-height: 1.75;
  color: var(--c-ink);

  :deep(math) {
    font-family: var(--font-math, "Cambria Math", "STIX Two Math", "Latin Modern Math", "Segoe UI Symbol", "Apple Symbols", math, serif);
    font-size: 1.05em;
    line-height: 1.35;
  }
  :deep(.lv-math) {
    display: block;
    max-width: 100%;
    overflow-x: auto;
    margin: 0.6em 0;
    padding: 0.3em 0;
    text-align: center;
  }
  :deep(.lv-h) { margin: 16px 0 7px; color: var(--c-ink); font-weight: 750; line-height: 1.42; }
  :deep(h3.lv-h) {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--c-primary-ink);
    padding-bottom: 5px;
    border-bottom: 1px solid #e6f2f1;
  }
  :deep(h3.lv-h::before) {
    content: '';
    width: 3.5px;
    height: 1em;
    border-radius: 999px;
    background: linear-gradient(180deg, #12a594 0%, #1e9fc4 100%);
    flex: 0 0 3.5px;
  }
  :deep(h4.lv-h) { display: flex; align-items: center; gap: 7px; color: var(--c-ink); }
  :deep(h4.lv-h::before) { content: ''; width: 3px; height: 0.9em; border-radius: 999px; background: #2ec4b0; flex: 0 0 3px; }
  :deep(p) { margin: 0 0 9px; color: #24434d; }
  :deep(> :first-child) { margin-top: 0; }
  :deep(> :last-child) { margin-bottom: 0; }
  :deep(.lv-ul) { list-style: none; margin: 6px 0 10px; padding-left: 0; }
  :deep(.lv-ul > li) { position: relative; padding-left: 17px; margin: 4px 0; }
  :deep(.lv-ul > li::before) {
    content: '';
    position: absolute;
    left: 5px;
    top: 0.72em;
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--c-primary);
  }
  :deep(.lv-ol) { list-style: decimal; margin: 6px 0 10px; padding-left: 20px; }
  :deep(.lv-ol > li) { padding-left: 2px; margin: 4px 0; }
  :deep(.lv-code) {
    position: relative;
    margin: 10px 0;
    padding: 11px 13px;
    border: 1px solid #1e3d45;
    border-radius: 10px;
    background: #10262c;
    color: #dbeeed;
    font-family: var(--font-mono);
    font-size: 12px;
    line-height: 1.65;
    overflow-x: auto;
    white-space: pre;
    word-break: normal;
    tab-size: 4;
  }
  :deep(.lv-code code) { padding: 0; border-radius: 0; background: transparent; color: inherit; font-size: inherit; }
  :deep(:not(pre) > code) {
    padding: 1.5px 5px;
    border-radius: 5px;
    background: #eef6f5;
    color: #0b6e68;
    font-family: var(--font-mono);
    font-size: 0.9em;
  }
  :deep(.lv-quote) {
    margin: 8px 0 10px;
    padding: 8px 13px;
    border-left: 3.5px solid #12a594;
    border-radius: 0 10px 10px 0;
    background: #f2faf8;
    color: #2d5560;
    font-size: 13px;
    line-height: 1.75;
  }
  :deep(.lv-quote p) { margin: 0 0 4px; }
  :deep(.lv-quote p:last-child) { margin-bottom: 0; }
  :deep(.lv-hr) { border: 0; border-top: 1px solid #dfeceb; margin: 12px 0; }
  :deep(.lv-table-wrap) {
    margin: 10px 0 12px;
    border: 1px solid #d8ebe9;
    border-radius: 10px;
    overflow-x: auto;
    background: #fff;
    box-shadow: 0 1px 4px rgba(11, 110, 104, 0.04);
  }
  :deep(.lv-table) {
    width: 100%;
    margin: 0;
    border-collapse: collapse;
    font-size: 12.5px;
    font-variant-numeric: tabular-nums;
  }
  :deep(.lv-table th), :deep(.lv-table td) {
    border: 0;
    border-bottom: 1px solid #eaf4f3;
    padding: 7px 10px;
    text-align: left;
    vertical-align: top;
  }
  :deep(.lv-table th) { background: #effaf8; color: #0b6e68; font-weight: 700; white-space: nowrap; border-bottom: 1px solid #d8ebe9; }
  :deep(.lv-table tbody tr:nth-child(even) td) { background: #fafdfd; }
  :deep(.lv-table tbody tr:hover td) { background: #f2faf8; }
  :deep(.lv-table tbody tr:last-child td) { border-bottom: 0; }
}

.pv-body {
  flex: 1;
  min-height: 0;
  margin: 0;
  padding: 12px 14px;
  overflow: auto;
  background: #fafdfd;
  font-family: var(--font-mono);
  font-size: 12.5px;
  line-height: 1.65;
  tab-size: 4;
  color: var(--c-ink);
  white-space: pre-wrap;
  word-break: break-word;
}

/* 图片预览：浅灰格子底，让白底图也能看出边界 */
.pv-img {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 8px;
  background:
    repeating-conic-gradient(var(--c-bg) 0% 25%, var(--c-surface) 0% 50%) 50% / 14px 14px;

  img {
    display: block;
    max-width: 100%;
    margin: 0 auto;
    border-radius: var(--radius-sm);
    box-shadow: var(--shadow-sm);
    background: #fff;
  }
}

/* PDF：浏览器自带阅读器，白底才好看 */
.pv-frame {
  flex: 1;
  min-height: 0;
  padding: 8px;

  iframe {
    width: 100%;
    height: 100%;
    border: 1px solid var(--c-line);
    border-radius: var(--radius-sm);
    background: #fff;
  }
}

/* 表格预览 */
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
  padding: 6px 10px 0;
  overflow-x: auto;
  flex: none;

  button {
    padding: 4px 11px;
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
  flex: none;
  margin: 0;
  padding: 6px 10px;
  font-size: 12px;
  color: var(--c-muted);
  border-bottom: 1px solid var(--c-line);
}

.pv-table-wrap {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 0 10px 10px;

  table {
    border-collapse: collapse;
    font-size: 12.5px;
    font-variant-numeric: tabular-nums;
  }

  th,
  td {
    max-width: 240px;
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

  tbody tr:hover {
    background: var(--c-primary-soft);
  }

  .pv-rowno {
    position: sticky;
    left: 0;
    background: var(--c-bg);
    color: var(--c-muted);
    text-align: right;
    font-size: 11.5px;
    min-width: 40px;
  }

  thead th.pv-rowno {
    z-index: 2;
  }
}
@media (max-width: 600px) {
  .head-right { flex-wrap: wrap; justify-content: flex-end; }
  .p-head { padding: 8px; }
  .pv-head { gap: 6px; }
  .pv-path { flex-basis: 100%; }
}
</style>
