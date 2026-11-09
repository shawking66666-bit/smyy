// 在故障页面控制台导入；只读取当前登录态与指定会话，不刷新凭证或发起智能体运行。
const agent = '14ef7e16-06c8-34ff-8845-c19866cb2689'
const session = 'main-dbd24f1e-d78e-4aa2-96e0-17095f5bd8ab'
const root = `/api/agents/${agent}/sessions/${session}`
const token = localStorage.getItem('agent_access_token') || localStorage.getItem('access_token') || ''
const identity = (key) => {
  try {
    const value = localStorage.getItem(key)
    if (!value) return { present: false }
    const p = JSON.parse(atob(value.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
    return { present: true, username: p.username, userId: p.sub, expiresAt: new Date(p.exp * 1000).toISOString(), expired: Date.now() >= p.exp * 1000 }
  } catch { return { present: true, unreadable: true } }
}
const output = { origin: location.origin, session, businessIdentity: identity('access_token'), agentIdentity: identity('agent_access_token'), hasAgentRefreshToken: !!localStorage.getItem('agent_refresh_token'), responses: {} }
for (const path of [`${root}/transcript?limit=10`, `${root}/extensions`, `${root}/run-status`, `${root}/live-interrupts`, `/api/agui-events?sessionId=${session}&latest=true`]) {
  try {
    const response = await fetch(path, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10000) })
    const raw = await response.text()
    let data
    try { data = JSON.parse(raw) } catch { data = raw.slice(0, 300) }
    if (path.includes('/transcript') && data.messages) {
      data.messages = data.messages.map(m => ({ role: m.role, at: m.createdAt, content: (m.content || []).map(c => ({ type: c.type, name: c.name, text: c.text?.slice(0, 1200), input: c.type === 'tool_call' ? c.input?.slice(0, 300) : undefined, output: c.type === 'tool_result' ? c.output?.slice(0, 500) : undefined })) }))
    }
    if (path.endsWith('/extensions') && data.entries) data = { entries: data.entries.filter(e => e.key === 'chatModelConfig') }
    output.responses[path] = { status: response.status, data }
  } catch (e) { output.responses[path] = { error: e.message } }
}
console.log(JSON.stringify(output, (key, value) => /token|secret|password|api.?key/i.test(key) && !key.startsWith('has') ? '[redacted]' : value, 2))
export default output
