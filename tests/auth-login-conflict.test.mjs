import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const root = path.resolve(import.meta.dirname, '..')

const store = new Map()
globalThis.localStorage = {
  getItem: (k) => store.get(k) ?? null,
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
}
const events = new EventTarget()
globalThis.window = {
  location: { origin: 'http://localhost:5181' },
  setTimeout,
  clearTimeout,
  addEventListener: events.addEventListener.bind(events),
  removeEventListener: events.removeEventListener.bind(events),
  dispatchEvent: events.dispatchEvent.bind(events),
}

let fetchHandler = async () => new Response('{}', { status: 200 })
globalThis.fetch = (url, init) => fetchHandler(String(url), init)

const out = await build({
  stdin: {
    contents: `export { authApi } from '@/api/auth';
    export {
      ApiError,
      clearTokens,
      getAccessToken,
      USER_ID_KEY,
      AGENT_USER_ID_KEY,
    } from '@/api/http';`,
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  platform: 'browser',
  format: 'esm',
  write: false,
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' },
  alias: { '@': path.join(root, 'src') },
})
const mod = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`)

const makeJwt = (sub) =>
  `hdr.${Buffer.from(JSON.stringify({ sub, exp: Math.floor(Date.now() / 1000) + 1800 })).toString('base64url')}.sig`

test('BUG-003：串行先登业务侧再登智能体侧，401 凭据错误不连累智能体侧', async () => {
  mod.clearTokens()
  store.clear()
  const trace = []
  let bizInFlight = false

  fetchHandler = async (url) => {
    const pathname = new URL(url).pathname
    if (pathname === '/api/auth/login') {
      trace.push('biz:start')
      bizInFlight = true
      await new Promise((resolve) => setTimeout(resolve, 10))
      bizInFlight = false
      trace.push('biz:end')
      return Response.json({
        accessToken: makeJwt('biz-u1'),
        refreshToken: 'biz-r1',
        userId: 'biz-u1',
        username: 'tester',
        role: 'developer',
      })
    }
    if (pathname === '/agent-auth/login') {
      assert.equal(bizInFlight, false, '/agent-auth/login must wait until /api/auth/login finishes')
      trace.push('agent:start')
      const res = Response.json({
        accessToken: makeJwt('agent-u1'),
        refreshToken: 'agent-r1',
        userId: 'agent-u1',
        username: 'tester',
        role: 'developer',
      })
      trace.push('agent:end')
      return res
    }
    throw new Error(`Unexpected path: ${pathname}`)
  }

  const res = await mod.authApi.login('tester', 'secret123')
  assert.deepEqual(trace, ['biz:start', 'biz:end', 'agent:start', 'agent:end'])
  assert.equal(res.userId, 'agent-u1')
  assert.equal(mod.getAccessToken('biz') !== '', true)
  assert.equal(mod.getAccessToken('agent') !== '', true)

  // 业务侧 401 时不发起 /agent-auth/login
  mod.clearTokens()
  store.clear()
  let agentCalls = 0
  fetchHandler = async (url) => {
    const pathname = new URL(url).pathname
    if (pathname === '/api/auth/login') {
      return Response.json({ code: 'UNAUTHORIZED', message: '用户名或密码错误' }, { status: 401 })
    }
    if (pathname === '/agent-auth/login') {
      agentCalls += 1
      return Response.json({}, { status: 200 })
    }
    throw new Error(`Unexpected path: ${pathname}`)
  }

  await assert.rejects(
    () => mod.authApi.login('tester', 'wrong-pwd'),
    (err) => err instanceof mod.ApiError && err.status === 401,
  )
  assert.equal(agentCalls, 0)
})

test('BUG-003：业务登录遇到 409 数据冲突时自动重试一次并成功落盘', async () => {
  mod.clearTokens()
  store.clear()
  const trace = []
  let bizCalls = 0
  let agentCalls = 0
  const bizToken = makeJwt('biz-u2')

  fetchHandler = async (url) => {
    const pathname = new URL(url).pathname
    if (pathname === '/api/auth/login') {
      bizCalls += 1
      trace.push(`biz:${bizCalls}`)
      if (bizCalls === 1) {
        return Response.json({ code: 'CONFLICT', message: '数据冲突（如名称已存在）' }, { status: 409 })
      }
      return Response.json({
        accessToken: bizToken,
        refreshToken: 'biz-r2',
        userId: 'biz-u2',
        username: 'newbie',
        role: 'developer',
      })
    }
    if (pathname === '/agent-auth/login') {
      agentCalls += 1
      trace.push(`agent:${agentCalls}`)
      assert.equal(bizCalls, 2)
      return Response.json({
        accessToken: makeJwt('agent-u2'),
        refreshToken: 'agent-r2',
        userId: 'agent-u2',
        username: 'newbie',
        role: 'developer',
      })
    }
    throw new Error(`Unexpected path: ${pathname}`)
  }

  const res = await mod.authApi.login('newbie', 'secret123')
  assert.deepEqual(trace, ['biz:1', 'biz:2', 'agent:1'])
  assert.equal(bizCalls, 2)
  assert.equal(agentCalls, 1)
  assert.equal(res.userId, 'agent-u2')
  assert.equal(mod.getAccessToken('biz'), bizToken)
})

test('BUG-003：业务登录持续 409 最多重试一次后显式抛出 ApiError(409)', async () => {
  mod.clearTokens()
  store.clear()
  let bizCalls = 0
  let agentCalls = 0

  fetchHandler = async (url) => {
    const pathname = new URL(url).pathname
    if (pathname === '/api/auth/login') {
      bizCalls += 1
      return Response.json({ code: 'CONFLICT', message: '数据冲突（如名称已存在）' }, { status: 409 })
    }
    if (pathname === '/agent-auth/login') {
      agentCalls += 1
      return Response.json({}, { status: 200 })
    }
    throw new Error(`Unexpected path: ${pathname}`)
  }

  await assert.rejects(
    () => mod.authApi.login('newbie', 'secret123'),
    (err) => err instanceof mod.ApiError && err.status === 409,
  )
  assert.equal(bizCalls, 2)
  assert.equal(agentCalls, 0)
})

test('BUG-003：智能体侧登录 409 重试成功，404 则直接复用业务 token', async () => {
  // 1) 智能体侧首撞 409，重试一次成功
  mod.clearTokens()
  store.clear()
  let agentCalls = 0
  const bizToken1 = makeJwt('biz-u3')

  fetchHandler = async (url) => {
    const pathname = new URL(url).pathname
    if (pathname === '/api/auth/login') {
      return Response.json({
        accessToken: bizToken1,
        refreshToken: 'biz-r3',
        userId: 'biz-u3',
        username: 'user3',
        role: 'developer',
      })
    }
    if (pathname === '/agent-auth/login') {
      agentCalls += 1
      if (agentCalls === 1) {
        return Response.json({ code: 'CONFLICT', message: '数据冲突（如名称已存在）' }, { status: 409 })
      }
      return Response.json({
        accessToken: makeJwt('agent-u3'),
        refreshToken: 'agent-r3',
        userId: 'agent-u3',
        username: 'user3',
        role: 'developer',
      })
    }
    throw new Error(`Unexpected path: ${pathname}`)
  }

  const res1 = await mod.authApi.login('user3', 'secret123')
  assert.equal(agentCalls, 2)
  assert.equal(res1.userId, 'agent-u3')
  assert.equal(store.get(mod.AGENT_USER_ID_KEY), 'agent-u3')

  // 2) 同源部署无 /agent-auth 端点（404）：不重试，复用业务 token
  mod.clearTokens()
  store.clear()
  agentCalls = 0
  const bizToken2 = makeJwt('biz-u4')

  fetchHandler = async (url) => {
    const pathname = new URL(url).pathname
    if (pathname === '/api/auth/login') {
      return Response.json({
        accessToken: bizToken2,
        refreshToken: 'biz-r4',
        userId: 'biz-u4',
        username: 'user4',
        role: 'developer',
      })
    }
    if (pathname === '/agent-auth/login') {
      agentCalls += 1
      return new Response('Not Found', { status: 404 })
    }
    throw new Error(`Unexpected path: ${pathname}`)
  }

  const res2 = await mod.authApi.login('user4', 'secret123')
  assert.equal(agentCalls, 1)
  assert.equal(res2.userId, 'biz-u4')
  assert.equal(mod.getAccessToken('agent'), bizToken2)
  assert.equal(store.get(mod.AGENT_USER_ID_KEY), 'biz-u4')
})
