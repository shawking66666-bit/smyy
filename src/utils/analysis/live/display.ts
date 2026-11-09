/** 共用显示适配：原文供协议/去重使用，展示结果供实时块与沙箱消息使用。 */
import { createDialogueView, isSystemInjectedText } from './filter'
import { cleanDsmlSnapshot } from './dsml'
import { dialogueFilterMode, shadowText } from './shadow'

export function cleanAssistantSnapshot(host: HTMLElement): void {
  if (dialogueFilterMode() === 'on') cleanDsmlSnapshot(host)
}

export function createAssistantDisplayView() {
  const view = createDialogueView()
  return (raw: string, final = true) => dialogueFilterMode() === 'on' ? view.sync(raw, final) : { display: raw, items: [] }
}

export function createAssistantTextView(): (raw: string, final?: boolean) => string {
  const view = createAssistantDisplayView()
  return (raw, final = true) => view(raw, final).display
}

interface DisplayMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  local?: boolean
  userAuthored?: boolean
  metadata?: Record<string, unknown> | null
  displayRole?: 'system'
}

/** 每个对话组件一份缓存；按消息 id 重用流式状态，切会话后清理。 */
export function createChatDisplay() {
  const views = new Map<string, ReturnType<typeof createAssistantTextView>>()
  return <T extends DisplayMessage>(messages: T[], running = false): T[] => {
    const ids = new Set(messages.map((m) => m.id))
    for (const id of views.keys()) if (!ids.has(id)) views.delete(id)
    const activeId = running ? messages.slice().reverse().find((m) => m.role === 'assistant' && m.local)?.id : undefined
    const out: T[] = []
    for (const m of messages) {
      if (m.role === 'user') {
        if (dialogueFilterMode() === 'on' && !m.local && !m.userAuthored) {
          // 审批超时是用户需要知道的状态，即便有 synthetic 标记也必须保留。
          if (m.text.trimStart().startsWith('[平台留痕]')) {
            out.push({ ...m, displayRole: 'system', text: m.text.trimStart().slice('[平台留痕]'.length).trimStart() })
            continue
          }
          if (m.metadata?.synthetic === true || m.id.startsWith('__compaction_summary__:') || isSystemInjectedText(m.text)) continue
        }
        out.push(m)
        continue
      }
      let view = views.get(m.id)
      if (!view) { view = createAssistantTextView(); views.set(m.id, view) }
      const final = m.id !== activeId
      if (final) shadowText('transcript', m.text, m.id)
      const text = view(m.text, final)
      if (text.trim()) out.push({ ...m, text })
    }
    return out
  }
}
