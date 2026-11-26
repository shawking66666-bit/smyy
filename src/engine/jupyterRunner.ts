import type { PythonFile, PythonHooks, PythonOutputFile, PythonResult } from './pythonRunner'
import { interruptJupyter, parseJupyterStream, runJupyter, type JupyterSourceFile } from '@/api/jupyterRun'
import { sandboxWorkspaceApi } from '@/api/sandboxWorkspace'

/**
 * 后台沙箱执行器：把代码提交到 Jupyter Enterprise Gateway，流式回读输出。
 *
 * 与 `PythonRunner`（浏览器 Pyodide）保持**完全相同的公开契约**：
 * `run(code, path, files)` / `repl(code)` / `stop()`，hooks 也是 `PythonHooks`，
 * 所以 FileEditorView 的终端、产物、跨步骤逻辑都不用改。
 *
 * 产物：后端执行结束后会把内核 `output/` 回传到工作区，这里按完成事件返回的文件路径
 * 把新增产物下载回来，交给上层做下载链接与落库展示。
 */

const READY_LABEL = '3.11'
/** 判定「本次新增产物」的时间回退量，容忍服务端/浏览器时钟差。 */

export class JupyterRunner {
  private controller?: AbortController
  private stopping?: Promise<void>
  /** 发起本次运行时的案例编号：切题目后 stop() 仍应中断旧会话。 */
  private activeProtoId = ''
  private booted = false

  constructor(
    private hooks: PythonHooks,
    /** 取当前案例编号：必须每次现取，切换题目时 protoId 会变。 */
    private protoId: () => string,
    readonly restoresSavedOutputs = false,
  ) {}

  run(code: string, path: string, files: PythonFile[]): Promise<PythonResult> {
    return this.execute(code, files, path)
  }

  repl(code: string): Promise<PythonResult> {
    return this.execute(code, [])
  }

  get needsStop(): boolean { return !!this.controller }

  /** 停止：只在确实有运行中任务时才中断后端内核，避免误杀别的会话。 */
  stop(): Promise<void> {
    if (this.stopping) return this.stopping
    const controller = this.controller
    if (!controller) return Promise.resolve()
    const protoId = this.activeProtoId || this.protoId()
    const pending = interruptJupyter(protoId).then(() => {
      if (this.controller === controller) {
        this.controller = undefined
        this.activeProtoId = ''
      }
    }).finally(() => { if (this.stopping === pending) this.stopping = undefined })
    this.stopping = pending
    controller.abort()
    return pending
  }

  private async execute(code: string, files: PythonFile[], path?: string): Promise<PythonResult> {
    if (this.stopping) throw new Error('正在停止后台任务，请等待停止确认')
    if (this.controller) throw new Error('Python 正在执行，请等待或重试停止')
    const protoId = this.protoId()
    if (!protoId) throw new Error('缺少案例编号，无法提交到后台沙箱')

    const controller = new AbortController()
    this.controller = controller
    this.activeProtoId = protoId
    const began = performance.now()
    let hadError = false
    let finished = false
    const displayFiles: PythonOutputFile[] = []
    let displaySeq = 0
    let outputPaths: string[] = []

    try {
      const response = await runJupyter(protoId, { code, path, files: files.map(toSourceFile) }, controller.signal)
      await parseJupyterStream(response, (event) => {
        switch (event.type) {
          case 'status':
            this.reportStatus(String(event.text ?? ''))
            break
          case 'stdout':
            this.markReady()
            this.hooks.output('stdout', String(event.text ?? ''))
            break
          case 'stderr':
            this.hooks.output('stderr', String(event.text ?? ''))
            break
          case 'error': {
            hadError = true
            const traceback = Array.isArray(event.traceback) ? event.traceback.join('\n') : ''
            const line = traceback || `${event.ename ?? 'Error'}: ${event.evalue ?? ''}`
            this.hooks.output('stderr', line.endsWith('\n') ? line : `${line}\n`)
            break
          }
          case 'result':
          case 'display': {
            this.markReady()
            const data = event.data ?? {}
            const png = typeof data['image/png'] === 'string' ? data['image/png'] : ''
            if (png) {
              const path = `output/display_${displaySeq++}.png`
              displayFiles.push({ path, bytes: base64ToBytes(png) })
              this.hooks.output('system', `[图像输出] ${path}\n`)
            } else if (typeof data['text/plain'] === 'string') {
              const text = data['text/plain']
              this.hooks.output('stdout', text.endsWith('\n') ? text : `${text}\n`)
            }
            break
          }
          case 'done':
            finished = true
            if (Array.isArray(event.outputs)) {
              outputPaths = event.outputs.filter(path => typeof path === 'string')
            }
            if (event.status === 'error') hadError = true
            break
          default:
            break
        }
      }, controller.signal)

      if (controller.signal.aborted) throw new DOMException('运行已停止', 'AbortError')
      if (!finished) throw new Error('执行连接已结束，但未收到完成确认；请停止后台任务后重试')
      if (outputPaths.length) this.reportStatus(`正在加载本次生成的 ${outputPaths.length} 个产物…`)
      const collected = await this.collectOutputs(protoId, outputPaths, controller.signal)
      return {
        exitCode: hadError ? 1 : 0,
        elapsedMs: Math.round(performance.now() - began),
        files: mergeFiles(collected, displayFiles.filter(file => !outputPaths.includes(file.path))),
      }
    } finally {
      if (this.controller === controller && !controller.signal.aborted && finished) {
        this.controller = undefined
        this.activeProtoId = ''
      }
    }
  }

  private reportStatus(text: string): void {
    if (!text) return
    this.hooks.status(text)
    this.hooks.output('system', `${text}\n`)
  }

  private markReady(): void {
    if (this.booted) return
    this.booted = true
    this.hooks.ready(READY_LABEL)
  }

  /** Only the paths acknowledged by this run; server copies are already saved. */
  private async collectOutputs(protoId: string, paths: string[], signal: AbortSignal): Promise<PythonOutputFile[]> {
    const out: PythonOutputFile[] = []
    for (const path of new Set(paths)) {
      try {
        const bytes = await sandboxWorkspaceApi.download(protoId, path, signal)
        out.push({ path, bytes, persisted: true })
      } catch {
        if (signal.aborted) throw new DOMException('运行已停止', 'AbortError')
        this.hooks.output('system', `已存到本站，但未能读取本次产物 ${path}，请从本站产物下载。\n`)
      }
    }
    return out
  }

}

function toSourceFile(file: PythonFile): JupyterSourceFile {
  if (typeof file.content === 'string') {
    return { path: file.path, content: file.content, encoding: 'utf8' }
  }
  return { path: file.path, content: bytesToBase64(file.content), encoding: 'base64' }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...Array.from(bytes.subarray(i, i + chunk)))
  }
  return btoa(binary)
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

function mergeFiles(first: PythonOutputFile[], second: PythonOutputFile[]): PythonOutputFile[] {
  const seen = new Set<string>()
  const out: PythonOutputFile[] = []
  for (const file of [...first, ...second]) {
    if (seen.has(file.path)) continue
    seen.add(file.path)
    out.push(file)
  }
  return out
}
