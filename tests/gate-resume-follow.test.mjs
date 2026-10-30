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
    if (env.runTransport) return env.runTransport(options.signal)
    if (env.events) return new Response(env.events.map(event => 'data: ' + JSON.stringify(event) + '\n\n').join(''))
    return new Response('data: ' + JSON.stringify({ type: 'RUN_ERROR', message: 'Thread has unresolved interrupts; RunAgentInput.resume must address all of them' }) + '\n\n')
  }
  if (url.pathname.endsWith('/interrupts')) return Response.json(env.interrupts ?? [])
  if (url.pathname.endsWith('/form-interrupts')) return Response.json(env.forms ?? [])
  /* 提交受理后按 toolCallId 精确删除登记（DELETE …/form-interrupts/{toolCallId}） */
  if (url.pathname.includes('/form-interrupts/')) return new Response(null, { status: 204 })
  if (url.pathname.endsWith('/transcript')) return Response.json({ messages: env.transcript ?? [] })
  if (url.pathname.endsWith('/notify/stream')) return new Response(new ReadableStream())
  if (url.pathname.endsWith('/progress')) return Response.json({ nextAction: env.action })
  if (url.pathname.endsWith('/run-status')) {
    env.onStatus?.()
    if (env.lost) throw new Error('offline')
    return Response.json({ running: false, pendingWork: false })
  }
  if (url.pathname.endsWith('/artifacts/content')) return Response.json({ content: env.report })
  if (url.pathname.endsWith('/artifacts')) {
    env.treeReads++
    return Response.json(env.tree)
  }
  if (url.pathname.endsWith('/agui-events')) return Response.json({ latest: false })
  throw new Error(`Unexpected request: ${url}`)
}
const out = await build({
  stdin: { contents: `export { state, followAdopted, followSession, askAgent, unwatchSession, rebuildGateFor, gateSubmit, gateOf, watchSession } from '@/stores/analysis';
    export { refreshTaskScope } from '@/stores/taskScope';
    export { beginTask, setTaskCase, setTaskThread, removeTask, restoreDemoTask, currentTask } from '@/stores/tasks';
    export { saveDemoBackup, demoBackup } from '@/stores/demoBackup';
    export { agentClearAll, peekAgentRuns } from '@/stores/workbenchAgent';`,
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
  } }],
})
const M = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))
test.afterEach(() => { M.agentClearAll(); M.unwatchSession() })
const gate = { caseId: 'case', threadId: 'session', interruptId: 'gate', runId: 'run' }
function setup(overrides = {}) {
  env = { action: 'DONE', tree: [], treeReads: 0, runs: 0, report: '# 本轮分析', ...overrides }
  Object.assign(M.state, { status: 'running', failure: '', skipped: false, gate: null, outcome: null })
}
const resume = () => M.followAdopted(gate, Date.now(), null)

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
const ask = async () => {
  login()
  return M.askAgent({ caseId: 'case', title: '题目', text: '题面', attachments: [] }, '下一题分析')
}

test('真实存档保存并恢复后，追问仍发送到原会话且能接收新回复', async () => {
  setup({ events: [
    { type: 'RUN_STARTED', runId: 'new-run' },
    { type: 'TEXT_MESSAGE_CONTENT', delta: '继续原来的论文任务' },
    { type: 'RUN_FINISHED', outcome: { type: 'success' } },
  ] })
  login()
  const original = M.beginTask({ title: '存档题目', protoId: '', fromDetail: false, paperNames: ['E题.pdf'] })
  M.setTaskCase(original.id, 'case')
  M.setTaskThread(original.id, 'archived-session')
  M.saveDemoBackup({ taskId: original.id, stream: '<p>旧对话</p>', rail: '', step: 6, draft: '' })
  const snapshot = M.demoBackup.value.task
  M.removeTask(original.id)
  M.restoreDemoTask(snapshot)
  const result = await ask()
  assert.equal(result.ok, true)
  assert.equal(result.text, '继续原来的论文任务')
  assert.equal(env.runs, 1)
  assert.equal(env.runBody.threadId, 'archived-session')
  assert.equal(M.currentTask().threadId, 'archived-session')
  M.removeTask(original.id)
})

test('后端不返回 HTTP 响应时停止等待，说明受理未知而不自动重发', async () => {
  setup({ runTransport: signal => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true })
  }) })
  const result = await ask()
  assert.equal(result.ok, false)
  assert.match(result.note, /没有确认受理/)
  assert.match(result.note, /请求可能已到达后台/)
  assert.equal(env.runs, 1)
})

test('已建立 HTTP 流但没有任何运行事件时，也不能一直转圈', async () => {
  setup({ runTransport: () => new Response(new ReadableStream()) })
  const result = await ask()
  assert.equal(result.ok, false)
  assert.match(result.note, /没有确认受理/)
  assert.equal(env.runs, 1)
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
  setup({ transcript: PENDING_GATE_TRANSCRIPT })
  /* 对话通道：S1 已收尾，守望层的让路判据允许扫描 */
  M.state.status = 'done'
  M.watchSession('session', 'case')

  await M.rebuildGateFor('session')
  const first = M.gateOf()
  assert.ok(first, '先要把待答闸门画出来')
  assert.equal(first.interruptId, 'call_gate_1')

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
