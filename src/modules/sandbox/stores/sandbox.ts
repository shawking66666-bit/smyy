/**
 * 沙箱 store —— 执行状态 / 结构化输出 / 产物树 / 附件
 *
 * 设计要点：
 *   1. 「运行代码」有**两条通道**：
 *        local —— 本地执行引擎，不经 LLM，点一下就跑（智能体未就绪时可用）
 *        agent —— 往 AG-UI 发消息，由模型调 execute 工具
 *      两者产出同一种 ExecResult，UI 不必区分
 *   2. 执行输出结构化由 `utils/parseToolExec.ts` 的 ExecCollector 在前端完成
 *   3. 接口不可用时**降级为空态**，不弹全局 toast（面板内提示即可）
 *   4. 产物空状态必须区分「本会话还没产物」与「产物已被清理」（开了 GC 之后）
 */

import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

import { parseAguiStream, extractInterrupts, runAgui } from '@/modules/sandbox/api/agui'
import { fetchArtifactContent, fetchArtifactTree, saveArtifactContent } from '@/modules/sandbox/api/artifact'
import { deleteAttachment, listAttachments, precheckFiles, uploadAttachment } from '@/modules/sandbox/api/attachment'
import { AGENT_ID, ARTIFACTS_POLL_MS, IS_MOCK, RETENTION_DAYS } from '@/modules/sandbox/config'
import { mockArtifactContent, mockArtifactTree, mockAttachments, mockAguiEvents } from '@/modules/sandbox/data/mockSandbox'
import { runLocalCode, type SandboxFile } from '@/modules/sandbox/engine/localRunner'
import { ExecCollector, type ExecResult } from '@/modules/sandbox/utils/parseToolExec'
import type { AguiEvent, AguiInterrupt } from '@/modules/sandbox/types/agui'
import type { ArtifactContent, ArtifactNode, AttachmentItem } from '@/modules/sandbox/types/sandbox'

/** 产物为空的原因 —— 决定 UI 文案 */
export type EmptyReason = 'none' | 'no-artifacts' | 'cleaned'

/** 执行状态 */
export type RunState = 'idle' | 'running' | 'error'

/** 执行通道 —— UI 上要显式区分，避免使用者误以为本地通道也是隔离环境 */
export type ExecChannel = 'local' | 'agent'

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  at: number
}

export const useSandboxStore = defineStore('sandbox', () => {
  /* ── 会话上下文（由调用方在进入工作台时设置） ─────────────── */
  const sessionId = ref('')
  const problemId = ref('')

  /* ── 对话 ────────────────────────────────────────────────── */
  const messages = ref<ChatMessage[]>([])
  const state = ref<RunState>('idle')
  const runError = ref('')

  /* ── 执行结果 ─────────────────────────────────────────────── */
  const execs = ref<ExecResult[]>([])
  const interrupts = ref<AguiInterrupt[]>([])
  /** 是否真的收到过工具结果 —— 用于区分「没跑」与「跑了没输出」 */
  const hasExecuted = ref(false)
  /** 最近一次执行走的通道（UI 用来显示来源标记） */
  const lastChannel = ref<ExecChannel>('local')

  /* ── 产物 ────────────────────────────────────────────────── */
  const tree = ref<ArtifactNode[] | null>(null)
  const treeLoading = ref(false)
  const treeError = ref('')
  const emptyReason = ref<EmptyReason>('none')

  const selectedPath = ref('')
  const content = ref<ArtifactContent | null>(null)
  const contentLoading = ref(false)
  const dirty = ref(false)
  const saving = ref(false)
  /**
   * 打开文件时的原始内容 —— 「还原」的基准。
   *
   * 只存一份文本，不存历史栈：用户要的是「改坏了能回到刚打开的样子」，
   * 不是完整的撤销树（那是编辑器该干的事，这里不做）。
   */
  const baseline = ref('')

  /* ── 附件 ────────────────────────────────────────────────── */
  const attachments = ref<AttachmentItem[]>([])
  const attachLoading = ref(false)
  const attachError = ref('')

  let abortCtl: AbortController | null = null
  let pollTimer: number | undefined

  const isMock = IS_MOCK
  const latestExec = computed<ExecResult | null>(() =>
    execs.value.length ? execs.value[execs.value.length - 1] : null,
  )
  const isRunning = computed(() => state.value === 'running')

  /* ── 生命周期 ────────────────────────────────────────────── */

  /** 进入工作台：绑定会话并拉首屏数据 */
  async function attach(pProblemId: string, pSessionId: string): Promise<void> {
    problemId.value = pProblemId
    sessionId.value = pSessionId
    messages.value = []
    execs.value = []
    interrupts.value = []
    hasExecuted.value = false
    state.value = 'idle'
    runError.value = ''
    closeFile()
    await refreshTree()
    await loadAttachments()
  }

  /** 离开：停掉流与轮询，清空预览（产物留在磁盘，不清） */
  function detach(): void {
    abortCtl?.abort()
    abortCtl = null
    stopPolling()
    state.value = 'idle'
  }

  /* ── 对话 / 执行 ─────────────────────────────────────────── */

  /**
   * 发一条消息并读 SSE 流。
   *
   * mock 模式下不回后端，直接播一段本地事件流 —— 保证后端未就绪时能演示。
   */
  async function send(text: string, opts: { runId: string; threadId: string }): Promise<void> {
    const trimmed = text.trim()
    if (!trimmed || state.value === 'running') return

    const now = Date.now()
    messages.value.push({ id: `u-${now}`, role: 'user', text: trimmed, at: now })
    const assistantId = `a-${now}`
    messages.value.push({ id: assistantId, role: 'assistant', text: '', at: now })

    state.value = 'running'
    runError.value = ''
    interrupts.value = []

    const collector = new ExecCollector()

    const handleEvent = (ev: AguiEvent): void => {
      const type = String(ev['type'] ?? '')
      // 文本增量：直接追加到最后一条 assistant 消息
      if (/TEXT_MESSAGE_CONTENT/i.test(type)) {
        const delta = typeof ev['delta'] === 'string' ? ev['delta'] : ''
        if (delta) {
          const idx = messages.value.findIndex((m) => m.id === assistantId)
          if (idx >= 0) {
            messages.value[idx] = { ...messages.value[idx], text: messages.value[idx].text + delta }
          }
        }
      }
      if (collector.push(ev)) {
        execs.value = collector.list()
        hasExecuted.value = true
      }
      const ints = extractInterrupts(ev)
      if (ints.length) interrupts.value = ints
    }

    try {
      if (isMock) {
        for (const ev of mockAguiEvents()) {
          handleEvent(ev)
          await sleep(180)
        }
      } else {
        abortCtl = new AbortController()
        const res = await runAgui(
          AGENT_ID,
          {
            threadId: opts.threadId,
            runId: opts.runId,
            // ⚠️ id 不是可有可无的：后端 RunAgentInput 反序列化要求每条消息都带 id，
            // 少一个就直接 400（实测），整条 SSE 流一个事件都读不到。
            messages: [{ id: `u-${now}`, role: 'user', content: trimmed }],
          },
          abortCtl.signal,
        )
        await parseAguiStream(res, handleEvent, abortCtl.signal)
      }

      // 流结束但一条文本都没出 → 给个兜底提示，别让气泡空着
      const idx = messages.value.findIndex((m) => m.id === assistantId)
      if (idx >= 0 && !messages.value[idx].text) {
        messages.value[idx] = { ...messages.value[idx], text: '（本次没有返回文本输出）' }
      }
      state.value = 'idle'
      await refreshTree()
      startPollingIfNeeded()
    } catch (e) {
      state.value = 'error'
      runError.value = describeError(e)
    } finally {
      abortCtl = null
    }
  }

  /** 中断当前运行 */
  function stop(): void {
    abortCtl?.abort()
    abortCtl = null
    state.value = 'idle'
    stopPolling()
  }

  /**
   * 本地执行通道 —— 不经 LLM，直接跑一段代码。
   *
   * 与 `send()` 的区别：
   *   - 不产生对话消息（没有模型参与，不该出现「助手气泡」）
   *   - 结果直接进 `execs`，与 agent 通道共用一个列表
   *   - 不需要 `sessionId`（同页面执行，不落会话工作区）
   *
   * ⚠️ 只在页内执行，**不是**隔离沙箱。UI 必须如实标注。
   */
  async function runLocal(code: string, label = ''): Promise<void> {
    if (state.value === 'running') return
    const trimmed = code.trim()
    if (!trimmed) return

    state.value = 'running'
    runError.value = ''
    lastChannel.value = 'local'

    try {
      const out = await runLocalCode(trimmed)
      // label 作为命令描述保留下来，列表里才看得出跑的是哪一段
      execs.value = [...execs.value, { ...out.result, command: label || out.result.command }]
      hasExecuted.value = true
      if (out.result.isError) {
        runError.value = out.result.stderr || `退出码 ${out.result.exitCode}`
        state.value = 'error'
      } else {
        state.value = 'idle'
      }
    } catch (e) {
      state.value = 'error'
      runError.value = describeError(e)
    }
  }

  /** 清空执行记录（不动文件） */
  function clearExecs(): void {
    execs.value = []
    hasExecuted.value = false
    runError.value = ''
    state.value = 'idle'
  }

  /**
   * 跑沙箱里的一个文件 —— 就是「改代码 → 运行」这一步。
   *
   * 与 `runLocal()` 的区别只有一点：**给代码一个文件视图**。
   * 打开的文件本身（可能已被用户改过、尚未保存）作为执行入口，
   * 会话里其它产物文件作为可读数据 —— 这样 `readFile('data/附件1.csv')`
   * 能拿到内容，用户改数据文件也不需要来回粘贴。
   *
   * 注意：**跑的是编辑器里的当前内容，不是磁盘上那份**。
   * 也就是「改了还没保存也能先跑一遍看结果」，这正是这个功能的意义。
   * 想跑存档版本，先点保存。
   */
  async function runFile(code: string, path: string): Promise<void> {
    if (state.value === 'running') return
    const trimmed = code.trim()
    if (!trimmed) {
      runError.value = '这个文件是空的，没有可执行的代码'
      state.value = 'error'
      return
    }

    state.value = 'running'
    runError.value = ''
    lastChannel.value = 'local'

    // 组装文件视图。
    //
    // 关键：`readFile` 在**已执行的代码里是同步的**，没法等网络 ——
    // 所以必须在跑之前把要用的文件都取好。做法是把产物树里的文本文件
    // 全部预取一份（它们都不大），而不是等代码问了再去拉。
    // 拉不到的（二进制/超大/接口挂了）直接不进视图，代码读到时
    // 会看到明确的 ENOENT 与可读清单，不会静默给出半个结果。
    const files = await collectSandboxFiles(path, code)

    try {
      const out = await runLocalCode(trimmed, { files, entryPath: path })
      execs.value = [...execs.value, { ...out.result, command: `run ${path}` }]
      hasExecuted.value = true
      if (out.result.isError) {
        runError.value = out.result.stderr || `退出码 ${out.result.exitCode}`
        state.value = 'error'
      } else {
        state.value = 'idle'
      }
    } catch (e) {
      state.value = 'error'
      runError.value = describeError(e)
    }
  }

  /* ── 产物 ────────────────────────────────────────────────── */

  async function refreshTree(): Promise<void> {
    if (!sessionId.value) {
      tree.value = null
      return
    }
    treeLoading.value = true
    treeError.value = ''
    try {
      const nodes = isMock ? mockArtifactTree() : await fetchArtifactTree(AGENT_ID, sessionId.value)
      const flat = flatten(nodes)
      tree.value = flat
      // 区分两种空：从未产生过产物 vs 产物被清理
      if (flat.length === 0) {
        emptyReason.value = hasExecuted.value || messages.value.length > 0 ? 'cleaned' : 'no-artifacts'
      } else {
        emptyReason.value = 'none'
      }
    } catch {
      // 401/404/网络错：降级空树，不阻断工作台（登录未就绪时会走这里）
      tree.value = []
      treeError.value = '产物接口暂不可用（需登录后调用）'
      emptyReason.value = 'none'
    } finally {
      treeLoading.value = false
    }
  }

  async function openFile(node: ArtifactNode): Promise<void> {
    if (node.type !== 'file') return
    selectedPath.value = node.path
    content.value = null
    contentLoading.value = true
    dirty.value = false
    baseline.value = ''
    try {
      if (isMock) {
        const m = mockArtifactContent(node.path)
        content.value = { path: node.path, content: m.content, binary: m.binary }
      } else {
        content.value = await fetchArtifactContent(AGENT_ID, sessionId.value, node.path)
      }
      // 记下打开时的样子 —— 之后「还原」与「是否真的改过」都以此为准
      baseline.value = content.value.content
    } catch (e) {
      content.value = { path: node.path, content: `读取失败：${describeError(e)}` }
      baseline.value = ''
    } finally {
      contentLoading.value = false
    }
  }

  function editContent(next: string): void {
    if (!content.value) return
    content.value = { ...content.value, content: next }
    dirty.value = true
  }

  async function saveFile(): Promise<boolean> {
    if (!content.value || !dirty.value || saving.value) return false
    if (isMock) {
      dirty.value = false
      return true
    }
    saving.value = true
    try {
      await saveArtifactContent(AGENT_ID, sessionId.value, content.value.path, content.value.content)
      dirty.value = false
      await refreshTree()
      return true
    } catch (e) {
      treeError.value = `保存失败：${describeError(e)}`
      return false
    } finally {
      saving.value = false
    }
  }

  function closeFile(): void {
    selectedPath.value = ''
    content.value = null
    contentLoading.value = false
    dirty.value = false
    baseline.value = ''
  }

  /** 把当前文件还原成「打开时的样子」（不落盘，改完仍需点保存） */
  function revertFile(): void {
    if (!content.value) return
    content.value = { ...content.value, content: baseline.value }
    dirty.value = content.value.content !== baseline.value
  }

  /* ── 附件 ────────────────────────────────────────────────── */

  async function loadAttachments(): Promise<void> {
    if (!sessionId.value) return
    attachLoading.value = true
    attachError.value = ''
    try {
      attachments.value = isMock
        ? mockAttachments()
        : await listAttachments(AGENT_ID, sessionId.value)
    } catch {
      attachments.value = []
      attachError.value = '附件接口暂不可用（需登录后调用）'
    } finally {
      attachLoading.value = false
    }
  }

  /** 上传（含前置校验）；返回被拒原因供 UI 提示 */
  async function uploadFiles(files: File[]): Promise<{ message: string }[]> {
    if (!sessionId.value) return []
    const { accepted, rejected } = precheckFiles(files)
    const msgs = rejected.map((r) => ({ message: r.message }))
    for (const f of accepted) {
      try {
        if (isMock) {
          attachments.value.push({
            fileId: `mock-${Date.now()}-${f.name}`,
            ref: f.name.replace(/[^\x00-\x7F]/g, '') || 'file',
            fileName: f.name,
            size: f.size,
          })
        } else {
          const item = await uploadAttachment(AGENT_ID, sessionId.value, f)
          attachments.value.push(item)
        }
      } catch (e) {
        msgs.push({ message: `「${f.name}」上传失败：${describeError(e)}` })
      }
    }
    return msgs
  }

  async function removeAttachment(fileId: string): Promise<void> {
    if (isMock) {
      attachments.value = attachments.value.filter((a) => a.fileId !== fileId)
      return
    }
    try {
      await deleteAttachment(AGENT_ID, sessionId.value, fileId)
      attachments.value = attachments.value.filter((a) => a.fileId !== fileId)
    } catch (e) {
      attachError.value = `删除失败：${describeError(e)}`
    }
  }

  /* ── 运行时的文件视图组装 ─────────────────────────────────── */

  /** 能被当文本读进沙箱的扩展名 —— 二进制/图片不进视图 */
  const TEXTY = new Set([
    'txt', 'md', 'markdown', 'json', 'csv', 'tsv',
    'js', 'mjs', 'cjs', 'ts', 'py', 'java', 'sql', 'sh',
    'html', 'css', 'xml', 'yaml', 'yml',
  ])

  /**
   * 收集本次执行要给代码看的文件。
   *
   * 取「产物树里的全部文本文件」，当前文件用编辑器里的内容覆盖
   * （可能未保存 —— 这正是「改了先跑一遍」的意义）。
   * 单个文件拉取失败不中断整体：少一个文件只是代码读它时报 ENOENT，
   * 比整次运行失败好排查。
   */
  async function collectSandboxFiles(entryPath: string, entryCode: string): Promise<SandboxFile[]> {
    const out: SandboxFile[] = [{ path: entryPath, content: entryCode }]

    for (const node of tree.value ?? []) {
      if (node.type !== 'file') continue
      if (node.path === entryPath) continue
      const ext = node.path.split('.').pop()?.toLowerCase() ?? ''
      if (!TEXTY.has(ext)) continue

      // 已经加载在编辑器里的，直接用内存里的（可能也改过）
      if (node.path === selectedPath.value && content.value) {
        out.push({ path: node.path, content: content.value.content })
        continue
      }
      try {
        if (isMock) {
          const m = mockArtifactContent(node.path)
          if (!m.binary) out.push({ path: node.path, content: m.content })
        } else {
          const c = await fetchArtifactContent(AGENT_ID, sessionId.value, node.path)
          if (!c.binary && !c.truncated) out.push({ path: node.path, content: c.content })
        }
      } catch {
        // 拉不到就跳过 —— 代码读到时会看到可读清单，知道缺什么
      }
    }
    return out
  }

  /* ── 轮询（默认关闭） ─────────────────────────────────────── */

  function startPollingIfNeeded(): void {
    if (ARTIFACTS_POLL_MS <= 0) return
    stopPolling()
    pollTimer = window.setInterval(() => {
      if (state.value !== 'running') void refreshTree()
    }, ARTIFACTS_POLL_MS)
  }

  function stopPolling(): void {
    if (pollTimer !== undefined) {
      window.clearInterval(pollTimer)
      pollTimer = undefined
    }
  }

  return {
    // 上下文
    sessionId, problemId,
    // 对话
    messages, state, runError, isRunning,
    // 执行
    execs, latestExec, hasExecuted, interrupts, lastChannel,
    // 产物
    tree, treeLoading, treeError, emptyReason,
    selectedPath, content, contentLoading, dirty, saving, baseline,
    // 附件
    attachments, attachLoading, attachError,
    // 环境信息
    isMock, retentionDays: RETENTION_DAYS,
    // 动作
    attach, detach, send, stop, runLocal, runFile, clearExecs,
    refreshTree, openFile, editContent, saveFile, closeFile, revertFile,
    loadAttachments, uploadFiles, removeAttachment,
  }
})

/* ── 工具 ──────────────────────────────────────────────────────── */

/**
 * 把嵌套产物树摊平成列表。
 *
 * 目录**不进入结果列表** —— 它们只作为路径前缀体现在文件名里
 * （`data/附件1.csv`）。这样列表里每一项都可点开预览，
 * 不会出现「点了目录没反应」的死交互。
 */
function flatten(nodes: ArtifactNode[]): ArtifactNode[] {
  const out: ArtifactNode[] = []
  const walk = (list: ArtifactNode[], prefix = ''): void => {
    for (const n of list) {
      const display = prefix ? `${prefix}/${n.name}` : n.name
      if (n.children) {
        // 目录：只作为路径前缀向下走（空目录不产出条目，避免点开无反应）
        if (n.children.length) walk(n.children, display)
      } else {
        out.push({ ...n, name: display, type: 'file' })
      }
    }
  }
  walk(nodes)
  return out
}
function describeError(e: unknown): string {
  if (e instanceof Error) return e.message
  return String(e)
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => window.setTimeout(r, ms))
}
