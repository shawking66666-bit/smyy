import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const root = path.resolve(import.meta.dirname, '..')
const values = new Map()
globalThis.localStorage = {
  getItem: key => values.get(key) ?? null,
  setItem: (key, value) => values.set(key, String(value)),
  removeItem: key => values.delete(key),
}
globalThis.window = { location: { origin: 'http://localhost:5181' }, setTimeout, clearTimeout, addEventListener() {} }
let requests = []
let respond = async () => Response.json([])
globalThis.fetch = (url, options) => {
  requests.push({ url: new URL(url, 'http://localhost:5181'), options })
  const pathname = new URL(url, 'http://localhost:5181').pathname
  if (pathname.endsWith('/saved')) return Promise.resolve(Response.json([]))
  if (pathname.endsWith('/extensions')) return Promise.resolve(Response.json({entries:[]}))
  return respond(url, options)
}
const bundle = await build({
  stdin: { contents: `export * from '@/stores/sessionHistory'; export * from '@/stores/taskScope';
    export { fetchSessionTranscript } from '@/api/session';`, resolveDir: root, loader: 'ts' },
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
const jwt = sub => `header.${Buffer.from(JSON.stringify({ sub, exp: 4_000_000_000 })).toString('base64url')}.signature`
function account(id) {
  localStorage.setItem('access_token', jwt('biz-' + id))
  localStorage.setItem('agent_access_token', jwt(id))
  M.refreshTaskScope()
}
const message = id => ({ id, role: 'user', content: [{ type: 'text', text: id }] })
const session = id => ({ sessionId: id, title: id, summary: '', updatedAt: '', archivedAt: null })
function readerFor(t) {
  account('history-a')
  requests = []
  const reader = M.createSessionHistoryReader()
  t.after(reader.dispose)
  return reader
}

test('目录含归档，平台与业务请求分别使用对应 token，所有查询只读且路径编码', async t => {
  const reader = readerFor(t)
  respond = async () => Response.json([{ ...session('main-a'), archivedAt: '2026-10-28' }])
  await reader.loadSessions()
  assert.equal(reader.sessions.value.length, 1)
  assert.equal(requests[0].url.searchParams.get('includeArchived'), 'true')
  assert.equal(requests[0].options.headers.Authorization, 'Bearer ' + jwt('history-a'))
  assert.equal(M.taskScope.value.userId, 'history-a')
  assert.equal(requests.find(item=>item.url.pathname.endsWith('/saved')).options.headers.Authorization, 'Bearer ' + jwt('biz-history-a'))
  respond = async () => Response.json({ messages: [message('m1')], total: 1 })
  await reader.readSession('main/a ?')
  assert.match(requests.at(-1).url.pathname, /main%2Fa%20%3F\/transcript$/)
  assert.ok(requests.every(item => item.options.method === 'GET'))
})

test('先读最近 50 条，再按最早 ID 前翻，合并去重且保持时间顺序', async t => {
  const reader = readerFor(t)
  respond = async () => Response.json({ messages: [message('m3'), message('m4')], total: 4 })
  await reader.readSession('main-a')
  assert.equal(requests[0].url.searchParams.get('limit'), '50')
  assert.equal(requests[0].url.searchParams.has('before'), false)
  assert.equal(reader.canLoadEarlier.value, true)
  respond = async () => Response.json({ messages: [message('m1'), message('m2'), message('m3')], total: 4 })
  await reader.readSession('main-a', true)
  assert.equal(requests[1].url.searchParams.get('before'), 'm3')
  assert.deepEqual(reader.messages.value.map(item => item.id), ['m1', 'm2', 'm3', 'm4'])
  assert.equal(reader.canLoadEarlier.value, false)
})

test('游标失效时替换为平台返回的尾页，提示重新载入，不拼接失效页面', async t => {
  const reader = readerFor(t)
  respond = async () => Response.json({ messages: [message('old')], total: 3 })
  await reader.readSession('main-a')
  respond = async () => Response.json({ messages: [message('new')], total: 1, stale: true })
  await reader.readSession('main-a', true)
  assert.deepEqual(reader.messages.value.map(item => item.id), ['new'])
  assert.match(reader.notice.value, /重新载入/)
})

test('选 B 时立即撤下 A；A 的晚到响应不覆盖 B', async t => {
  const reader = readerFor(t)
  let resolveA
  respond = () => new Promise(resolve => { resolveA = resolve })
  const pending = reader.readSession('main-a')
  await new Promise(resolve => setImmediate(resolve))
  const signalA = requests[0].options.signal
  respond = async () => Response.json({ messages: [message('b')], total: 1 })
  await reader.readSession('main-b')
  assert.equal(signalA.aborted, true)
  resolveA(Response.json({ messages: [message('a')], total: 1 }))
  await pending
  assert.equal(reader.selectedId.value, 'main-b')
  assert.deepEqual(reader.messages.value.map(item => item.id), ['b'])
})

test('换账号同步清空列表和详情，旧列表响应不得回填', async t => {
  const reader = readerFor(t)
  respond = async () => Response.json([session('main-a')])
  await reader.loadSessions()
  respond = async () => Response.json({ messages: [message('a')], total: 1 })
  await reader.readSession('main-a')
  let resolveOld
  respond = () => new Promise(resolve => { resolveOld = resolve })
  const pending = reader.loadSessions()
  await new Promise(resolve => setImmediate(resolve))
  account('history-b')
  assert.deepEqual(reader.sessions.value, [])
  assert.deepEqual(reader.messages.value, [])
  assert.equal(reader.selectedId.value, '')
  resolveOld(Response.json([session('old-account')]))
  await pending
  assert.deepEqual(reader.sessions.value, [])
})

test('读取失败可重试，空消息不冒充已恢复；不传分页参数仍保持旧调用兼容', async t => {
  const reader = readerFor(t)
  respond = async () => Response.json({ message: '无权读取' }, { status: 403 })
  await reader.readSession('main-a')
  assert.match(reader.messageError.value, /无权读取/)
  assert.equal(reader.loadingMessages.value, false)
  respond = async () => Response.json({ messages: [], total: 0 })
  await reader.readSession('main-a')
  assert.equal(reader.messageError.value, '')
  assert.equal(reader.canLoadEarlier.value, false)
  await M.fetchSessionTranscript('agent-a', 'main-a')
  assert.equal(requests.at(-1).url.search, '')
})
