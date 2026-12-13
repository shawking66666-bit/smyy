import { browserExecutable } from '../browser-paths.mjs'
/**
 * 链接与静态资源探针（CDP，无第三方依赖）
 *
 * 验三类东西：
 *   1. 路由可达性 —— 每个 hash 路由都能落到预期视图，未知路径回落到首页；
 *   2. 资源有效性 —— 页面加载期间没有任何 4xx/5xx（chunk、封面、字体、样式）；
 *   3. DOM 内链有效 —— 页面里 a[href] / img[src] / link[href] / script[src]
 *      逐个发请求校验，坏链直接列出来。
 *
 * 未登录态下 /api/** 的 401 是预期结果（守卫本来就要求登录），单列不进失败。
 * 5xx 一律算失败 —— 那和登录无关。
 *
 * 运行：node scripts/port/probe-links.mjs [baseUrl]
 */

import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const CHROME = browserExecutable()
const PORT = 18719 // 与 probe-site(18707) / probe-navigation(18709) 错开
const BASE = (process.argv[2] || 'http://localhost:5181').replace(/\/$/, '')

const profile = mkdtempSync(join(tmpdir(), 'cdp-links-'))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** 探索顺序：公开页 → 需登录页（应被守卫送回 login）→ 未知路径 */
const ROUTES = [
  { hash: '#/', expect: '#view-home', label: '首页' },
  { hash: '#/login', expect: '.auth', label: '登录页' },
  { hash: '#/login?mode=forgot', expect: '.card-title', label: '找回密码' },
  { hash: '#/p/p1', expect: null, label: '题目详情（未登录→登录页）' },
  { hash: '#/mine', expect: '.auth', label: '我的成果（守卫）' },
  { hash: '#/work', expect: '.auth', label: '工作台（守卫）' },
  { hash: '#/sandbox/work/probe', expect: '.auth', label: '沙箱工作台（守卫）' },
  { hash: '#/member', expect: '.auth', label: '会员中心（守卫）' },
  { hash: '#/case-admin', expect: '.auth', label: '案例管理（守卫）' },
  { hash: '#/this-route-does-not-exist', expect: '#view-home', label: '未知路径回落首页' },
]

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`)
}

function launch() {
  return spawn(
    CHROME,
    [
      '--headless=new',
      `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      '--window-size=1440,900',
      'about:blank',
    ],
    { stdio: 'ignore' },
  )
}

class CDP {
  constructor(ws) {
    this.ws = ws
    this.id = 0
    this.pending = new Map()
    this.events = []
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : ev.data.toString())
      if (msg.method) this.events.push(msg)
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id)
        this.pending.delete(msg.id)
        if (msg.error) reject(new Error(JSON.stringify(msg.error)))
        else resolve(msg.result)
      }
    })
  }
  send(method, params = {}) {
    const id = ++this.id
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.ws.send(JSON.stringify({ id, method, params }))
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id)
          reject(new Error(`CDP 超时：${method}`))
        }
      }, 30000)
    })
  }
}

async function getBrowserWs() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/version`)
      const j = await res.json()
      if (j.webSocketDebuggerUrl) return j.webSocketDebuggerUrl
    } catch {
      /* chrome 还没起来，继续等 */
    }
    await sleep(250)
  }
  throw new Error('Chrome CDP 未就绪')
}

async function newPage(url) {
  const res = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(url)}`, { method: 'PUT' })
  const t = await res.json()
  const ws = new WebSocket(t.webSocketDebuggerUrl)
  await new Promise((r, j) => {
    ws.addEventListener('open', r)
    ws.addEventListener('error', j)
  })
  const cdp = new CDP(ws)
  await cdp.send('Runtime.enable')
  await cdp.send('Page.enable')
  await cdp.send('Network.enable')
  return cdp
}

async function evaluate(cdp, expression) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (r.exceptionDetails) throw new Error('页面求值异常：' + JSON.stringify(r.exceptionDetails).slice(0, 300))
  return r.result.value
}

async function waitFor(cdp, expression, ms = 8000) {
  const t0 = Date.now()
  while (Date.now() - t0 < ms) {
    if (await evaluate(cdp, expression).catch(() => false)) return true
    await sleep(120)
  }
  return false
}

/** 从网络事件里挑出真正的坏响应，未登录的 401 单列 */
function badResponses(events) {
  const bad = []
  const authOnly = []
  for (const e of events) {
    if (e.method !== 'Network.responseReceived') continue
    const { url, status } = e.params.response
    if (!url.startsWith(BASE) || status < 400) continue
    if (status >= 500) bad.push({ url, status, kind: '5xx' })
    else if (url.includes('/api/') && (status === 401 || status === 403)) authOnly.push({ url, status })
    else bad.push({ url, status, kind: '4xx' })
  }
  return { bad, authOnly }
}

/** DOM 内所有内链，去重后按类型分组 */
const COLLECT = `(() => {
  const abs = (u) => { try { return new URL(u, location.href).href } catch { return '' } }
  const pick = (sel, attr) => [...document.querySelectorAll(sel)]
    .map(el => el.getAttribute(attr))
    .filter(v => v && !/^(javascript:|mailto:|tel:|data:|#)/i.test(v))
    .map(abs).filter(u => u.startsWith(location.origin))
  return {
    a: [...new Set(pick('a[href]', 'href'))],
    img: [...new Set(pick('img[src]', 'src'))],
    link: [...new Set(pick('link[href]', 'href'))],
    script: [...new Set(pick('script[src]', 'src'))],
  }
})()`

async function probeUrl(url) {
  try {
    const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(10000) })
    return { url, status: res.status }
  } catch (e) {
    return { url, status: 0, error: String(e).slice(0, 80) }
  }
}

const chrome = launch()
let cdp
try {
  await getBrowserWs()
  cdp = await newPage(`${BASE}/`)
  const loaded = await waitFor(cdp, `!!document.querySelector('#app')`)
  check('前端应用挂载', loaded)
  if (!loaded) throw new Error('应用没起来，后面的检查没有意义')
  await sleep(2500) // 等首屏懒加载 chunk 与封面图请求打完

  /* ── 第一段：路由可达性 + 每段路由期间的网络质量 ── */
  const routeBad = []
  const routeAuth = []
  for (const r of ROUTES) {
    const mark = cdp.events.length
    await evaluate(cdp, `location.hash = ${JSON.stringify(r.hash)}`)
    if (r.expect) {
      const ok = await waitFor(cdp, `!!document.querySelector(${JSON.stringify(r.expect)})`)
      check(`路由 ${r.hash} → ${r.label}`, ok, ok ? '' : `当前 hash=${await evaluate(cdp, 'location.hash')}`)
    } else {
      await sleep(2000)
      const hash = await evaluate(cdp, 'location.hash')
      /* 未登录访问题目详情：闸门跳登录并带 redirect，两种都是合理落点 */
      check(`路由 ${r.hash} → ${r.label}`, hash.startsWith('#/login'), `落点 ${hash}`)
    }
    await sleep(300)
    const { bad, authOnly } = badResponses(cdp.events.slice(mark))
    bad.forEach((b) => routeBad.push({ ...b, route: r.hash }))
    authOnly.forEach((a) => routeAuth.push({ ...a, route: r.hash }))
  }

  check('路由切换期间无 4xx/5xx 资源请求', routeBad.length === 0, routeBad.slice(0, 5).map((b) => `${b.status} ${b.url}`).join(' | '))

  /* ── 第二段：首页 DOM 内链逐个校验 ── */
  await evaluate(cdp, `location.hash = '#/'`)
  await waitFor(cdp, `!!document.querySelector('#view-home.on')`)
  await sleep(1500)
  const links = await evaluate(cdp, COLLECT)
  const all = [...links.a, ...links.img, ...links.link, ...links.script]
  check('首页抽出内链', all.length > 0, `a=${links.a.length} img=${links.img.length} link=${links.link.length} script=${links.script.length}`)

  const broken = []
  const batch = 8
  for (let i = 0; i < all.length; i += batch) {
    const part = all.slice(i, i + batch)
    const rs = await Promise.all(part.map(probeUrl))
    rs.forEach((r) => {
      if (r.status === 0 || r.status >= 400) broken.push(r)
    })
  }
  check('首页内链无死链', broken.length === 0, broken.slice(0, 6).map((b) => `${b.status || 'ERR'} ${b.url}`).join(' | '))

  /* 封面图专项：coverImage 曾恒 404，单列一条防止回退 */
  const covers = links.img.filter((u) => u.includes('/covers/'))
  if (covers.length) {
    const rs = await Promise.all(covers.slice(0, 20).map(probeUrl))
    const dead = rs.filter((r) => r.status === 0 || r.status >= 400)
    check('封面图（/covers/）可达', dead.length === 0, `${dead.length}/${covers.length} 坏链 ${dead.slice(0, 3).map((d) => d.status + ' ' + d.url).join(' | ')}`)
  }

  const exceptions = cdp.events.filter((e) => e.method === 'Runtime.exceptionThrown')
  check('全程无未捕获异常', exceptions.length === 0, JSON.stringify(exceptions.slice(0, 1)).slice(0, 200))

  const fail = results.filter((r) => !r.ok)
  console.log(
    `\n合计 ${results.length} 项，通过 ${results.length - fail.length}，失败 ${fail.length}；` +
      `未登录 401（预期，不计失败）${routeAuth.length} 条`,
  )
  process.exit(fail.length ? 1 : 0)
} catch (e) {
  check('探针自身执行', false, e.stack)
  process.exit(1)
} finally {
  if (cdp) await cdp.send('Browser.close').catch(() => {})
  chrome.kill()
}
