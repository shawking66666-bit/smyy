const session = 'main-dbd24f1e-d78e-4aa2-96e0-17095f5bd8ab'
const token = localStorage.getItem('agent_access_token') || localStorage.getItem('access_token') || ''
const query = new URLSearchParams({ sessionId: session, afterSequence: '140800', limit: '500' })
const response = await fetch(`/api/agui-events?${query}`, { headers: { Authorization: `Bearer ${token}` } })
if (!response.ok) throw new Error(`事件查询失败 HTTP ${response.status}`)
const page = await response.json()
const items = page.events || []
const start = items.find(x => x.payload?.type === 'TOOL_CALL_START' && x.payload?.toolCallName === 'agent_spawn')
const id = start?.payload?.toolCallId
const call = items.filter(x => id && x.payload?.toolCallId === id).map(x => ({ seq: x.eventSequence, type: x.payload.type, args: x.payload.delta, result: typeof x.payload.content === 'string' ? x.payload.content.slice(0, 1800) : x.payload.content }))
const finishes = items.filter(x => /^(RUN_ERROR|RUN_FINISHED)$/.test(x.payload?.type || '')).map(x => ({ seq: x.eventSequence, event: x.payload }))
console.log(JSON.stringify({ call, finishes }, null, 2))
