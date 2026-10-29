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
globalThis.fetch = async (input) => {
  const url = new URL(String(input), window.location.origin)
  if (url.pathname.startsWith('/agui/run/')) {
    env.runs++
    return new Response('data: ' + JSON.stringify({ type: 'RUN_ERROR', message: 'Thread has unresolved interrupts; RunAgentInput.resume must address all of them' }) + '\n\n')
  }
  if (url.pathname.endsWith('/interrupts')) return Response.json(env.interrupts ?? [])
  if (url.pathname.endsWith('/form-interrupts')) return Response.json([])
  if (url.pathname.endsWith('/transcript')) return Response.json({ messages: [] })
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
  stdin: { contents: `export { state, followAdopted, followSession, askAgent, unwatchSession } from '@/stores/analysis';
    export { refreshTaskScope } from '@/stores/taskScope';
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
      contents: fs.readFileSync(file, 'utf8') + '\nexport { state, followAdopted, followSession };', loader: 'ts',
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

const ask = async () => {
  const token = `header.${Buffer.from(JSON.stringify({ userId: 'gate-test', exp: 4000000000 })).toString('base64url')}.signature`
  localStorage.setItem('access_token', token)
  localStorage.setItem('agent_access_token', token)
  M.refreshTaskScope()
  return M.askAgent({ caseId: 'case', title: '题目', text: '题面', attachments: [] }, '下一题分析')
}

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
