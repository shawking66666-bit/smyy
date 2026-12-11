import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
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
let events = new EventTarget()
globalThis.window = {
  location: { origin: 'http://localhost:5181' }, setTimeout, clearTimeout,
  addEventListener: (...args) => events.addEventListener(...args),
  dispatchEvent: event => events.dispatchEvent(event),
}
let response
let smyyPermissions = []
let permissionStatus = 200
let permissionRequests = 0
globalThis.fetch = async (url, init) => {
  if (String(url).endsWith('/api/smyy/auth/permissions')) {
    assert.equal(init.headers['X-OAuth-Token'], 'oauth-test')
    permissionRequests++
    return Response.json({ enabled: true, permissions: smyyPermissions }, { status: permissionStatus })
  }
  return typeof response === 'function' ? response(String(url)) : Response.json(response)
}
const output = await build({
  stdin: {
    contents: `export { createPinia, setActivePinia } from 'pinia';
      export { useUserStore } from '@/stores/user';
      export { authApi } from '@/api/auth';
      export { saveTokens, ensureFreshToken, refreshSessionIfNeeded, clearTokens } from '@/api/http';
      export { SITE_NAV, ADMIN_CONSOLE_ENTRY, hasAllPermissions } from '@/config/permissions';`,
    resolveDir: root, loader: 'ts',
  },
  bundle: true, platform: 'browser', format: 'esm', write: false,
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{"VITE_DUAL_TOKEN":"0","DEV":true}' },
  alias: { '@': path.join(root, 'src') },
})
const mod = await import(`data:text/javascript;base64,${Buffer.from(output.outputFiles[0].text).toString('base64')}`)
const jwt = `hdr.${Buffer.from(JSON.stringify({ sub: 'u1', exp: Math.floor(Date.now() / 1000) + 3600 })).toString('base64url')}.sig`

function session() {
  storage.clear()
  events = new EventTarget()
  smyyPermissions = []
  permissionStatus = 200
  permissionRequests = 0
  const info = { userId: 'u1', username: 'account', name: 'account', permissions: ['admin:access'] }
  localStorage.setItem('smyy:user', JSON.stringify(info))
  localStorage.setItem('user_info', JSON.stringify(info))
  localStorage.setItem('oauth_access_token', 'oauth-test')
  mod.saveTokens(jwt, 'refresh-1')
  mod.setActivePinia(mod.createPinia())
  return mod.useUserStore()
}

function assertAdminAccess(user, expected) {
  for (const entry of [mod.SITE_NAV.find(item => item.name === 'case-admin'), mod.ADMIN_CONSOLE_ENTRY]) {
    assert.equal(mod.hasAllPermissions(user.user.permissions, entry.permissions), expected, entry.label)
  }
}

test('只认 SMYY scope：普通用户即使拥有平台 admin:access，管理入口仍隐藏', async () => {
  const user = session()
  assertAdminAccess(user, false)
  response = { userId: 'u1', username: 'account', role: 'developer', permissions: ['admin:access'] }
  await user.restore()
  assertAdminAccess(user, false)
  assert.deepEqual(JSON.parse(localStorage.getItem('smyy:permissions')), { userId: 'u1', permissions: [] })
})

test('管理员权限独立保存，JWT 刷新返回空平台权限不导致掉权限', async () => {
  const user = session()
  smyyPermissions = ['admin:access', 'case:menu']
  response = { userId: 'u1', username: 'account', role: 'developer', permissions: [] }
  await user.restore()
  assertAdminAccess(user, true)
  response = { accessToken: jwt, refreshToken: 'refresh-2', userId: 'u1', permissions: [] }
  assert.equal(await mod.ensureFreshToken('biz'), true)
  assertAdminAccess(user, true)
  assert.equal(permissionRequests, 1)
})

test('成功撤权立即隐藏入口；临时故障保留已确认权限和登录状态', async () => {
  const user = session()
  response = { userId: 'u1', username: 'account', role: 'developer' }
  smyyPermissions = ['admin:access']
  await user.restore()
  permissionStatus = 503
  await user.refreshPermissions(true)
  assertAdminAccess(user, true)
  assert.equal(user.isLogged, true)
  assert.ok(user.permissionError)
  permissionStatus = 200
  smyyPermissions = []
  await user.refreshPermissions(true)
  assertAdminAccess(user, false)
  assert.equal(user.permissionError, '')
})

test('首次加载失败不使用平台权限；恢复页面只接受同账号 SMYY 快照', async () => {
  const user = session()
  permissionStatus = 503
  response = { userId: 'u1', username: 'account', role: 'developer', permissions: ['admin:access'] }
  localStorage.setItem('smyy:permissions', JSON.stringify({ userId: 'other-user', permissions: ['admin:access'] }))
  await user.restore()
  assertAdminAccess(user, false)
  localStorage.setItem('smyy:permissions', JSON.stringify({ userId: 'u1', permissions: ['admin:access'] }))
  await user.refreshPermissions(true)
  assertAdminAccess(user, true)
})

test('登录清除上一会话快照；退出清除 SMYY 权限', async () => {
  const user = session()
  localStorage.setItem('smyy:permissions', JSON.stringify({ userId: 'u1', permissions: ['admin:access'] }))
  permissionStatus = 503
  response = { accessToken: jwt, refreshToken: 'refresh-2', userId: 'u1', username: 'admin', role: 'ADMIN', permissions: ['team:menu'] }
  assert.equal(await user.login('admin', 'test'), null)
  assertAdminAccess(user, false)
  assert.equal(localStorage.getItem('smyy:permissions'), null)
  await user.logout()
  assert.equal(user.isLogged, false)
  assert.equal(localStorage.getItem('smyy:permissions'), null)
})

test('挂机五分钟后沿用保活检查更新权限，普通点击不重复查询', async () => {
  const user = session()
  response = { userId: 'u1', username: 'account', role: 'developer' }
  smyyPermissions = ['admin:access']
  await user.restore()
  await mod.refreshSessionIfNeeded()
  assert.equal(permissionRequests, 1)
  const originalNow = Date.now
  try {
    Date.now = () => originalNow() + 6 * 60_000
    smyyPermissions = []
    await mod.refreshSessionIfNeeded()
    await user.refreshPermissions()
    assert.equal(permissionRequests, 2)
    assertAdminAccess(user, false)
  } finally { Date.now = originalNow }
})

test('生产构建访问既有 SMYY 权限接口并携带两种凭证，不依赖新增后端路由', async () => {
  session()
  const compiled = await build({
    entryPoints: [path.join(root, 'src/api/auth.ts')],
    bundle: true, platform: 'browser', format: 'esm', write: false,
    define: { 'import.meta.env': '{"DEV":false,"VITE_BACKEND_TARGET_SMYY":"http://business.test/"}' },
    alias: { '@': path.join(root, 'src') },
  })
  const production = await import(`data:text/javascript;base64,${Buffer.from(compiled.outputFiles[0].text).toString('base64')}`)
  const previous = globalThis.fetch
  try {
    globalThis.fetch = async (url, init) => {
      assert.equal(String(url), 'http://business.test/api/auth/permissions')
      assert.equal(init.headers['X-OAuth-Token'], 'oauth-test')
      assert.equal(init.headers.Authorization, 'Bearer ' + jwt)
      return Response.json({ enabled: true, permissions: ['admin:access'] })
    }
    assert.deepEqual(await production.authApi.permissions(), ['admin:access'])
  } finally { globalThis.fetch = previous }
})
