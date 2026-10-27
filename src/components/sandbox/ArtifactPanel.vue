<template>
  <section class="panel artifact">
    <div class="p-head">
      <span>产物</span>
      <div class="head-right">
        <span v-if="sandbox.tree?.length" class="count">{{ sandbox.tree.length }} 项</span>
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

    <div class="p-body">
      <div v-if="sandbox.treeLoading" class="empty-hint">加载中…</div>

      <div v-else-if="sandbox.treeError" class="notice warn">{{ sandbox.treeError }}</div>

      <!-- 空状态必须区分原因：没产物 vs 被清理 -->
      <div v-else-if="!sandbox.tree?.length" class="empty-hint">
        <template v-if="sandbox.emptyReason === 'cleaned'">
          <strong>产物已按策略清理</strong><br />
          这个会话曾经产出过文件，但保留期已过。
          <span v-if="sandbox.retentionDays > 0">当前保留策略：{{ sandbox.retentionDays }} 天。</span>
        </template>
        <template v-else>
          <strong>这个会话还没有产物</strong><br />
          让智能体跑一段代码，生成的文件会出现在这里。
        </template>
      </div>

      <template v-else>
        <!-- 下载失败可能发生在没打开预览的时候（直接点列表行下载），
             所以提示必须挂在列表层级，不能只放在预览块里 -->
        <p v-if="downloadError" class="dl-err" role="alert">
          {{ downloadError }}
          <button class="btn tiny" type="button" @click="downloadError = ''">知道了</button>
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
          class="btn tiny"
          type="button"
          :disabled="downloading"
          title="下载当前文件"
          @click="downloadCurrent"
        >{{ pendingPath === sandbox.selectedPath ? '下载中…' : '下载' }}</button>
        <button class="btn tiny" @click="sandbox.closeFile()">关闭</button>
      </div>
      <div v-if="sandbox.contentLoading" class="empty-hint">读取中…</div>
      <div v-else-if="sandbox.contentError" class="pv-note" role="alert">
        {{ sandbox.contentError }}
        <button class="btn tiny" type="button" @click="retryFile">重试</button>
      </div>
      <div v-else-if="unreadable" class="pv-note">
        {{ sandbox.content?.reason || '这个文件没有可预览的文本内容' }}
      </div>
      <pre v-else class="pv-body">{{ sandbox.content?.content }}</pre>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowRight, Document, Download, Folder, Grid, Picture } from '@element-plus/icons-vue'
import JSZip from 'jszip'
import { saveAs } from 'file-saver'

import { fetchArtifactBytes } from '@/api/artifact'
import { AGENT_ID } from '@/config'
import { isRunnable } from '@/engine/runnable'
import { useSandboxStore } from '@/stores/sandbox'
import type { ArtifactNode } from '@/types/sandbox'

const sandbox = useSandboxStore()
const router = useRouter()
const route = useRoute()
const collapsed = ref(new Set<string>())
const visibleNodes = computed(() => {
  const nodes: { node: ArtifactNode; depth: number }[] = []
  const visit = (items: ArtifactNode[], depth: number) => {
    for (const node of items) {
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
  min-height: 0;
  background: var(--c-surface);
}

/* 右侧「N 项 + 全部下载」一组，避免 space-between 把按钮甩到中间 */
.head-right {
  display: flex;
  align-items: center;
  gap: 8px;

  /* 头部这颗按钮不在 pv-head 的嵌套样式里，单独给一套 */
  .btn.dl {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 1px 8px;
    font-size: 11px;
    white-space: nowrap;
    border-color: var(--c-primary);
    color: var(--c-primary-ink);
    background: var(--c-primary-soft);

    &:disabled {
      opacity: 0.6;
      cursor: progress;
    }
  }
}

.p-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 14px;
  border-bottom: 1px solid var(--c-line);
  font-size: 13px;
  font-weight: 600;
  color: var(--c-ink-2);
  flex-shrink: 0;

  .count {
    padding: 0 6px;
    border-radius: 999px;
    background: var(--c-bg);
    color: var(--c-muted);
    font-size: 11px;
    font-weight: 400;
  }
}

.p-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 8px;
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

.dl-err {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: 0 0 6px;
  padding: 7px 9px;
  border-radius: var(--radius-sm);
  background: var(--c-error-soft);
  color: var(--c-error);
  font-size: 11.5px;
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
  gap: 6px;
  min-height: 40px;
  padding: 6px 8px;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--c-ink-2);
  text-align: left;
  cursor: pointer;
  font-size: 12px;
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
    font-size: 11px;
    flex-shrink: 0;
  }
}

.preview {
  border-top: 1px solid var(--c-line);
  max-height: 46%;
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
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
    font-size: 11px;
    color: var(--c-ink-2);
  }

  .btn.tiny {
    padding: 1px 8px;
    font-size: 11px;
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
  font-size: 12px;
  line-height: 1.6;
  color: var(--c-muted);

  .btn { margin: 8px 0 0; display: block; }
}

@media (prefers-reduced-motion: reduce) {
  .node, .chevron { transition: none; }
  .node:hover, .node:active { transform: none; }
}

.pv-body {
  margin: 0;
  padding: 8px 10px;
  overflow: auto;
  font-size: 11.5px;
  line-height: 1.6;
  color: var(--c-ink);
  white-space: pre-wrap;
  word-break: break-word;
}
</style>
