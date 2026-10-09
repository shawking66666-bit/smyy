/** Read-only synchronization: background wakeups use a different SSE request. */
import { http } from '@/modules/sandbox/api/http'

export interface SessionTextMessage {
  id: string
  role: string
  createdAt?: string
  content: Array<{ type: string; text?: string }>
}
export interface SessionProgress {
  nextAction?: string
  progressLine?: string
  stallNow?: boolean
  hitlStuck?: boolean
}
export interface SyncedChatMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  at: number
  remoteId?: string
  local?: boolean
}
const base = (agentId: string, sessionId: string): string =>
  '/api/agents/' + encodeURIComponent(agentId) + '/sessions/' + encodeURIComponent(sessionId)

export function fetchSessionTranscript(agentId: string, sessionId: string): Promise<{ messages: SessionTextMessage[] }> {
  return http.get(base(agentId, sessionId) + '/transcript')
}
export function fetchSessionProgress(agentId: string, sessionId: string): Promise<SessionProgress> {
  return http.get(base(agentId, sessionId) + '/progress')
}

/** Match IDs first; exact text fallback consumes each optimistic bubble at most once.
 * Keep unpersisted local messages until the backend acknowledges them; server snapshots
 * are authoritative only for persisted messages, not optimistic user input.
 */
export function mergeTranscript(local: SyncedChatMessage[], remote: SessionTextMessage[]): SyncedChatMessage[] {
  const consumed = new Set<string>()
  const seen = new Set<string>()
  const out: SyncedChatMessage[] = []
  for (const item of remote) {
    if (!item.id || seen.has(item.id) || (item.role !== 'user' && item.role !== 'assistant')) continue
    seen.add(item.id)
    const text = (item.content ?? []).filter(b => b.type === 'text').map(b => b.text ?? '').join('')
    if (!text) continue
    const match = local.find(m => !consumed.has(m.id) && (m.id === item.id || m.remoteId === item.id)) ??
      local.find(m => m.local && !consumed.has(m.id) && m.role === item.role && m.text === text)
    if (match) consumed.add(match.id)
    out.push({ id: match?.id ?? item.id, remoteId: item.id, role: item.role, text,
      at: Date.parse(item.createdAt ?? '') || match?.at || 0 })
  }
  return [...out, ...local.filter(m => m.local && !consumed.has(m.id))]
}
