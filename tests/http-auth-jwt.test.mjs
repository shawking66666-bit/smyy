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
    contents: `export {
      ApiError,
      decodeJwtPayload,
      getAccessTokenExpiryMillis,
      isAccessTokenExpired,
      isAccessTokenExpiringSoon,
      saveTokens,
      saveOAuthToken,
      clearTokens,
      getAccessToken,
      getRefreshToken,
      ensureFreshToken,
      refreshSessionIfNeeded,
      http,
      USER_INFO_KEY,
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
const makeJwt = (sub, offsetSec) =>
  `hdr.${Buffer.from(JSON.stringify({ sub, exp: Math.floor(Date.now() / 1000) + offsetSec })).toString('base64url')}.sig`

test('BUG-021：Base64URL JWT 含 -/_ 且无 = 填充时仍能准确解析 exp 并提前 30s 判定需刷新', () => {
  const expSec = Math.floor(Date.now() / 1000) + 15
  // 故意构造包含 '-' 或 '_' 的 Base64URL payload（?/~ 类字符在 UTF-8 + base64url 下常见，且长度不整除 4）
  const payload = { sub: 'user?>?_~', exp: expSec }
  const b64u = Buffer.from(JSON.stringify(payload)).toString('base64url')
  assert.ok(!b64u.includes('='))
  const token = `hdr.${b64u}.sig`

  const decoded = mod.decodeJwtPayload(token)
  assert.equal(decoded?.sub, 'user?>?_~')
  assert.equal(decoded?.exp, expSec)

  mod.clearTokens()
  mod.saveTokens(token, 'refresh-1', 'biz')
  assert.equal(mod.getAccessTokenExpiryMillis('biz'), expSec * 1000)
  // 距离过期不足 30 秒，应主动判定为需先刷新，避免长时间保存请求撞上 401
  assert.equal(mod.isAccessTokenExpired('biz'), true)

  const freshExp = Math.floor(Date.now() / 1000) + 120
  const freshToken = `hdr.${Buffer.from(JSON.stringify({ sub: 'u1', exp: freshExp })).toString('base64url')}.sig`
  mod.saveTokens(freshToken, 'refresh-1', 'biz')
  assert.equal(mod.isAccessTokenExpired('biz'), false)
})

test('BUG-021：/api/auth/me 与 /api/auth/refresh 透传 X-OAuth-Token，公开 skipAuth 请求不透传', async () => {
  mod.clearTokens()
  mod.saveTokens(makeJwt('u-oauth', 600), 'r-oauth', 'biz')
  mod.saveOAuthToken('oauth-secret-1')

  const seen = []
  fetchHandler = async (url, init) => {
    const pathname = new URL(url).pathname
    seen.push({ pathname, headers: init?.headers || {} })
    if (pathname === '/api/auth/refresh') {
      return Response.json({ accessToken: makeJwt('u-oauth', 1800), refreshToken: 'r-oauth-2', userId: 'u-oauth', permissions: null })
    }
    return Response.json({ userId: 'u-oauth' })
  }

  await mod.http.get('/api/auth/me')
  await mod.http.get('/api/smyy/member/invite-rewards', undefined, { skipAuth: true })
  await mod.ensureFreshToken('biz')

  const meReq = seen.find(r => r.pathname === '/api/auth/me')
  const pubReq = seen.find(r => r.pathname === '/api/smyy/member/invite-rewards')
  const refReq = seen.find(r => r.pathname === '/api/auth/refresh')
  assert.equal(meReq?.headers['X-OAuth-Token'], 'oauth-secret-1')
  assert.equal(refReq?.headers['X-OAuth-Token'], 'oauth-secret-1')
  assert.equal(refReq?.headers.Authorization, undefined)
  assert.equal(pubReq?.headers['X-OAuth-Token'], undefined)
})

test('BUG-021：refresh 返回 permissions:null 时保留同账号权限并同步同源 agent 通道', async () => {
  mod.clearTokens()
  const sharedRefresh = 'shared-refresh-1'
  mod.saveTokens(makeJwt('u-1', 600), sharedRefresh, 'biz')
  mod.saveTokens(makeJwt('u-1', 600), sharedRefresh, 'agent')
  localStorage.setItem(mod.USER_INFO_KEY, JSON.stringify({
    userId: 'u-1',
    username: 'smyy_admin',
    role: 'admin',
    permissions: ['admin:access', 'case:create'],
  }))

  const newBizJwt = makeJwt('u-1', 1800)
  fetchHandler = async () => Response.json({
    accessToken: newBizJwt,
    refreshToken: 'shared-refresh-2',
    userId: 'u-1',
    permissions: null,
  })

  assert.equal(await mod.ensureFreshToken('biz'), true)
  const stored = JSON.parse(localStorage.getItem(mod.USER_INFO_KEY))
  assert.deepEqual(stored.permissions, ['admin:access', 'case:create'])
  assert.equal(stored.username, 'smyy_admin')
  assert.equal(mod.getAccessToken('agent'), newBizJwt)
  assert.equal(mod.getRefreshToken('agent'), 'shared-refresh-2')
})

test('BUG-021：refresh 遇 503 临时故障保留本地凭证，遇 401 拒绝才清空', async () => {
  mod.clearTokens()
  mod.saveTokens(makeJwt('u-503', 600), 'r-503', 'biz')

  fetchHandler = async () => new Response('gateway unavailable', { status: 503 })
  assert.equal(await mod.ensureFreshToken('biz'), false)
  assert.ok(mod.getAccessToken('biz'), '503 临时故障不应清空有效本地 token')

  fetchHandler = async () => new Response('invalid refresh token', { status: 401 })
  assert.equal(await mod.ensureFreshToken('biz'), false)
  assert.equal(mod.getAccessToken('biz'), '')
})

test('BUG-021：业务接口返回 OAUTH_TOKEN_EXPIRED 时直接清理假登录态而不重复无效刷新', async () => {
  mod.clearTokens()
  mod.saveTokens(makeJwt('u-exp', 1200), 'r-exp', 'biz')
  mod.saveTokens(makeJwt('u-exp', 1200), 'r-exp-agent', 'agent')
  mod.saveOAuthToken('expired-oauth')

  let refreshCount = 0
  fetchHandler = async (url) => {
    const pathname = new URL(url).pathname
    if (pathname === '/api/auth/refresh') {
      refreshCount += 1
      return Response.json({ accessToken: makeJwt('u-exp', 1800), userId: 'u-exp' })
    }
    return Response.json(
      { code: 'OAUTH_TOKEN_EXPIRED', message: 'OAuth2 凭证已失效，请重新登录' },
      { status: 401 },
    )
  }

  await assert.rejects(
    () => mod.http.post('/api/smyy/admin/cases', {}),
    err => err instanceof mod.ApiError && err.status === 401 && err.message.includes('重新登录'),
  )
  assert.equal(refreshCount, 0)
  assert.equal(mod.getAccessToken('biz'), '')
  assert.equal(mod.getAccessToken('agent'), '')
})

test('BUG-021：refreshSessionIfNeeded 在临近过期 2 分钟内自动续签双通道', async () => {
  mod.clearTokens()
  const nearBiz = makeJwt('u-biz', 90)
  const nearAgent = makeJwt('u-agent', 90)
  const nextBiz = makeJwt('u-biz', 1800)
  const nextAgent = makeJwt('u-agent', 1800)
  mod.saveTokens(nearBiz, 'rb-1', 'biz')
  mod.saveTokens(nearAgent, 'ra-1', 'agent')

  const hit = []
  fetchHandler = async (url) => {
    const pathname = new URL(url).pathname
    hit.push(pathname)
    if (pathname === '/agent-auth/refresh') {
      return Response.json({ accessToken: nextAgent, refreshToken: 'ra-2', userId: 'u-agent' })
    }
    return Response.json({ accessToken: nextBiz, refreshToken: 'rb-2', userId: 'u-biz' })
  }

  await mod.refreshSessionIfNeeded()
  assert.ok(hit.includes('/api/auth/refresh'))
  assert.ok(hit.includes('/agent-auth/refresh'))
  assert.equal(mod.getAccessToken('biz'), nextBiz)
  assert.equal(mod.getAccessToken('agent'), nextAgent)
})
