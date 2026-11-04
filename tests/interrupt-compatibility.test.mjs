import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const root = path.resolve(import.meta.dirname, '..')
const storage = new Map()
globalThis.localStorage = {
  getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: key => storage.delete(key),
}
globalThis.window = { location: { origin: 'http://localhost:5181' }, setTimeout, clearTimeout, addEventListener() {} }
let calls, respond
globalThis.fetch = async (raw, options) => {
  const url = new URL(String(raw), window.location.origin)
  calls.push({ path: url.pathname, method: options.method })
  return respond(url, options)
}
const bundle = await build({
  stdin: { contents: `export { listLiveInterruptIds } from '@/api/formInterrupt';
    export { probePendingInterruptIds } from '@/api/interruptRelease';`, resolveDir: root, loader: 'ts' },
  bundle: true, platform: 'browser', format: 'esm', write: false,
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' },
  plugins: [{ name: 'alias', setup(api) {
    api.onResolve({ filter: /^@\// }, ({ path: name }) => {
      const base = path.join(root, 'src', name.slice(2))
      return { path: [`${base}.ts`, path.join(base, 'index.ts')].find(fs.existsSync) }
    })
  } }],
})
const M = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'))
let identity = 0
function account() {
  const token = `header.${Buffer.from(JSON.stringify({ userId: 'compat-' + ++identity, exp: 4000000000 })).toString('base64url')}.signature`
  localStorage.setItem('access_token', token)
  localStorage.setItem('agent_access_token', token)
}
test.beforeEach(() => { account(); calls = [] })
const forms = () => Response.json([{ interruptId: 'reply:form-1', toolCallId: 'form-1', toolName: 'ui_gate' }])
const probe = (session = 'session', agent = 'agent') => M.probePendingInterruptIds(agent, session)
const liveCalls = () => calls.filter(c => c.path.endsWith('/live-interrupts')).length

test('当前后端 live-interrupts 返回字符串数组，不请求不存在的 interrupts 路由', async () => {
  respond = url => url.pathname.endsWith('/live-interrupts')
    ? Response.json(['reply:live-1', 'reply:live-1', 'reply:form-1']) : forms()
  assert.deepEqual(await probe(), { ids: ['reply:live-1', 'reply:form-1'], degraded: false })
  assert.deepEqual(calls.map(c => c.path), [
    '/api/agents/agent/sessions/session/live-interrupts',
    '/api/agents/agent/sessions/session/form-interrupts',
  ])
  assert.ok(calls.every(c => c.method === 'GET'))
})

test('P03：明确缺路由仅请求一次，登记表继续更新且始终保持降级', async () => {
  let registered = 'reply:form-1'
  respond = url => url.pathname.endsWith('/live-interrupts')
    ? Response.json({ message: `接口不存在: ${url.pathname}` }, { status: 404 })
    : Response.json([{ interruptId: registered, toolCallId: 'form-1' }])
  assert.deepEqual(await probe(), { ids: ['reply:form-1'], degraded: true })
  registered = 'reply:form-2'
  for (let i = 0; i < 5; i++) assert.deepEqual(await probe(), { ids: ['reply:form-2'], degraded: true })
  assert.equal(liveCalls(), 1)
  assert.equal(calls.filter(c => c.path.endsWith('/form-interrupts')).length, 6)
  assert.ok(calls.every(c => c.method === 'GET'), '探测不发 resume、取消或后端写入')
})

test('P03：未知和归属 404 按会话冷却，到期重试并恢复为正常快照', async () => {
  const realNow = Date.now
  let now = realNow()
  Date.now = () => now
  let failed = true
  respond = url => url.pathname.endsWith('/live-interrupts')
    ? failed ? Response.json({ message: '会话不存在或无权访问' }, { status: 404 })
      : Response.json([{ interruptId: 'reply:live-1' }])
    : forms()
  try {
    assert.equal((await probe()).degraded, true)
    now += 59_999
    assert.equal((await probe()).degraded, true)
    assert.equal(liveCalls(), 1)
    await probe('other-session')
    await probe('session', 'other-agent')
    assert.equal(liveCalls(), 3, '其他会话、智能体独立探测')
    failed = false
    now += 1
    assert.deepEqual(await probe(), { ids: ['reply:live-1', 'reply:form-1'], degraded: false })
    assert.equal(liveCalls(), 4)
    await probe()
    assert.equal(liveCalls(), 5, '成功快照不缓存，不能漏掉后来的中断')
  } finally { Date.now = realNow }
})

test('P03：普通 Not Found 不判为部署缺路由，换账号立即重新查询', async () => {
  respond = url => url.pathname.endsWith('/live-interrupts')
    ? Response.json({ message: 'Not Found' }, { status: 404 }) : forms()
  await probe(); await probe()
  assert.equal(liveCalls(), 1)
  account()
  await probe()
  assert.equal(liveCalls(), 2)
})

test('P03：403 与 500 不缓存，也不误报空闲', async () => {
  for (const status of [403, 500]) {
    account(); calls = []
    respond = url => url.pathname.endsWith('/live-interrupts')
      ? Response.json({ message: 'request failed' }, { status }) : forms()
    assert.equal((await probe()).degraded, true)
    assert.equal((await probe()).degraded, true)
    assert.equal(liveCalls(), 2)
  }
})

test('P03：不合法的 200 快照不算成功空快照，支持端点仍合并并去重', async () => {
  for (const payload of [null, {}, [{ interruptId: 42, id: 'valid' }], [{ id: ' ' }]]) {
    respond = url => url.pathname.endsWith('/live-interrupts') ? Response.json(payload) : forms()
    assert.deepEqual(await probe(), { ids: ['reply:form-1'], degraded: true })
  }
  respond = url => url.pathname.endsWith('/live-interrupts')
    ? Response.json([{ id: 'reply:form-1' }, { interruptId: 'reply:live-2' }, { id: 'reply:live-2' }]) : forms()
  assert.deepEqual(await probe(), { ids: ['reply:form-1', 'reply:live-2'], degraded: false })
  respond = url => url.pathname.endsWith('/live-interrupts') ? Response.json([]) : Response.json([])
  assert.deepEqual(await probe(), { ids: [], degraded: false })
})

test('P03：Spring 缺路由响应可识别，会话错误里提到接口路径仍不永久停探', async () => {
  const realNow = Date.now
  let now = realNow()
  Date.now = () => now
  try {
    for (const message of ['接口不存在: /api/agents/agent/sessions/session/live-interrupts',
      'No static resource api/agents/agent/sessions/session/live-interrupts.',
      'No endpoint GET /api/agents/agent/sessions/session/live-interrupts.']) {
      account(); calls = []
      respond = url => url.pathname.endsWith('/live-interrupts') ? Response.json({ message }, { status: 404 }) : forms()
      await probe()
      now += 60_001
      await probe()
      assert.equal(liveCalls(), 1, '明确缺路由不在冷却到期后继续请求')
    }
    account(); calls = []
    respond = url => url.pathname.endsWith('/live-interrupts')
      ? Response.json({ message: `会话不存在: ${url.pathname}` }, { status: 404 }) : forms()
    await probe()
    now += 60_001
    await probe()
    assert.equal(liveCalls(), 2, '路径出现在错误里，不等于路由缺失')
  } finally { Date.now = realNow }
})

test('P03：SPA HTML 的 200 响应仍是降级，不缓存成正常空快照', async () => {
  respond = url => url.pathname.endsWith('/live-interrupts')
    ? new Response('<!doctype html><html>SPA fallback</html>', { headers: { 'Content-Type': 'text/html' } }) : forms()
  assert.deepEqual(await probe(), { ids: ['reply:form-1'], degraded: true })
  assert.deepEqual(await probe(), { ids: ['reply:form-1'], degraded: true })
  assert.equal(liveCalls(), 2)
})

test('P03：短暂网络错误恢复后立即重新读取，不进入 404 冷却', async () => {
  respond = url => {
    if (url.pathname.endsWith('/live-interrupts')) throw new TypeError('temporary connection failure')
    return forms()
  }
  assert.equal((await probe()).degraded, true)
  const before = liveCalls()
  respond = url => url.pathname.endsWith('/live-interrupts') ? Response.json([]) : forms()
  assert.deepEqual(await probe(), { ids: ['reply:form-1'], degraded: false })
  assert.equal(liveCalls(), before + 1)
})
