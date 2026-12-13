<template>
  <section class="editor-view">
    <header class="ide-toolbar">
      <div class="ide-title"><el-icon><Monitor /></el-icon><strong>解题工作空间</strong><span class="session-tag">{{ sandbox.isMock ? '演示文件' : '当前会话' }}</span></div>
      <div class="toolbar-actions">
        <span class="interpreter" :class="{ ready: pythonVersion }" :title="runtimeStatus"><span class="status-dot" />{{ interpreterLabel }}</span>
        <button v-if="!IS_MOCK && engineName === 'jupyter' && protoId" type="button" class="tool-button" :disabled="busy || stopError" :aria-label="resetting ? '正在重置内核' : '重置内核'" title="清除当前内核的变量，下一次执行自动创建内核" @click="resetKernel"><el-icon><Refresh /></el-icon><span>{{ resetting ? '正在重置…' : '重置内核' }}</span></button>
        <!-- 本站产物：产物改存平台后，这里要能看见存了什么、点开看内容（2026-10-27） -->
        <button class="tool-button" :disabled="busy" :title="workspaceHint" @click="openWorkspace"><el-icon><FolderOpened /></el-icon><span>本站产物</span></button>
        <button class="tool-button" :disabled="busy || sandbox.treeLoading" title="刷新智能体生成的文件" @click="sandbox.refreshTree()"><el-icon><Refresh /></el-icon><span>刷新</span></button>
        <button class="tool-button" :disabled="!editable || !sandbox.dirty || sandbox.saving || busy" title="保存 Ctrl+S" @click="askSave"><el-icon><DocumentChecked /></el-icon><span>保存</span></button>
        <button v-if="!resetting && (busy || stopError)" class="tool-button stop" :disabled="stopping" @click="stopRun"><el-icon><VideoPause /></el-icon>{{ stopping ? '正在停止…' : stopError ? '停止后台任务' : '停止' }}</button>
        <button v-else class="tool-button primary" :disabled="busy || !editable || !canRun" :title="isSupportModule ? '执行模块自身代码，不会自动运行各问求解' : '运行 Ctrl+Enter'" @click="run"><el-icon><VideoPlay /></el-icon>{{ isSupportModule ? '运行模块' : '运行文件' }}</button>
      </div>
    </header>
    <div v-if="handoff" class="handoff"><el-icon><Connection /></el-icon><span class="handoff-label">{{ handoff.qLabel }}</span><span>{{ handoff.codeName }}</span><span class="dim">{{ handoff.source === 'case' ? '案例代码已打开 · 本页草稿' : '打开代码后即可运行' }}</span><RouterLink class="handoff-back" :to="handoff.source === 'case' ? (handoff.protoId ? '/p/' + handoff.protoId : '/') : '/work'">{{ handoff.source === 'case' ? '返回案例' : '返回对话' }}</RouterLink></div>
    <div v-if="isSupportModule" class="handoff warn">当前为辅助模块，供运行入口导入使用；运行模块本身通常不会完成求解或生成结果。请在左侧选择对应的运行入口。</div>
    <!-- 案例带来的赛题数据：不下载就不知道代码在找什么文件（2026-10-23） -->
    <CaseDataBar v-if="caseDataList.length" :files="caseDataList" />
    <div class="ide-body">
      <IdeSplit direction="horizontal" :initial="23" :min="6" :max="48" :collapsed="sidebarOpen ? undefined : 'first'" storage-key="smyy.ide.solution-width" label="调整文件区宽度">
        <template #first>
          <aside class="project-panel">
            <div class="panel-heading"><el-icon><Document /></el-icon><strong>问题代码</strong><span class="count" title="代码文件数">{{ solutionFiles.length }}</span></div>
            <p v-if="hasDraft" class="solution-caption">交接代码 · 本页草稿</p>
            <div v-else class="solution-hint" :class="{ 'is-open': hintOpen }">
              <p ref="hintEl" class="solution-caption">
                选中对应问题的「运行入口」，点击右上角「运行文件」。沙箱执行当前脚本，由脚本调用所需模块。<br>
                看算法时打开「核心求解」，查导出格式时看「结果写出」，排查数据读取、参数或校验时看「辅助模块」。<br>
                日志和报错在「运行输出」。如果生成了文件，可在「本次生成」下载。缺数据或依赖时，按该题的运行说明检查。
              </p>
              <button v-if="hintClipped" class="hint-toggle" :aria-expanded="hintOpen" @click="toggleHint">
                <span>{{ hintOpen ? '收起' : '展开说明' }}</span>
                <el-icon><ArrowDown /></el-icon>
              </button>
            </div>
            <div v-if="sandbox.treeError && !solutionFiles.length" class="panel-empty error" role="alert">{{ sandbox.treeError }}<button class="tool-button" @click="sandbox.refreshTree()">重试</button></div>
            <div v-else-if="!solutionFiles.length" class="panel-empty">{{ sandbox.treeLoading ? '正在同步代码' : '等待生成解题代码' }}<small>智能体生成的 Python 代码会显示在这里</small></div>
            <div v-else class="solution-list" aria-label="问题解题代码">
              <TransitionGroup name="file">
                <section v-for="group in solutionGroups" :key="group.key" class="question-group">
                  <div v-if="group.label !== '解题代码' || group.files.length > 1" class="question-label"><span>{{ group.label }}</span><span v-if="group.files.length > 1" class="question-count">{{ group.files.length }} 个文件</span></div>
                  <button v-for="file in group.files" :key="file.path" class="solution-choice" :class="{ selected: file.path === sandbox.selectedPath }" :title="file.path" :aria-current="file.path === sandbox.selectedPath ? 'true' : undefined" :disabled="busy || sandbox.saving" @click="pick(file)">
                    <span class="python-mark"><el-icon><component :is="file.entry ? VideoPlay : Document" /></el-icon></span>
                    <span class="solution-info">
                      <span class="solution-name" :class="{ 'entry-name': file.entry }">{{ file.displayName }}</span>
                      <span v-if="file.role !== '源码'" class="solution-role">{{ file.role }}</span>
                    </span>
                    <span v-if="file.path === sandbox.selectedPath && sandbox.dirty" class="dirty-dot" /><el-icon v-else-if="file.path === sandbox.selectedPath" class="selected-mark"><Right /></el-icon>
                  </button>
                </section>
              </TransitionGroup>
            </div>
            <div class="project-footer"><el-icon><Connection /></el-icon><span>代码生成后自动同步</span></div>
          </aside>
        </template>
        <template #second>
          <IdeSplit direction="vertical" :initial="74" :min="20" :max="94" :collapsed="terminalOpen ? undefined : 'second'" storage-key="smyy.ide.editor-height" label="调整编辑区和终端高度">
            <template #first>
              <div class="editor-panel">
                <div class="editor-tab"><button type="button" class="sidebar-toggle" :aria-expanded="sidebarOpen" :title="sidebarOpen ? '收起问题代码栏' : '展开问题代码栏'" @click="sidebarOpen = !sidebarOpen"><el-icon :class="{ folded: !sidebarOpen }"><ArrowDown /></el-icon></button><el-icon><Document /></el-icon><span v-if="sandbox.selectedPath.includes('/')" class="tab-path" :title="sandbox.selectedPath">{{ sandbox.selectedPath.slice(0, sandbox.selectedPath.lastIndexOf('/')) }}/</span><span class="tab-name">{{ currentName || '编辑器' }}</span><span v-if="sandbox.dirty || sandbox.saving" class="edit-state" role="status"><span class="dirty-dot" aria-hidden="true" />{{ sandbox.saving ? '保存中' : '未保存' }}</span><button v-if="sandbox.dirty" class="revert-button" :disabled="busy" @click="revert">还原</button><button class="output-toggle" :aria-expanded="terminalOpen" aria-controls="editor-output" @click="terminalOpen = !terminalOpen"><el-icon :class="{ folded: !terminalOpen }"><ArrowDown /></el-icon>{{ terminalOpen ? '收起输出' : '显示输出' }}</button><span class="language-tag">{{ language }}</span></div>
                <div v-if="sandbox.selectedPath && !canRun" class="file-note">{{ whyNotRunnable(sandbox.selectedPath) }}</div>
                <Transition name="pane" mode="out-in">
                  <div v-if="!sandbox.selectedPath" key="welcome" class="editor-welcome"><el-icon><Monitor /></el-icon><h2>打开代码 开始求解</h2><p>左侧是智能体生成的逐问解题代码</p><p>选择 Python 文件 运行并查看结果</p><div><kbd>Ctrl</kbd> + <kbd>Enter</kbd><span>运行</span><kbd>Ctrl</kbd> + <kbd>S</kbd><span>保存</span></div></div>
                  <div v-else-if="sandbox.contentLoading" key="loading" class="panel-empty file-loading" aria-busy="true"><div class="indeterminate-bar" role="progressbar" aria-label="正在打开文件"><span /></div><strong>正在打开文件</strong><small>{{ currentName }}</small></div>
                  <div v-else-if="sandbox.contentError" key="error" class="panel-empty error" role="alert">{{ sandbox.contentError }}<button class="tool-button" @click="retryOpen">重试</button></div>
                  <div v-else-if="unreadable" key="binary" class="panel-empty">{{ sandbox.content?.reason || '此文件不支持文本编辑' }}</div>
                  <CodeEditor v-else :key="sandbox.selectedPath" :model-value="sandbox.content?.content ?? ''" :path="sandbox.selectedPath" :readonly="busy || sandbox.saving" @update:model-value="sandbox.editContent" @run="run" @save="askSave" @cursor="(line, column) => cursor = `${line}:${column}`" />
                </Transition>
              </div>
            </template>
            <template #second>
              <section id="editor-output" class="terminal-panel">
                <div class="terminal-header"><div class="terminal-tabs" role="tablist" aria-label="终端类型"><button id="output-tab" role="tab" :aria-selected="terminalTab === 'output'" aria-controls="terminal-content" :class="{ active: terminalTab === 'output' }" @click="terminalTab = 'output'"><el-icon><VideoPlay /></el-icon>运行输出</button><button id="console-tab" role="tab" :aria-selected="terminalTab === 'console'" aria-controls="terminal-content" :class="{ active: terminalTab === 'console' }" @click="terminalTab = 'console'"><el-icon><Cpu /></el-icon>Python 控制台</button></div><span v-if="busy" class="terminal-status">{{ runtimeStatus }}</span><div class="terminal-actions"><button class="icon-button" title="清空终端输出" aria-label="清空终端输出" :disabled="busy" @click="clearOutput"><el-icon><Delete /></el-icon></button><button class="icon-button" title="收起运行输出" aria-label="收起运行输出" @click="terminalOpen = false"><el-icon><ArrowDown /></el-icon></button></div></div>
                <div id="terminal-content" ref="terminalEl" class="terminal-content" role="tabpanel" :aria-labelledby="terminalTab === 'output' ? 'output-tab' : 'console-tab'" tabindex="0">
                  <div v-if="!(terminalTab === 'output' ? output : consoleOutput).length" class="terminal-placeholder">{{ terminalTab === 'output' ? '运行结果会显示在这里' : '输入 Python 指令 支持访问当前运行后的变量' }}<span>{{ terminalTab === 'output' ? 'Python 3.11 · Ctrl+Enter 运行当前文件' : '示例 print(1 + 1) · 此处执行 Python 语句' }}</span></div>
                  <pre v-for="(item, index) in terminalTab === 'output' ? output : consoleOutput" :key="index" :class="item.stream">{{ item.text }}</pre>
                </div>
                <form v-if="terminalTab === 'console'" class="console-input" @submit.prevent="runConsole">
                  <label for="python-command">&gt;&gt;&gt;</label>
                  <textarea id="python-command" v-model="command" :rows="Math.min(8, Math.max(2, command.split('\n').length))" autocomplete="off" spellcheck="false" aria-label="Python 指令" placeholder="输入或粘贴 Python 代码，Enter 执行，Shift+Enter 换行" :disabled="busy" @keydown="handleChatEnter($event, runConsole)" />
                  <button class="icon-button" :disabled="busy || !command.trim()" aria-label="执行 Python 指令"><el-icon><Right /></el-icon></button>
                  <button v-if="!IS_MOCK && engineName === 'jupyter' && protoId" type="button" class="tool-button" :disabled="busy || stopError" title="清除当前内核的变量，下一次执行自动创建内核" @click="resetKernel">{{ resetting ? '正在重置…' : '重置内核' }}</button>
                </form>
                <Transition name="pane">
                  <div v-if="generated.length" class="generated-files"><span>本次生成 · 点一下下载到本机</span><a v-for="file in generated" :key="file.path" :href="file.url" :title="file.path" :download="file.path.split('/').pop()"><el-icon><Download /></el-icon>{{ resultQuestion(file.path) != null ? `第 ${resultQuestion(file.path)} 问结果 · ` : '' }}{{ file.path.split('/').pop() }}</a></div>
                </Transition>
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
    <Transition name="dialog">
      <div v-if="discardTarget" class="mask" @click.self="closeDiscard"><div class="save-dialog" role="dialog" aria-modal="true" aria-labelledby="discard-title" @keydown="onDiscardKeydown"><el-icon><Document /></el-icon><h2 id="discard-title">放弃未保存修改？</h2><p>当前文件有未保存的编辑内容，切换后修改将不会保留。</p><code>{{ sandbox.selectedPath }}</code><div class="dialog-actions"><button ref="discardCancelButton" class="tool-button" @click="closeDiscard">取消</button><button class="tool-button primary" @click="confirmDiscard">放弃修改并切换</button></div></div></div>
    </Transition>
    <WorkspacePanel
      :open="workspaceOpen"
      :proto-id="protoId"
      :case-name="handoff?.caseTitle || ''"
      :allow-save-support="!isCaseSandbox"
      @close="workspaceOpen = false"
      @cleared="onWorkspaceCleared"
      @deleted="onWorkspaceDeleted"
    />
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { ElIcon } from 'element-plus'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import { ArrowDown, Connection, Cpu, Delete, Document, DocumentChecked, Download, FolderOpened, Monitor, Refresh, Right, VideoPause, VideoPlay } from '@element-plus/icons-vue'
import CaseDataBar from '@/components/sandbox/CaseDataBar.vue'
import CodeEditor from '@/components/sandbox/CodeEditor.vue'
import IdeSplit from '@/components/sandbox/IdeSplit.vue'
import { isRunnable, whyNotRunnable } from '@/engine/runnable'
import { PythonRunner, type PythonFile, type PythonOutputFile } from '@/engine/pythonRunner'
import { JupyterRunner } from '@/engine/jupyterRunner'
import { ensureSandboxEngineConfig } from '@/engine/engineMode'
import { flattenArtifacts, isSolutionConfig, isSolutionSource, pythonSnapshot, solutionArtifacts } from '@/engine/pythonWorkspace'
import { fetchArtifactBytes } from '@/api/artifact'
import { ApiError } from '@/api/http'
import { resetJupyter } from '@/api/jupyterRun'
import { AGENT_ID, IS_MOCK } from '@/config'
import { mockArtifactContent } from '@/data/mockSandbox'
import { requestFor, type HandoffDataFile } from '@/data/runHandoff'
import { caseInputFiles } from '@/data/caseInputs'
import { caseDetail, ensureCaseInputs, outsourcedCase } from '@/stores/outsourcedCases'
import WorkspacePanel from '@/components/sandbox/WorkspacePanel.vue'
import { sandboxWorkspaceApi, WORKSPACE_MAX_FILE_BYTES } from '@/api/sandboxWorkspace'
import { useProblemSessionStore } from '@/stores/problemSession'
import { useSandboxStore } from '@/stores/sandbox'
import { codeQuestionNumber, solutionCodeRank, solutionCodeRole } from '@/utils/solutionCode'
import { solutionCodeLabel, solutionCodeDisplayName } from '@/utils/solutionCodePresentation'
import { compareResultFiles, resultQuestion } from '@/utils/sandbox/resultFiles'
import { handleChatEnter } from '@/utils/chatEnter'
import type { ArtifactNode } from '@/types/sandbox'
const props = defineProps<{ problemId: string }>()
const sandbox = useSandboxStore()
const ps = useProblemSessionStore()
const msg = ref('')
const confirming = ref(false)
const cancelButton = ref<HTMLButtonElement>()
const discardTarget = ref<ArtifactNode | null>(null)
const discardCancelButton = ref<HTMLButtonElement>()
let dialogTrigger: HTMLElement | null = null
const cursor = ref('1:1')
const pythonBusy = ref(false)
const stopping = ref(false)
const resetting = ref(false)
const stopError = ref(false)
const busy = computed(() => pythonBusy.value || sandbox.isRunning || stopping.value || resetting.value)
const pythonVersion = ref('')
/**
 * 当前执行引擎（空 = 配置还没取回来）。
 *
 * <p>2026-11-03：引擎有两种，初始状态的措辞必须分开 —— Pyodide 是「解释器还没下载」，
 * Jupyter 是「内核还没连上」。以前统一写死「Python 3.11 尚未初始化」，
 * 在 Jupyter 模式下这句话既不对、也让人以为要等很久。</p>
 */
const engineName = ref<'' | 'jupyter' | 'pyodide'>('')
const runtimeStatus = ref('执行环境待连接')
const terminalTab = ref<'output' | 'console'>('output')
const sidebarOpen = ref(true)
const terminalOpen = ref(true)
watch(busy, running => { if (running) terminalOpen.value = true })
const terminalEl = ref<HTMLElement>()
const command = ref('')
let outputTarget: 'output' | 'console' = 'output'
type OutputLine = { stream: 'stdout' | 'stderr' | 'system'; text: string }
const output = ref<OutputLine[]>([])
const consoleOutput = ref<OutputLine[]>([])
const generated = ref<Array<{ path: string; url: string }>>([])
/**
 * 左侧说明默认只露两行，点了才展开。
 *
 * 只在折叠态量高度：展开后 scrollHeight 等于 clientHeight，量了会把展开按钮弄没。
 * 面板可拖宽，所以用 ResizeObserver 跟着宽度重算，宽到不折行时按钮自己消失。
 */
const hintEl = ref<HTMLElement>()
const hintOpen = ref(false)
const hintClipped = ref(false)
let hintObserver: ResizeObserver | null = null
function measureHint() {
  const el = hintEl.value
  if (!el || hintOpen.value) return
  const clipped = el.scrollHeight - el.clientHeight > 4
  if (clipped !== hintClipped.value) hintClipped.value = clipped
}
function toggleHint() {
  hintOpen.value = !hintOpen.value
  if (!hintOpen.value) void nextTick(measureHint)
}
watch(hintEl, el => {
  hintObserver?.disconnect()
  hintObserver = null
  if (!el) return
  hintObserver = new ResizeObserver(measureHint)
  hintObserver.observe(el)
  void nextTick(measureHint)
}, { flush: 'post' })
const handoff = computed(() => requestFor(props.problemId))
/** 是否从案例（详情页 / 复现页）进入沙箱：优先看交接单 source，浏览器后退导致交接单已清空时回退看返回路径 */
const isCaseSandbox = computed(() => {
  if (handoff.value) return handoff.value.source === 'case'
  try {
    return (sessionStorage.getItem('smyy.sandbox.return') || '').startsWith('/p/')
  } catch {
    return false
  }
})

/**
 * 产物工作区的案例键（跨步骤传递的唯一依据）。
 *
 * 不能只看交接单：交接单只在「详情页点运行」那一次存在，直接打开
 * `/sandbox/editor/p3` 或刷新页面后它就是 null。而它一旦为 null，
 * 产物上传与回装会**一起静默失效** —— 第一步打印「已保存到 output/1/…」其实只写进了
 * 那一次运行的虚拟文件系统（/workspace），进程结束即销毁，第二步自然 FileNotFound。
 *
 * 路由参数 problemId 就是案例编号，与 sandbox.attach 用的是同一个值，所以可以兜底。
 */
const protoId = computed(() => handoff.value?.protoId || props.problemId || '')
let attachmentSyncController: AbortController | undefined
let attachmentSync: Promise<Set<string>> | undefined

function syncCaseAttachments(): void {
  attachmentSyncController?.abort()
  attachmentSync = undefined
  if (handoff.value?.source !== 'case') return

  const controller = new AbortController()
  attachmentSyncController = controller
  attachmentSync = sandboxWorkspaceApi.syncAttachments(protoId.value, controller.signal)
    .then(({ files }) => new Set(files.map(file => file.url)))
    .catch((error: unknown) => {
      if (!controller.signal.aborted) {
        const detail = error instanceof Error ? error.message : String(error)
        append('system', `题目附件提前同步失败，运行时将尝试重新加载。原因：${detail}\n`)
      }
      return new Set<string>()
    })
}

/**
 * 这次运行要装进 `data/` 的输入清单。
 *
 * 两个来路：交接单（详情页点「在沙箱上运行」时带上的赛题数据）+ 案例库
 * （赛题数据 + 提交案例时上传的题目附件）。后者是常备来源 —— 单独打开沙箱时
 * 交接单里没有数据清单，以前这里就空了，于是 `data/附件1.xlsx` 必然读不到。
 */
const caseDataList = computed<Array<{ name: string; url: string; size: number }>>(() => {
  const list: Array<{ name: string; url: string; size: number }> = []
  const seen = new Set<string>()
  const add = (name: string, url: string, size?: number): void => {
    const key = String(name ?? '').trim()
    if (!key || !url || seen.has(key)) return
    seen.add(key)
    list.push({ name: key, url, size: Number(size) || 0 })
  }
  for (const file of handoff.value?.dataFiles ?? []) add(file.name, file.url, file.size)
  /* 没走交接单（直接打开编辑器）时 problemId 就是 protoId，照样能取到案例输入 */
  for (const file of caseInputFiles(caseDetail(protoId.value))) {
    add(file.name, file.url, file.size)
  }
  return list
})
/* ── 产物落地 ─────────────────────────────────────────────────────
   产物只存平台（后端 /api/smyy/sandbox/**），任何浏览器都能跨步骤传递。

   原先还有一条「顺手再写一份到用户本机文件夹」的分支（File System Access），
   只有 Chromium + https 能用，手机 / Firefox / 企业微信里是死路，还得让用户
   选目录、授权、担心权限过期 —— 而产物本来就在平台上，要拿走点下载即可。
   2026-10-28 整体撤掉，运行路径因此只剩一条，不再有分支差异。 */
/** 本站产物面板（预览 / 下载 / 清空）—— 产物的唯一出口 */
const workspaceOpen = ref(false)
const workspaceHint = '查看 / 预览 / 下载 / 清空本站产物'
const targetHint = '产物存在本站，下一次运行会自动读回；要拿到本机就点「本次生成」下载'
const files = computed(() => flattenArtifacts(sandbox.tree ?? []))
const isPython = (path: string) => /\.py$/i.test(path)
const canRun = computed(() => !stopError.value && (isPython(sandbox.selectedPath) || isRunnable(sandbox.selectedPath)))
const isSupportModule = computed(() => isPython(sandbox.selectedPath) && solutionCodeRole(sandbox.selectedPath) === 'helper')
const currentName = computed(() => solutionGroups.value.flatMap(group => group.files)
  .find(file => file.path === sandbox.selectedPath)?.displayName || sandbox.selectedPath.split('/').pop())
const language = computed(() => isPython(sandbox.selectedPath) ? 'Python' : /\.[cm]?js$/i.test(sandbox.selectedPath) ? 'JavaScript' : /\.ts$/i.test(sandbox.selectedPath) ? 'TypeScript' : /\.json$/i.test(sandbox.selectedPath) ? 'JSON' : '文本')
const unreadable = computed(() => sandbox.content != null && sandbox.content.content == null)
const editable = computed(() => !!sandbox.content && sandbox.content.content != null && !sandbox.contentLoading && !sandbox.contentError)
/** 当前打开的是交接过来的草稿（案例代码）—— 保存文案与真实产物要区分开 */
const editingDraft = computed(() => !!sandbox.selectedPath && sandbox.draftContent(sandbox.selectedPath) != null)
/** 这一趟进来是否带了交接代码（决定左侧说明与空态文案） */
const hasDraft = computed(() => Object.keys(sandbox.drafts).length > 0)
const solutionFiles = computed(() => {
  const requested = handoff.value?.artifactPath
  return solutionArtifacts(files.value, requested).filter(file =>
    file.path === requested || sandbox.draftContent(file.path) != null ||
    (isPython(file.path) && !/(?:^|\/)__[^/]*\.py$/i.test(file.path)),
  )
})
const codeRoleLabels = {
  questionEntry: '运行入口', entry: '运行入口', model: '核心求解', writer: '结果写出', helper: '辅助模块', source: '源码',
}
type SolutionListFile = ArtifactNode & { displayName: string; role: string; entry: boolean }
const solutionGroups = computed(() => {
  const groups = new Map<string, { key: string; label: string; number: number; files: SolutionListFile[] }>()
  for (const file of solutionFiles.value) {
    const number = codeQuestionNumber(file.path), key = number == null ? 'other' : String(number)
    if (!groups.has(key)) groups.set(key, { key, label: number == null ? '解题代码' : solutionCodeLabel(file), number: number ?? Infinity, files: [] })
    const role = solutionCodeRole(file.path)
    const displayName = solutionCodeDisplayName(file, handoff.value?.artifactPath, handoff.value?.qLabel)
    groups.get(key)!.files.push({ ...file, displayName,
      role: codeRoleLabels[role], entry: role === 'questionEntry' || role === 'entry' })
  }
  for (const group of groups.values()) {
    group.files.sort((a, b) => solutionCodeRank(b.path) - solutionCodeRank(a.path) ||
      a.displayName.localeCompare(b.displayName, 'zh-CN', { numeric: true }))
  }
  return [...groups.values()].sort((a, b) => a.number - b.number)
})
let lastTerminalOutputAt = 0
function append(stream: OutputLine['stream'], text: string) {
  lastTerminalOutputAt = performance.now()
  const list = outputTarget === 'output' ? output.value : consoleOutput.value
  const last = list.at(-1)
  if (last?.stream === stream) last.text += text
  else list.push({ stream, text })
  void nextTick(() => { const el = terminalEl.value; if (el) el.scrollTop = el.scrollHeight })
}
function showRunStage(text: string) {
  runtimeStatus.value = text
  append('system', `${text}\n`)
}
const runnerHooks = {
  output: append,
  status: (text: string) => runtimeStatus.value = text,
  ready: (version: string) => {
    pythonVersion.value = version
    runtimeStatus.value = engineName.value === 'jupyter' && pythonBusy.value
      ? '正在运行 Python 代码…'
      : `Python ${version} 已就绪`
  },
}
/** 徽标文案：Jupyter 模式不谎报版本号（内核版本要等首次执行后才知道） */
const interpreterLabel = computed(() => engineName.value === 'jupyter'
  ? 'Jupyter 内核'
  : `Python ${pythonVersion.value || '3.11'}`)
/* 进页面就取引擎配置：徽标与 tooltip 要如实说清「现在是什么环境、还没连上 / 没初始化」 */
void ensureSandboxEngineConfig().then((config) => {
  if (!engineName.value) engineName.value = config.engine
  if (pythonVersion.value || pythonBusy.value) return
  runtimeStatus.value = config.engine === 'jupyter'
    ? `Jupyter 内核未连接（${config.kernelSpec || 'python3'}）· 首次运行自动创建`
    : 'Python 3.11 未初始化 · 首次运行需要加载环境'
})
/**
 * 执行引擎二选一（2026-11-03）：后端 `smyy.jupyter.enabled` 开着且配了网关地址，
 * 就用 Jupyter 内核（`JupyterRunner`）；否则回浏览器 Pyodide（`PythonRunner`）。
 * 判定来自 `/api/smyy/sandbox/config`，前端不写死；两个 runner 的公开契约完全一致，
 * 下面的运行/控制台/停止逻辑都不用改。
 *
 * <p>IS_MOCK（纯前端演示模式，没有后端）强制 Pyodide。</p>
 */
let runner: PythonRunner | JupyterRunner | null = null
let engineLogged = false
async function ensureRunner(): Promise<PythonRunner | JupyterRunner> {
  if (runner) return runner
  const config = IS_MOCK ? null : await ensureSandboxEngineConfig()
  const engine = IS_MOCK ? 'pyodide' : (config?.engine ?? 'pyodide')
  engineName.value = engine
  runner = engine === 'jupyter'
    ? new JupyterRunner(runnerHooks, () => protoId.value, config?.restoresSavedOutputs === true)
    : new PythonRunner(runnerHooks)
  /* 两种引擎行为不同（能装包/内存上限/是否离线），首次执行时在终端里说明用的是哪个 */
  if (!engineLogged) {
    engineLogged = true
    if (engine === 'jupyter') {
      append('system', `执行引擎：Jupyter 内核（${config?.kernelSpec || 'python3'}）\n`)
      /* 配置开着但启动探活明确失败：先说清楚，别让用户对着一个报错猜 */
      if (config?.jupyterReachable === false) {
        append('system', `注意：后端连不上 Jupyter 网关（${config.gatewayUrl || '未配置地址'}），本次运行可能失败，请检查网关与 token。\n`)
      }
    } else {
      append('system', `执行引擎：浏览器 Pyodide${config?.reason ? `（${config.reason}）` : '（本地运行）'}\n`)
    }
  }
  return runner
}
let lifecycle = 0
let execution = 0
let snapshotController: AbortController | undefined
function clearGenerated() { for (const file of generated.value) URL.revokeObjectURL(file.url); generated.value = [] }
function receiveFiles(files: PythonOutputFile[]) {
  for (const file of files) {
    const previous = generated.value.findIndex(item => item.path === file.path)
    if (previous >= 0) { URL.revokeObjectURL(generated.value[previous].url); generated.value.splice(previous, 1) }
    const bytes = new Uint8Array(file.bytes)
    generated.value.push({ path: file.path, url: URL.createObjectURL(new Blob([bytes])) })
  }
  generated.value.sort(compareResultFiles)
}
async function bind() {
  const generation = ++lifecycle
  stopRun()
  output.value = []; consoleOutput.value = []; clearGenerated()
  syncCaseAttachments()
  const tid = ps.enterProblem(props.problemId)
  if (sandbox.sessionId !== tid) await sandbox.attach(props.problemId, tid)
  else await sandbox.refreshTree()
  if (generation !== lifecycle) return
  /* 交接单带来的代码 —— 案例详情页「代码」里点「在沙箱上运行」时，那批文件不在会话
     产物里（后端也不能新建文件），只能挂成页内草稿。必须在 attach 之后做：attach 会清
     掉上一次交接的草稿。 */
  if (handoff.value?.files?.length) {
    sandbox.adoptDrafts(handoff.value.files.filter(file => isSolutionSource(file.path) || isSolutionConfig(file.path)))
  }
  // 从产物栏带完整路径进入时，新点的文件优先于沙箱上次保留的选择。
  if (handoff.value?.artifactPath || !solutionFiles.value.some(file => file.path === sandbox.selectedPath)) {
    sandbox.closeFile()
  }
  if (sandbox.selectedPath) {
    const node = solutionFiles.value.find(file => file.path === sandbox.selectedPath)
    if (node && !sandbox.content) await sandbox.openFile(node)
  } else await autoOpen()
}
async function autoOpen() {
  if (sandbox.selectedPath || sandbox.dirty) return
  const requested = handoff.value?.artifactPath || handoff.value?.codeName
  const codes = solutionFiles.value
  const exact = codes.find(file => file.path === requested)
  if (handoff.value?.artifactPath && !exact) {
    msg.value = '未找到指定代码文件 请刷新产物后重试'
    return
  }
  const request = handoff.value
  const questionEntry = request?.source === 'replay' && request.qn >= 0
    ? codes.find(file => codeQuestionNumber(file.path) === request.qn + 1 && solutionCodeRole(file.path) === 'questionEntry')
    : undefined
  const node = exact ?? questionEntry ?? codes.find(file => file.name === requested || file.path.endsWith('/' + requested)) ??
    [...codes].sort((a, b) => solutionCodeRank(b.path) - solutionCodeRank(a.path) ||
      Number(isPython(b.path)) - Number(isPython(a.path)) || (b.updatedAt ?? 0) - (a.updatedAt ?? 0))[0]
  if (node) await sandbox.openFile(node)
}
function pick(node: ArtifactNode) {
  if (node.path === sandbox.selectedPath || sandbox.saving || busy.value) return
  if (sandbox.dirty) {
    dialogTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null
    discardTarget.value = node
    void nextTick(() => discardCancelButton.value?.focus())
    return
  }
  cursor.value = '1:1'
  void sandbox.openFile(node)
}
function closeDiscard() {
  discardTarget.value = null
  void nextTick(() => dialogTrigger?.focus())
}
function confirmDiscard() {
  const target = discardTarget.value
  discardTarget.value = null
  if (!target) return
  cursor.value = '1:1'
  void sandbox.openFile(target)
}
function onDiscardKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') { closeDiscard(); return }
  onDialogKeydown(event)
}
function retryOpen() { const node = files.value.find(file => file.path === sandbox.selectedPath); if (node) void sandbox.openFile(node) }
function openWorkspace(): void {
  if (busy.value) return
  workspaceOpen.value = true
}

function onWorkspaceCleared(count: number): void {
  clearGenerated()
  // Pyodide also retains a browser-side filesystem between console commands.
  if (runner instanceof PythonRunner) {
    runner.stop()
    runner = null
  }
  msg.value = count > 0 ? `已清空 ${count} 个产物` : '本站没有可清空的产物'
}

function onWorkspaceDeleted(paths: string[]): void {
  const removed = new Set(paths)
  const localFiles = new Set(paths)
  generated.value = generated.value.filter(file => {
    const canonical = file.path.startsWith('output/') ? file.path : `output/${file.path}`
    if (!removed.has(canonical)) return true
    if (!file.path.toLowerCase().startsWith('data/')) localFiles.add(file.path)
    URL.revokeObjectURL(file.url)
    return false
  })
  if (runner instanceof PythonRunner) {
    void runner.deleteOutputs([...localFiles]).catch(() => {
      msg.value = '本站所选产物已删除，浏览器沙箱副本未确认删除；请重新打开沙箱。'
    })
  }
  msg.value = paths.length ? `已删除 ${paths.length} 个所选产物` : '没有删除文件，请刷新产物列表'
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
 * 装载本次输入，执行代码，再保存这次生成的产物。
 */
async function executeRun(code: string, path: string, session: string, generation: number): Promise<void> {
  const runId = ++execution
  pythonBusy.value = true
  showRunStage('正在准备代码与附件…')
  snapshotController = new AbortController()
  const signal = snapshotController.signal
  const current = () => !signal.aborted && runId === execution && generation === lifecycle
  const started = performance.now()
  const waitTimer = setInterval(() => {
    const now = performance.now()
    if (current() && now - lastTerminalOutputAt >= 10_000) {
      append('system', `已等待 ${Math.floor((now - started) / 1000)} 秒 · ${runtimeStatus.value}\n`)
    }
  }, 1000)
  signal.addEventListener('abort', () => clearInterval(waitTimer), { once: true })
  try {
    const sources = files.value.filter(file => (sandbox.draftContent(file.path) != null) === editingDraft.value)
    const snapshot = await pythonSnapshot(sources, path, code, async node => {
      if (signal.aborted) throw new Error('已取消运行')
      /* 交接过来的草稿文件在后端不存在，先查本地那一份，别去发一个注定 404 的请求 */
      const draft = sandbox.draftContent(node.path)
      if (draft != null) return draft
      if (sandbox.isMock) return mockArtifactContent(node.path).content
      const bytes = await fetchArtifactBytes(AGENT_ID, session, node.path, signal)
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    })
    if (!current()) return
    const caseInputs = await currentCaseInputs(signal)
    if (!current()) return
    const engine = await ensureRunner()
    if (!current()) return
    const staged = engine instanceof JupyterRunner ? await attachmentSync : undefined
    if (!current()) return
    await loadCaseData(snapshot, caseInputs.filter(file => !staged?.has(file.url)), signal)
    if (!current()) return
    if (!(engine instanceof JupyterRunner && engine.restoresSavedOutputs)) {
      showRunStage('正在回装历史产物…')
      await loadPrevOutput(snapshot, signal)
    }
    if (!current()) return
    showRunStage('正在提交运行请求…')
    const result = await engine.run(code, path, snapshot)
    if (!current()) return
    receiveFiles(result.files)
    append('system', `\n进程结束 退出码 ${result.exitCode} · ${result.elapsedMs} ms\n`)
    if (result.exitCode !== 0) {
      const hint = diagnoseFailure()
      if (hint) append('system', hint)
    }
    append('system', await landOutputs(result.files))
  } catch (error) {
    if (current()) {
      append('stderr', `${error instanceof Error ? error.message : error}\n`)
      if (runner instanceof JupyterRunner && runner.needsStop) {
        stopError.value = true
        append('system', '后台状态尚未确认，请点击“停止后台任务”后重试。\n')
      }
    }
  }
  finally {
    clearInterval(waitTimer)
    if (runId === execution && generation === lifecycle) {
      pythonBusy.value = false
      snapshotController = undefined
      runtimeStatus.value = '就绪'
    }
  }
}

/**
 * 把最常见的失败翻译成人话。
 *
 * 沙箱里跨步骤传递只有一个通道：产物存到本站。那一步没成，上一步的 output/ 文件
 * 在这次运行里就根本不存在，但报错只是一句原生 FileNotFoundError ——
 * 从现象分不清是「路径写错了」还是「上一步压根没存上」。
 */
function diagnoseFailure(): string {
  const tail = output.value.slice(-40).map(line => line.text).join('\n')
  if (!/FileNotFoundError/.test(tail)) return ''
  if (!/output[/\\]/.test(tail)) {
    return '提示：读不到的文件不在 output/ 下 —— 检查 data/ 里是否缺这个输入（附件要随案例一起上传）。\n'
  }
  if (!protoId.value) {
    return '提示：这个页面没有关联案例编号，产物不会存到本站，下一步自然也读不到。请从案例详情页点「在沙箱上运行」进入。\n'
  }
  return '提示：报错指向 output/ 下的文件，而本次工作区里没有它 —— 通常是上一步的产物没保存到本站（未登录或上传失败）。回到上一步重跑一次，确认终端出现「已保存到本站」，再跑这一步。\n'
}

/**
 * 产物落地：存到本站。
 *
 * 这是「下一次运行能读到」的唯一依据，跨步骤传递全靠它，所以失败必须说清楚 ——
 * 不抛错，但每种结果都翻成用户看得懂的一句话。
 */
async function landOutputs(files: PythonOutputFile[]): Promise<string> {
  if (!files.length) return ''
  const list = files.map(file => file.path).join('、')
  const lines = [`本次生成 ${files.length} 个文件：${list}`]

  const caseKey = protoId.value
  if (caseKey) {
    let uploaded = 0
    const failed: string[] = []
    let firstError = ''
    for (const file of files) {
      try {
        if (!file.persisted) await sandboxWorkspaceApi.upload(caseKey, file.path, new Uint8Array(file.bytes))
        uploaded += 1
      } catch (error) {
        failed.push(file.path)
        if (!firstError) firstError = error instanceof Error ? error.message : String(error)
        if (import.meta.env.DEV) console.warn('[sandbox] 产物上传失败', file.path, error)
      }
    }
    if (uploaded === files.length) {
      lines.push('已保存到本站，下一步运行会自动读回这些文件。')
    } else if (uploaded > 0) {
      lines.push(`已保存 ${uploaded} 个到本站，${failed.length} 个没存上（${failed.join('、')}）；没存上的下一步读不到。`)
      if (firstError) lines.push(`保存失败原因：${firstError}`)
    } else {
      lines.push('没能保存到本站，下一步会从空白工作区开始（读不到这些文件）。产物仍可点下方「本次生成」下载。')
      if (firstError) lines.push(`保存失败原因：${firstError}`)
    }
  } else {
    lines.push('这个页面没有关联案例编号，产物只在本次会话里，下一步读不到；可点下方「本次生成」下载。')
  }
  return lines.join('\n') + '\n'
}
/**
 * 浏览器内核和旧版 Jupyter 后端通过运行快照恢复本站产物。
 */
async function loadPrevOutput(snapshot: PythonFile[], signal: AbortSignal): Promise<void> {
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

  let fromServer = 0
  const caseKey = protoId.value
  if (caseKey) {
    try {
      const list = await sandboxWorkspaceApi.list(caseKey, signal)
      for (const file of list.files) {
        if (signal.aborted) return
        if (existing.has(file.path) || file.size > WORKSPACE_MAX_FILE_BYTES) continue
        const bytes = await sandboxWorkspaceApi.download(caseKey, file.path, signal)
        if (take(file.path, bytes)) fromServer += 1
      }
    } catch (error) {
      /* 没有历史产物是正常的，不该打扰；但**接口本身失败**必须说出来 ——
         以前这里静默吞掉，表现就是「上一步明明存了，这一步读不到」而毫无线索。 */
      if (signal.aborted) return
      append('system', `\n读取平台产物失败（${error instanceof Error ? error.message : '未知错误'}），本次从空白工作区开始；上一步写出的 output/ 文件可能读不到。\n`)
      if (import.meta.env.DEV) console.warn('[sandbox] 读取平台产物失败', error)
    }
  }

  if (fromServer) {
    append('system', `已把上次运行的 ${fromServer} 个产物装回工作区，供后续步骤读取\n`)
  }
}

async function currentCaseInputs(signal: AbortSignal): Promise<HandoffDataFile[]> {
  const caseId = protoId.value
  const managed = outsourcedCase(caseId)
  // 分页列表没有当前案例，不代表案例不存在；已知案例编号仍按需查询附件。
  if (!managed && !/^p[1-9]\d*$/.test(caseId) && handoff.value?.source !== 'case') return caseDataList.value

  try {
    /* 输入清单来自 result/attachment 两段，不必把教程/可视化/论文正文一起拉回来。 */
    return caseInputFiles(await ensureCaseInputs(caseId, signal))
  } catch (error) {
    // 内置案例也走案例详情的代码入口，但在案例库里没有独立记录。
    if (!managed && error instanceof ApiError && error.status === 404) return caseDataList.value
    if (signal.aborted) throw error
    const detail = error instanceof Error ? error.message : String(error)
    throw new Error(`读取案例附件清单失败：${detail}`)
  }
}

async function loadCaseData(snapshot: PythonFile[], list: HandoffDataFile[], signal: AbortSignal): Promise<void> {
  const existing = new Set(snapshot.map((f) => f.path))
  let total = snapshot.reduce(
    (sum, f) => sum + (typeof f.content === 'string' ? new TextEncoder().encode(f.content).byteLength : f.content.byteLength),
    0,
  )

  const skipped: string[] = []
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
    } catch {
      skipped.push(df.name)
    }
  }
  if (skipped.length) {
    append('system', `\n未装载的数据文件：${skipped.join('、')}（超过浏览器运行上限或读取失败），请先在案例页下载。\n`)
  }
}

async function runConsole() {
  const source = command.value.trim()
  if (!source || busy.value || stopError.value) return
  command.value = ''; terminalTab.value = 'console'; outputTarget = 'console'; append('system', `>>> ${source}\n`)
  const generation = lifecycle, runId = ++execution
  const current = () => generation === lifecycle && runId === execution
  pythonBusy.value = true
  try {
    const engine = await ensureRunner()
    if (!current()) return
    const result = await engine.repl(source)
    if (current()) receiveFiles(result.files)
  } catch (error) {
    if (current()) {
      append('stderr', `${error instanceof Error ? error.message : error}\n`)
      if (runner instanceof JupyterRunner && runner.needsStop) stopError.value = true
    }
  }
  finally { if (current()) { pythonBusy.value = false; runtimeStatus.value = '就绪' } }
}
async function stopRun() {
  if (stopping.value) return
  const hadRun = pythonBusy.value || sandbox.isRunning || stopError.value
  ++execution
  snapshotController?.abort()
  snapshotController = undefined
  pythonBusy.value = false
  if (sandbox.isRunning) sandbox.stop()
  if (!hadRun) return
  const generation = lifecycle
  stopping.value = true
  runtimeStatus.value = '正在停止后台任务'
  try {
    await runner?.stop()
    stopError.value = false
    pythonVersion.value = ''
    runtimeStatus.value = '已停止'
    if (generation === lifecycle) append('system', '已停止本次运行。\n')
  } catch (error) {
    stopError.value = true
    runtimeStatus.value = '停止尚未确认，请重试停止'
    if (generation === lifecycle) append('stderr', `停止尚未确认：${error instanceof Error ? error.message : error}。请点击“停止后台任务”重试。\n`)
  } finally { stopping.value = false }
}
async function resetKernel() {
  const caseId = protoId.value
  if (!caseId || busy.value || stopError.value || engineName.value !== 'jupyter' || IS_MOCK) return
  const generation = lifecycle
  resetting.value = true
  outputTarget = terminalTab.value
  terminalOpen.value = true
  runtimeStatus.value = '正在重置内核…'
  try {
    await resetJupyter(caseId)
    if (generation !== lifecycle) return
    runner = null
    pythonVersion.value = ''
    showRunStage('内核已重置，下次执行时将创建新内核。')
  } catch (error) {
    if (generation !== lifecycle) return
    runtimeStatus.value = '内核重置失败'
    append('stderr', `内核重置失败：${error instanceof Error ? error.message : error}\n`)
  } finally {
    resetting.value = false
  }
}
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
watch(() => solutionFiles.value.map(file => file.path).join('\n'), () => void autoOpen())
onBeforeUnmount(() => { lifecycle++; attachmentSyncController?.abort(); stopRun(); clearGenerated(); hintObserver?.disconnect(); window.removeEventListener('beforeunload', beforeUnload); sandbox.detach() })
</script>

<style scoped lang="scss">
.el-icon { display: inline-flex; align-items: center; justify-content: center; width: 1em; height: 1em; flex-shrink: 0; :deep(svg) { width: 1em; height: 1em; } }
.file-note { padding: 5px 16px; color: var(--c-muted); font-size: 11px; background: var(--c-bg); }
.editor-view { height: 100%; min-height: 0; min-width: 0; display: flex; flex-direction: column; background: #edf6f5; color: var(--c-ink); --accent: var(--c-primary); font-size: 12px; animation: workspace-in .25s ease both; }
.ide-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 50px; padding: 8px 18px; background: #fff; border-bottom: 1px solid var(--c-line); }
.ide-title, .toolbar-actions, .tool-button, .interpreter, .panel-heading, .editor-tab, .terminal-header, .terminal-tabs, .project-footer, .ide-statusbar, .handoff { display: flex; align-items: center; gap: 8px; }
.ide-title { font-size: 15px; white-space: nowrap; .el-icon { font-size: 19px; color: var(--accent); } }
.session-tag, .count { font-size: 11px; font-weight: 600; border-radius: 999px; background: var(--c-bg); color: var(--c-muted); padding: 3px 9px; }
button, input, a { font: inherit; }
button { cursor: pointer; }
button, a { transition: background .16s, color .16s, border-color .16s, transform .16s, box-shadow .16s; }
button:hover:not(:disabled) { transform: translateY(-1px); }
button:active:not(:disabled) { transform: scale(.97); }
button:disabled { opacity: .45; cursor: not-allowed; }
button:focus-visible, a:focus-visible, input:focus-visible { outline: 2px solid var(--c-primary); outline-offset: -2px; }
.tool-button { border: 1px solid var(--c-line); border-radius: 999px; padding: 6px 14px; background: var(--c-surface); color: var(--c-ink-2); white-space: nowrap; font-weight: 500; &:hover { background: var(--c-bg); border-color: var(--c-line-strong); } &.primary { color: #fff; border-color: transparent; background: linear-gradient(135deg, #12a594 0%, #0e8f84 100%); box-shadow: 0 4px 12px -3px rgb(18 165 148 / 38%); font-weight: 600; &:hover { background: linear-gradient(135deg, #0e8f84 0%, #0b6e68 100%); } } &.stop { color: var(--c-error); border-color: #f0c2bc; background: var(--c-error-soft); } &.target-on { color: var(--c-primary-ink); border-color: var(--c-primary-soft); background: var(--c-primary-soft); } }
.interpreter { border: 1px solid var(--c-line); padding: 5px 12px; border-radius: 999px; background: var(--c-bg); color: var(--c-muted); &.ready { background: var(--c-primary-soft); border-color: var(--c-line-strong); color: var(--c-primary-ink); } }
.status-dot { display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: var(--c-muted); .ready &, &.running { background: var(--c-primary); } &.running { animation: pulse 1s ease infinite; } }
.handoff { min-height: 32px; padding: 4px 16px; border-bottom: 1px solid var(--c-line); background: var(--c-primary-soft); color: var(--c-primary-ink); font-size: 12px; &.warn { background: var(--c-warn-soft); border-bottom-color: var(--c-warn-line); color: var(--c-warn-ink); } .handoff-label { font-weight: 600; } .handoff-back { margin-left: auto; padding: 2px 10px; border-radius: 999px; border: 1px solid var(--c-line-strong); background: var(--c-surface); color: var(--c-primary-ink); font-size: 11px; text-decoration: none; white-space: nowrap; &:hover { border-color: var(--c-primary); background: var(--c-bg); } } }
.dim { color: var(--c-muted); }
.ide-body { position: relative; flex: 1; min-height: 0; overflow: hidden; display: grid; grid-template-columns: minmax(0, 1fr); padding: 10px 14px; }
.project-panel, .editor-panel, .terminal-panel { height: 100%; display: flex; flex-direction: column; min-height: 0; min-width: 0; }
.project-panel, .editor-panel { background: #fff; border: 1px solid var(--c-line); border-radius: 16px; box-shadow: var(--shadow-card); overflow: hidden; }
.terminal-panel { border: 1px solid #213e46; border-radius: 16px; box-shadow: var(--shadow-card); overflow: hidden; }
.panel-heading { min-height: 44px; padding: 0 14px; background: #fafdfd; border-bottom: 1px solid var(--c-line); min-width: 0; overflow: hidden; strong { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .count { margin-left: auto; flex-shrink: 0; } }
.solution-hint { padding-bottom: 6px; }
/* 两行 = 2×行高 1.75em + 上内边距。不用 line-clamp：它遇到 <br> 会算错高度，第三行残影会漏出来 */
.solution-caption { margin: 0; padding: 16px 16px 6px; color: var(--c-muted); font-size: 11px; line-height: 1.75; overflow: hidden; max-height: calc(3.5em + 16px); -webkit-mask-image: linear-gradient(to bottom, #000 calc(100% - 4px), transparent); mask-image: linear-gradient(to bottom, #000 calc(100% - 4px), transparent); transition: max-height .34s cubic-bezier(.32,.72,.28,1); }
.solution-hint.is-open .solution-caption { max-height: 40em; -webkit-mask-image: none; mask-image: none; }
.hint-toggle { display: flex; align-items: center; gap: 3px; margin: 0 14px 0 auto; padding: 2px 4px; border: 0; border-radius: 4px; background: transparent; color: var(--c-muted); font-family: inherit; font-size: 11px; cursor: pointer; transition: color .18s, background .18s; &:hover { color: var(--c-primary-ink); background: var(--c-primary-soft); } .el-icon { font-size: 11px; transition: transform .28s cubic-bezier(.32,.72,.28,1); } }
.solution-hint.is-open .hint-toggle .el-icon { transform: rotate(180deg); }
.solution-list { flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; padding: 0 10px 16px; }
.question-group { margin-top: 8px; }
.editor-view { font-family: var(--font-sans); }
.tool-button, .interpreter { min-height: 34px; }
.question-label { display: flex; align-items: center; gap: 8px; padding: 0 6px 8px; color: var(--c-ink-2); font-size: 12px; font-weight: 600; min-width: 0; span:first-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } }
.question-count { margin-left: auto; flex-shrink: 0; font-size: 10px; font-weight: 400; color: var(--c-muted); }
.solution-choice { display: flex; align-items: center; gap: 9px; width: 100%; min-width: 0; overflow: hidden; min-height: 46px; margin-bottom: 5px; padding: 9px 10px; border: 1px solid transparent; border-radius: 12px; background: transparent; color: var(--c-ink-2); text-align: left; &:hover { background: #f8fcfb; border-color: var(--c-line); } &.selected { background: var(--c-primary-soft); border-color: var(--c-line-strong); color: var(--c-primary-ink); box-shadow: var(--shadow-card); } }
.python-mark { display: flex; align-items: center; justify-content: center; width: 26px; height: 28px; flex-shrink: 0; color: var(--c-primary); background: var(--c-surface); border: 1px solid var(--c-line); border-radius: 8px; }
.solution-info { display: grid; gap: 2px; min-width: 0; flex: 1; }
.solution-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; }
.entry-name { font-weight: 600; }
.solution-role { color: var(--c-muted); font-size: 10px; }
.selected-mark { flex-shrink: 0; font-size: 12px; }
.dirty-dot { width: 6px; height: 6px; background: var(--c-primary); border-radius: 50%; flex-shrink: 0; }
.edit-state { display: inline-flex; align-items: center; gap: 4px; flex-shrink: 0; padding: 2px 5px; border-radius: var(--radius-sm); background: var(--c-primary-soft); color: var(--c-primary-ink); font-size: 10px; white-space: nowrap; }
.file-loading { display: flex; flex-direction: column; align-items: center; justify-content: center; flex: 1; gap: 8px; }
.file-loading strong { font-size: 13px; font-weight: 500; color: var(--c-ink); }
.file-loading small { max-width: 100%; overflow-wrap: anywhere; }
.indeterminate-bar { position: relative; width: 136px; height: 4px; border-radius: 999px; background: var(--c-primary-soft); overflow: hidden; }
.indeterminate-bar span { position: absolute; inset: 0 auto 0 0; width: 42%; border-radius: inherit; background: linear-gradient(90deg, var(--c-primary), var(--c-blue-light)); animation: file-load-slide 1.15s ease-in-out infinite; }
@keyframes file-load-slide { 0% { transform: translateX(-100%); } 100% { transform: translateX(260%); } }
.project-footer { border-top: 1px solid var(--c-line); color: var(--c-muted); padding: 10px 12px; font-size: 11px; min-width: 0; overflow: hidden; span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } }
.editor-tab { min-height: 38px; padding: 0 14px; background: #fafdfd; border-bottom: 1px solid var(--c-line); > .el-icon { color: var(--c-primary); } .tab-path { color: var(--c-muted); font-size: 11px; font-family: var(--font-mono); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 240px; } .tab-name { font-weight: 600; color: var(--c-ink); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } }
.sidebar-toggle { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; flex-shrink: 0; border: 1px solid var(--c-line); border-radius: 999px; background: var(--c-surface); color: var(--c-ink-2); padding: 0; &:hover { border-color: var(--c-primary); color: var(--c-primary-ink); background: var(--c-primary-soft); } .el-icon { transform: rotate(90deg); transition: transform .18s ease; &.folded { transform: rotate(-90deg); } } }
.language-tag { margin-left: auto; color: var(--c-muted); font-size: 11px; }
.output-toggle { display: inline-flex; align-items: center; gap: 5px; flex-shrink: 0; margin-left: auto; padding: 4px 10px; border: 1px solid var(--c-line); border-radius: 999px; color: var(--c-ink-2); background: var(--c-surface); white-space: nowrap; font-size: 11px; }
.output-toggle + .language-tag { margin-left: 4px; }
.output-toggle .folded { transform: rotate(180deg); }
@media (prefers-reduced-motion: no-preference) { .output-toggle .el-icon { transition: transform .18s ease; } }
.revert-button { border: 0; background: transparent; color: var(--c-muted); padding: 4px 6px; }
.editor-welcome { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; color: var(--c-muted); padding: 20px; > .el-icon { color: var(--c-line-strong); font-size: 48px; margin-bottom: 18px; } h2 { font-size: 18px; font-weight: 500; color: var(--c-ink-2); margin: 0 0 16px; } p { margin: 4px 0; } > div { display: flex; align-items: center; gap: 5px; margin-top: 24px; font-size: 11px; } kbd { border: 1px solid var(--c-line); border-radius: 3px; padding: 2px 5px; } div span { margin: 0 10px 0 3px; } }
.panel-empty { padding: 24px 14px; text-align: center; color: var(--c-muted); line-height: 1.8; small { display: block; font-size: 11px; } .tool-button { margin: 10px auto; } &.error { color: var(--c-error); } }
.terminal-header { flex-shrink: 0; min-height: 36px; background: #183037; border-bottom: 1px solid #26444c; padding-right: 8px; }
.terminal-tabs { height: 36px; gap: 0; margin-right: auto; button { display: flex; align-items: center; gap: 6px; height: 100%; padding: 0 16px; border: 0; border-bottom: 2px solid transparent; color: #9db9ba; background: transparent; white-space: nowrap; &:hover { color: #d9ece9; } &.active { color: #e6f6f3; border-bottom-color: var(--c-primary); background: #102329; } } }
.terminal-status { color: #8eb3b7; font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.terminal-actions { display: flex; align-items: center; gap: 4px; flex-shrink: 0; }
.icon-button { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; border: 0; border-radius: 4px; color: #9db9ba; background: transparent; &:hover:not(:disabled) { background: #26444c; color: #e6f6f3; } }
.terminal-content { flex: 1; min-height: 0; overflow: auto; padding: 12px 18px; font: 12px/1.7 'Cascadia Code', Consolas, monospace; background: #102329; color: #d9ece9; pre { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; } .stderr { color: #ffaba0; } .system { color: #7fa7ab; } }
.terminal-placeholder { color: #7fa7ab; padding-top: 5px; span { display: block; margin-top: 5px; color: #638a8f; font-size: 11px; } }
.console-input { display: flex; align-items: flex-start; gap: 10px; padding: 4px 12px; background: #142a30; border-top: 1px solid #244047; font: 12px Consolas, monospace; &:focus-within { box-shadow: inset 0 0 0 1px #2dd4bf; } label { padding-top: 8px; color: #2dd4bf; font-weight: 700; } textarea { flex: 1; min-width: 0; max-height: 200px; resize: vertical; border: 0; outline: 0; padding: 8px 0; font: inherit; line-height: 1.5; color: #e6f6f3; background: transparent; &::placeholder { color: #6e9499; } } }
.generated-files { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; max-height: 90px; overflow: auto; padding: 8px 14px; background: #152d34; border-top: 1px solid #244047; color: #9db9ba; font-size: 11px; a { display: inline-flex; align-items: center; gap: 4px; color: #7ee7d9; text-decoration: none; padding: 4px 10px; border-radius: 999px; background: rgba(18, 165, 148, 0.16); border: 1px solid rgba(18, 165, 148, 0.36); &:hover { background: rgba(18, 165, 148, 0.28); color: #b5f5ec; border-color: rgba(18, 165, 148, 0.55); } } }
.ide-statusbar { min-height: 28px; padding: 4px 16px; border-top: 1px solid var(--c-line); background: #fff; color: var(--c-muted); gap: 18px; font-size: 11px; > span { white-space: nowrap; } .status-message { flex: 1; overflow: hidden; text-overflow: ellipsis; } }
.mask { position: fixed; inset: 0; background: #0f172a55; display: flex; align-items: center; justify-content: center; z-index: 1000; backdrop-filter: blur(4px); }
.save-dialog { width: min(420px, calc(100vw - 32px)); padding: 28px; background: var(--c-surface); border: 1px solid var(--c-line); border-radius: 20px; box-shadow: var(--shadow-float); > .el-icon { font-size: 26px; color: var(--c-primary); } h2 { font-size: 18px; margin: 15px 0; } p { color: var(--c-muted); } code { display: block; color: var(--c-ink-2); padding: 12px; background: var(--c-bg); border-radius: 10px; overflow-wrap: anywhere; } }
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
@media(max-width: 760px) { .ide-body { padding: 6px; } .solution-caption { padding: 12px 8px 4px; } .solution-list { padding: 0 5px 12px; } .solution-choice { gap: 5px; padding: 7px 5px; } .python-mark { display: none; } .question-label { padding-left: 3px; } .question-count { display: none; } .panel-heading { padding: 0 8px; gap: 5px; white-space: nowrap; } .project-footer { padding: 8px; } .ide-toolbar { padding: 8px; gap: 6px; } .ide-title { font-size: 13px; } .session-tag, .interpreter, .toolbar-actions .tool-button span, .handoff .dim, .tab-path { display: none; } .toolbar-actions { gap: 5px; } .tool-button { padding: 6px 8px; } .terminal-tabs button { padding: 0 8px; } .ide-statusbar { gap: 8px; padding: 4px 8px; } .ide-statusbar > span:last-child { display: none; } }
@media(prefers-reduced-motion: reduce) { *, *::before, *::after { animation: none !important; transition: none !important; } }
</style>
