import type { SessionTextMessage } from '@/api/session'
import { blockHTML } from './render'
import { liveBlocks, liveSyncText } from './index'

export const ASK_PROMPT_BOUNDARY = '\n\n## 这一轮的边界\n'

export function workbenchTranscriptText(message: SessionTextMessage): string {
  const parts = message.content.filter(block => block.type === 'text').map(block => block.text ?? '')
  if (message.role === 'assistant') return parts.join('\n\n')
  const prompt = parts.join('')
  const boundary = prompt.lastIndexOf(ASK_PROMPT_BOUNDARY)
  // 只还原工作台的自由输入。开场、闸门回传和后台唤醒也可能以 user 角色入库。
  return message.role === 'user' && message.metadata?.synthetic !== true && boundary >= 0
    ? prompt.slice(0, boundary)
    : ''
}

const recoveredReplies = new WeakMap<HTMLElement, string>()

type TranscriptReconciliation =
  | { mode: 'follow' }
  | { mode: 'reconnect'; host: HTMLElement | null | undefined }

export function reconcileWorkbenchTranscript(
  liveBox: HTMLElement,
  messages: SessionTextMessage[],
  recovery: TranscriptReconciliation,
): void {
  const ids = new Set(liveBlocks(liveBox).filter(block => block.kind === 'text').map(block => block.id))
  let replies = messages.filter(message => message.role === 'assistant')
  if (recovery.mode === 'follow') {
    const first = replies.findIndex(message => ids.has(message.id))
    replies = first >= 0 ? replies.slice(first) : replies.slice(-1)
  } else if (recovery.host) {
    // 历史消息各有气泡，不并入当前轮的实时容器。
    replies = replies.filter(message => ids.has(message.id))
  }
  for (const message of replies) {
    const text = workbenchTranscriptText(message)
    if (text) liveSyncText(liveBox, message.id, text)
  }
  if (recovery.mode === 'reconnect' && recovery.host) {
    restoreWorkbenchTranscript(recovery.host, messages, liveBox)
  }
}

function restoreWorkbenchTranscript(host: HTMLElement, messages: SessionTextMessage[], liveBox: HTMLElement): void {
  const byId = new Map<string, HTMLElement>()
  const legacy = new Map<string, HTMLElement[]>()
  const messageIds = new Set(messages.map(item => item.id).filter(Boolean))
  const keyOf = (role: string, content: string): string => role + '\n' + content.replace(/\s+/g, ' ').trim()
  for (const node of host.querySelectorAll<HTMLElement>('.msg [data-transcript-id], .msg[data-transcript-id]')) {
    const message = node.closest<HTMLElement>('.msg')!
    if (message.parentElement !== host) continue
    const id = node.dataset.transcriptId!
    const existing = byId.get(id)
    if (existing && recoveredReplies.has(existing)) existing.remove()
    else if (existing && recoveredReplies.has(message)) { message.remove(); continue }
    byId.set(id, message)
  }
  for (const node of host.querySelectorAll<HTMLElement>('.msg.me > .bubble > .txt, .msg.ai .lv-answer')) {
    const message = node.closest<HTMLElement>('.msg')!
    const tagged = node.closest<HTMLElement>('[data-transcript-id]')
    if (message.parentElement !== host || (tagged && messageIds.has(tagged.dataset.transcriptId!))) continue
    const role = message.classList.contains('me') ? 'user' : 'assistant'
    const content = role === 'user' ? node.innerHTML.replace(/<br\s*\/?\s*>/gi, '\n') : node.textContent ?? ''
    const key = keyOf(role, content)
    const matches = legacy.get(key) ?? []
    matches.push(node)
    legacy.set(key, matches)
  }

  const doc = host.ownerDocument
  const liveMessage = liveBox.closest<HTMLElement>('.msg')
  let anchor: HTMLElement | null = null
  for (const item of [...messages].reverse()) {
    const existing = byId.get(item.id)
    if (existing) {
      const previous = recoveredReplies.get(existing)
      if (previous !== undefined) {
        const text = workbenchTranscriptText(item)
        if (text.trim() && previous !== text) {
          existing.querySelector('.txt')!.innerHTML = blockHTML({ kind: 'text', id: item.id, text, raw: text, pending: '', done: true })
          recoveredReplies.set(existing, text)
        }
      }
      anchor = existing
      continue
    }
    const text = workbenchTranscriptText(item)
    if (!item.id || !text.trim()) continue
    const user = item.role === 'user'
    const body = doc.createElement('div')
    body.className = 'txt'
    if (user) {
      text.split('\n').forEach((line, index) => {
        if (index) body.append(doc.createElement('br'))
        body.append(line)
      })
    } else {
      body.innerHTML = blockHTML({ kind: 'text', id: item.id, text, raw: text, pending: '', done: true })
      if (!body.textContent?.trim()) continue
    }
    const answer = body.querySelector('.lv-answer')
    const legacyNode = legacy.get(keyOf(item.role, user ? body.innerHTML.replace(/<br>/g, '\n') : answer?.textContent ?? ''))?.pop()
    if (legacyNode) {
      legacyNode.dataset.transcriptId = item.id
      anchor = legacyNode.closest<HTMLElement>('.msg')!
      byId.set(item.id, anchor)
      continue
    }
    const message = doc.createElement('div')
    message.className = user ? 'msg me' : 'msg ai'
    message.dataset.transcriptId = item.id
    if (!user) recoveredReplies.set(message, text)
    const bubble = doc.createElement('div')
    bubble.className = 'bubble'
    bubble.append(body)
    message.append(bubble)
    const activeTurn = user && item.id === `u-${liveBox.dataset.runId}`
    const liveHasTranscript = !!liveMessage?.querySelector('[data-transcript-id]')
    const fallback = liveMessage?.parentElement === host && (activeTurn || !liveHasTranscript) ? liveMessage : null
    host.insertBefore(message, anchor ?? fallback)
    anchor = message
    byId.set(item.id, message)
  }
}
