<template>
  <section class="editor-view">
    <header class="ide-toolbar">
      <div class="ide-title"><el-icon><Monitor /></el-icon><strong>解题工作空间</strong><span class="session-tag">{{ sandbox.isMock ? '演示文件' : '当前会话' }}</span></div>
      <div class="toolbar-actions">
        <span class="interpreter" :class="{ ready: pythonVersion }" :title="runtimeStatus"><span class="status-dot" />Python {{ pythonVersion || '3.11' }}</span>
        <!-- 本站产物：产物改存平台后，这里要能看见存了什么（2026-10-27） -->
        <button class="tool-button" :class="{ 'target-on': !!localTarget }" :disabled="busy" :title="workspaceHint" @click="openWorkspace"><el-icon><FolderOpened /></el-icon><span>本站产物</span></button>
        <button class="tool-button" :disabled="busy || sandbox.treeLoading" title="刷新智能体生成的文件" @click="sandbox.refreshTree()"><el-icon><Refresh /></el-icon><span>刷新</span></button>
        <button class="tool-button" :disabled="!editable || !sandbox.dirty || sandbox.saving || busy" title="保存 Ctrl+S" @click="askSave"><el-icon><DocumentChecked /></el-icon><span>保存</span></button>
        <button v-if="busy" class="tool-button stop" @click="stopRun"><el-icon><VideoPause /></el-icon>停止</button>
        <button v-else class="tool-button primary" :disabled="!editable || !canRun" title="运行 Ctrl+Enter" @click="run"><el-icon><VideoPlay /></el-icon>运行文件</button>
      </div>
    </header>
    <div v-if="handoff" class="handoff"><el-icon><Connection /></el-icon>{{ handoff.qLabel }}<span>{{ handoff.codeName }}</span><span class="dim">{{ handoff.source === 'case' ? '案例代码已打开 · 本页草稿' : '打开代码后即可运行' }}</span><RouterLink :to="handoff.source === 'case' ? (handoff.protoId ? '/p/' + handoff.protoId : '/') : '/work'">{{ handoff.source === 'case' ? '返回案例' : '返回对话' }}</RouterLink></div>
    <!-- 案例带来的赛题数据：不下载就不知道代码在找什么文件（2026-10-23） -->
    <CaseDataBar v-if="handoff?.dataFiles?.length" :files="handoff.dataFiles" />
    <div class="ide-body">
      <IdeSplit direction="horizontal" :initial="23" :min="16" :max="48" storage-key="smyy.ide.solution-width" label="调整文件区宽度">
        <template #first>
          <aside class="project-panel">
            <div class="panel-heading"><el-icon><Document /></el-icon><strong>问题代码</strong><span class="count" title="Python 代码文件数">{{ solutionFiles.length }}</span></div>
            <p class="solution-caption">{{ hasDraft ? '案例代码 · 本页草稿，点开即可运行' : '每个问题的 Python 解题代码' }}</p>
            <div v-if="sandbox.treeError && !solutionFiles.length" class="panel-empty error" role="alert">{{ sandbox.treeError }}<button class="tool-button" @click="sandbox.refreshTree()">重试</button></div>
            <div v-else-if="!solutionFiles.length" class="panel-empty">{{ sandbox.treeLoading ? '正在同步代码' : '等待生成解题代码' }}<small>智能体生成的 Python 代码会显示在这里</small></div>
            <div v-else class="solution-list" aria-label="问题解题代码">
              <TransitionGroup name="file">
                <section v-for="group in solutionGroups" :key="group.key" class="question-group">
                  <div class="question-label"><span>{{ group.label }}</span><span v-if="group.files.length > 1" class="question-count">{{ group.files.length }} 份代码</span></div>
                  <button v-for="file in group.files" :key="file.path" class="solution-choice" :class="{ selected: file.path === sandbox.selectedPath }" :title="file.path" :aria-label="file.name" :aria-current="file.path === sandbox.selectedPath ? 'true' : undefined" :disabled="busy || sandbox.saving" @click="pick(file)">
                    <span class="python-mark"><el-icon><Document /></el-icon></span><span class="solution-name">{{ file.name }}</span><span v-if="file.path === sandbox.selectedPath && sandbox.dirty" class="dirty-dot" /><el-icon v-else-if="file.path === sandbox.selectedPath" class="selected-mark"><Right /></el-icon>
                  </button>
                </section>
              </TransitionGroup>
            </div>
            <div class="project-footer"><el-icon><Connection /></el-icon><span>代码生成后自动同步</span></div>
          </aside>
        </template>
        <template #second>
          <IdeSplit direction="vertical" :initial="66" :min="28" :max="82" storage-key="smyy.ide.editor-height" label="调整编辑区和终端高度">
            <template #first>
              <div class="editor-panel">
                <div class="editor-tab"><el-icon><Document /></el-icon><span>{{ currentName || '编辑器' }}</span><span v-if="sandbox.dirty" class="dirty-dot" title="未保存" /><button v-if="sandbox.dirty" class="revert-button" :disabled="busy" @click="revert">还原</button><span class="language-tag">{{ language }}</span></div>
                <div v-if="sandbox.selectedPath && !canRun" class="file-note">{{ whyNotRunnable(sandbox.selectedPath) }}</div>
                <div class="breadcrumb" :title="sandbox.selectedPath">{{ sandbox.selectedPath || '选择问题解题代码' }}</div>
                <Transition name="pane" mode="out-in">
                  <div v-if="!sandbox.selectedPath" key="welcome" class="editor-welcome"><el-icon><Monitor /></el-icon><h2>打开代码 开始求解</h2><p>左侧是智能体生成的逐问解题代码</p><p>选择 Python 文件 运行并查看结果</p><div><kbd>Ctrl</kbd> + <kbd>Enter</kbd><span>运行</span><kbd>Ctrl</kbd> + <kbd>S</kbd><span>保存</span></div></div>
                  <div v-else-if="sandbox.contentLoading" key="loading" class="panel-empty">正在打开文件</div>
                  <div v-else-if="sandbox.contentError" key="error" class="panel-empty error" role="alert">{{ sandbox.contentError }}<button class="tool-button" @click="retryOpen">重试</button></div>
                  <div v-else-if="unreadable" key="binary" class="panel-empty">{{ sandbox.content?.reason || '此文件不支持文本编辑' }}</div>
                  <CodeEditor v-else :key="sandbox.selectedPath" :model-value="sandbox.content?.content ?? ''" :path="sandbox.selectedPath" :readonly="busy || sandbox.saving" @update:model-value="sandbox.editContent" @run="run" @save="askSave" @cursor="(line, column) => cursor = `${line}:${column}`" />
                </Transition>
              </div>
            </template>
            <template #second>
              <section class="terminal-panel">
                <div class="terminal-header"><div class="terminal-tabs" role="tablist" aria-label="终端类型"><button id="output-tab" role="tab" :aria-selected="terminalTab === 'output'" aria-controls="terminal-content" :class="{ active: terminalTab === 'output' }" @click="terminalTab = 'output'"><el-icon><VideoPlay /></el-icon>运行输出</button><button id="console-tab" role="tab" :aria-selected="terminalTab === 'console'" aria-controls="terminal-content" :class="{ active: terminalTab === 'console' }" @click="terminalTab = 'console'"><el-icon><Cpu /></el-icon>Python 控制台</button></div><span v-if="busy" class="terminal-status">{{ runtimeStatus }}</span><button class="icon-button" title="清空终端输出" aria-label="清空终端输出" :disabled="busy" @click="clearOutput"><el-icon><Delete /></el-icon></button></div>
                <div id="terminal-content" ref="terminalEl" class="terminal-content" role="tabpanel" :aria-labelledby="terminalTab === 'output' ? 'output-tab' : 'console-tab'" tabindex="0">
                  <div v-if="!(terminalTab === 'output' ? output : consoleOutput).length" class="terminal-placeholder">{{ terminalTab === 'output' ? '运行结果会显示在这里' : '输入 Python 指令 支持访问当前运行后的变量' }}<span>{{ terminalTab === 'output' ? 'Python 3.11 · Ctrl+Enter 运行当前文件' : '示例 print(1 + 1) · 此处执行 Python 语句' }}</span></div>
                  <pre v-for="(item, index) in terminalTab === 'output' ? output : consoleOutput" :key="index" :class="item.stream">{{ item.text }}</pre>
                </div>
                <form v-if="terminalTab === 'console'" class="console-input" @submit.prevent="runConsole"><label for="python-command">&gt;&gt;&gt;</label><input id="python-command" v-model="command" autocomplete="off" spellcheck="false" placeholder="输入 Python 指令 按 Enter 执行" :disabled="busy" /><button class="icon-button" :disabled="busy || !command.trim()" aria-label="执行 Python 指令"><el-icon><Right /></el-icon></button></form>
                <div v-if="generated.length" class="generated-files"><span>本次生成 · 点一下下载到本机</span><a v-for="file in generated" :key="file.path" :href="file.url" :download="file.path.split('/').pop()"><el-icon><Download /></el-icon>{{ file.path }}</a></div>
              </section>
            </template>
          </IdeSplit>
        </template>
      </IdeSplit>
    </div>
    <footer class="ide-statusbar"><span><span class="status-dot" :class="{ running: busy }" />{{ busy ? '执行中' : '就绪' }}</span><Transition name="pane" mode="out-in"><span :key="msg" class="status-message" role="status">{{ msg || (isPython(sandbox.selectedPath) ? targetHint : '选择文件后编辑运行') }}</span></Transition><span>{{ language }}</span><span>UTF-8</span><span>行 列 {{ cursor }}</span></footer>
    <Transition name="dialog">
      <div v-if="confirming" class="mask" @click.self="closeConfirm"><div class="save-dialog" role="dialog" aria-modal="true" aria-labelledby="save-title" @keydown="onDialogKeydown"><el-icon><DocumentChecked /></el-icon><h2 id="save-title">{{ editingDraft ? '保存到本次沙箱' : '保存到产物目录' }}</h2><p>{{ editingDraft ? '案例代码以本页草稿打开，保存只在本页生效，不写入会话产物' : '将覆盖智能体生成的原始文件' }}</p><code>{{ sandbox.selectedPath }}</code><div class="dialog-actions"><button ref="cancelButton" class="tool-button" @click="closeConfirm">取消</button><button class="tool-button primary" @click="doSave">确认保存</button></div></div></div>
    </Transition>
    <WorkspacePanel
      :open="workspaceOpen"
      :proto-id="handoff?.protoId"
      :case-name="handoff?.caseTitle || caseName"
      :local-enabled="canWriteLocalFolder"
      :local-root-name="localTarget?.root.name"
      @close="workspaceOpen = false"
      @local="onWorkspaceLocal"
      @cleared="onWorkspaceCleared"
    />
    <RunTargetDialog
      :open="targetOpen"
      :case-name="caseName"
      :root-name="localTarget?.root.name"
      :last-root-name="localTarget?.root.name ?? lastRootName"
      :data-count="handoff?.dataFiles?.length ?? 0"
      @close="targetOpen = false"
      @picked="onTargetPicked"
      @last="onTargetLast"
      @off="onLocalOff"
    />
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { ElIcon } from 'element-plus'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import { Connection, Cpu, Delete, Document, DocumentChecked, Download, FolderOpened, Monitor, Refresh, Right, VideoPause, VideoPlay } from '@element-plus/icons-vue'
import CaseDataBar from '@/components/sandbox/CaseDataBar.vue'
import CodeEditor from '@/components/sandbox/CodeEditor.vue'
import IdeSplit from '@/components/sandbox/IdeSplit.vue'
import { isRunnable, whyNotRunnable } from '@/engine/runnable'
import { PythonRunner, type PythonFile, type PythonOutputFile } from '@/engine/pythonRunner'
import { flattenArtifacts, pythonSnapshot } from '@/engine/pythonWorkspace'
import { fetchArtifactBytes } from '@/api/artifact'
import { AGENT_ID } from '@/config'
import { mockArtifactContent } from '@/data/mockSandbox'
import { requestFor } from '@/data/runHandoff'
import RunTargetDialog from '@/components/sandbox/RunTargetDialog.vue'
import WorkspacePanel from '@/components/sandbox/WorkspacePanel.vue'
import {
  caseFolderName,
  ensurePermission,
  openCaseTree,
  readTree,
  recallRoot,
  setCurrentTarget,
  supportsLocalFolder,
  writeAll,
  type LocalTarget,
} from '@/engine/localFolder'
import { sandboxWorkspaceApi, WORKSPACE_MAX_FILE_BYTES } from '@/api/sandboxWorkspace'
import { useProblemSessionStore } from '@/stores/problemSession'
import { useSandboxStore } from '@/stores/sandbox'
import type { ArtifactNode } from '@/types/sandbox'
const props = defineProps<{ problemId: string }>()
const sandbox = useSandboxStore()
const ps = useProblemSessionStore()
const msg = ref('')
const confirming = ref(false)
const cancelButton = ref<HTMLButtonElement>()
let dialogTrigger: HTMLElement | null = null
const cursor = ref('1:1')
const pythonBusy = ref(false)
const busy = computed(() => pythonBusy.value || sandbox.isRunning)
const pythonVersion = ref('')
const runtimeStatus = ref('Python 3.11 尚未初始化')
const terminalTab = ref<'output' | 'console'>('output')
const terminalEl = ref<HTMLElement>()
const command = ref('')
let outputTarget: 'output' | 'console' = 'output'
type OutputLine = { stream: 'stdout' | 'stderr' | 'system'; text: string }
const output = ref<OutputLine[]>([])
const consoleOutput = ref<OutputLine[]>([])
const generated = ref<Array<{ path: string; url: string }>>([])
const handoff = computed(() => requestFor(props.problemId))
/* ── 产物落地目标 ─────────────────────────────────────────────────
   产物默认存平台（后端 /api/smyy/sandbox/**），任何浏览器都能跨步骤传递。
   「顺带存本机」是可选项，只有 Chromium + https 才有 File System Access。
   所以运行**不再被任何弹窗拦**：直接跑，产物存本站；本机副本要不要开，
   是用户在「本站产物」面板里自己决定的事，跟「能不能运行」无关。 */
const canWriteLocalFolder = supportsLocalFolder()
const targetOpen = ref(false)
/** 本站产物面板（列表 / 下载 / 清空）—— 产物改存平台后的主要出口 */
const workspaceOpen = ref(false)
const localTarget = ref<LocalTarget | null>(null)
/** 上次授权过的根目录句柄（从 IndexedDB 取回，权限可能已过期，用前要再确认） */
const recalledRoot = ref<FileSystemDirectoryHandle | null>(null)
const lastRootName = ref('')
const caseName = computed(() => caseFolderName(handoff.value?.caseTitle, handoff.value?.sandboxId ?? '数模演易'))
/** 顶栏「本站产物」按钮的提示：产物主存平台，本机那份只是可选副本 */
const workspaceHint = computed(() =>
  localTarget.value
    ? `查看 / 下载 / 清空本站产物（另有一份同步到「${lastRootName.value || localTarget.value.root.name} / ${localTarget.value.caseName}」）`
    : '查看 / 下载 / 清空本站产物',
)
const targetHint = computed(() =>
  localTarget.value
    ? `产物存本站，同时同步一份到「${lastRootName.value || localTarget.value.root.name} / ${localTarget.value.caseName} / output」`
    : '产物存在本站，下一次运行会自动读回；要拿到本机就点「本次生成」下载',
)
const files = computed(() => flattenArtifacts(sandbox.tree ?? []))
const isPython = (path: string) => /\.py$/i.test(path)
const canRun = computed(() => isPython(sandbox.selectedPath) || isRunnable(sandbox.selectedPath))
const currentName = computed(() => sandbox.selectedPath.split('/').pop())
const language = computed(() => isPython(sandbox.selectedPath) ? 'Python' : /\.[cm]?js$/i.test(sandbox.selectedPath) ? 'JavaScript' : /\.ts$/i.test(sandbox.selectedPath) ? 'TypeScript' : /\.json$/i.test(sandbox.selectedPath) ? 'JSON' : '文本')
const unreadable = computed(() => sandbox.content != null && sandbox.content.content == null)
const editable = computed(() => !!sandbox.content && sandbox.content.content != null && !sandbox.contentLoading && !sandbox.contentError)
/** 当前打开的是交接过来的草稿（案例代码）—— 保存文案与真实产物要区分开 */
const editingDraft = computed(() => !!sandbox.selectedPath && sandbox.draftContent(sandbox.selectedPath) != null)
/** 这一趟进来是否带了交接代码（决定左侧说明与空态文案） */
const hasDraft = computed(() => Object.keys(sandbox.drafts).length > 0)
// Preserve real filenames and paths; never invent question assignments for unknown names.
// 草稿（交接过来的案例代码）不按扩展名筛：案例里传什么就让它出现在列表里，
// 否则点「在沙箱上运行」进来会是一片空列表，像是没生效。
const solutionFiles = computed(() => files.value.filter(file => file.path === handoff.value?.artifactPath || sandbox.draftContent(file.path) != null || (/\.py$/i.test(file.path) && !/(?:^|\/)(?:__[^/]*|conftest|test_[^/]*|[^/]*_test)\.py$/i.test(file.path))))
function questionNumber(file: ArtifactNode): number | undefined {
  const match = file.path.match(/(?:^|[\/_\-])(?:q|question|problem)[_\-]?(\d+)(?=$|[\/_.\-])/i) ?? file.path.match(/(?:问题|第)[_\-]?(\d+)(?:问|题)?/)
  return match ? Number(match[1]) : undefined
}
const solutionGroups = computed(() => {
  const groups = new Map<string, { key: string; label: string; number: number; files: ArtifactNode[] }>()
  for (const file of solutionFiles.value) {
    const number = questionNumber(file), key = number == null ? 'other' : String(number)
    if (!groups.has(key)) groups.set(key, { key, label: number == null ? '解题代码' : '问题 ' + number, number: number ?? Infinity, files: [] })
    groups.get(key)!.files.push(file)
  }
  return [...groups.values()].sort((a, b) => a.number - b.number).map(group => ({ ...group, files: group.files.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN', { numeric: true })) }))
})
function append(stream: OutputLine['stream'], text: string) {
  const list = outputTarget === 'output' ? output.value : consoleOutput.value
  const last = list.at(-1)
  if (last?.stream === stream) last.text += text
  else list.push({ stream, text })
  void nextTick(() => { const el = terminalEl.value; if (el) el.scrollTop = el.scrollHeight })
}
const runner = new PythonRunner({ output: append, status: text => runtimeStatus.value = text, ready: version => { pythonVersion.value = version; runtimeStatus.value = `Python ${version} 已就绪` } })
let lifecycle = 0
let snapshotController: AbortController | undefined
function clearGenerated() { for (const file of generated.value) URL.revokeObjectURL(file.url); generated.value = [] }
function receiveFiles(files: PythonOutputFile[]) {
  for (const file of files) {
    const previous = generated.value.findIndex(item => item.path === file.path)
    if (previous >= 0) { URL.revokeObjectURL(generated.value[previous].url); generated.value.splice(previous, 1) }
    const bytes = new Uint8Array(file.bytes)
    generated.value.push({ path: file.path, url: URL.createObjectURL(new Blob([bytes])) })
  }
}
async function bind() {
  const generation = ++lifecycle
  stopRun()
  output.value = []; consoleOutput.value = []; clearGenerated()
  const tid = ps.enterProblem(props.problemId)
  if (sandbox.sessionId !== tid) await sandbox.attach(props.problemId, tid)
  else await sandbox.refreshTree()
  if (generation !== lifecycle) return
  /* 交接单带来的代码 —— 案例详情页「代码」里点「在沙箱上运行」时，那批文件不在会话
     产物里（后端也不能新建文件），只能挂成页内草稿。必须在 attach 之后做：attach 会清
     掉上一次交接的草稿。 */
  if (handoff.value?.files?.length) sandbox.adoptDrafts(handoff.value.files)
  // 从产物栏带完整路径进入时，新点的文件优先于沙箱上次保留的选择。
  if (handoff.value?.artifactPath) sandbox.closeFile()
  if (sandbox.selectedPath) {
    const node = files.value.find(file => file.path === sandbox.selectedPath)
    if (node && !sandbox.content) await sandbox.openFile(node)
  } else await autoOpen()
}
async function autoOpen() {
  if (sandbox.selectedPath || sandbox.dirty) return
  const requested = handoff.value?.artifactPath || handoff.value?.codeName
  const codes = solutionFiles.value
  const exact = files.value.find(file => file.path === requested)
  if (handoff.value?.artifactPath && !exact) {
    msg.value = '未找到指定代码文件 请刷新产物后重试'
    return
  }
  const node = exact ?? codes.find(file => file.name === requested || file.path.endsWith('/' + requested)) ?? [...codes].sort((a, b) => Number(isPython(b.path)) - Number(isPython(a.path)) || (b.updatedAt ?? 0) - (a.updatedAt ?? 0))[0]
  if (node) await sandbox.openFile(node)
}
function pick(node: ArtifactNode) {
  if (node.path === sandbox.selectedPath || sandbox.saving || busy.value) return
  if (sandbox.dirty && !window.confirm('当前文件有未保存的修改 确定放弃修改并切换文件吗')) return
  cursor.value = '1:1'
  void sandbox.openFile(node)
}
function retryOpen() { const node = files.value.find(file => file.path === sandbox.selectedPath); if (node) void sandbox.openFile(node) }
function openWorkspace(): void {
  if (busy.value) return
  workspaceOpen.value = true
}

/** 面板里点「本机副本设置」：先收面板再开弹窗，避免两层遮罩叠在一起 */
function onWorkspaceLocal(): void {
  workspaceOpen.value = false
  targetOpen.value = true
}

/**
 * 产物被清空。沙箱内存里的东西不跟着删 —— 那是本次运行的产物，
 * 用户可能只是想清掉平台上的历史，不该顺手把他眼前的结果也弄没。
 */
function onWorkspaceCleared(count: number): void {
  msg.value = count > 0 ? `已清空本站的 ${count} 个产物` : '本站没有可清空的产物'
}

/** 用户在弹窗里选好了文件夹（句柄已授权、已记住）。只记设置，不触发运行 —— 这里不是运行的必经步骤。 */
function onTargetPicked(target: LocalTarget): void {
  localTarget.value = { root: target.root, caseName: caseName.value }
  lastRootName.value = target.root.name
  setCurrentTarget(localTarget.value)
  targetOpen.value = false
  msg.value = `已开启本机副本：${target.root.name} / ${localTarget.value.caseName}，下次运行会同步一份到这里`
}

/** 复用上次那个文件夹；句柄刷新后权限可能是 prompt，这里补一次申请 */
async function onTargetLast(): Promise<void> {
  const handle = localTarget.value?.root ?? recalledRoot.value
  if (!handle) { targetOpen.value = false; return }
  try {
    if (!(await ensurePermission(handle))) throw new Error('浏览器没有放行这个文件夹')
    localTarget.value = { root: handle, caseName: caseName.value }
    lastRootName.value = handle.name
    setCurrentTarget(localTarget.value)
    targetOpen.value = false
    msg.value = `已开启本机副本：${handle.name} / ${localTarget.value.caseName}，下次运行会同步一份到这里`
  } catch (error) {
    msg.value = `上次的文件夹需要重新授权：${error instanceof Error ? error.message : '未知错误'}`
  }
}

/** 关闭本机副本：以后产物只存本站 */
function onLocalOff(): void {
  localTarget.value = null
  setCurrentTarget(null)
  targetOpen.value = false
  msg.value = '已关闭本机副本，产物只存本站；要带走文件点「本次生成」或「本站产物」里下载'
}
async function run() {
  if (busy.value || !editable.value || !canRun.value) return
  const code = sandbox.content?.content ?? '', path = sandbox.selectedPath, session = sandbox.sessionId, generation = lifecycle
  terminalTab.value = 'output'; outputTarget = 'output'; output.value = []; clearGenerated()
  append('system', `${isPython(path) ? 'python' : 'run'} ${path}\n`)
  msg.value = sandbox.dirty ? '正在运行编辑器内容 修改尚未保存' : ''
  if (!isPython(path)) {
    await sandbox.runFile(code, path)
    if (generation !== lifecycle) return
    const result = sandbox.latestExec
    if (result) { append('stdout', result.stdout); append('stderr', result.stderr); append('system', `\n进程结束 退出码 ${result.exitCode ?? '未知'} · ${result.elapsedMs ?? 0} ms\n`) }
    else if (sandbox.runError) append('stderr', sandbox.runError)
    return
  }
  /* 直接跑。产物存本站的路径不依赖任何选择，没必要为了「放哪儿」拦一次运行。 */
  await executeRun(code, path, session, generation)
}

/**
 * 运行执行体。
 *
 * 本机副本是唯一的分支差异：开了就运行前把本机 data/ 装进工作区、运行后多写一份 output/，
 * 没开就只有平台那一份。两条路的产物都会存到本站，跨步骤传递不受本机开关影响。
 */
async function executeRun(code: string, path: string, session: string, generation: number): Promise<void> {
  pythonBusy.value = true
  snapshotController = new AbortController()
  const signal = snapshotController.signal
  let tree: Awaited<ReturnType<typeof openCaseTree>> | null = null
  try {
    if (localTarget.value) {
      try {
        if (!(await ensurePermission(localTarget.value.root))) throw new Error('没有拿到文件夹读写权限')
        tree = await openCaseTree(localTarget.value)
        append('system', `产物目录：${lastRootName.value || localTarget.value.root.name} / ${localTarget.value.caseName} /\n`)
      } catch (error) {
        localTarget.value = null
        append('system', `\n本机副本这次写不了（${error instanceof Error ? error.message : '授权已失效'}），本次只存本站。要重新开启，点顶部「本站产物」→「本机副本设置」。\n`)
      }
    }
    const snapshot = await pythonSnapshot(files.value, path, code, async node => {
      if (signal.aborted) throw new Error('已取消运行')
      /* 交接过来的草稿文件在后端不存在，先查本地那一份，别去发一个注定 404 的请求 */
      const draft = sandbox.draftContent(node.path)
      if (draft != null) return draft
      if (sandbox.isMock) return mockArtifactContent(node.path).content
      const bytes = await fetchArtifactBytes(AGENT_ID, session, node.path, signal)
      return /\.(py|csv|tsv|txt|json|ya?ml|md|js|ts)$/i.test(node.path) ? new TextDecoder('utf-8', { fatal: true }).decode(bytes) : bytes
    })
    if (signal.aborted || generation !== lifecycle) return
    await loadCaseData(snapshot, signal, tree?.dataDir ?? null)
    if (signal.aborted || generation !== lifecycle) return
    await loadPrevOutput(snapshot, tree?.outputDir ?? null, signal)
    const result = await runner.run(code, path, snapshot, { localDir: localTarget.value?.caseName })
    if (generation !== lifecycle) return
    receiveFiles(result.files)
    append('system', `\n进程结束 退出码 ${result.exitCode} · ${result.elapsedMs} ms\n`)
    append('system', await landOutputs(result.files, tree?.outputDir ?? null))
  } catch (error) { if (generation === lifecycle) append('stderr', `${error instanceof Error ? error.message : error}\n`) }
  finally { if (generation === lifecycle) { pythonBusy.value = false; snapshotController = undefined; runtimeStatus.value = '就绪' } }
}

/**
 * 产物落地：先存平台，再顺带写本机。
 *
 * 顺序不能反 —— 存平台是「下一次运行能读到」的依据，跨步骤传递全靠它；
 * 写本机只是给 Chromium + https 用户的一份本地副本，失败也不影响主流程。
 * 所以这里刻意不抛错，把每种结果都翻成用户看得懂的一句话。
 */
async function landOutputs(files: PythonOutputFile[], outputDir: FileSystemDirectoryHandle | null): Promise<string> {
  if (!files.length) return ''
  const list = files.map(file => file.path).join('、')
  const lines = [`本次生成 ${files.length} 个文件：${list}`]

  const protoId = handoff.value?.protoId
  if (protoId) {
    let uploaded = 0
    const failed: string[] = []
    for (const file of files) {
      try {
        await sandboxWorkspaceApi.upload(protoId, file.path, new Uint8Array(file.bytes))
        uploaded += 1
      } catch (error) {
        failed.push(file.path)
        if (import.meta.env.DEV) console.warn('[sandbox] 产物上传失败', file.path, error)
      }
    }
    if (uploaded === files.length) {
      lines.push('已保存到本站，下一步运行会自动读回这些文件。')
    } else if (uploaded > 0) {
      lines.push(`已保存 ${uploaded} 个到本站，${failed.length} 个没存上（${failed.join('、')}）；没存上的下一步读不到。`)
    } else {
      lines.push('没能保存到本站（多半是未登录或超过存储上限），下一步会从空白工作区开始；产物仍可点下方「本次生成」下载。')
    }
  } else {
    lines.push('这个页面没有关联案例，产物只在本次会话里；可点下方「本次生成」下载。')
  }

  if (outputDir) {
    try {
      const written = await writeAll(
        outputDir,
        files.map(file => ({ path: file.path.replace(/^output\//, ''), bytes: new Uint8Array(file.bytes) })),
      )
      lines.push(`另外写入了你电脑的「${lastRootName.value || '所选文件夹'} / ${localTarget.value?.caseName ?? caseName.value} / output /」：${written.join('、')}`)
    } catch (error) {
      lines.push(`写入本机失败（${error instanceof Error ? error.message : '未知错误'}），不影响上面那一步。`)
    }
  }
  return lines.join('\n') + '\n'
}
/**
 * 把上一轮产物装回工作区（跨步骤传递的关键）。
 *
 * 16 步案例里，第 2 步读的是第 1 步写出的中间文件。沙箱每次运行都会清空工作区，
 * 产物过去只活在内存里，于是第 2 步必然 FileNotFound。
 *
 * 两个来源，优先级从高到低：
 *   1. 用户本机 output/ —— 他可能手动改过产物，本机那份更权威（仅 Chromium + https 有）；
 *   2. 平台工作区 —— 上次运行自动存到服务端的那一份，任何浏览器都有。
 * 平台那份是主力：没有本机文件夹的环境（手机 / Firefox / http）全靠它。
 */
async function loadPrevOutput(
  snapshot: PythonFile[],
  outputDir: FileSystemDirectoryHandle | null,
  signal: AbortSignal,
): Promise<void> {
  const existing = new Set(snapshot.map(file => file.path))
  let total = snapshot.reduce(
    (sum, file) => sum + (typeof file.content === 'string' ? file.content.length : file.content.byteLength),
    0,
  )
  const take = (path: string, bytes: Uint8Array): boolean => {
    if (existing.has(path)) return false
    if (bytes.byteLength > WORKSPACE_MAX_FILE_BYTES || total + bytes.byteLength > 32 * 1024 * 1024) return false
    total += bytes.byteLength
    snapshot.push({ path, content: bytes })
    existing.add(path)
    return true
  }

  let fromHost = 0
  if (outputDir) {
    try {
      for (const file of await readTree(outputDir)) {
        if (take(`output/${file.path}`, file.bytes)) fromHost += 1
      }
    } catch (error) {
      append('system', `\n读取本机 output/ 失败：${error instanceof Error ? error.message : '未知错误'}\n`)
    }
  }

  let fromServer = 0
  const protoId = handoff.value?.protoId
  if (protoId) {
    try {
      const list = await sandboxWorkspaceApi.list(protoId, signal)
      for (const file of list.files) {
        if (signal.aborted) return
        if (existing.has(file.path) || file.size > WORKSPACE_MAX_FILE_BYTES) continue
        const bytes = await sandboxWorkspaceApi.download(protoId, file.path, signal)
        if (take(file.path, bytes)) fromServer += 1
      }
    } catch (error) {
      /* 未登录、或这个案例还没有历史产物 —— 都是正常情况，不打扰用户 */
      if (import.meta.env.DEV) console.warn('[sandbox] 读取平台产物失败', error)
    }
  }

  if (fromServer || fromHost) {
    const parts: string[] = []
    if (fromServer) parts.push(`平台 ${fromServer} 个`)
    if (fromHost) parts.push(`本机 ${fromHost} 个`)
    append('system', `已把上次运行的产物装回工作区（${parts.join('、')}），供后续步骤读取\n`)
  }
}

/**
 * 把赛题数据装进本次运行的虚拟工作区（2026-10-23，含本机目录版本）
 *
 * 案例代码按 `data/附件1.xlsx` 这类相对路径读数据，而这些文件既不在会话产物里、
 * 也传不进后端（后端不能新建文件），唯一能落地的地方就是运行前的文件快照。
 *
 * 两个来源，优先级从高到低：
 *   1. 用户电脑上 `<题目>/data/` 里的文件 —— 他自己替换过的数据必须优先，不能让网站覆盖；
 *   2. 案例随包上架的赛题数据 —— 只在工作区里没有同名文件时补；
 *      如果用户电脑上还没有，顺手写进 `<题目>/data/`，让他本机能看到原始数据。
 */
async function loadCaseData(snapshot: PythonFile[], signal: AbortSignal, dataDir: FileSystemDirectoryHandle | null): Promise<void> {
  const existing = new Set(snapshot.map((f) => f.path))
  const hostNames = new Set<string>()
  let total = snapshot.reduce(
    (sum, f) => sum + (typeof f.content === 'string' ? new TextEncoder().encode(f.content).byteLength : f.content.byteLength),
    0,
  )

  if (dataDir) {
    try {
      const host = await readTree(dataDir)
      let loaded = 0
      for (const file of host) {
        hostNames.add(file.path)
        const path = `data/${file.path}`
        if (existing.has(path)) continue
        if (total + file.bytes.byteLength > 32 * 1024 * 1024) continue
        total += file.bytes.byteLength
        snapshot.push({ path, content: file.bytes })
        existing.add(path)
        loaded += 1
      }
      if (loaded) append('system', `已装入本机 data/ 的 ${loaded} 个文件（同名时以本机为准）\n`)
    } catch (error) {
      append('system', `\n读取本机 data/ 失败：${error instanceof Error ? error.message : '未知错误'}，本次只用网站上的赛题数据。\n`)
    }
  }

  const list = handoff.value?.dataFiles ?? []
  if (!list.length) return
  const skipped: string[] = []
  const toHost: Array<{ path: string; bytes: Uint8Array }> = []
  for (const df of list) {
    const path = `data/${df.name}`
    try {
      const res = await fetch(df.url, { signal })
      if (!res.ok) throw new Error(String(res.status))
      const bytes = new Uint8Array(await res.arrayBuffer())
      /* 与 pythonSnapshot 同一口径：单文件 20MB、整次 32MB，超了就只给下载不给装载 */
      if (bytes.byteLength > 20 * 1024 * 1024 || total + bytes.byteLength > 32 * 1024 * 1024) {
        skipped.push(df.name)
        continue
      }
      if (!existing.has(path)) {
        total += bytes.byteLength
        snapshot.push({ path, content: bytes })
        existing.add(path)
      }
      /* 本机还没有这份数据就补进去 —— 用户下次直接在电脑上看得到原始数据 */
      if (dataDir && !hostNames.has(df.name)) toHost.push({ path: df.name, bytes })
    } catch {
      skipped.push(df.name)
    }
  }
  if (skipped.length) {
    append('system', `\n未装载的数据文件：${skipped.join('、')}（超过浏览器运行上限或读取失败），请先下载到本地。\n`)
  }
  if (dataDir && toHost.length) {
    try {
      await writeAll(dataDir, toHost)
      append('system', `已把 ${toHost.length} 个赛题数据写入本机 data/：${toHost.map(f => f.path).join('、')}\n`)
    } catch (error) {
      append('system', `\n写入本机 data/ 失败：${error instanceof Error ? error.message : '未知错误'}\n`)
    }
  }
}

async function runConsole() {
  const source = command.value.trim()
  if (!source || busy.value) return
  command.value = ''; terminalTab.value = 'console'; outputTarget = 'console'; append('system', `>>> ${source}\n`)
  const generation = lifecycle
  pythonBusy.value = true
  try { const result = await runner.repl(source); if (generation === lifecycle) receiveFiles(result.files) }
  catch (error) { if (generation === lifecycle) append('stderr', `${error instanceof Error ? error.message : error}\n`) }
  finally { if (generation === lifecycle) { pythonBusy.value = false; runtimeStatus.value = '就绪' } }
}
function stopRun() { snapshotController?.abort(); runner.stop(); pythonVersion.value = ''; pythonBusy.value = false; if (sandbox.isRunning) sandbox.stop() }
function clearOutput() { if (terminalTab.value === 'output') output.value = []; else consoleOutput.value = [] }
function askSave() {
  if (!editable.value || !sandbox.dirty || sandbox.saving || busy.value) return
  dialogTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null
  confirming.value = true
  void nextTick(() => cancelButton.value?.focus())
}
function closeConfirm() { confirming.value = false; void nextTick(() => dialogTrigger?.focus()) }
function onDialogKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') { closeConfirm(); return }
  if (event.key !== 'Tab') return
  const buttons = Array.from((event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('button:not(:disabled)'))
  const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
  if (event.shiftKey && index === 0) { event.preventDefault(); buttons.at(-1)?.focus() }
  if (!event.shiftKey && index === buttons.length - 1) { event.preventDefault(); buttons[0]?.focus() }
}
function revert() { sandbox.revertFile(); msg.value = '已恢复到打开文件时的内容' }
async function doSave() { closeConfirm(); const ok = await sandbox.saveFile(); msg.value = ok ? (sandbox.saveNote || '已保存回产物目录') : '保存失败 请检查连接后重试' }
function allowLeave() { if (sandbox.saving) return false; return !sandbox.dirty || window.confirm('当前文件有未保存的修改 确定离开并放弃修改吗') }
onBeforeRouteLeave(allowLeave)
onBeforeRouteUpdate(allowLeave)
function beforeUnload(event: BeforeUnloadEvent) { if (sandbox.dirty || sandbox.saving) { event.preventDefault(); event.returnValue = '' } }
window.addEventListener('beforeunload', beforeUnload)
watch(() => props.problemId, () => void bind(), { immediate: true })
watch(() => files.value.map(file => file.path).join('\n'), () => void autoOpen())
/* 上次选过的文件夹：只把名字取回来给弹窗提示用，句柄留着等用户点「接着用」再申请权限
   —— 权限申请必须发生在用户手势里，挂载时偷偷申请会被浏览器直接拒掉。 */
void recallRoot().then(handle => {
  if (!handle) return
  recalledRoot.value = handle
  lastRootName.value = handle.name
})
onBeforeUnmount(() => { lifecycle++; stopRun(); clearGenerated(); window.removeEventListener('beforeunload', beforeUnload); sandbox.detach() })
</script>

<style scoped lang="scss">
.el-icon { display: inline-flex; align-items: center; justify-content: center; width: 1em; height: 1em; flex-shrink: 0; :deep(svg) { width: 1em; height: 1em; } }
.file-note { padding: 5px 16px; color: var(--c-muted); font-size: 11px; background: var(--c-bg); }
.editor-view { height: 100%; min-height: 0; min-width: 0; display: flex; flex-direction: column; background: var(--c-surface); color: var(--c-ink); --accent: var(--c-primary); font-size: 12px; animation: workspace-in .25s ease both; }
.ide-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 58px; padding: 10px 18px; border-bottom: 1px solid var(--c-line); }
.ide-title, .toolbar-actions, .tool-button, .interpreter, .panel-heading, .editor-tab, .terminal-header, .terminal-tabs, .project-footer, .ide-statusbar, .handoff { display: flex; align-items: center; gap: 8px; }
.ide-title { font-size: 15px; white-space: nowrap; .el-icon { font-size: 19px; color: var(--accent); } }
.session-tag, .count { font-size: 11px; font-weight: 400; border-radius: 4px; background: var(--c-bg); color: var(--c-muted); padding: 3px 6px; }
button, input, a { font: inherit; }
button { cursor: pointer; }
button, a { transition: background .16s, color .16s, border-color .16s, transform .16s, box-shadow .16s; }
button:hover:not(:disabled) { transform: translateY(-1px); }
button:active:not(:disabled) { transform: scale(.97); }
button:disabled { opacity: .45; cursor: not-allowed; }
button:focus-visible, a:focus-visible, input:focus-visible { outline: 2px solid var(--c-primary); outline-offset: -2px; }
.tool-button { border: 1px solid var(--c-line); border-radius: 6px; padding: 7px 11px; background: var(--c-surface); color: var(--c-ink-2); white-space: nowrap; &:hover { background: var(--c-bg); } &.primary { color: var(--c-surface); border-color: var(--accent); background: var(--accent); &:hover { background: var(--c-primary-ink); } } &.stop { color: var(--c-error); border-color: var(--c-error-soft); } &.target-on { color: var(--c-primary-ink); border-color: var(--c-primary-soft); background: var(--c-primary-soft); } }
.interpreter { border: 1px solid var(--c-line); padding: 6px 10px; border-radius: 5px; color: var(--c-muted); &.ready { color: var(--c-primary-ink); } }
.status-dot { display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: var(--c-muted); .ready &, &.running { background: var(--c-primary); } &.running { animation: pulse 1s ease infinite; } }
.handoff { padding: 8px 18px; border-bottom: 1px solid var(--c-primary-soft); background: var(--c-primary-soft); color: var(--c-primary-ink); a { margin-left: auto; color: inherit; } }
.dim { color: var(--c-muted); }
.ide-body { flex: 1; min-height: 0; overflow: hidden; }
.project-panel, .editor-panel, .terminal-panel { height: 100%; display: flex; flex-direction: column; min-height: 0; min-width: 0; }
.project-panel { background: var(--c-bg); }
.panel-heading { min-height: 42px; padding: 0 14px; border-bottom: 1px solid var(--c-line); .count { margin-left: auto; } }
.solution-caption { margin: 0; padding: 16px 16px 10px; color: var(--c-muted); font-size: 11px; }
.solution-list { flex: 1; min-height: 0; overflow: auto; padding: 0 10px 16px; }
.question-group { margin-top: 12px; }
.question-label { display: flex; align-items: center; gap: 8px; padding: 0 6px 8px; color: var(--c-ink-2); font-size: 12px; font-weight: 600; }
.question-count { margin-left: auto; font-size: 10px; font-weight: 400; color: var(--c-muted); }
.solution-choice { display: flex; align-items: center; gap: 9px; width: 100%; min-height: 46px; margin-bottom: 5px; padding: 9px 10px; border: 1px solid transparent; border-radius: var(--radius); background: transparent; color: var(--c-ink-2); text-align: left; &:hover { background: var(--c-surface); border-color: var(--c-line); } &.selected { background: var(--c-primary-soft); border-color: var(--c-line-strong); color: var(--c-primary-ink); box-shadow: var(--shadow-sm); } }
.python-mark { display: flex; align-items: center; justify-content: center; width: 26px; height: 28px; flex-shrink: 0; color: var(--c-primary); background: var(--c-surface); border: 1px solid var(--c-line); border-radius: 6px; }
.solution-name { min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
.selected-mark { flex-shrink: 0; font-size: 12px; }
.dirty-dot { width: 6px; height: 6px; background: var(--c-primary); border-radius: 50%; flex-shrink: 0; }
.project-footer { border-top: 1px solid var(--c-line); color: var(--c-muted); padding: 10px 12px; font-size: 11px; }
.editor-tab { min-height: 41px; padding: 0 16px; background: var(--c-bg); border-bottom: 1px solid var(--c-line); > .el-icon { color: var(--c-primary); } > span:first-of-type { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } }
.language-tag { margin-left: auto; color: var(--c-muted); font-size: 11px; }
.revert-button { border: 0; background: transparent; color: var(--c-muted); padding: 4px 6px; }
.breadcrumb { min-height: 29px; padding: 6px 16px; color: var(--c-muted); border-bottom: 1px solid var(--c-bg); font-size: 11px; text-overflow: ellipsis; overflow: hidden; white-space: nowrap; }
.editor-welcome { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; color: var(--c-muted); padding: 20px; > .el-icon { color: var(--c-line-strong); font-size: 48px; margin-bottom: 18px; } h2 { font-size: 18px; font-weight: 500; color: var(--c-ink-2); margin: 0 0 16px; } p { margin: 4px 0; } > div { display: flex; align-items: center; gap: 5px; margin-top: 24px; font-size: 11px; } kbd { border: 1px solid var(--c-line); border-radius: 3px; padding: 2px 5px; } div span { margin: 0 10px 0 3px; } }
.panel-empty { padding: 24px 14px; text-align: center; color: var(--c-muted); line-height: 1.8; small { display: block; font-size: 11px; } .tool-button { margin: 10px auto; } &.error { color: var(--c-error); } }
.terminal-header { min-height: 39px; background: var(--c-bg); border-bottom: 1px solid var(--c-line); padding-right: 8px; }
.terminal-tabs { height: 39px; gap: 0; button { display: flex; align-items: center; gap: 6px; height: 100%; padding: 0 16px; border: 0; border-bottom: 2px solid transparent; color: var(--c-muted); background: transparent; white-space: nowrap; &.active { color: var(--c-primary); border-bottom-color: var(--c-primary); background: var(--c-surface); } } }
.terminal-status { margin-left: auto; color: var(--c-muted); font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.icon-button { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; margin-left: auto; border: 0; border-radius: 4px; color: var(--c-muted); background: transparent; &:hover { background: var(--c-line); } }
.terminal-content { flex: 1; min-height: 0; overflow: auto; padding: 12px 18px; font: 12px/1.7 'Cascadia Code', Consolas, monospace; background: var(--c-surface); pre { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; } .stderr { color: var(--c-error); } .system { color: var(--c-muted); } }
.terminal-placeholder { color: var(--c-muted); padding-top: 5px; span { display: block; margin-top: 5px; color: var(--c-muted); font-size: 11px; } }
.console-input { display: flex; align-items: center; gap: 10px; padding: 4px 12px; border-top: 1px solid var(--c-bg); font: 12px Consolas, monospace; label { color: var(--c-primary); } input { flex: 1; min-width: 0; border: 0; outline: 0; padding: 8px 0; color: var(--c-ink); background: transparent; } }
.generated-files { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; max-height: 90px; overflow: auto; padding: 7px 14px; background: var(--c-bg); color: var(--c-muted); font-size: 11px; a { display: inline-flex; align-items: center; gap: 4px; color: var(--c-primary); text-decoration: none; padding: 3px 5px; border-radius: 3px; &:hover { background: var(--c-primary-soft); } } }
.ide-statusbar { min-height: 28px; padding: 4px 14px; border-top: 1px solid var(--c-line); color: var(--c-muted); gap: 18px; font-size: 11px; > span { white-space: nowrap; } .status-message { flex: 1; overflow: hidden; text-overflow: ellipsis; } }
.mask { position: fixed; inset: 0; background: #0f172a55; display: flex; align-items: center; justify-content: center; z-index: 1000; backdrop-filter: blur(3px); }
.save-dialog { width: min(420px, calc(100vw - 32px)); padding: 28px; background: var(--c-surface); border-radius: 12px; box-shadow: 0 20px 80px #0f172a33; > .el-icon { font-size: 26px; color: var(--c-primary); } h2 { font-size: 18px; margin: 15px 0; } p { color: var(--c-muted); } code { display: block; color: var(--c-ink-2); padding: 12px; background: var(--c-bg); border-radius: 6px; overflow-wrap: anywhere; } }
.dialog-actions { display: flex; gap: 10px; justify-content: flex-end; margin-top: 24px; }
.pane-enter-active, .pane-leave-active { transition: opacity .12s, transform .12s; }
.pane-enter-from, .pane-leave-to { opacity: 0; transform: translateY(3px); }
.file-enter-active, .file-leave-active, .file-move { transition: opacity .18s, transform .18s; }
.file-enter-from, .file-leave-to { opacity: 0; transform: translateX(-6px); }
.file-leave-active { position: absolute; }
.dialog-enter-active, .dialog-leave-active { transition: opacity .18s; .save-dialog { transition: transform .18s; } }
.dialog-enter-from, .dialog-leave-to { opacity: 0; .save-dialog { transform: scale(.97) translateY(6px); } }
@keyframes workspace-in { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: translateY(0); } }
@keyframes pulse { 50% { opacity: .35; } }
@media(max-width: 760px) { .solution-caption { padding: 12px 8px 4px; } .solution-list { padding: 0 5px 12px; } .solution-choice { gap: 5px; padding: 7px 5px; } .python-mark { display: none; } .question-label { padding-left: 3px; } .question-count { display: none; } .panel-heading { padding: 0 8px; gap: 5px; white-space: nowrap; } .project-footer { padding: 8px; } .ide-toolbar { padding: 8px; gap: 6px; } .ide-title { font-size: 13px; } .session-tag, .interpreter, .toolbar-actions .tool-button span, .handoff .dim { display: none; } .toolbar-actions { gap: 5px; } .tool-button { padding: 6px 8px; } .terminal-tabs button { padding: 0 8px; } .ide-statusbar { gap: 8px; padding: 4px 8px; } .ide-statusbar > span:last-child { display: none; } }
@media(prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; transition: none !important; } }
</style>
