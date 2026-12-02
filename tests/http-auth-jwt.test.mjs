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

const out = await build({
  stdin: {
    contents: `export { decodeJwtPayload, getAccessTokenExpiryMillis, isAccessTokenExpired, saveTokens, clearTokens } from '@/api/http';`,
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
