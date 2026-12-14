import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const root = path.resolve(import.meta.dirname, '..')
const storage = new Map()
globalThis.localStorage = globalThis.sessionStorage = {
  getItem: k => storage.get(k) ?? null,
  setItem: (k, v) => storage.set(k, String(v)),
  removeItem: k => storage.delete(k),
}
globalThis.window = {
  location: { origin: 'http://localhost:5181' },
  setTimeout: callback => setTimeout(callback, 0),
  clearTimeout, setInterval, clearInterval,
  addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
}
let env
globalThis.fetch = async (input, options) => {
  const url = new URL(String(input), window.location.origin)
  if (url.pathname.startsWith('/agui/run/')) {
    env.runs++
    env.runBody = JSON.parse(options.body)
    env.runBodies?.push(env.runBody)
    if (env.consumeOnResume && env.runBody.resume?.length) {
      env.interrupts = []
      env.forms = []
    }
    if (env.runTransport) return env.runTransport(options.signal)
    if (env.events) return new Response(env.events.map(event => 'data: ' + JSON.stringify(event) + '\n\n').join(''))
    return new Response('data: ' + JSON.stringify({ type: 'RUN_ERROR', message: 'Thread has unresolved interrupts; RunAgentInput.resume must address all of them' }) + '\n\n')
  }
  if (url.pathname.endsWith('/live-interrupts')) return Response.json((env.interrupts ?? []).map(item => typeof item === 'string' ? item : item.interruptId))
  if (url.pathname.endsWith('/form-interrupts') && options?.method === 'PUT') {
    env.forms = [JSON.parse(options.body)]
    return new Response(null, { status: 204 })
  }
  if (url.pathname.endsWith('/form-interrupts')) return Response.json(env.forms ?? [])
  /* 提交受理后按 toolCallId 精确删除登记（DELETE …/form-interrupts/{toolCallId}） */
  if (url.pathname.includes('/form-interrupts/')) return new Response(null, { status: 204 })
  if (url.pathname.endsWith('/transcript')) return env.transcriptFetch
    ? env.transcriptFetch()
    : Response.json({
        messages: env.transcript ?? [],
        stale: env.transcriptStale,
        ...(typeof env.transcriptRunning === 'boolean' ? { running: env.transcriptRunning } : {}),
      })
  if (url.pathname.endsWith('/notify/stream')) return new Response(new ReadableStream())
  if (url.pathname.endsWith('/progress')) {
    if (env.progressLost) throw new Error('progress unavailable')
    return Response.json({ nextAction: env.action })
  }
  if (url.pathname.endsWith('/run-status')) {
    env.onStatus?.()
    if (env.lost) throw new Error('offline')
    return Response.json(env.runStatus ?? { running: false, pendingWork: false })
  }
  if (url.pathname.endsWith('/artifacts/content')) {
    env.contentReads?.push(url.searchParams.get('path'))
    if (env.readContent) return env.readContent(url, options)
    const path = url.searchParams.get('path')
    if (env.failPaths?.includes(path)) throw new Error('content unavailable')
    return Response.json({ content: env.content ? env.content[path] ?? '' : env.report })
  }
  if (url.pathname.endsWith('/artifacts')) {
    env.treeReads++
    return Response.json(typeof env.tree === 'function' ? env.tree(env.treeReads) : env.tree)
  }
  if (url.pathname.endsWith('/agui-events')) {
    if (env.eventFetch) return env.eventFetch(url)
    return Response.json({ latest: false })
  }
  throw new Error(`Unexpected request: ${url}`)
}
const out = await build({
  stdin: { contents: `export { state, followAdopted, followSession, askAgent, unwatchSession, rebuildGateFor, gateSubmit, gateOf, watchSession, reconnectConversation, resetRuns, reuse, suspend, cancelRun, start } from '@/stores/analysis';
    export { harvestAnalysis, readAnalysisSnapshot } from '@/api/analysisRun';
    export { fetchArtifactTree } from '@/api/artifact';
    export { liveBlocks, liveBeginOn, liveFeed, liveClose, liveMount } from '@/utils/analysis/live';
    export { reconcileWorkbenchTranscript, workbenchTranscriptText, ASK_PROMPT_BOUNDARY } from '@/utils/analysis/live/workbenchTranscript';
    export { refreshTaskScope } from '@/stores/taskScope';
    export { beginTask, setTaskCase, setTaskThread, removeTask, selectTask, currentTask } from '@/stores/tasks';
    export { agentClearAll, peekAgentRuns } from '@/stores/workbenchAgent';
    export { artifactMount, artifactReset, artifactRefresh, sessionThreadFor } from '@/utils/analysis/artifact';
    export { notifyAll } from '@/stores/notifyStream';
    export { recoverAguiEvents, followAguiEvents } from '@/api/aguiEvents';`,
    resolveDir: root, loader: 'ts' },
  bundle: true, platform: 'browser', format: 'esm', write: false,
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' },
  plugins: [{ name: 'test-alias', setup(api) {
    api.onResolve({ filter: /^@\// }, ({ path: name }) => {
      const base = path.join(root, 'src', name.slice(2))
      return { path: [`${base}.ts`, path.join(base, 'index.ts')].find(fs.existsSync) }
    })
    // 只在测试 bundle 中开放内部入口，执行原始 store 和真实产物解析逻辑。
    api.onLoad({ filter: /[\\/]stores[\\/]analysis\.ts$/ }, ({ path: file }) => ({
      contents: fs.readFileSync(file, 'utf8') + '\nexport { state, followAdopted, followSession, rebuildGateFor };', loader: 'ts',
    }))
    api.onLoad({ filter: /[\\/]stores[\\/]notifyStream\.ts$/ }, ({ path: file }) => ({
      contents: fs.readFileSync(file, 'utf8') + '\nexport { notifyAll };', loader: 'ts',
    }))
  } }],
})
const M = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))
test.afterEach(() => { M.agentClearAll(); M.unwatchSession(); M.liveMount(null); storage.clear() })
const gate = { caseId: 'case', threadId: 'session', interruptId: 'gate', runId: 'run' }
test('事件跟随遇到临时断连后从原游标恢复', async () => {
  const cursors = []
  const received = []
  let stopped = false
  setup({ eventFetch(url) {
    cursors.push(Number(url.searchParams.get('afterSequence')))
    if (cursors.length === 1) throw new Error('offline')
    return Response.json({ nextAfterSequence: 8, events: [{ eventSequence: 8, payload: { type: 'RUN_FINISHED' } }] })
  } })
  await M.followAguiEvents('session', 7, event => { received.push(event.type); stopped = true }, () => stopped, 0)
  assert.deepEqual(cursors, [7, 7])
  assert.deepEqual(received, ['RUN_FINISHED'])
})
function setup(overrides = {}) {
  env = { action: 'DONE', tree: [], treeReads: 0, runs: 0, report: '# 本轮分析', ...overrides }
  Object.assign(M.state, { status: 'running', failure: '', skipped: false, gate: null, outcome: null })
}
const resume = () => M.followAdopted(gate, Date.now(), null)

test('跟随接回水位查询之前已落库的后台回复，不从最新序号之后跳过', async () => {
  let received = false
  setup({ action: 'CONTINUE', eventFetch(url) {
    if (url.searchParams.get('latest') === 'true') return Response.json({ latest: true, nextAfterSequence: 12, lastRunStartSequence: 10 })
    const cursor = Number(url.searchParams.get('afterSequence'))
    return Response.json({ nextAfterSequence: 12, events: cursor < 12 ? [{ eventSequence: 12,
      payload: { type: 'TEXT_MESSAGE_CONTENT', messageId: 'background', delta: '后台已经完成' } }] : [] })
  } })
  await M.followSession({ ...gate, since: Date.now(), maxWaitMs: 1000,
    isStopped: () => received, onEvent: event => { if (event.delta === '后台已经完成') received = true } })
  assert.equal(received, true)
  assert.equal(env.runs, 0)
})

test('后台跟随在事件接口缺失时通过转录补齐正文', async () => {
  setup({ action: 'CONTINUE', transcript: [
    { id: 'background', role: 'assistant', content: [{ type: 'text', text: '后台完成后的结论' }] },
  ] })
  const box = { innerHTML: '', querySelectorAll: () => [], querySelector: () => null }
  M.liveBeginOn(box)
  await M.followSession({ ...gate, since: Date.now(), maxWaitMs: 1000, liveBox: box,
    isStopped: () => box.innerHTML.includes('后台完成后的结论'), onEvent() {} })
  assert.match(box.innerHTML, /后台完成后的结论/)
  assert.equal(env.runs, 0)
})

test('已结束气泡重新接回时保留原正文，并补齐多条后台回复', async () => {
  setup({ action: 'DONE', transcript: [
    { id: 'first', role: 'assistant', content: [{ type: 'text', text: '先等待后台任务' }] },
    { id: 'second', role: 'assistant', content: [{ type: 'text', text: '后台完成第一条' }] },
    { id: 'third', role: 'assistant', content: [{ type: 'text', text: '后台完成第二条' }] },
  ] })
  login()
  const box = { innerHTML: '', querySelectorAll: () => [], querySelector: () => null }
  M.liveBeginOn(box)
  M.liveFeed({ type: 'TEXT_MESSAGE_CONTENT', messageId: 'first', delta: '先等待后台任务' }, box)
  M.liveClose(box)
  M.reconnectConversation({ caseId: 'case' }, box)
  for (let i = 0; i < 100 && !box.innerHTML.includes('后台完成第二条'); i++) await new Promise(resolve => setTimeout(resolve, 2))
  assert.match(box.innerHTML, /先等待后台任务/)
  assert.match(box.innerHTML, /后台完成第一条/)
  assert.match(box.innerHTML, /后台完成第二条/)
  assert.equal(M.liveBlocks(box).filter(block => block.kind === 'text').length, 3)
  assert.equal(env.runs, 0)
})

const transcriptBox = () => ({ innerHTML: '', querySelectorAll: () => [], querySelector: () => null })
const assistantMessage = (id, ...parts) => ({ id, role: 'assistant', content: parts.map(text => ({ type: 'text', text })) })
const textBlocks = box => M.liveBlocks(box).filter(block => block.kind === 'text')

test('跟随与重连使用相同的多段正文，原始快照和显示过滤保持分离', () => {
  const messages = [assistantMessage('reply', '<analysis>内部过程</analysis>第一段', '第二段')]
  messages[0].content.splice(1, 0, { type: 'tool_use', name: 'read_file', input: {} })
  const original = structuredClone(messages)
  const boxes = []
  for (const recovery of [{ mode: 'follow' }, { mode: 'reconnect', host: null }]) {
    const box = transcriptBox()
    M.liveBeginOn(box)
    M.reconcileWorkbenchTranscript(box, messages, recovery)
    M.reconcileWorkbenchTranscript(box, messages, recovery)
    assert.equal(textBlocks(box).length, 1)
    assert.equal(textBlocks(box)[0].raw, '<analysis>内部过程</analysis>第一段\n\n第二段')
    assert.match(box.innerHTML, /<div class="lv-answer"><p>第一段<\/p><p>第二段<\/p>/)
    assert.doesNotMatch(box.innerHTML, /read_file/)
    boxes.push(textBlocks(box))
  }
  assert.deepEqual(boxes[0], boxes[1])
  assert.deepEqual(messages, original)
})

test('跟随只接回首个已知助手 ID 及后续回复，同 ID 正文更新且不重复', () => {
  const box = transcriptBox()
  M.liveBeginOn(box)
  M.liveFeed({ type: 'TEXT_MESSAGE_CONTENT', messageId: 'current', delta: '尚未补全' }, box)
  const messages = [assistantMessage('history', '历史回复'), assistantMessage('current', '本轮第一段', '第二段'),
    { id: 'user', role: 'user', content: [{ type: 'text', text: '追问' }] }, assistantMessage('next', '后台新回复')]
  M.reconcileWorkbenchTranscript(box, messages, { mode: 'follow' })
  messages[3].content[0].text += '已补全'
  M.reconcileWorkbenchTranscript(box, messages, { mode: 'follow' })
  assert.deepEqual(textBlocks(box).map(({ id, raw }) => ({ id, raw })), [
    { id: 'current', raw: '本轮第一段\n\n第二段' }, { id: 'next', raw: '后台新回复已补全' },
  ])
})

test('跟随没有匹配 ID 时只补最后一条助手回复，空正文和空快照不清空现有块', () => {
  const box = transcriptBox()
  M.liveBeginOn(box)
  M.reconcileWorkbenchTranscript(box, [assistantMessage('old', '旧轮'), assistantMessage('latest', '最新回复'),
    { id: 'user', role: 'user', content: [{ type: 'text', text: '追问' }] }], { mode: 'follow' })
  M.reconcileWorkbenchTranscript(box, [], { mode: 'follow' })
  M.reconcileWorkbenchTranscript(box, [assistantMessage('empty')], { mode: 'follow' })
  assert.deepEqual(textBlocks(box).map(block => block.id), ['latest'])
})

test('自由输入边界与 synthetic 规则继续在共享模块处理', () => {
  const user = { id: 'user', role: 'user', content: [{ type: 'text', text: '用户问题' + M.ASK_PROMPT_BOUNDARY + '本轮约束' }] }
  assert.equal(M.workbenchTranscriptText(user), '用户问题')
  assert.equal(M.workbenchTranscriptText({ ...user, metadata: { synthetic: true } }), '')
  assert.equal(M.workbenchTranscriptText({ ...user, content: [{ type: 'text', text: '系统开场' }] }), '')
})

for (const mode of ['follow', 'reconnect']) {
  test(`${mode} 真实入口保留多内容块之间的空行`, async () => {
    setup({ action: 'CONTINUE', transcript: [assistantMessage('multipart', '正文第一段', '正文第二段')] })
    login()
    const box = transcriptBox()
    M.liveBeginOn(box)
    if (mode === 'follow') {
      await M.followSession({ ...gate, since: Date.now(), maxWaitMs: 1000, liveBox: box,
        isStopped: () => textBlocks(box).length > 0, onEvent() {} })
    } else {
      M.reconnectConversation({ caseId: 'case' }, box)
      for (let i = 0; i < 100 && !textBlocks(box).length; i++) await new Promise(resolve => setTimeout(resolve, 2))
    }
    assert.equal(textBlocks(box)[0]?.raw, '正文第一段\n\n正文第二段')
    assert.equal(env.runs, 0)
  })

  test(`${mode} 真实入口忽略 stale 转录`, async () => {
    let reads = 0
    setup({ action: 'CONTINUE', transcriptFetch: () => {
      reads++
      return Response.json({ stale: true, messages: [assistantMessage('stale', '过期回复')] })
    } })
    login()
    const box = transcriptBox()
    M.liveBeginOn(box)
    if (mode === 'follow') {
      await M.followSession({ ...gate, since: Date.now(), maxWaitMs: 40, liveBox: box,
        isStopped: () => false, onEvent() {} })
    } else {
      M.reconnectConversation({ caseId: 'case' }, box)
      for (let i = 0; i < 100 && !reads; i++) await new Promise(resolve => setTimeout(resolve, 2))
      await new Promise(resolve => setTimeout(resolve, 5))
    }
    assert.ok(reads > 0)
    assert.equal(textBlocks(box).length, 0)
    assert.equal(env.runs, 0)
  })

  test(`${mode} 停止后忽略已在途的快照`, async () => {
    let resolveSnapshot
    setup({ action: 'CONTINUE', transcriptFetch: () => new Promise(resolve => { resolveSnapshot = resolve }) })
    login()
    const box = transcriptBox()
    M.liveBeginOn(box)
    let stopped = false
    const following = mode === 'follow'
      ? M.followSession({ ...gate, since: Date.now(), maxWaitMs: 1000, liveBox: box, isStopped: () => stopped, onEvent() {} })
      : M.reconnectConversation({ caseId: 'case' }, box)
    for (let i = 0; i < 100 && !resolveSnapshot; i++) await new Promise(resolve => setTimeout(resolve, 2))
    assert.equal(typeof resolveSnapshot, 'function')
    stopped = true
    if (mode === 'reconnect') M.unwatchSession()
    resolveSnapshot(Response.json({ messages: [assistantMessage('late', '旧任务迟到的回复')] }))
    await following
    await new Promise(resolve => setTimeout(resolve, 5))
    assert.equal(textBlocks(box).length, 0)
    assert.equal(env.runs, 0)
  })
}

test('刷新只读回放最近一轮并分页接回后续事件，重试不重复投递', async () => {
  setup()
  login()
  let stopped = false
  let failed = false
  let syncs = 0
  const cursors = []
  const received = []
  env.eventFetch = url => {
    if (url.searchParams.get('latest') === 'true') {
      return Response.json({ latest: true, nextAfterSequence: 13, lastRunStartSequence: 10 })
    }
    const cursor = Number(url.searchParams.get('afterSequence'))
    cursors.push(cursor)
    if (cursor === 11 && !failed) { failed = true; throw new Error('offline') }
    const sequence = cursor === 9 ? 10 : cursor === 10 ? 11 : cursor === 11 ? 12 : syncs ? 13 : null
    return Response.json({ nextAfterSequence: sequence ?? cursor, events: sequence ? [{
      eventSequence: sequence, payload: { type: 'TEXT_MESSAGE_CONTENT', delta: String(sequence) },
    }] : [] })
  }
  await M.recoverAguiEvents('session', {
    isStopped: () => stopped,
    onEvents: events => received.push(...events.map(event => event.delta)),
    onSync: async () => { syncs++; if (received.includes('13')) stopped = true },
  }, 0)
  assert.deepEqual(received, ['10', '11', '12', '13'])
  assert.equal(cursors.filter(cursor => cursor === 11).length, 2)
  assert.equal(env.runs, 0)
})

test('事件服务缺失仍自动读取后台转录，未知子任务状态不冒充完成', async () => {
  setup({ action: 'UNKNOWN', runStatus: { running: false }, transcript: [
    { id: 'assistant-1', role: 'assistant', content: [{ type: 'text', text: '后台第一条回复' }] },
  ] })
  login()
  const box = { innerHTML: '', querySelectorAll: () => [], querySelector: () => null }
  M.reconnectConversation({ caseId: 'case' }, box)
  for (let i = 0; i < 100 && !box.innerHTML.includes('后台第一条回复'); i++) await new Promise(resolve => setTimeout(resolve, 2))
  assert.match(box.innerHTML, /后台第一条回复/)
  assert.equal(M.state.status, 'running')
  assert.equal(M.peekAgentRuns().find(run => run.id === 'chat').state, 'background')
  env.transcript.push({ id: 'assistant-2', role: 'assistant', content: [{ type: 'text', text: '后台新增回复' }] })
  for (let i = 0; i < 100 && !box.innerHTML.includes('后台新增回复'); i++) await new Promise(resolve => setTimeout(resolve, 2))
  assert.match(box.innerHTML, /后台新增回复/)
  assert.equal(M.liveBlocks(box).filter(block => block.kind === 'text').length, 2)
  env.transcript[1].content[0].text = '后台新增回复已补全'
  for (let i = 0; i < 100 && !box.innerHTML.includes('已补全'); i++) await new Promise(resolve => setTimeout(resolve, 2))
  assert.match(box.innerHTML, /后台新增回复已补全/)
  assert.equal(M.liveBlocks(box).filter(block => block.kind === 'text').length, 2)
  assert.equal(env.runs, 0)
  M.unwatchSession()
})

test('切换任务时忽略在途恢复响应', async () => {
  setup()
  login()
  let stopped = false
  env.eventFetch = url => {
    if (url.searchParams.get('latest') === 'true') return Response.json({ latest: true, lastRunStartSequence: 1 })
    stopped = true
    return Response.json({ nextAfterSequence: 1, events: [{ eventSequence: 1, payload: { type: 'RUN_STARTED' } }] })
  }
  const received = []
  await M.recoverAguiEvents('session', {
    isStopped: () => stopped,
    onEvents: events => received.push(...events),
    onSync: async () => assert.fail('旧任务不应继续同步'),
  }, 0)
  assert.deepEqual(received, [])
  assert.equal(env.runs, 0)
})

test('闸门续跑正常结束不强制要求新产物，也不伪造分析完成', async () => {
  for (const action of ['DONE', 'WAIT_HITL', 'IDLE']) {
    setup({ action })
    await resume()
    assert.equal(M.state.status, 'idle')
    assert.equal(M.state.failure, '')
    assert.equal(M.state.outcome, null)
    assert.equal(M.state.harvesting, false)
    assert.equal(M.peekAgentRuns().at(-1).state, 'completed')
  }
})

const login = () => {
  const token = `header.${Buffer.from(JSON.stringify({ userId: 'gate-test', exp: 4000000000 })).toString('base64url')}.signature`
  localStorage.setItem('access_token', token)
  localStorage.setItem('agent_access_token', token)
  M.refreshTaskScope()
}
const ask = async (options) => {
  login()
  return M.askAgent({ caseId: 'case', title: '题目', text: '题面', attachments: [] }, '下一题分析', options)
}

for (const action of ['resetRuns', 'suspend', 'cancelRun']) {
  test(`${action} 中止正在接收的真实问答，旧收尾不覆盖新状态`, async () => {
    let requestSignal
    setup({ runTransport: signal => {
      requestSignal = signal
      return new Promise((resolve, reject) => signal.addEventListener('abort',
        () => reject(new DOMException('aborted', 'AbortError')), { once: true }))
    } })
    const work = ask({ follow: false })
    for (let i = 0; i < 100 && !requestSignal; i++) await new Promise(resolve => setTimeout(resolve, 1))
    assert.ok(requestSignal)
    M[action]()
    assert.equal(requestSignal.aborted, true)
    Object.assign(M.state, { status: 'running', failure: '新一轮状态', harvesting: true, skipped: false })
    const result = await work
    assert.equal(result.ok, false)
    assert.equal(M.state.status, 'running')
    assert.equal(M.state.failure, '新一轮状态')
    assert.equal(M.state.harvesting, true)
    assert.equal(env.runs, 1)
    M.state.harvesting = false
  })
}

test('闸门后台跟随被切任务撤销后，不覆盖新一轮状态或重新接回旧会话', async () => {
  let switched = false
  setup({ action: 'CONTINUE', onStatus() {
    if (switched) return
    switched = true
    M.resetRuns()
    Object.assign(M.state, { status: 'running', failure: '新任务', harvesting: true, skipped: false })
  } })
  login()
  await M.followAdopted(gate, Date.now(), null)
  assert.equal(switched, true)
  assert.equal(M.state.status, 'running')
  assert.equal(M.state.failure, '新任务')
  assert.equal(M.state.harvesting, true)
  assert.equal(env.runs, 0)
  M.state.harvesting = false
})

test('新任务自动撤销旧运行，旧收尾不清除新 inflight，相同任务仍复用 promise', async () => {
  const requests = []
  setup({ runTransport: signal => new Promise(resolve => requests.push({ signal, resolve })) })
  login()
  M.resetRuns()
  const makeCase = caseId => ({ caseId, title: '题目', text: '题面', source: 'user', attachments: [] })
  const before = M.start(makeCase('lifetime-old'))
  for (let i = 0; i < 100 && requests.length < 1; i++) await new Promise(resolve => setTimeout(resolve, 1))
  assert.equal(requests.length, 1)
  const after = M.start(makeCase('lifetime-new'))
  assert.equal(requests[0].signal.aborted, true)
  assert.notEqual(after, before)
  assert.equal(M.start(makeCase('lifetime-new')), after)
  for (let i = 0; i < 100 && requests.length < 2; i++) await new Promise(resolve => setTimeout(resolve, 1))
  assert.equal(requests.length, 2)
  M.state.failure = '新开题状态'
  requests[0].resolve(new Response('data: {"type":"RUN_ERROR","message":"旧运行失败"}\n\n'))
  await before
  assert.equal(M.state.inflight, after)
  assert.equal(M.state.current.caseId, 'lifetime-new')
  assert.equal(M.state.failure, '新开题状态')
  M.resetRuns()
  requests[1].resolve(new Response('data: {"type":"RUN_FINISHED"}\n\n'))
  await after
  assert.equal(M.state.inflight, null)
})

test('同题不同任务也不复用旧 inflight，分别分配自己的会话', async () => {
  const requests = []
  setup({ runTransport: signal => new Promise(resolve => requests.push({ signal, resolve })) })
  login(); M.resetRuns()
  const c = { caseId: 'same-case-lifetime', title: '同一题目', text: '题面', source: 'user', attachments: [] }
  const create = () => {
    const task = M.beginTask({ title: c.title, protoId: '', fromDetail: false })
    M.setTaskCase(task.id, c.caseId)
    return task
  }
  const a = create(), before = M.start(c)
  for (let i = 0; i < 100 && requests.length < 1; i++) await new Promise(resolve => setTimeout(resolve, 1))
  assert.equal(requests.length, 1)
  const b = create(), after = M.start(c)
  assert.notEqual(before, after)
  assert.equal(requests[0].signal.aborted, true)
  assert.equal(M.state.taskId, b.id)
  assert.equal(M.start(c), after)
  for (let i = 0; i < 100 && requests.length < 2; i++) await new Promise(resolve => setTimeout(resolve, 1))
  assert.equal(requests.length, 2)
  assert.ok(a.threadId && b.threadId)
  assert.notEqual(a.threadId, b.threadId)
  M.resetRuns()
  for (const request of requests) request.resolve(new Response('data: {"type":"RUN_FINISHED"}\n\n'))
  await Promise.all([before, after])
})

const dsmlForm = '<｜DSML｜ calls><｜DSML｜ invoke name="ui_form_advanced">\n'
  + '<｜DSML｜ parameter name="title" string="true">问题二模型选择</｜DSML｜ parameter>\n'
  + '</｜DSML｜ invoke></｜DSML｜ calls>'

test('追问只收到分片 DSML 表单正文时提示补发，原指令只发送一次', async () => {
  setup({ events: [
    { type: 'RUN_STARTED' },
    { type: 'TEXT_MESSAGE_CONTENT', delta: dsmlForm.slice(0, 24) },
    { type: 'TEXT_MESSAGE_CONTENT', delta: dsmlForm.slice(24) },
    { type: 'RUN_FINISHED' },
  ] })
  const result = await ask({ follow: false })
  assert.equal(result.ok, false)
  assert.equal(result.retryGate, true)
  assert.match(result.note, /未发出可提交的闸门/)
  assert.equal(env.runs, 1)
  assert.equal(M.gateOf(), null)
  assert.match(env.runBody.messages[0].content[0].text, /聊天正文中不要输出工具协议标签/)
})

test('回复里的 DSML 代码示例仍正常完成', async () => {
  setup({ events: [
    { type: 'RUN_STARTED' },
    { type: 'TEXT_MESSAGE_CONTENT', delta: '示例：\n```xml\n' + dsmlForm + '\n```' },
    { type: 'RUN_FINISHED' },
  ] })
  const result = await ask({ follow: false })
  assert.equal(result.ok, true)
  assert.equal(result.retryGate, undefined)
})

test('同轮收到真实表单中断时正常提交，正文标记不触发补发', { timeout: 2000 }, async () => {
  const interruptId = 'reply:q02'
  setup({ runTransport() {
    const events = env.runs === 1
      ? [{ type: 'RUN_STARTED' }, { type: 'TEXT_MESSAGE_CONTENT', delta: dsmlForm },
        { type: 'RUN_FINISHED', outcome: { type: 'interrupt', interrupts: [{
          id: interruptId, toolCallId: 'q02', metadata: {
            toolName: 'ui_form_advanced',
            toolInput: { title: '问题二模型选择', pages: [{ items: [
              { key: 'model', label: '模型', kind: 'radio-group', options: ['方案 A', '方案 B'] },
            ] }] },
          },
        }] } }]
      : [{ type: 'RUN_STARTED' }, { type: 'TEXT_MESSAGE_CONTENT', delta: '选模已收到' }, { type: 'RUN_FINISHED' }]
    return new Response(events.map(event => 'data: ' + JSON.stringify(event) + '\n\n').join(''))
  } })
  const work = ask({ follow: false })
  for (let i = 0; i < 100 && !M.gateOf(); i++) await new Promise(resolve => setTimeout(resolve, 2))
  assert.equal(M.gateOf()?.title, '问题二模型选择')
  assert.equal((await M.gateSubmit({ model: '方案 A' })).ok, true)
  assert.equal((await work).ok, true)
  assert.equal(env.runBody.resume[0].interruptId, interruptId)
})

test('切换任务后回到原任务，追问仍发送到原会话且能接收新回复', async () => {
  setup({ events: [
    { type: 'RUN_STARTED', runId: 'new-run' },
    { type: 'TEXT_MESSAGE_CONTENT', delta: '继续原来的论文任务' },
    { type: 'RUN_FINISHED', outcome: { type: 'success' } },
  ] })
  login()
  const original = M.beginTask({ title: '存档题目', protoId: '', fromDetail: false, paperNames: ['E题.pdf'] })
  M.setTaskCase(original.id, 'case')
  M.setTaskThread(original.id, 'archived-session')
  const other = M.beginTask({ title: '另一道题', protoId: '', fromDetail: false })
  M.selectTask(original.id)
  const result = await ask()
  assert.equal(result.ok, true)
  assert.equal(result.text, '继续原来的论文任务')
  assert.equal(env.runs, 1)
  assert.equal(env.runBody.threadId, 'archived-session')
  const prompt = env.runBody.messages[0].content[0].text
  assert.match(prompt, /本轮收尾与下一步/)
  assert.match(prompt, /等待用户还是后台继续/)
  assert.match(prompt, /只有实际已发出且未处理的表单/)
  assert.match(prompt, /关键选择优先主动发闸门/)
  assert.match(prompt, /收尾文案不能替代模型选择闸门/)
  assert.match(prompt, /已有未决表单则引导处理现有表单/)
  assert.doesNotMatch(prompt, /能用一句话问清的就别发表单/)
  assert.equal(M.currentTask().threadId, 'archived-session')
  M.removeTask(original.id)
  M.removeTask(other.id)
})

test('追问收到 plan_exit 后等待用户批准，收到对应工具执行结果才回执', { timeout: 2000 }, async () => {
  const interruptId = 'reply:plan-call'
  setup({ runTransport() {
    const events = env.runs === 1
      ? [{ type: 'RUN_FINISHED', outcome: { type: 'interrupt', interrupts: [{
        id: interruptId, toolCallId: 'plan-call',
        metadata: { toolName: 'plan_exit', 'agentscope.interruptKind': 'permission_confirm', toolInput: { summary: '执行 S1a' } },
      }] } }]
      : [{ type: 'RUN_STARTED' }, { type: 'TOOL_CALL_RESULT', toolCallId: 'plan-call', content: 'Plan approved. You are now in BUILD mode.' },
        { type: 'TEXT_MESSAGE_CONTENT', delta: '开始分析' }, { type: 'RUN_FINISHED' }]
    return new Response(events.map(event => 'data: ' + JSON.stringify(event) + '\n\n').join(''))
  } })
  login()
  const work = ask()
  for (let i = 0; i < 100 && !M.gateOf(); i++) await new Promise(resolve => setTimeout(resolve, 2))
  assert.equal(M.gateOf()?.message, '执行 S1a')
  assert.equal(env.runs, 1)
  assert.deepEqual(await M.gateSubmit({ approved: true }), { ok: true, reason: '' })
  assert.deepEqual(env.runBody.resume, [{ interruptId, status: 'resolved', payload: { approved: true } }])
  assert.equal((await work).ok, true)
})

test('后端不返回 HTTP 响应时转入受理核对，不自动重发', async () => {
  setup({ runTransport: signal => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true })
  }) })
  const result = await ask()
  assert.equal(result.ok, false)
  assert.equal(result.pending, true)
  assert.match(result.note, /自动核对原消息/)
  assert.equal(env.runs, 1)
})

test('已建立 HTTP 流但没有运行事件时，独立恢复不受回执超时中止影响', async () => {
  setup({ runTransport: () => new Response(new ReadableStream()) })
  const result = await ask()
  assert.equal(result.ok, false)
  assert.equal(result.pending, true)
  assert.match(result.note, /自动核对原消息/)
  assert.equal(env.runs, 1)
})

for (const proof of ['event', 'transcript']) {
  test(`回执超时后通过原 ${proof} 确认受理，不把另一轮回执当作本条受理`, async () => {
    let accepted = 0
    let sequence = 1
    let remoteRun = 'unrelated-run'
    setup({ action: 'CONTINUE', runTransport: () => new Response(new ReadableStream()),
      eventFetch: url => url.searchParams.get('latest') === 'true'
        ? Response.json({ latest: true, lastRunStartSequence: 1 })
        : Response.json({ nextAfterSequence: sequence, events: Number(url.searchParams.get('afterSequence')) < sequence
          ? [{ eventSequence: sequence, payload: { type: 'RUN_STARTED', runId: remoteRun } }] : [] }),
    })
    const result = await ask({ follow: false, onAccepted: () => accepted++ })
    assert.equal(result.pending, true)
    await new Promise(resolve => setTimeout(resolve, 10))
    assert.equal(accepted, 0)
    // 页面桥接层会再次请求恢复，不能因此丢掉待核对回执。
    M.reconnectConversation({ caseId: 'case' }, null)
    if (proof === 'event') { sequence = 2; remoteRun = env.runBody.runId }
    else env.transcript = [{ id: `u-${env.runBody.runId}`, role: 'user', content: [{ type: 'text', text: '原消息' }] }]
    for (let i = 0; i < 100 && !accepted; i++) await new Promise(resolve => setTimeout(resolve, 2))
    assert.equal(accepted, 1)
    await new Promise(resolve => setTimeout(resolve, 10))
    assert.equal(accepted, 1)
    assert.equal(env.runs, 1)
  })
}

test('中文网络错误后仍接回后台正文，原消息只发送一次', async () => {
  setup({ action: 'CONTINUE', runTransport() { throw new TypeError('Failed to fetch') } })
  const box = transcriptBox()
  M.liveMount(box)
  const result = await ask({ follow: false })
  assert.equal(result.pending, true)
  env.transcript = [assistantMessage('late-reply', '网络恢复后的后台回复')]
  for (let i = 0; i < 100 && !box.innerHTML.includes('网络恢复后的后台回复'); i++) await new Promise(resolve => setTimeout(resolve, 2))
  assert.match(box.innerHTML, /网络恢复后的后台回复/)
  assert.equal(env.runs, 1)
})

test('停止或身份重置后重新明确发送，旧 skipped 标记不能禁用新消息的恢复', async () => {
  setup({ runTransport: () => new Response(new ReadableStream()) })
  login()
  M.state.skipped = true
  const result = await M.askAgent({ caseId: 'case', title: '题目', text: '题面', attachments: [] }, '继续任务', { follow: false })
  assert.equal(result.pending, true)
  assert.equal(env.runs, 1)
})

test('事件接口挂起时转录恢复仍可独立推进', async () => {
  setup()
  let release
  let synced = false
  env.eventFetch = () => new Promise(resolve => { release = resolve })
  const recovery = M.recoverAguiEvents('session', {
    isStopped: () => synced,
    onEvents() {},
    async onSync() { await new Promise(resolve => setTimeout(resolve, 5)); synced = true },
  }, 0)
  for (let i = 0; i < 100 && !synced; i++) await new Promise(resolve => setTimeout(resolve, 2))
  assert.equal(synced, true)
  release(Response.json({ latest: true, lastRunStartSequence: 1 }))
  await recovery
  assert.equal(env.runs, 0)
})

test('收到受理事件后解除时限，保留之后才到达的回复', async () => {
  const encoder = new TextEncoder()
  const encode = event => encoder.encode('data: ' + JSON.stringify(event) + '\n\n')
  setup({ runTransport: () => new Response(new ReadableStream({ start(controller) {
    controller.enqueue(encode({ type: 'RUN_STARTED', runId: 'long-run' }))
    setTimeout(() => {
      controller.enqueue(encode({ type: 'TEXT_MESSAGE_CONTENT', delta: '后台稍后返回的结果' }))
      controller.enqueue(encode({ type: 'RUN_FINISHED', outcome: { type: 'success' } }))
      controller.close()
    }, 15)
  } })) })
  const result = await ask()
  assert.equal(result.ok, true)
  assert.equal(result.text, '后台稍后返回的结果')
})

test('发送前发现远程未决中断时，不发新 run、不自动取消中断', async () => {
  setup({ interrupts: [{ interruptId: 'reply:pending' }] })
  const result = await ask()
  assert.equal(result.ok, false)
  assert.match(result.note, /确认未处理/)
  assert.equal(env.runs, 0)
})

test('排队期间出现本地新闸门时，不继续发送追问', async () => {
  setup({ onStatus: () => { M.state.gate = { spec: { title: '新确认' } } } })
  const result = await ask()
  assert.equal(result.ok, false)
  assert.equal(env.runs, 0)
  assert.ok(M.state.gate)
})

test('后端拒绝裸 run 时不发取消或重试 run，提示处理确认', async () => {
  setup()
  const result = await ask()
  assert.equal(result.ok, false)
  assert.equal(env.runs, 1)
  assert.match(result.note, /未处理的确认/)
  assert.doesNotMatch(result.note, /Thread has/)
})

test('首轮台账收尾早于周期深读时仍能收到新报告', async () => {
  setup({ tree: [{ type: 'file', path: 'artifacts/case/analysis/analysis_v1.0.md', updatedAt: Date.now() }] })
  await resume()
  assert.equal(M.state.status, 'done')
  assert.equal(M.state.outcome.report, env.report)
  assert.equal(env.treeReads, 2)
})

test('收尾补读不把上一轮的旧报告算作本轮产物', async () => {
  setup({ tree: [{ type: 'file', path: 'artifacts/case/analysis/analysis_v1.0.md', updatedAt: Date.now() - 60000 }] })
  await resume()
  assert.equal(M.state.status, 'idle')
  assert.equal(M.state.outcome, null)
})

test('跟随期间新闸门出现时保留闸门且不报缺失产物', async () => {
  setup()
  const slot = { spec: { title: '确认下一步' } }
  M.state.gate = slot
  await resume()
  assert.equal(M.state.gate, slot)
  assert.equal(M.state.status, 'idle')
  assert.equal(M.state.failure, '')
  assert.equal(M.peekAgentRuns().at(-1).state, 'waiting')
})

/* ── 2026-10-30：提交成功的闸门不能在「落库滞后窗口」里被守望层再画一次 ──────
   用户报的现象：提交后后端已受理，右栏却又弹出一张同样的闸门；再点提交就撞
   「该会话有正在执行的任务」。机制见 analysis.ts 的 consumedGates 说明。 */

const PENDING_GATE_TRANSCRIPT = [{
  id: 'msg-a1',
  role: 'assistant',
  content: [{
    type: 'tool_call',
    id: 'call_gate_1',
    name: 'ui_form_advanced',
    input: {
      title: '确认问题一的模型',
      submitLabel: '确定并生成完整分析',
      pages: [{ items: [{ key: 'k', label: '口径', kind: 'text', required: false }] }],
    },
  }],
}]

test('提交成功的闸门在转录落库滞后期不会被守望层再弹一次', async () => {
  login()
  setup({ transcript: PENDING_GATE_TRANSCRIPT, interrupts: ['reply:call_gate_1'] })
  /* 对话通道：S1 已收尾，守望层的让路判据允许扫描 */
  M.state.status = 'done'
  M.watchSession('session', 'case')

  await M.rebuildGateFor('session')
  const first = M.gateOf()
  assert.ok(first, '先要把待答闸门画出来')
  assert.equal(first.interruptId, 'reply:call_gate_1')

  /* 提交：后端受理并收尾。转录仍是同一份 —— tool_result 要等续跑那轮才落库 */
  env.events = [
    { type: 'RUN_STARTED', runId: 'resume-1' },
    { type: 'RUN_FINISHED', outcome: { type: 'success' } },
  ]
  const r = await M.gateSubmit({ k: '方案 A' })
  assert.equal(r.ok, true)
  assert.equal(M.state.gate, null)

  /* 先让去重记录（shownGates）经历一轮「转录里什么都没有」——模拟轮询见过的空窗 */
  env.transcript = []
  M.state.status = 'done'
  M.state.harvesting = false
  await M.rebuildGateFor('session')
  assert.equal(M.state.gate, null)

  /* 转录又报回同一张「待答」闸门（tool_result 还没落库）：已消费的不能再画 */
  env.transcript = PENDING_GATE_TRANSCRIPT
  M.state.status = 'done'
  M.state.harvesting = false
  await M.rebuildGateFor('session')
  assert.equal(M.state.gate, null, '已提交的闸门不能再次出现（用户报的「又弹一次」）')
})

for (const leave of ['route', 'task']) {
  test(`等待选模时离开（${leave}）不取消后端闸门，回来后能恢复并提交`, { timeout: 2000 }, async () => {
    const toolCallId = 'call_' + leave
    const id = 'reply:' + toolCallId
    setup({ consumeOnResume: true, runBodies: [], events: [
      { type: 'RUN_STARTED' },
      { type: 'RUN_FINISHED', outcome: { type: 'interrupt', interrupts: [{
        id, toolCallId,
        metadata: { toolName: 'ui_form_advanced', toolInput: PENDING_GATE_TRANSCRIPT[0].content[0].input },
      }] } },
    ] })
    const controller = new AbortController()
    const work = ask({ signal: controller.signal, follow: false })
    for (let i = 0; i < 100 && !M.gateOf(); i++) await new Promise(resolve => setTimeout(resolve, 2))
    assert.equal(M.gateOf()?.interruptId, id)
    assert.equal(env.forms[0].interruptId, id)
    const threadId = env.runBody.threadId
    env.interrupts = [id]
    if (leave === 'route') controller.abort()
    else M.resetRuns()
    assert.match((await work).note, /原会话/)
    assert.deepEqual(env.runBodies.map(body => body.resume ?? []), [[]])
    assert.equal(M.gateOf(), null)

    M.resetRuns()
    M.watchSession(threadId, 'case')
    await M.rebuildGateFor(threadId)
    assert.equal(M.gateOf()?.interruptId, id)
    env.events = [{ type: 'RUN_STARTED' }, { type: 'RUN_FINISHED' }]
    assert.equal((await M.gateSubmit({ k: '方案 A' })).ok, true)
    assert.equal(env.runs, 2)
    assert.equal(env.runBody.threadId, threadId)
    assert.deepEqual(env.runBody.resume, [{ interruptId: id, status: 'resolved', payload: { output: '{"k":"方案 A"}' } }])
  })
}

test('恢复时字段还未同步，不自动取消平台仍挂起的闸门', async () => {
  login()
  setup({ interrupts: ['reply:call_gate_1'] })
  M.state.status = 'idle'
  M.watchSession('session', 'case')
  await M.rebuildGateFor('session')
  await M.rebuildGateFor('session')
  assert.equal(env.runs, 0)
  assert.equal(M.gateOf(), null)
  env.transcript = PENDING_GATE_TRANSCRIPT
  await M.rebuildGateFor('session')
  assert.equal(M.gateOf()?.interruptId, 'reply:call_gate_1')
})

test('停止不转成成功；失联仍报告真实错误', async () => {
  setup()
  M.state.skipped = true
  M.state.status = 'failed'
  M.state.failure = '已停止'
  await resume()
  assert.equal(M.state.status, 'failed')
  assert.equal(M.state.failure, '已停止')
  setup({ action: 'UNKNOWN', lost: true })
  await resume()
  assert.equal(M.state.status, 'failed')
  assert.match(M.state.failure, /读不到这条会话/)
})

test('跟随超时不伪装成正常收尾', async () => {
  setup()
  const result = await M.followSession({ ...gate, since: Date.now(), maxWaitMs: 0,
    isStopped: () => false, onEvent() {} })
  assert.equal(result.reason, 'timeout')
  assert.equal(result.idle, false)
})

test('P04：真实跟随在旧后端缺字段且 CONTINUE 时持续跟随，旧会话 DONE 不污染新会话', async () => {
  for (const overrides of [
    { action: 'CONTINUE', runStatus: { running: false }, rounds: 15 },
    { progressLost: true, runStatus: { running: true }, rounds: 2 },
  ]) {
    setup({ action: 'DONE' })
    await resume()
    let rounds = 0
    setup({ ...overrides, onStatus: () => { rounds++ } })
    const result = await M.followSession({ ...gate, since: Date.now(), maxWaitMs: 5000,
      isStopped: () => rounds >= overrides.rounds, onEvent() {} })
    assert.equal(result.reason, 'stopped')
    assert.equal(result.idle, false)
    assert.equal(rounds, overrides.rounds)
  }
})

test('P01：最终补读才出现的论文更新签名，即使没有 analysis 报告', async () => {
  const paper = { type: 'file', name: 'paper_v1.0.md', path: 'artifacts/case/paper/paper_v1.0.md', updatedAt: Date.now(), size: 100 }
  setup({ tree: [] })
  await resume()
  setup({ tree: read => read === 1 ? [] : [paper] })
  const before = M.state.artifactStamp
  await resume()
  assert.equal(env.treeReads, 2, '复用最终补读，不另加一轮抓取')
  assert.equal(M.state.artifactStamp, before + 1, '最终补读的论文同步到签名')
  assert.equal(M.state.outcome, null, '论文不冒充 analysis 报告')

  setup({ tree: [paper] })
  await resume()
  const stable = M.state.artifactStamp
  assert.equal(stable, before + 1)
  setup({ tree: [{ ...paper, updatedAt: paper.updatedAt + 1 }] })
  await resume()
  assert.equal(M.state.artifactStamp, stable + 1, '同名修改识别时间戳')
  setup({ tree: [{ ...paper, updatedAt: paper.updatedAt + 1, size: 200 }] })
  await resume()
  assert.equal(M.state.artifactStamp, stable + 2, '文件大小也是签名的一部分')
  setup({ tree: [] })
  await resume()
  assert.equal(M.state.artifactStamp, stable + 3, '删除最后一个文件也同步')
  const backfill = { ...paper, name: 'backfill.md', path: 'artifacts/case/paper/backfill.md' }
  setup({ tree: [paper, backfill] })
  await resume()
  const ordered = M.state.artifactStamp
  setup({ tree: [backfill, paper] })
  await resume()
  assert.equal(M.state.artifactStamp, ordered, '返回顺序变化不引发额外刷新')
})

test('P01：后台完成通知在无对话定时器时刷新卡片，切回页面补读，卸载后停止', async () => {
  setup()
  login()
  const task = M.beginTask({ title: '后台论文', protoId: '', fromDetail: false })
  M.setTaskCase(task.id, 'notify-case')
  M.setTaskThread(task.id, 'notify-session')
  const domEvents = new EventTarget()
  globalThis.document = {
    hidden: false,
    getElementById: () => null, createElement: () => ({}), head: { appendChild() {} },
    addEventListener: (...args) => domEvents.addEventListener(...args),
    removeEventListener: (...args) => domEvents.removeEventListener(...args),
  }
  const box = Object.assign(new EventTarget(), { isConnected: true, innerHTML: '', dataset: {}, querySelector: () => null })
  let refreshed = 0
  box.addEventListener('artifacts-refreshed', () => refreshed++)
  const finish = sessionId => M.notifyAll({ sessionId, runId: 'background', reason: 'run-finished', eventSequence: null })
  const flush = () => new Promise(resolve => setTimeout(resolve, 5))
  try {
    M.artifactMount(box, 'notify-case')
    finish('other-session')
    assert.equal(env.treeReads, 0)
    env.tree = [{ type: 'file', name: 'paper_v1.0.md', path: 'artifacts/notify-case/paper/paper_v1.0.md' }]
    finish('notify-session')
    await flush()
    assert.equal(env.treeReads, 1)
    assert.match(box.innerHTML, /paper_v1\.0\.md/)
    assert.equal(refreshed, 1)
    document.hidden = true
    finish('notify-session')
    assert.equal(env.treeReads, 1)
    document.hidden = false
    domEvents.dispatchEvent(new Event('visibilitychange'))
    await flush()
    assert.equal(env.treeReads, 2)
    M.artifactMount(box, 'notify-case')
    finish('notify-session')
    await flush()
    assert.equal(env.treeReads, 3, '重复挂载只保留一份订阅')
    M.artifactMount(null)
    finish('notify-session')
    domEvents.dispatchEvent(new Event('visibilitychange'))
    await flush()
    assert.equal(env.treeReads, 3)
  } finally {
    M.artifactReset(box)
    delete globalThis.document
    M.removeTask(task.id)
  }
})

function snapshotEnvironment(status = 'COMPLETED', overrides = {}) {
  login()
  M.resetRuns()
  const root = 'sub-worker/custom-output/snapshot-case/'
  const content = {
    [root + 'truth/problem_contract.json']: JSON.stringify({ case_id: 'snapshot-case', problem_title: '快照一致性验证', questions: [] }),
    [root + 'truth/solution_map.json']: JSON.stringify({ case_id: 'snapshot-case', questions: [] }),
    [root + 'analysis_result.json']: JSON.stringify({ case_id: 'snapshot-case', status, primary_artifacts: [{ path: 'analysis/analysis_v1.1.md' }] }),
    [root + 'analysis/analysis_v1.1.md']: '# 权威指针选择的报告',
    [root + 'analysis/analysis_v9.0.md']: '# 非当前稿',
    [root + 'questions/q01/answer.txt']: '逐问文件不应变成全局报告',
  }
  const files = Object.keys(content).map(path => ({ path, name: path.split('/').at(-1), type: 'file', updatedAt: 1000 }))
  setup({ tree: [{ path: 'sub-worker', type: 'dir', children: files }], content, contentReads: [], ...overrides })
  M.state.status = 'idle'
  return { root, files, content, ref: { caseId: 'snapshot-case', title: '快照一致性验证', text: '题面', attachments: [] } }
}

test('分析产物收集和恢复对同一旧格式快照采用相同适配、权威报告与状态映射', async () => {
  for (const status of ['COMPLETED', 'PARTIAL', 'BLOCKED', 'FAILED']) {
    const { ref, files } = snapshotEnvironment(status)
    let observed
    const collected = await M.harvestAnalysis(ref.caseId, 'snapshot-session', 0, tree => { observed = tree })
    assert.equal(collected.status, status === 'FAILED' ? 'BLOCKED' : status)
    assert.equal(collected.contract.title, '快照一致性验证')
    assert.equal(collected.report, '# 权威指针选择的报告')
    assert.deepEqual(observed, files)
    assert.equal(await M.reuse(ref), true)
    assert.equal(env.treeReads, 2, '每个入口只获取一次树，共享读取复用调用方快照')
    const { artifacts: readFiles, ...expected } = collected
    const { artifacts: restoredIndex, ...restored } = M.state.outcome
    assert.deepEqual(restored, expected)
    assert.equal(readFiles.length, 4)
    assert.deepEqual(restoredIndex, files.map(file => file.path), '恢复保留完整索引，不丢逐问与其他文件')
    assert.equal(env.runs, 0, '两种读取均不发起模型运行')
  }
})

test('运行中占位结果不会被收集或历史恢复接纳', async () => {
  for (const status of ['EXECUTING', 'RUNNING', 'IN_PROGRESS', 'PENDING']) {
    const { ref } = snapshotEnvironment(status)
    assert.equal(await M.harvestAnalysis(ref.caseId, 'snapshot-session'), null)
    assert.equal(await M.reuse(ref), false)
    assert.equal(M.state.outcome, null)
    assert.equal(env.runs, 0)
  }
})

test('本轮时间下限排除旧产物，历史恢复仍可接回旧文件', async () => {
  const { ref } = snapshotEnvironment()
  assert.equal(await M.harvestAnalysis(ref.caseId, 'snapshot-session', 2000), null)
  assert.deepEqual(env.contentReads, [])
  assert.equal(await M.reuse(ref), true)
  assert.equal(M.state.outcome.report, '# 权威指针选择的报告')
})

test('缺少修改时间的后端产物保留原先兼容规则', async () => {
  const { ref, files } = snapshotEnvironment()
  files.forEach(file => { delete file.updatedAt })
  assert.equal((await M.harvestAnalysis(ref.caseId, 'snapshot-session', 2000)).status, 'COMPLETED')
})

test('单文件读取失败与围栏 JSON 不阻断其他可用分析内容', async () => {
  const { ref, root, content } = snapshotEnvironment()
  env.failPaths = [root + 'truth/solution_map.json']
  content[root + 'analysis_result.json'] = '```json\n' + content[root + 'analysis_result.json'] + '\n```'
  const collected = await M.harvestAnalysis(ref.caseId, 'snapshot-session')
  assert.equal(collected.solutionMap, null)
  assert.ok(!collected.artifacts.includes(env.failPaths[0]))
  assert.equal(await M.reuse(ref), true)
  assert.equal(M.state.outcome.solutionMap, null)
  assert.equal(M.state.outcome.report, collected.report)
})

test('空报告不进入已读取产物清单，保留既有收集行为', async () => {
  const { ref, root, content } = snapshotEnvironment()
  const report = root + 'analysis/analysis_v1.1.md'
  content[report] = ''
  const outcome = await M.harvestAnalysis(ref.caseId, 'snapshot-session')
  assert.equal(outcome.report, '')
  assert.ok(!outcome.artifacts.includes(report))
  assert.equal(await M.reuse(ref), true)
  assert.equal(M.state.outcome.report, '')
})

test('损坏 JSON 与只有报告时保持降级，不能冒充已恢复分析', async () => {
  const { ref, root, content, files } = snapshotEnvironment()
  for (const name of ['truth/problem_contract.json', 'truth/solution_map.json', 'analysis_result.json']) content[root + name] = '{broken'
  const partial = await M.harvestAnalysis(ref.caseId, 'snapshot-session')
  assert.equal(partial.status, 'PARTIAL')
  assert.equal(partial.contract, null)
  assert.equal(partial.result, null)
  assert.equal(await M.reuse(ref), false)
  env.tree = files.filter(file => file.path.endsWith('.md'))
  assert.equal((await M.harvestAnalysis(ref.caseId, 'snapshot-session')).status, 'PARTIAL')
  assert.equal(await M.reuse(ref), false)
})

test('只有 solutionMap 不构成恢复成功，空树与读取失败也不启动模型', async () => {
  const { ref, files, root } = snapshotEnvironment()
  env.tree = files.filter(file => file.path === root + 'truth/solution_map.json')
  assert.equal((await M.harvestAnalysis(ref.caseId, 'snapshot-session')).status, 'PARTIAL')
  assert.equal(await M.reuse(ref), false)
  env.tree = []
  assert.equal(await M.harvestAnalysis(ref.caseId, 'snapshot-session'), null)
  assert.equal(await M.reuse(ref), false)
  env.tree = files
  env.failPaths = files.map(file => file.path)
  assert.equal(await M.harvestAnalysis(ref.caseId, 'snapshot-session'), null)
  assert.equal(await M.reuse(ref), false)
  assert.equal(env.runs, 0)
})

test('共享读取响应期间被取消，不读取后续文件也不返回旧结果', async () => {
  const { ref, files, content } = snapshotEnvironment()
  const ctl = new AbortController()
  env.readContent = url => {
    ctl.abort()
    return Response.json({ content: content[url.searchParams.get('path')] })
  }
  assert.equal(await M.readAnalysisSnapshot(ref.caseId, 'snapshot-session', files, { signal: ctl.signal }), null)
  assert.equal(env.contentReads.length, 1)
  assert.equal(await M.readAnalysisSnapshot(ref.caseId, 'snapshot-session', files, { signal: ctl.signal }), null)
  assert.equal(env.contentReads.length, 1, '已经取消时不发请求')
})

test('历史恢复读取期间切账号，旧内容不能写入新账号状态', async () => {
  const { ref, content } = snapshotEnvironment()
  env.readContent = url => {
    const token = `header.${Buffer.from(JSON.stringify({ userId: 'snapshot-other-account', exp: 4000000000 })).toString('base64url')}.signature`
    localStorage.setItem('agent_access_token', token)
    M.refreshTaskScope()
    return Response.json({ content: content[url.searchParams.get('path')] })
  }
  assert.equal(await M.reuse(ref), false)
  assert.equal(env.contentReads.length, 1)
  assert.equal(M.state.outcome, null)
  assert.equal(M.state.current, null)
})

test('首页不拉产物树，工作台仍照常读', async () => {
  setup()
  const loc = window.location
  const oldHash = loc.hash
  try {
    loc.hash = '#/'
    assert.deepEqual(await M.fetchArtifactTree('agent', 'session'), [])
    assert.equal(env.treeReads, 0)
    loc.hash = '#/work'
    assert.deepEqual(await M.fetchArtifactTree('agent', 'session'), [])
    assert.equal(env.treeReads, 1)
  } finally {
    if (oldHash === undefined) delete loc.hash
    else loc.hash = oldHash
  }
})

test('BUG-004：后端仅返回 backgroundBusy=false（无 pendingWork）且台账 UNKNOWN 时，重连后正常收尾而非卡在后台运行', async () => {
  setup({ action: 'UNKNOWN', runStatus: { running: false, backgroundBusy: false }, transcript: [
    { id: 'assistant-bg-done', role: 'assistant', content: [{ type: 'text', text: '后台任务已完成回复' }] },
  ] })
  login()
  const box = { innerHTML: '', querySelectorAll: () => [], querySelector: () => null }
  M.liveBeginOn(box)
  M.reconnectConversation({ caseId: 'case' }, box)
  for (let i = 0; i < 100 && !box.innerHTML.includes('后台任务已完成回复'); i++) await new Promise(resolve => setTimeout(resolve, 2))
  for (let i = 0; i < 50 && M.peekAgentRuns().find(run => run.id === 'chat')?.state !== 'completed'; i++) {
    await new Promise(resolve => setTimeout(resolve, 2))
  }
  assert.match(box.innerHTML, /后台任务已完成回复/)
  assert.equal(M.state.harvesting, false)
  assert.equal(M.peekAgentRuns().find(run => run.id === 'chat').state, 'completed')
  M.unwatchSession()
})

test('BUG-004：重连命中 running=true 且 backgroundBusy=false 但 transcript.running=false 时立即收尾；true 时保持运行', async () => {
  for (const action of ['CONTINUE', 'UNKNOWN']) {
    setup({
      action,
      runStatus: { running: true, backgroundBusy: false, backgroundTasks: [], externalState: { state: 'RUNNING' }, sealed: false },
      transcriptRunning: false,
      transcript: [{ id: 'assistant-done-' + action, role: 'assistant', content: [{ type: 'text', text: '本轮其实已经跑完' }] }],
    })
    login()
    const box = { innerHTML: '', querySelectorAll: () => [], querySelector: () => null }
    M.liveBeginOn(box)
    M.reconnectConversation({ caseId: 'case' }, box)
    for (let i = 0; i < 100 && !box.innerHTML.includes('本轮其实已经跑完'); i++) await new Promise(resolve => setTimeout(resolve, 2))
    for (let i = 0; i < 50 && M.peekAgentRuns().find(run => run.id === 'chat')?.state !== 'completed'; i++) {
      await new Promise(resolve => setTimeout(resolve, 2))
    }
    assert.equal(M.state.status, 'idle')
    assert.equal(M.state.harvesting, false)
    assert.equal(M.peekAgentRuns().find(run => run.id === 'chat').state, 'completed')
    M.unwatchSession()
  }

  // transcript.running=true 表示主智能体确实还在跑，不能误判完成
  setup({
    action: 'CONTINUE',
    runStatus: { running: true, backgroundBusy: false, backgroundTasks: [], externalState: { state: 'RUNNING' }, sealed: false },
    transcriptRunning: true,
    transcript: [{ id: 'assistant-live', role: 'assistant', content: [{ type: 'text', text: '前台仍在执行' }] }],
  })
  login()
  const liveBox = { innerHTML: '', querySelectorAll: () => [], querySelector: () => null }
  M.liveBeginOn(liveBox)
  M.reconnectConversation({ caseId: 'case' }, liveBox)
  for (let i = 0; i < 100 && !liveBox.innerHTML.includes('前台仍在执行'); i++) await new Promise(resolve => setTimeout(resolve, 2))
  assert.equal(M.state.status, 'running')
  assert.equal(M.peekAgentRuns().find(run => run.id === 'chat').state, 'background')
  M.unwatchSession()
})

test('BUG-004：followSession 与 askAgent 在伪 running=true + transcript.running=false 时正常收尾且不阻塞发新消息', async () => {
  let statusRounds = 0
  setup({
    action: 'CONTINUE',
    runStatus: { running: true, backgroundBusy: false, backgroundTasks: [], externalState: { state: 'RUNNING' }, sealed: false },
    transcriptRunning: false,
    onStatus: () => { statusRounds++ },
  })
  const follow = await M.followSession({ ...gate, since: Date.now(), maxWaitMs: 5000, isStopped: () => false, onEvent() {} })
  assert.equal(follow.reason, 'idle')
  assert.equal(follow.idle, true)
  assert.equal(statusRounds, 3)

  // askAgent 排队阶段不被伪 running=true 堵死，可立刻发起 run
  setup({
    action: 'CONTINUE',
    runStatus: { running: true, backgroundBusy: false, backgroundTasks: [], externalState: { state: 'RUNNING' }, sealed: false },
    transcriptRunning: false,
    events: [
      { type: 'RUN_STARTED', runId: 'ask-after-idle' },
      { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm1', delta: '收到你的新消息' },
      { type: 'RUN_FINISHED', outcome: { type: 'success' } },
    ],
  })
  const reply = await ask({ follow: false })
  assert.equal(reply.ok, true)
  assert.equal(reply.text, '收到你的新消息')
  assert.equal(env.runs, 1)
})

test('BUG-015：提交受理后即使清空内存模拟 F5 刷新，后端仍返回旧中断也不重弹；新闸门不受影响', async () => {
  login()
  setup({
    transcript: PENDING_GATE_TRANSCRIPT,
    interrupts: ['reply:call_gate_1'],
    forms: [{
      id: 'reply:call_gate_1',
      toolCallId: 'call_gate_1',
      metadata: { toolName: 'ui_form_advanced', toolInput: PENDING_GATE_TRANSCRIPT[0].content[0].input },
    }],
  })
  M.state.status = 'done'
  M.watchSession('session', 'case')
  await M.rebuildGateFor('session')
  assert.equal(M.gateOf()?.interruptId, 'reply:call_gate_1')

  env.events = [{ type: 'RUN_STARTED', runId: 'resume-1' }, { type: 'RUN_FINISHED', outcome: { type: 'success' } }]
  const submitted = await M.gateSubmit({ k: '方案 A' })
  assert.equal(submitted.ok, true)
  assert.equal(M.gateOf(), null)

  // 模拟 F5 刷新：内存中的 watched / shownGates / consumedGates 全清空，仅 sessionStorage 保留
  M.unwatchSession()
  M.resetRuns()
  M.state.status = 'done'
  M.watchSession('session', 'case')
  await M.rebuildGateFor('session')
  assert.equal(M.gateOf(), null, '刷新后同一张已提交闸门不得再次弹出')

  // 同一会话后续挂出的新 toolCallId 闸门仍可正常弹出
  const nextGateInput = {
    title: '确认问题二的模型',
    submitLabel: '确定',
    pages: [{ items: [{ key: 'm', label: '模型', kind: 'text', required: false }] }],
  }
  env.interrupts = ['reply:call_gate_1', 'reply:call_gate_2']
  env.transcript = [
    ...PENDING_GATE_TRANSCRIPT,
    { id: 'msg-a2', role: 'assistant', content: [{ type: 'tool_call', id: 'call_gate_2', name: 'ui_form_advanced', input: nextGateInput }] },
  ]
  env.forms = [{ id: 'reply:call_gate_2', toolCallId: 'call_gate_2', metadata: { toolName: 'ui_form_advanced', toolInput: nextGateInput } }]
  await M.rebuildGateFor('session')
  assert.equal(M.gateOf()?.interruptId, 'reply:call_gate_2')
})

test('BUG-015：20 秒回执超时但后端已受理时按成功收口，未受理时诚实失败并允许重试', async () => {
  login()
  // 场景 A：流在超时窗口内没回事件，但 live-interrupts 中该中断已被消费（或 transcript.running=true）
  setup({
    transcript: PENDING_GATE_TRANSCRIPT,
    interrupts: ['reply:call_gate_1'],
    runTransport: async () => {
      env.interrupts = []
      env.transcriptRunning = true
      return new Promise(() => {})
    },
  })
  M.state.status = 'done'
  M.watchSession('session', 'case')
  await M.rebuildGateFor('session')
  assert.equal(M.gateOf()?.interruptId, 'reply:call_gate_1')

  const okRes = await M.gateSubmit({ k: '方案 A' })
  assert.equal(okRes.ok, true)
  assert.equal(M.gateOf(), null)
  M.resetRuns()

  // 场景 B：流挂起且中断仍在、后端未运行、事件水位未前移 → 诚实报错并还回槽位
  setup({
    transcript: [
      { id: 'msg-b2', role: 'assistant', content: [{ type: 'tool_call', id: 'call_gate_fail', name: 'ui_form_advanced', input: PENDING_GATE_TRANSCRIPT[0].content[0].input }] },
    ],
    interrupts: ['reply:call_gate_fail'],
    transcriptRunning: false,
    runTransport: () => new Promise(() => {}),
  })
  M.state.status = 'done'
  M.watchSession('session', 'case')
  await M.rebuildGateFor('session')
  assert.equal(M.gateOf()?.interruptId, 'reply:call_gate_fail')

  const failRes = await M.gateSubmit({ k: '方案 A' })
  assert.equal(failRes.ok, false)
  assert.match(failRes.reason, /20 秒内没有确认受理/)
  assert.equal(M.gateOf()?.interruptId, 'reply:call_gate_fail')
})

test('刷新重建的计划审批使用精确持久结果，普通外层回执到期继续等待审批核对', async () => {
  const original = globalThis.setTimeout
  globalThis.setTimeout = (callback, delay, ...args) => original(callback,
    delay === 20_000 ? 50 : delay === 2000 ? 1 : delay, ...args)
  let finishStream
  try {
    login()
    setup({
      transcript: [{ id: 'plan-msg-recovered', role: 'assistant', content: [
        { type: 'tool_call', id: 'plan-recovered', name: 'plan_exit', input: { summary: '只执行当前计划' } },
      ] }], interrupts: ['reply:plan-recovered'],
      eventFetch: url => {
        if (url.searchParams.get('latest') === 'true') return Response.json({ latest: true, nextAfterSequence: 100 })
        if (!env.runBody?.resume?.length) return Response.json({ events: [], nextAfterSequence: 100 })
        return Response.json({ nextAfterSequence: 102, events: [
          { eventSequence: 101, payload: { type: 'RUN_STARTED', runId: env.runBody.runId, input: env.runBody } },
          { eventSequence: 102, payload: { type: 'TOOL_CALL_RESULT', toolCallId: 'plan-recovered', content: 'Plan approved.' } },
        ] })
      },
      runTransport: signal => new Promise((resolve, reject) => {
        finishStream = () => resolve(new Response('data: {"type":"RUN_FINISHED"}\n\n'))
        signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true })
      }),
    })
    M.state.status = 'done'
    M.watchSession('session', 'case')
    await M.rebuildGateFor('session')
    assert.equal(M.gateOf()?.planApproval, true)
    const result = await M.gateSubmit({ approved: true })
    assert.equal(result.ok, true)
    assert.equal(M.gateOf(), null)
    assert.equal(env.runs, 1)
    finishStream()
    await new Promise(resolve => original(resolve, 5))
  } finally {
    M.resetRuns()
    globalThis.setTimeout = original
  }
})

test('计划审批不以其他轮次推进或 transcript.running 确认批准', async () => {
  const original = globalThis.setTimeout
  globalThis.setTimeout = (callback, delay, ...args) => original(callback,
    delay === 20_000 ? 40 : delay === 2000 ? 1 : delay, ...args)
  try {
    login()
    setup({
      transcript: [{ id: 'plan-msg-rejected', role: 'assistant', content: [
        { type: 'tool_call', id: 'plan-rejected', name: 'plan_exit', input: { summary: '仍需用户批准' } },
      ] }], interrupts: ['reply:plan-rejected'], transcriptRunning: true,
      eventFetch: url => url.searchParams.get('latest') === 'true'
        ? Response.json({ latest: true, nextAfterSequence: env.runs ? 102 : 100 })
        : Response.json({ nextAfterSequence: 102, events: [
          { eventSequence: 101, payload: { type: 'RUN_STARTED', runId: 'another-run' } },
          { eventSequence: 102, payload: { type: 'TOOL_CALL_RESULT', toolCallId: 'plan-rejected', content: 'Plan approved.' } },
        ] }),
      runTransport: signal => new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true })
      }),
    })
    M.state.status = 'done'
    M.watchSession('session', 'case')
    await M.rebuildGateFor('session')
    assert.equal(M.gateOf()?.planApproval, true)
    const result = await M.gateSubmit({ approved: true })
    assert.equal(result.ok, false)
    assert.match(result.reason, /没有收到审批受理回执/)
    assert.equal(M.gateOf()?.interruptId, 'reply:plan-rejected')
    assert.equal(env.runs, 1)
  } finally {
    M.resetRuns()
    globalThis.setTimeout = original
  }
})

test('SSE 普通表单提交失败时如实返回 ok:false 并保留闸门供重试', { timeout: 2000 }, async () => {
  const interruptId = 'reply:q03'
  setup({ runTransport() {
    if (env.runs === 1) {
      return new Response([
        { type: 'RUN_STARTED' },
        { type: 'RUN_FINISHED', outcome: { type: 'interrupt', interrupts: [{
          id: interruptId, toolCallId: 'q03', metadata: {
            toolName: 'ui_form_advanced',
            toolInput: { title: '问题三选模', pages: [{ items: [
              { key: 'model', label: '模型', kind: 'radio-group', options: ['方案 A', '方案 B'] },
            ] }] },
          },
        }] } },
      ].map(event => 'data: ' + JSON.stringify(event) + '\n\n').join(''))
    }
    if (env.runs === 2) {
      return new Response('data: ' + JSON.stringify({ type: 'RUN_ERROR', message: '参数校验失败：缺少必填字段' }) + '\n\n')
    }
    return new Response([
      { type: 'RUN_STARTED' },
      { type: 'TEXT_MESSAGE_CONTENT', delta: '问题三继续' },
      { type: 'RUN_FINISHED' },
    ].map(event => 'data: ' + JSON.stringify(event) + '\n\n').join(''))
  } })
  const work = ask({ follow: false })
  for (let i = 0; i < 100 && !M.gateOf(); i++) await new Promise(resolve => setTimeout(resolve, 2))
  const first = await M.gateSubmit({ model: '方案 A' })
  assert.equal(first.ok, false)
  assert.match(first.reason, /参数校验失败/)
  for (let i = 0; i < 100 && !M.gateOf(); i++) await new Promise(resolve => setTimeout(resolve, 2))
  assert.equal(M.gateOf()?.interruptId, interruptId)
  const second = await M.gateSubmit({ model: '方案 B' })
  assert.equal(second.ok, true)
  assert.equal((await work).ok, true)
})

test('追问只调工具未输出正文时，不误判为「智能体没有回话」', async () => {
  setup({ events: [
    { type: 'RUN_STARTED' },
    { type: 'TOOL_CALL_START', toolCallId: 't1', toolCallName: 'read_file' },
    { type: 'TOOL_CALL_RESULT', toolCallId: 't1', content: 'ok' },
    { type: 'RUN_FINISHED' },
  ] })
  const res = await ask({ follow: false })
  assert.equal(res.ok, true)
})

test('排队超时返回 notSent:true 以便外发队列清理重复气泡', async () => {
  setup({ action: 'CONTINUE', interrupts: [] })
  const emptyRes = await M.askAgent({ caseId: 'case', title: '题目', text: '题面', attachments: [] }, '   ')
  assert.equal(emptyRes.ok, false)
  assert.equal(emptyRes.notSent, true)
})
