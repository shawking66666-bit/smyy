import { browserExecutable } from '../browser-paths.mjs'
/**
 * 沙箱入口探针（CDP，无第三方依赖）
 *
 * 为什么要有这一步：两个新入口都是「拼 HTML + inline onclick + 路由跳转」，
 * `vue-tsc` 与 `vite build` 都不会报错 —— 文案拼错、window 没挂上、
 * 交接单没写进去，构建全绿但用户点了没反应。只能真点一下。
 *
 * 判据（都是「点了之后页面真的变了」）：
 *   1. 复现对话那条：`sandboxRunBtn()` 生成的按钮文案是「去实训平台运行」，
 *      点一下文案变「在沙箱上运行」，并把交接单（source=replay）写进 sessionStorage；
 *   2. 案例代码那条：`openCaseCodeSandbox()` 把代码正文一起写进交接单
 *      （source=case、files[0].path=main.py、content 非空）；
 *   3. 两条都真的跳出了站点（未登录 → 被守卫拦到登录页，说明 router.push 打到了）。
 *
 * 运行：node scripts/port/probe-sandbox-entry.mjs [baseUrl]
 *   默认 http://127.0.0.1:5199
 */

import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const CHROME = browserExecutable()
const PORT = 18731
const BASE = process.argv[2] || 'http://127.0.0.1:5199'

const profile = mkdtempSync(join(tmpdir(), 'cdp-sbentry-'))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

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
  for (let i = 0; i < 80; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/version`)
      const j = await res.json()
      if (j.webSocketDebuggerUrl) return j.webSocketDebuggerUrl
    } catch {
      /* retry */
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
  return cdp
}

async function evaluate(cdp, expression) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (r.exceptionDetails) throw new Error('页面求值异常：' + JSON.stringify(r.exceptionDetails).slice(0, 300))
  return r.result.value
}

function pageErrors(cdp) {
  const out = []
  for (const e of cdp.events) {
    if (e.method === 'Runtime.exceptionThrown') {
      const d = e.params?.exceptionDetails
      out.push('uncaught: ' + (d?.exception?.description || d?.text || '').split('\n')[0])
    }
    if (e.method === 'Runtime.consoleAPICalled' && e.params?.type === 'error') {
      out.push('console.error: ' + (e.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 160))
    }
  }
  return out
}

const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`)
}

/* ── 页内探针 ───────────────────────────────────────────────── */

/** 等原型桥接层挂上（它把 openSandboxRun / openCaseCodeSandbox 挂在 window 上） */
const WAIT_READY = `(async () => {
  for (let i = 0; i < 60; i++) {
    if (window.__smyyPrototype && window.__smyyPrototype.installed) return true
    await new Promise(r => setTimeout(r, 200))
  }
  return false
})()`

const PROBE_FNS = `({
  ready: !!(window.__smyyPrototype && window.__smyyPrototype.installed),
  hasRun: typeof window.openSandboxRun === 'function',
  hasCase: typeof window.openCaseCodeSandbox === 'function',
  btnHTML: (typeof window.sandboxRunBtn === 'function') ? window.sandboxRunBtn(0) : '',
  detailId: (window.__smyyPrototype && window.__smyyPrototype.installed) ? document.querySelector('#d-title').textContent.slice(0, 20) : '',
})`

/** 复现入口：插一个和对话里一模一样的按钮，真点一下 */
const CLICK_REPLAY = `(async () => {
  const html = window.sandboxRunBtn(0)
  const box = document.createElement('div')
  box.innerHTML = html
  const btn = box.querySelector('button')
  if (!btn) return { clicked: false }
  document.body.appendChild(btn)
  const before = btn.textContent
  btn.click()
  await new Promise(r => setTimeout(r, 400))
  const raw = sessionStorage.getItem('smyy.sandbox_handoff_request')
  return { clicked: true, before, after: btn.textContent, req: raw ? JSON.parse(raw) : null, hash: location.hash }
})()`

/** 案例代码入口：data-code-idx=-1 就是内置样例那一份主程序 */
const CLICK_CASE = `(async () => {
  const btn = document.createElement('button')
  btn.setAttribute('data-code-idx', '-1')
  document.body.appendChild(btn)
  window.openCaseCodeSandbox(btn)
  await new Promise(r => setTimeout(r, 400))
  const raw = sessionStorage.getItem('smyy.sandbox_handoff_request')
  return { req: raw ? JSON.parse(raw) : null, hash: location.hash }
})()`

/* ── 主流程 ─────────────────────────────────────────────────── */
const chrome = launch()
try {
  await getBrowserWs()

  const cdp = await newPage(BASE + '/#/p/p3')
  await sleep(2500)
  const ready = await evaluate(cdp, WAIT_READY)
  check('原型桥接层已挂载（__smyyPrototype.installed）', ready === true)
  if (!ready) {
    const diag = await evaluate(cdp, `({
      text: (document.body.innerText || '').slice(0, 240),
      html: document.body.innerHTML.length,
      bridge: typeof window.__smyyPrototype,
      hash: location.hash,
    })`)
    console.log('  诊断：' + JSON.stringify(diag))
    console.log('  页面错误：' + (pageErrors(cdp).slice(0, 4).join(' | ') || '（无）'))
  }

  const fns = await evaluate(cdp, PROBE_FNS)
  check('window.openSandboxRun 已挂载', fns.hasRun === true)
  check('window.openCaseCodeSandbox 已挂载', fns.hasCase === true)
  check('sandboxRunBtn 文案为「去实训平台运行」', fns.btnHTML.includes('去实训平台运行'), fns.btnHTML)
  check('sandboxRunBtn 带 data-qn（点了才知道跑哪一问）', fns.btnHTML.includes('data-qn="0"'))

  /* 1. 复现对话那条入口 */
  const replay = await evaluate(cdp, CLICK_REPLAY)
  check('复现入口按钮已点到', replay.clicked === true)
  check('点击后文案改为「在沙箱上运行」', replay.after === '在沙箱上运行', `${replay.before} → ${replay.after}`)
  check('交接单已写入（source=replay）', replay.req?.source === 'replay', JSON.stringify(replay.req && {
    sandboxId: replay.req.sandboxId, codeName: replay.req.codeName, source: replay.req.source,
  }))
  check('交接单带上了沙箱题号', replay.req?.sandboxId === '2026-C', String(replay.req?.sandboxId))
  check('点完已跳出站点（未登录被守卫拦到登录页）', /#\/login/.test(replay.hash), replay.hash)
  check('登录后要回到沙箱（redirect 指过去）', /redirect=.*sandbox/.test(decodeURIComponent(replay.hash)), replay.hash)
  const e1 = pageErrors(cdp)
  check('复现入口无未捕获异常', e1.length === 0, e1.slice(0, 2).join(' | '))

  /* 2. 案例详情页代码入口（新开一页，避免上一步的登录跳转干扰） */
  const cdp2 = await newPage(BASE + '/#/p/p3')
  await sleep(2500)
  await evaluate(cdp2, WAIT_READY)
  const caseClick = await evaluate(cdp2, CLICK_CASE)
  check('案例代码交接单已写入（source=case）', caseClick.req?.source === 'case', JSON.stringify(caseClick.req && {
    codeName: caseClick.req.codeName, files: (caseClick.req.files || []).map((f) => `${f.path}:${f.content.length}`),
  }))
  check('案例代码带上了正文（不是只带文件名）', (caseClick.req?.files?.[0]?.content || '').length > 200, `${(caseClick.req?.files?.[0]?.content || '').length} 字符`)
  check('默认打开被点的那一份（main.py）', caseClick.req?.codeName === 'main.py', String(caseClick.req?.codeName))
  check('案例入口也跳到了沙箱（未登录被拦到登录页）', /#\/login/.test(caseClick.hash) && /sandbox/.test(decodeURIComponent(caseClick.hash)), caseClick.hash)
  const e2 = pageErrors(cdp2)
  check('案例入口无未捕获异常', e2.length === 0, e2.slice(0, 2).join(' | '))
} finally {
  chrome.kill()
  await sleep(300)
}

const failed = results.filter((r) => !r.ok)
console.log(`\n合计 ${results.length} 项，通过 ${results.length - failed.length}，失败 ${failed.length}`)
process.exit(failed.length ? 1 : 0)
