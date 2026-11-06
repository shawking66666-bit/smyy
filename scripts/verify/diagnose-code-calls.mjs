// 只查看异常阶段的工具调用和运行状态，省略会话消息及凭证。
const session = 'main-dbd24f1e-d78e-4aa2-96e0-17095f5bd8ab'
const token = localStorage.getItem('agent_access_token') || localStorage.getItem('access_token') || ''
let cursor = 139600
const selected = []
for (let page = 0; page < 4; page++) {
  const query = new URLSearchParams({ sessionId: session, afterSequence: String(cursor), limit: '500' })
  const response = await fetch(`/api/agui-events?${query}`, { headers: { Authorization: `Bearer ${token}` } })
  if (!response.ok) throw new Error(`事件查询失败 HTTP ${response.status}`)
  const result = await response.json()
  for (const item of result.events || []) {
    const event = item.payload || {}
    if (/^(RUN_STARTED|RUN_FINISHED|RUN_ERROR|TOOL_CALL_START|TOOL_CALL_ARGS|TOOL_CALL_END|TOOL_CALL_RESULT|TEXT_MESSAGE_START)$/.test(event.type || '')) {
      const copy = { ...event }
      delete copy.input
      selected.push({ seq: item.eventSequence, runId: item.runId, event: copy })
    }
  }
  if (!result.events?.length || result.nextAfterSequence <= cursor) break
  cursor = result.nextAfterSequence
}
console.log(JSON.stringify({ session, events: selected }, null, 2))
