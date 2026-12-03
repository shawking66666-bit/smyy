<template>
  <div class="flow">
    <!-- 只在还没有任何图时占位：产物树每次轮询都会变一次，若一直用 loading 盖住，
         流程图会被反复拆掉重建，滚动位置也跟着回顶 -->
    <div v-if="loading && !graph" class="flow-state" aria-busy="true">
      <div class="indeterminate-bar" role="progressbar" aria-label="正在梳理流程"><span /></div>
      <strong>正在梳理流程</strong>
      <p>正在分析解题步骤与输入输出关系</p>
    </div>

    <div v-else-if="!graph || (!graph.steps.length && !graph.datasets.length)" class="flow-state">
      <el-icon><Folder /></el-icon>
      <strong>还没有可以梳理的东西</strong>
      <p>跑一段解题代码之后，这里会按「数据 → 每一步 → 产物」把流程画出来。</p>
    </div>

    <div v-else class="flow-canvas">
      <p class="flow-lead">
        <template v-if="graph.byDir">按产物目录归并的流程（这段会话里没有可分析的代码）</template>
        <template v-else>共 {{ graph.steps.length }} 段代码 · 输入输出为静态推断，实际读写以运行为准</template>
      </p>
      <p v-if="openHint" class="flow-hint-line" role="status">{{ openHint }}</p>

      <!-- 赛题数据 -->
      <section v-if="graph.datasets.length" class="fnode source">
        <header class="fnode-h">
          <span class="badge">数据</span>
          <b>赛题数据</b>
          <span class="dim">{{ graph.datasets.length }} 个文件</span>
          <span v-if="attachedCount" class="dim">· {{ attachedCount }} 个来自案例附件</span>
        </header>
        <div class="chips">
          <button
            v-for="f in graph.datasets"
            :key="f.path"
            type="button"
            class="chip"
            :class="chipClass(f)"
            :title="chipTitle(f)"
            @click="open(f)"
          >
            <component :is="iconOf(f.name)" class="chip-ico" aria-hidden="true" />
            <span class="chip-name">{{ f.name }}</span>
            <span v-if="chipTag(f)" class="chip-size">{{ chipTag(f) }}</span>
          </button>
        </div>
      </section>

      <div v-if="graph.datasets.length" class="farrow" aria-hidden="true"><span /></div>

      <!-- 步骤 -->
      <template v-for="(step, i) in graph.steps" :key="step.key">
        <section class="fnode step" :class="{ on: activeStep === step.key }">
          <header class="fnode-h">
            <span class="badge step-no">{{ step.index }}</span>
            <b class="step-title" :title="step.title">{{ step.title }}</b>
            <span v-if="step.note" class="step-note" :title="step.note">{{ step.note }}</span>
            <div class="grow" />
            <button
              v-for="code in step.codes"
              :key="code.path"
              type="button"
              class="code-btn"
              :title="`打开 ${code.rel}`"
              @click="openCode(code)"
            >
              <el-icon><Document /></el-icon>
              <span class="code-name">{{ code.name }}</span>
            </button>
          </header>

          <details v-if="step.analysisNote" class="analysis-note"><summary>路径推断说明</summary><p>{{ step.analysisNote }}</p></details>
          <div class="io">
            <div class="io-row">
              <span class="io-tag in">输入</span>
              <div v-if="step.inputs.length" class="chips">
                <button
                  v-for="f in step.inputs"
                  :key="`in-${f.path}`"
                  type="button"
                  class="chip"
                  :class="chipClass(f)"
                  :title="chipTitle(f)"
                  @click="open(f)"
                >
                  <component :is="iconOf(f.name)" class="chip-ico" aria-hidden="true" />
                  <span class="chip-name">{{ f.name }}</span>
                  <span v-if="chipTag(f)" class="chip-miss">{{ chipTag(f) }}</span>
                </button>
              </div>
              <span v-else class="io-none">{{ graph.byDir ? '—' : '尚未推断出具体输入路径（可能无文件输入，或需运行时确定）' }}</span>
            </div>

            <div class="io-row">
              <span class="io-tag out">输出</span>
              <div v-if="step.outputs.length" class="chips">
                <button
                  v-for="f in step.outputs"
                  :key="`out-${f.path}`"
                  type="button"
                  class="chip"
                  :class="chipClass(f)"
                  :title="chipTitle(f)"
                  @click="open(f)"
                >
                  <component :is="iconOf(f.name)" class="chip-ico" aria-hidden="true" />
                  <span class="chip-name">{{ f.name }}</span>
                  <span v-if="chipTag(f)" class="chip-miss">{{ chipTag(f) }}</span>
                </button>
              </div>
              <span v-else class="io-none">{{ graph.byDir ? '—' : '尚未推断出具体输出路径（可能无文件输出，或需运行时确定）' }}</span>
            </div>
          </div>
        </section>

        <div v-if="i < graph.steps.length - 1 || graph.finals.length" class="farrow" aria-hidden="true"><span /></div>
      </template>

      <!-- 最终产物 -->
      <section v-if="graph.finals.length" class="fnode final">
        <header class="fnode-h">
          <span class="badge final-badge">成果</span>
          <b>最终产物</b>
          <span class="dim">{{ graph.finals.length }} 个文件</span>
        </header>
        <div class="chips">
          <button
            v-for="f in graph.finals"
            :key="f.path"
            type="button"
            class="chip"
            :class="chipClass(f)"
            :title="chipTitle(f)"
            @click="open(f)"
          >
            <component :is="iconOf(f.name)" class="chip-ico" aria-hidden="true" />
            <span class="chip-name">{{ f.name }}</span>
            <span v-if="chipTag(f)" class="chip-size">{{ chipTag(f) }}</span>
          </button>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * 产物流程图（2026-10-28）
 *
 * 用「数据 → 步骤 → 产物」的卡片流替代原来的纯文件列表：
 * 每一步都能看到它读了什么、写了什么、跑的是哪段代码，
 * 每个 chip 都能点开预览（复用产物面板已有的预览区）。
 *
 * 步骤和输入输出**不是写死的** —— 由 flowGraph.buildFlow 从产物树的路径
 * 和代码正文里的读写调用静态推出来，换一道赛题同样成立。
 */
import { computed, ref, watch } from 'vue'
import { Document, Folder, Grid, Picture, Tickets } from '@element-plus/icons-vue'

import { fetchArtifactContent } from '@/api/artifact'
import { sandboxWorkspaceApi } from '@/api/sandboxWorkspace'
import { AGENT_ID } from '@/config'
import { caseInputFiles } from '@/data/caseInputs'
import { requestFor } from '@/data/runHandoff'
import { caseDetail } from '@/stores/outsourcedCases'
import { useSandboxStore } from '@/stores/sandbox'
import type { ArtifactNode } from '@/types/sandbox'
import { buildFlow, stripRoot, type FlowCode, type FlowDataset, type FlowFile, type FlowGraph } from '@/utils/sandbox/flowGraph'

const sandbox = useSandboxStore()

const emit = defineEmits<{
  /** 点开一个只存在「本站产物」里的文件 —— 交给父级用产物面板预览 */
  openWorkspace: [path: string]
}>()

/**
 * 案例提交时上传的原始数据：赛题数据（成果的 data 类）+ 题目附件。
 *
 * 它们不在产物树里（不是「跑」出来的），不显式喂给流程图就只能显示成「未生成」，
 * 读者会以为流程断在第一步。清单为空也不影响判定 ——
 * 代码里读 `data/…` 的一律按附件算（见 flowGraph 的 readOrigins）。
 */
const caseDatasets = computed<FlowDataset[]>(() => {
  const out: FlowDataset[] = []
  const seen = new Set<string>()
  const add = (name: string, size?: number, url?: string): void => {
    const key = String(name ?? '').trim()
    if (!key || seen.has(key)) return
    seen.add(key)
    out.push({ name: key, size, url })
  }
  for (const file of caseInputFiles(caseDetail(sandbox.problemId))) add(file.name, file.size, file.url)
  for (const file of requestFor(sandbox.problemId)?.dataFiles ?? []) add(file.name, file.size, file.url)
  return out
})

/** 案例管理里配的代码标题 / 说明 / 顺序 —— 有就用，没有就退回文件名 */
interface CodeMeta {
  name: string
  title?: string
  note?: string
  order?: number
}

const metaByName = computed<Map<string, CodeMeta>>(() => {
  const map = new Map<string, CodeMeta>()
  const managed = caseDetail(sandbox.problemId)
  if (!managed?.codeFilesJson) return map
  try {
    const list = JSON.parse(managed.codeFilesJson) as CodeMeta[]
    for (const item of Array.isArray(list) ? list : []) {
      if (item && typeof item.name === 'string') map.set(item.name, item)
    }
  } catch {
    /* 老数据的 JSON 可能不完整：忽略，退回文件名 */
  }
  return map
})

/** 产物根目录前缀（后端可配，默认 artifacts） */
const artifactRoot = computed(() => {
  const first = sandbox.tree?.[0]?.path ?? ''
  const seg = first.split('/')[0] ?? ''
  return sandbox.tree?.length && !first.includes('.') && seg ? seg : 'artifacts'
})

function leavesOf(nodes: ArtifactNode[] | null): ArtifactNode[] {
  const out: ArtifactNode[] = []
  const walk = (list: ArtifactNode[]): void => {
    for (const node of list) {
      if (node.type === 'dir') walk(node.children ?? [])
      else out.push(node)
    }
  }
  walk(nodes ?? [])
  return out
}

const codeTexts = ref<Record<string, string>>({})
const loading = ref(false)
const refreshing = ref(false)
/** 已经尝试取过正文的路径 —— 失败也记一笔，避免每次渲染都重试 */
const tried = ref(new Set<string>())

/**
 * 「本站产物」里的文件。
 *
 * 产物其实有两套存储：会话产物树（智能体跑出来的）和本站产物（编辑器里跑出来的，
 * 按 userId + 案例落盘）。只认前者的话，用户自己在编辑器跑出来的结果在流程图里
 * 永远是「未生成」。两边合并成一份清单，谁有算谁的（2026-10-28）。
 */
const workspaceFiles = ref<Array<{ path: string; name: string; size?: number }>>([])
/** 清单是按哪个案例拉的 —— 空表示还没成功拉过 */
let wsLoadedFor = ''
let wsInflight: Promise<void> | null = null

/**
 * 拉「本站产物」清单。
 *
 * ⚠️ 原来这里只在组件 setup 时拉一次，而那会儿父组件还没 attach 完 ——
 * `sandbox.problemId` 是空串，函数直接返回空清单，之后**再也不会重拉**。
 * 结果就是：文件明明存在本站，流程图里却整片标成「未生成」（暗的）。
 * 现在按 problemId 惰性拉：谁需要（rebuild）谁来保证已拉过。
 */
async function ensureWorkspaceFiles(force = false): Promise<void> {
  const pid = sandbox.problemId
  if (!pid || sandbox.isMock) {
    if (workspaceFiles.value.length) workspaceFiles.value = []
    wsLoadedFor = ''
    return
  }
  if (wsInflight) return wsInflight
  if (!force && wsLoadedFor === pid) return
  wsInflight = (async () => {
    try {
      const data = await sandboxWorkspaceApi.list(pid)
      /* 拉的过程中切换了案例：这份清单已经过期，丢掉 */
      if (sandbox.problemId !== pid) return
      workspaceFiles.value = data.files.map((file) => ({
        path: file.path,
        name: file.path.slice(file.path.lastIndexOf('/') + 1) || file.path,
        size: file.size,
      }))
      wsLoadedFor = pid
    } catch {
      /* 未登录 / 老后端没有这组接口：退回只认会话产物树，不打断流程图。
         不记 wsLoadedFor —— 下次重建会再试一次，不至于一次失败永久变暗。 */
      if (workspaceFiles.value.length) workspaceFiles.value = []
    } finally {
      wsInflight = null
    }
  })()
  return wsInflight
}

interface FlowSource {
  path: string
  name: string
  size?: number
}

async function loadCodeTexts(codes: FlowSource[]): Promise<void> {
  const pending = codes.filter((node) => !tried.value.has(node.path))
  if (!pending.length) return
  const next = new Set(tried.value)
  pending.forEach((node) => next.add(node.path))
  tried.value = next

  const result: Record<string, string> = { ...codeTexts.value }
  await Promise.all(
    pending.map(async (node) => {
      /* 交接过来的草稿是同步就有的，不用发请求 */
      const draft = sandbox.draftContent(node.path)
      if (draft != null) {
        result[node.path] = draft
        return
      }
      const sid = sandbox.sessionId
      if (!sid || sandbox.isMock) return
      try {
        const res = await fetchArtifactContent(AGENT_ID, sid, node.path)
        if (typeof res.content === 'string') result[node.path] = res.content
      } catch {
        /* 二进制 / 超限 / 401：这段代码就按「分析不出读写」处理，不阻断流程图 */
      }
    }),
  )
  codeTexts.value = result
}

const graph = ref<FlowGraph | null>(null)
/** 点了工作区里没有的文件时的一句话说明 */
const openHint = ref('')

/** 数据区里有多少是案例附件（相对于工作区里真有的 data 文件） */
const attachedCount = computed(
  () => graph.value?.datasets.filter((f) => f.state === 'attachment').length ?? 0,
)

/** 两套存储合并：会话产物树 + 本站产物，按路径去重 */
function sourceFiles(): FlowSource[] {
  const merged = new Map<string, FlowSource>()
  for (const node of leavesOf(sandbox.tree)) {
    merged.set(node.path, { path: node.path, name: node.name, size: node.size })
  }
  for (const file of workspaceFiles.value) {
    if (!merged.has(file.path)) merged.set(file.path, file)
  }
  return [...merged.values()]
}

async function rebuild(): Promise<void> {
  /* 本站产物清单先就位：源文件合并要它，否则编辑器里跑出来的产物一律算「未生成」 */
  await ensureWorkspaceFiles()
  const files = sourceFiles()
  if (!files.length) {
    graph.value = null
    return
  }
  const py = files.filter((node) => /\.py$/i.test(node.name))
  loading.value = true
  try {
    await loadCodeTexts(py)
    const codes: FlowCode[] = py
      .filter((node) => typeof codeTexts.value[node.path] === 'string')
      .map((node) => {
        const meta = metaByName.value.get(node.name)
        return {
          path: node.path,
          rel: stripRoot(node.path, artifactRoot.value),
          name: node.name,
          text: codeTexts.value[node.path],
          title: meta?.title,
          note: meta?.note,
        }
      })
    const order = [...metaByName.value.values()]
      .sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0))
      .map((item) => item.name)
    graph.value = buildFlow(files, codes, artifactRoot.value, order, caseDatasets.value)
  } finally {
    loading.value = false
  }
}

/** 手动拉一次：产物刚跑完就想看见，不该等轮询 */
async function refreshAll(): Promise<void> {
  if (refreshing.value) return
  refreshing.value = true
  try {
    await Promise.all([sandbox.refreshTree(), ensureWorkspaceFiles(true)])
    tried.value = new Set()
    codeTexts.value = {}
    await rebuild()
  } finally {
    refreshing.value = false
  }
}
defineExpose({ refresh: refreshAll })

watch(
  () => [sandbox.tree, sandbox.sessionId, sandbox.problemId, workspaceFiles.value, caseDatasets.value] as const,
  () => void rebuild(),
  { immediate: true, deep: false },
)

/* ── 交互 ─────────────────────────────────────────────────────── */

const activeStep = ref('')

/** 会话产物树里的名字索引 —— 用来判断一个文件是「会话产物」还是「本站产物」 */
const sessionIndex = computed(() => {
  const byPath = new Set<string>()
  const byName = new Set<string>()
  for (const node of leavesOf(sandbox.tree)) {
    byPath.add(node.path)
    byName.add(node.name)
  }
  return { byPath, byName }
})

function inSession(file: FlowFile): boolean {
  return sessionIndex.value.byPath.has(file.path) || sessionIndex.value.byName.has(file.name)
}

function workspaceOf(file: FlowFile): { path: string; name: string } | null {
  return (
    workspaceFiles.value.find((item) => item.path === file.path) ??
    workspaceFiles.value.find((item) => item.name === file.name) ??
    null
  )
}

function open(file: FlowFile): void {
  openHint.value = ''
  /* 案例附件不在产物树里，也不在本站产物里，走它自己的下载地址 */
  if (file.state === 'attachment') {
    if (file.url) window.open(file.url, '_blank', 'noopener')
    else openHint.value = `「${file.name}」是案例附件，但案例里没有配下载地址。`
    return
  }
  if (!file.exists) {
    openHint.value = `「${file.name}」还没生成 —— 先跑前面那一步。`
    return
  }

  const leaves = leavesOf(sandbox.tree)
  /* 先后端原始路径，再按文件名兜底 —— 本站产物的路径没有 artifacts/ 前缀，
     和会话产物树对不上 key，但同名文件就是同一个东西 */
  const node = leaves.find((item) => item.path === file.path) ?? leaves.find((item) => item.name === file.name)
  if (node) {
    activeStep.value = ''
    void sandbox.openFile(node)
    return
  }

  /* 只存在本站（编辑器里跑出来的）：交给父级用「本站产物」的预览打开。
     早先这里只弹一句「请用上方本站产物打开」，等于点了没反应（2026-10-28）。 */
  const ws = workspaceOf(file)
  if (ws) {
    emit('openWorkspace', ws.path)
    return
  }
  openHint.value = `「${file.name}」既不在会话产物里，也没存到本站 —— 重跑这一步再看看。`
}

function openCode(code: FlowCode): void {
  const leaves = leavesOf(sandbox.tree)
  const node = leaves.find((item) => item.path === code.path) ?? leaves.find((item) => item.name === code.name)
  activeStep.value = activeStep.value === code.path ? '' : code.path
  if (node) void sandbox.openFile(node)
}

function iconOf(name: string) {
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
  if (['csv', 'tsv', 'xlsx', 'xls'].includes(ext)) return Grid
  if (['png', 'jpg', 'jpeg', 'svg', 'pdf'].includes(ext)) return Picture
  if (['json', 'pkl'].includes(ext)) return Tickets
  return Document
}

function chipClass(file: FlowFile): Record<string, boolean> {
  const ext = file.name.slice(file.name.lastIndexOf('.') + 1).toLowerCase()
  return {
    missing: file.state === 'pending',
    attached: file.state === 'attachment',
    img: ['png', 'jpg', 'jpeg', 'svg'].includes(ext),
    table: ['xlsx', 'xls', 'csv', 'tsv'].includes(ext),
    selected: sandbox.selectedPath === file.path,
  }
}

/** 三种身份三套说法，模板里就不用塞三层三元了 */
function chipTitle(file: FlowFile): string {
  if (file.state === 'attachment') {
    return file.url
      ? `${file.rel}｜案例附件，点击下载`
      : `${file.rel}｜案例附件（案例里没配下载地址）`
  }
  if (file.state === 'pending') return `${file.name} 还没生成，先跑前面那一步`
  return inSession(file) ? `${file.rel}｜点击预览` : `${file.rel}｜已存到本站产物，点击预览`
}

/** chip 右侧的小标：已生成给体积，附件给「附件」，未生成给「未生成」 */
function chipTag(file: FlowFile): string {
  if (file.state === 'pending') return '未生成'
  if (file.state === 'attachment') return '附件'
  return file.size != null ? fmtSize(file.size) : ''
}

function fmtSize(bytes?: number): string {
  if (bytes == null) return ''
  if (bytes < 1024) return `${bytes}B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}K`
  return `${(bytes / 1024 / 1024).toFixed(1)}M`
}
</script>

<style scoped lang="scss">
.flow {
  height: 100%;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 12px 12px 22px;
}

.flow-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-height: 200px;
  padding: 28px 20px;
  text-align: center;
  color: var(--c-muted);
  font-size: 12.5px;

  > .el-icon {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    border-radius: var(--radius);
    background: var(--c-primary-soft);
    color: var(--c-primary-ink);
    font-size: 22px;
  }

  strong {
    color: var(--c-ink);
    font-size: 14px;
    font-weight: 600;
  }

  p {
    margin: 0;
    max-width: 360px;
    line-height: 1.7;
  }
}

.indeterminate-bar {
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
    animation: flow-load-slide 1.15s ease-in-out infinite;
  }
}

@keyframes flow-load-slide {
  0% { transform: translateX(-100%); }
  100% { transform: translateX(260%); }
}

.flow-lead {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0 0 11px;
  padding-left: 2px;
  color: var(--c-muted);
  font-size: 12px;
}

.flow-hint-line {
  margin: 0 0 10px;
  padding: 6px 10px;
  border-radius: var(--radius-sm);
  background: var(--c-primary-soft);
  color: var(--c-primary-ink);
  font-size: 12.5px;
  line-height: 1.6;
}

.fnode {
  border: 1px solid var(--c-line);
  border-radius: var(--radius);
  background: var(--c-surface);
  box-shadow: var(--shadow-sm);
  overflow: hidden;
  transition: border-color 0.16s ease, box-shadow 0.16s ease;

  &.step:hover {
    border-color: var(--c-line-strong);
  }

  &.source {
    border-color: var(--c-line-strong);
    background: var(--c-bg);
  }

  &.final {
    border-color: var(--c-primary);
    background: var(--c-primary-soft);
  }

  &.step.on {
    border-color: var(--c-primary);
    box-shadow: 0 0 0 2px rgba(18, 165, 148, 0.16), var(--shadow-sm);
  }
}

.fnode-h {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 9px 12px;
  border-bottom: 1px dashed var(--c-line);
  font-size: 13px;
  min-width: 0;

  b {
    color: var(--c-ink);
    font-size: 14px;
  }

  .dim {
    color: var(--c-muted);
    font-size: 12px;
  }

  .grow {
    flex: 1;
  }
}

.badge {
  flex: none;
  padding: 0 8px;
  border-radius: 999px;
  background: var(--c-line-strong);
  color: var(--c-ink-2);
  font-size: 11.5px;
  font-weight: 700;
  line-height: 20px;

  &.step-no {
    background: var(--c-primary);
    color: #fff;
    font-variant-numeric: tabular-nums;
  }

  &.final-badge {
    background: var(--c-primary-ink);
    color: #fff;
  }
}

.step-title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 100%;
}

.step-note {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--c-muted);
  font-size: 12px;
  max-width: 34%;
}

.code-btn {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: min(45%, 360px);
  padding: 2px 9px;
  border: 1px solid var(--c-line-strong);
  border-radius: 999px;
  background: var(--c-surface);
  color: var(--c-primary-ink);
  font-size: 12px;
  cursor: pointer;

  &:hover {
    border-color: var(--c-primary);
    background: var(--c-primary-soft);
  }

  .code-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.io {
  padding: 9px 12px 11px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.io-row {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  min-width: 0;
}

.io-tag {
  flex: none;
  width: 34px;
  margin-top: 2px;
  text-align: center;
  border-radius: var(--radius-sm);
  font-size: 11.5px;
  font-weight: 700;
  line-height: 20px;

  &.in {
    background: var(--c-bg);
    color: var(--c-ink-2);
    border: 1px solid var(--c-line-strong);
  }

  &.out {
    background: var(--c-primary-soft);
    color: var(--c-primary-ink);
    border: 1px solid var(--c-primary);
  }
}

.analysis-note { margin: 8px 12px 0; color: var(--c-muted); font-size: 12px; line-height: 1.6; summary { cursor: pointer; } p { margin: 4px 0; } }

.io-none {
  color: var(--c-muted);
  font-size: 12px;
  line-height: 24px;
}

.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
  padding: 2px;
}

.chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  padding: 3px 10px;
  border: 1px solid var(--c-line);
  border-radius: 999px;
  background: var(--c-surface);
  color: var(--c-ink-2);
  font-size: 13px;
  cursor: pointer;
  transition: border-color 0.12s ease, color 0.12s ease, background 0.12s ease;

  &:hover {
    border-color: var(--c-primary);
    color: var(--c-primary-ink);
    background: var(--c-primary-soft);
  }

  &:focus-visible {
    outline: 2px solid var(--c-primary);
    outline-offset: 1px;
  }

  &.selected {
    border-color: var(--c-primary);
    background: var(--c-primary-soft);
    color: var(--c-primary-ink);
    font-weight: 600;
  }

  &.table {
    border-color: var(--c-line-strong);

    .chip-ico {
      color: var(--c-primary-ink);
    }
  }

  &.img {
    border-color: color-mix(in srgb, var(--c-blue-light) 45%, var(--c-line));

    .chip-ico {
      color: var(--c-blue);
    }
  }

  &.missing {
    border-color: var(--c-line-strong);
    border-style: dashed;
    color: var(--c-muted);
    background: transparent;
    opacity: 0.72;
    cursor: default;

    .chip-ico {
      color: var(--c-muted);
    }

    &:hover {
      border-color: var(--c-line-strong);
      background: transparent;
      color: var(--c-muted);
    }
  }

  /* 案例附件 ≠ 未生成：它是现成的输入，只是不在产物树里 */
  &.attached {
    border-color: var(--c-primary);
    color: var(--c-primary-ink);
    background: var(--c-primary-soft);

    .chip-miss {
      color: var(--c-primary-ink);
      opacity: 0.8;
    }
  }

  .chip-ico {
    width: 14px;
    height: 14px;
    flex: none;
    color: var(--c-muted);
  }

  .chip-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 230px;
  }

  .chip-size,
  .chip-miss {
    flex: none;
    color: var(--c-muted);
    font-size: 11.5px;
  }
  .chip-miss { padding-left: 6px; border-left: 1px solid var(--c-line); }
}

.code-btn { transition: background .16s, color .16s, border-color .16s; }
.code-btn:focus-visible, .analysis-note summary:focus-visible { outline: 2px solid var(--c-primary); outline-offset: 2px; }
@media (prefers-reduced-motion: no-preference) {
  .flow-canvas { animation: flow-in .18s ease both; }
  .chip, .code-btn { transition: background .16s, color .16s, border-color .16s, transform .16s; }
  .chip:not(.missing):active, .code-btn:active { transform: scale(.98); }
}
@keyframes flow-in { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }

/* 竖向流程箭头：青绿渐变连线 + 清晰箭头，突出步骤流向 */
.farrow {
  display: flex;
  justify-content: center;
  height: 24px;
  padding: 2px 0;

  span {
    position: relative;
    width: 2px;
    border-radius: 1px;
    background: linear-gradient(to bottom, var(--c-line-strong), var(--c-primary));

    &::after {
      content: '';
      position: absolute;
      left: -3px;
      bottom: 0;
      width: 8px;
      height: 8px;
      border-right: 2px solid var(--c-primary);
      border-bottom: 2px solid var(--c-primary);
      transform: rotate(45deg);
    }
  }
}

@media (max-width: 620px) {
  .step-title { flex-basis: calc(100% - 40px); }
  .code-btn { max-width: 100%; margin-left: 0; }
  .fnode-h .grow { display: none; }
  .step-note { display: none; }
  .chip .chip-name { max-width: 120px; }
}

@media (prefers-reduced-motion: reduce) {
  .chip, .fnode { transition: none; }
  .indeterminate-bar span { animation: none; }
}
</style>
