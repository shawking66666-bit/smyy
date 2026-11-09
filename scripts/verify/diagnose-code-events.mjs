// 只读取故障会话最近的事件，汇总消息和工具调用。
const session = 'main-dbd24f1e-d78e-4aa2-96e0-17095f5bd8ab'
const token = localStorage.getItem('agent_access_token') || localStorage.getItem('access_token') || ''
const get = async (params) => {
  const response = await fetch(`/api/agui-events?${new URLSearchParams({ sessionId: session, ...params })}`, { headers: { Authorization: `Bearer ${token}` } })
  if (!response.ok) throw new Error(`事件查询失败 HTTP ${response.status}`)
  return response.json()
}
const mark = await get({ latest: 'true' })
let cursor = Math.max(0, (mark.nextAfterSequence || 0) - 2500)
const messages = new Map()
const tools = []
for (let page = 0; page < 6; page++) {
  const result = await get({ afterSequence: String(cursor), limit: '500' })
  for (const item of result.events || []) {
    const event = item.payload || {}
    if (event.type === 'TEXT_MESSAGE_CONTENT') {
      const id = event.messageId || 'unknown'
      messages.set(id, (messages.get(id) || '') + (event.delta || ''))
    }
    if (event.type === 'TOOL_CALL_START') tools.push({ sequence: item.eventSequence, runId: item.runId, name: event.toolCallName })
  }
  if (!result.events?.length || result.nextAfterSequence <= cursor) break
  cursor = result.nextAfterSequence
}
const output = { session, watermark: mark.nextAfterSequence, messages: [...messages.values()].filter(Boolean).slice(-15).map(t => t.slice(0, 1200)), tools: tools.slice(-40) }
console.log(JSON.stringify(output, null, 2))
export default output
