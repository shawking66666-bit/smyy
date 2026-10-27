/**
 * http.ts 网关重试/错误文案探针（2026-10-27）
 *
 * 只验行为，不碰真后端：
 *   - 连续 502 → GET 自动重试，第三次 200 时请求成功；
 *   - 始终 502 → 抛出的 message 是「后端网关暂时不可用」，而不是整页 HTML；
 *   - 网络异常一次后恢复 → GET 重试成功。
 *
 * 运行：node outputs/probe/http-retry-check.mjs
 */
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const root = path.resolve(import.meta.dirname, '../..')

/* http.ts 依赖 window / localStorage / import.meta.env */
globalThis.__env = {}
globalThis.window = globalThis
globalThis.location = { origin: 'http://probe.local' }
globalThis.localStorage = {
  _m: new Map(),
  getItem(k) { return this._m.has(k) ? this._m.get(k) : null },
  setItem(k, v) { this._m.set(k, String(v)) },
  removeItem(k) { this._m.delete(k) },
}
globalThis.setTimeout = setTimeout
globalThis.clearTimeout = clearTimeout
globalThis.atob = (s) => Buffer.from(s, 'base64').toString('binary')

const bundled = await build({
  entryPoints: [path.join(root, 'src/api/http.ts')],
  bundle: true,
  platform: 'browser',
  format: 'esm',
  write: false,
  define: { 'import.meta.env': 'globalThis.__env' },
})
const mod = await import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].text).toString('base64'))

let failures = 0
const check = (name, ok, detail = '') => {
  if (!ok) failures += 1
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`)
}

const html502 = () => new Response(
  '<html><head><title>502 Bad Gateway</title></head><body><center><h1>502 Bad Gateway</h1></center></body></html>',
  { status: 502, headers: { 'Content-Type': 'text/html' } },
)
const okJson = () => new Response('{"ok":true}', { status: 200, headers: { 'Content-Type': 'application/json' } })

/* ① 502 ×2 → 200 */
{
  let calls = 0
  globalThis.fetch = async () => {
    calls += 1
    return calls < 3 ? html502() : okJson()
  }
  const got = await mod.http.get('/api/probe/ok')
  check('GET 遇到 502 会自动重试并成功', got?.ok === true && calls === 3, `calls=${calls}`)
}

/* ② 始终 502：错误文案要人话 */
{
  let calls = 0
  globalThis.fetch = async () => { calls += 1; return html502() }
  let msg = ''
  try {
    await mod.http.get('/api/probe/dead')
  } catch (e) {
    msg = e?.message || ''
  }
  check('持续 502 时抛出可读的网关文案', /后端网关暂时不可用（HTTP 502）/.test(msg), msg.slice(0, 80))
  check('502 会重试到上限', calls === 3, `calls=${calls}`)
  check('错误里不再出现整页 HTML', !/<html/i.test(msg))
}

/* ③ 网络异常一次 → 200 */
{
  let calls = 0
  globalThis.fetch = async () => {
    calls += 1
    if (calls === 1) throw new TypeError('Failed to fetch')
    return okJson()
  }
  const got = await mod.http.get('/api/probe/flaky')
  check('GET 网络抖动会自动重试', got?.ok === true && calls === 2, `calls=${calls}`)
}

/* ④ POST 不重试（避免把一条 run 发两遍） */
{
  let calls = 0
  globalThis.fetch = async () => { calls += 1; return html502() }
  try {
    await mod.http.post('/api/probe/post')
  } catch {
    /* expected */
  }
  check('POST 遇到 502 不重发', calls === 1, `calls=${calls}`)
}

/* ⑤ 登录 POST 是例外：502 后重试一次（无副作用） */
{
  let calls = 0
  globalThis.fetch = async () => {
    calls += 1
    return calls === 1 ? html502() : okJson()
  }
  const got = await mod.http.post('/api/auth/login', { username: 'x', password: 'y' }, { skipAuth: true })
  check('登录 POST 遇到 502 会重试', got?.ok === true && calls === 2, `calls=${calls}`)
}

console.log(failures ? `\n${failures} 项失败` : '\n全部通过')
process.exit(failures ? 1 : 0)