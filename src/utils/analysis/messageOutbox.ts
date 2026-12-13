import { reactive } from 'vue'
import { createUuid } from '../uuid'
import type { AttachmentItem } from '@/types/sandbox'

export type DeliveryStatus = 'queued' | 'uploading' | 'sending' | 'confirming' | 'sent' | 'failed' | 'stopped'
export interface OutboxFile { file: File; uploaded?: AttachmentItem; error: string }
export interface OutboxMessage {
  id: string
  text: string
  files: OutboxFile[]
  status: DeliveryStatus
  note: string
}
export interface OutboxPorts {
  ready(signal: AbortSignal): Promise<'ready' | 'busy' | 'gate'>
  upload(file: File, signal: AbortSignal): Promise<AttachmentItem>
  send(text: string, signal: AbortSignal, accepted: () => void): Promise<{ ok: boolean; note: string; pending?: boolean }>
  interrupt(): Promise<void>
}

/** Same-session FIFO. Only explicit retries can repeat an uncertain submission. */
export function createMessageOutbox(ports: OutboxPorts, pollMs = 1500) {
  const state = reactive({ items: [] as OutboxMessage[], paused: false, stopping: false, note: '' })
  let timer: ReturnType<typeof setTimeout> | undefined
  let active: AbortController | null = null
  let activeItem: OutboxMessage | null = null
  let draining = false
  let disposed = false

  function enqueue(text: string, files: File[], { next = false } = {}): string {
    const item: OutboxMessage = { id: createUuid(), text: text.trim(),
      files: files.map(file => ({ file, error: '' })), status: 'queued', note: '等待发送' }
    if (next) state.items.unshift(item)
    else state.items.push(item)
    void pump()
    return item.id
  }

  async function pump(): Promise<void> {
    clearTimeout(timer)
    if (disposed || draining || activeItem?.status === 'confirming' || state.paused || state.stopping) return
    const item = state.items.find(item => item.status === 'queued')
    if (!item) return
    draining = true
    const controller = new AbortController()
    active = controller
    activeItem = item
    const signal = controller.signal
    try {
      const ready = await ports.ready(signal)
      if (signal.aborted || disposed || state.paused) return
      if (ready !== 'ready') {
        item.note = ready === 'gate' ? '等待你处理右侧确认卡' : '任务正在执行 空闲后自动发送'
        return
      }
      item.status = 'uploading'
      for (const attachment of item.files) {
        if (attachment.uploaded) continue
        attachment.error = ''
        item.note = `正在上传 ${attachment.file.name}`
        try { attachment.uploaded = await ports.upload(attachment.file, signal) }
        catch (error) {
          attachment.error = error instanceof Error ? error.message : '上传失败'
          throw new Error(`「${attachment.file.name}」上传失败 ${attachment.error}`)
        }
        if (signal.aborted || disposed) return
      }
      if (signal.aborted || disposed) return
      item.status = 'sending'
      item.note = '正在提交 等待智能体受理'
      const refs = item.files.map(attachment => `${attachment.file.name}：${attachment.uploaded!.ref}`)
      const text = [item.text || '请读取这些附件', ...(refs.length ? ['\n本条消息的附件：', ...refs] : [])].join('\n')
      const receipt = { accepted: false }
      const result = await ports.send(text, signal, () => {
        if (signal.aborted || disposed) return
        receipt.accepted = true
        const wasConfirming = item.status === 'confirming'
        item.status = 'sent'
        item.note = '智能体已受理'
        if (wasConfirming) {
          if (active === controller) { active = null; activeItem = null }
          if (!state.stopping) resume()
        }
      })
      if (signal.aborted || disposed) return
      if (result.pending && !receipt.accepted) {
        item.status = 'confirming'
        item.note = result.note
        state.paused = true
      } else if (result.pending) { item.status = 'sent'; item.note = '智能体已受理' }
      else if (result.ok) { item.status = 'sent'; item.note = '已发送' }
      else {
        // Accepted messages stay sent: retrying could execute the instruction twice.
        if (!receipt.accepted) {
          item.status = 'failed'
          state.paused = true
        } else if (state.items.some(m => m.status === 'queued')) {
          state.paused = true
        }
        item.note = result.note
      }
    } catch (error) {
      if (signal.aborted || disposed) return
      if (item.status !== 'sent') item.status = 'failed'
      item.note = error instanceof Error ? error.message : '发送失败 请核对会话后重试'
      state.paused = true
    } finally {
      if (active === controller && item.status !== 'confirming') { active = null; activeItem = null }
      draining = false
      if (!disposed && !state.paused) timer = setTimeout(() => { void pump() }, pollMs)
    }
  }

  function update(id: string, text: string): void {
    const item = state.items.find(item => item.id === id)
    if (item && (item.status === 'queued' || item.status === 'failed')) {
      if (activeItem?.id === id) active?.abort()
      item.text = text.trim()
      item.status = 'queued'
      item.note = '已更新 等待发送'
    }
  }
  function remove(id: string): void {
    const item = state.items.find(item => item.id === id)
    if (item && item.status !== 'uploading' && item.status !== 'sending' && item.status !== 'confirming') {
      if (activeItem?.id === id && item.status === 'queued') active?.abort()
      state.items.splice(state.items.indexOf(item), 1)
    }
  }
  function resume(): void { state.paused = false; state.note = ''; void pump() }

  async function stop(): Promise<boolean> {
    if (state.stopping) return false
    state.paused = true
    state.stopping = true
    state.note = '正在停止当前任务'
    try {
      await ports.interrupt()
      active?.abort()
      for (const item of state.items) {
        if (item.status === 'sending' || item.status === 'uploading' || item.status === 'confirming') {
          item.status = 'stopped'; item.note = '已停止 请核对会话后决定是否重新发送'
        }
      }
      state.note = '已请求停止 排队消息已暂停'
      return true
    } catch (error) {
      state.note = `停止失败 ${error instanceof Error ? error.message : '请稍后重试'} 排队消息保持暂停`
      return false
    } finally { state.stopping = false }
  }

  async function interruptAndSend(id: string): Promise<void> {
    if (!await stop() || disposed) return
    const index = state.items.findIndex(item => item.id === id && item.status === 'queued')
    if (index < 0) return
    state.items.unshift(...state.items.splice(index, 1))
    resume()
  }
  async function submit(text: string, files: File[], delivery: 'queue' | 'interrupt' = 'queue'): Promise<void> {
    state.paused = true
    const id = enqueue(text, files)
    try {
      const ready = await ports.ready(new AbortController().signal)
      if (disposed) return
      if (delivery === 'interrupt' && ready === 'busy') await interruptAndSend(id)
      else {
        if (ready === 'busy') state.items.find(item => item.id === id)!.note = '任务正在执行 本轮结束后自动发送'
        resume()
      }
    } catch (error) {
      if (disposed) return
      const item = state.items.find(item => item.id === id)!
      item.status = 'failed'
      item.note = error instanceof Error ? error.message : '发送失败 请核对会话后重试'
    }
  }
  function dispose(): void {
    disposed = true
    clearTimeout(timer)
    active?.abort()
  }
  return { state, enqueue, submit, update, remove, resume, pump, stop, interruptAndSend, dispose }
}
