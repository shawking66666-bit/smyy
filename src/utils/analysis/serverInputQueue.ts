import { reactive } from 'vue'
import { createUuid } from '../uuid'
import type { QueueCommand, QueueSnapshot } from '@/api/inputQueue'

interface Ports {
  read(): Promise<QueueSnapshot>
  command(command: QueueCommand): Promise<{ ack: string; reason?: string; snapshot: QueueSnapshot }>
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
  key: string
}

/** Service queue owns delivery. The browser only submits commands and reads snapshots. */
export function createServerInputQueue(ports: Ports) {
  const state = reactive({ snapshot: null as QueueSnapshot | null, saving: false, uncertain: false, note: '' })
  let disposed = false
  const saved = ports.storage.getItem(ports.key)
  let pending: { command: QueueCommand; createdAt: number } | null = saved ? JSON.parse(saved) : null
  state.uncertain = !!pending

  function apply(next: QueueSnapshot) {
    if (!disposed && (!state.snapshot || next.revision >= state.snapshot.revision)) state.snapshot = next
  }
  async function refresh() { apply(await ports.read()) }

  async function deliver() {
    const submission = pending!
    if (Date.now() - submission.createdAt > 24 * 60 * 60 * 1000) {
      throw new Error('这条未确认提交已超过核对期限 请先查看会话历史 再决定是否重新发送')
    }
    for (let attempt = 0; attempt < 3; attempt++) {
      ports.storage.setItem(ports.key, JSON.stringify(submission))
      const result = await ports.command(submission.command)
      if (disposed) return
      apply(result.snapshot)
      if (result.ack === 'stale') {
        submission.command.baseRevision = result.snapshot.revision
        continue
      }
      pending = null; state.uncertain = false
      ports.storage.removeItem(ports.key)
      if (result.ack === 'rejected') {
        const notes: Record<string, string> = { locked: '消息已开始处理 无法再编辑或取消',
          queueFull: '服务端队列已满 请稍后发送', notFound: '消息已发出或不存在 请刷新队列',
          sessionArchived: '当前会话已归档', invalid: '消息内容不可用 请检查后重试' }
        throw new Error(notes[result.reason || ''] || '服务端未接收这次操作 请稍后重试')
      }
      state.note = ''
      return
    }
    throw new Error('队列已变化 请核对提交后重试')
  }
  async function run(type: string, payload: Record<string, unknown>) {
    if (state.saving || pending) throw new Error('请先核对上一条提交 不要重复发送')
    state.saving = true
    try {
      await refresh()
      if (disposed) return
      pending = { command: { commandId: createUuid(), baseRevision: state.snapshot!.revision, type, payload }, createdAt: Date.now() }
      await deliver()
    } catch (error) {
      state.uncertain = !!pending
      state.note = pending ? '提交结果待核对 原消息和附件已保留 请勿重复发送' : ''
      throw error
    } finally { state.saving = false }
  }
  async function verify() {
    if (!pending || state.saving) return
    state.saving = true
    try { await deliver() }
    finally { state.saving = false }
  }
  return { state, refresh, run, verify, dispose() { disposed = true } }
}
