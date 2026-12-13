import { http } from './http'

export interface QueueItem {
  queueItemId: string
  text: string
  blocks: Array<{ type: string; text?: string; ref?: string; name?: string }> | null
  dispatchState: 'queued' | 'reserved' | 'promoting' | 'drained'
}
export interface QueueSnapshot {
  revision: number
  autoDrain: boolean
  pauseReason: string | null
  items: QueueItem[]
}
export interface QueueCommand {
  commandId: string
  baseRevision: number
  type: string
  payload: Record<string, unknown>
}
const base = (agentId: string, sessionId: string) =>
  `/api/agents/${encodeURIComponent(agentId)}/sessions/${encodeURIComponent(sessionId)}/input-queue`

function snapshot(raw: unknown): QueueSnapshot {
  const value = raw as QueueSnapshot | null
  if (!value || !Number.isSafeInteger(value.revision) || value.revision < 0
    || typeof value.autoDrain !== 'boolean'
    || !(value.pauseReason === null || typeof value.pauseReason === 'string')
    || !Array.isArray(value.items) || value.items.some(item => !item
      || typeof item.queueItemId !== 'string' || typeof item.text !== 'string'
      || !['queued', 'reserved', 'promoting', 'drained'].includes(item.dispatchState)
      || !(item.blocks === null || (Array.isArray(item.blocks) && item.blocks.every(block =>
        block && typeof block.type === 'string'
        && (block.text === undefined || typeof block.text === 'string')
        && (block.ref === undefined || typeof block.ref === 'string')
        && (block.name === undefined || typeof block.name === 'string')))))) {
    throw new Error('服务端队列响应格式不正确')
  }
  return value
}
export async function fetchInputQueue(agentId: string, sessionId: string): Promise<QueueSnapshot> {
  return snapshot(await http.get(base(agentId, sessionId)))
}
export async function commandInputQueue(agentId: string, sessionId: string, command: QueueCommand) {
  const result = await http.post<{
    ack: string; reason?: string; snapshot: unknown
  }>(`${base(agentId, sessionId)}/commands`, command)
  if (!result || !['accepted', 'duplicate', 'noop', 'stale', 'rejected'].includes(result.ack)) {
    throw new Error('服务端队列回执格式不正确')
  }
  return { ...result, snapshot: snapshot(result.snapshot) }
}
