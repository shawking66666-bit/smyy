import { browserExecutable } from '../browser-paths.mjs'
/**
 * 沙箱「交接代码」探针（CDP，无第三方依赖）
 *
 * 上一步（probe-sandbox-entry）证明了两个入口能写交接单、能跳出站点；
 * 这一步要证明**沙箱那头真的把代码摆出来了** —— 交接单里带了正文，
 * 但沙箱若没把它挂进文件列表，用户点进去就是一片空白，前端照样全绿。
 *
 * 跑法（必须先起 mock 模式的 dev，登录与产物都能在本地闭环）：
 *   VITE_AUTH_MODE=mock VITE_SANDBOX_MODE=mock vite --port 5200
 *   node scripts/port/probe-sandbox-draft.mjs
 *
 * 判据：
 *   1. 登录（mock 体验账号）后能进沙箱编辑页，没有被踢回登录页；
 *   2. 左栏出现交接过来的 main.py，说明文字标明「本页草稿」；
 *   3. 编辑器里真的是那段案例代码（字符数够、含 Python 特征）；
 *   4. 全程无未捕获异常。
 */

import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const CHROME = browserExecutable()
const PORT = 18733
const BASE = process.argv[2] || 'http://127.0.0.1:5200'

const profile = mkdtempSync(join(tmpdir(), 'cdp-sbdraft-'))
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

const WAIT_READY = `(async () => {
  for (let i = 0; i < 80; i++) {
    if (window.__smyyPrototype && window.__smyyPrototype.installed) return true
    await new Promise(r => setTimeout(r, 200))
  }
  return false
})()`

/* 登录：Vue 的 v-model 只认 input 事件，直接改 value 不会同步 */
const DO_LOGIN = `(async () => {
  const setVal = (el, v) => {
    const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
    d.set.call(el, v)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }
  for (let i = 0; i < 60; i++) {
    const u = document.querySelector('.auth input.input')
    const p = document.querySelector('.auth input[type=password]')
    const b = document.querySelector('.btn-submit')
    if (u && p && b) {
      setVal(u, 'admin')
      setVal(p, '111111')
      await new Promise(r => setTimeout(r, 120))
      b.click()
      await new Promise(r => setTimeout(r, 1500))
      return { ok: true, hash: location.hash }
    }
    await new Promise(r => setTimeout(r, 200))
  }
  return { ok: false, hash: location.hash }
})()`

/* 从详情页触发案例代码入口（data-code-idx=-1 → 内置主程序） */
const TRIGGER_CASE = `(async () => {
  const btn = document.createElement('button')
  btn.setAttribute('data-code-idx', '-1')
  document.body.appendChild(btn)
  window.openCaseCodeSandbox(btn)
  await new Promise(r => setTimeout(r, 2500))
  return { hash: location.hash }
})()`

const PROBE_SANDBOX = `(() => {
  const choice = [...document.querySelectorAll('.solution-choice')].map(b => b.textContent.trim())
  const cm = document.querySelector('.cm-content')
  return {
    hash: location.hash,
    handoff: (document.querySelector('.handoff') || {}).innerText || '',
    caption: (document.querySelector('.solution-caption') || {}).textContent || '',
    files: choice,
    breadcrumb: (document.querySelector('.breadcrumb') || {}).textContent || '',
    codeLen: cm ? (cm.innerText || '').length : 0,
    codeHead: cm ? (cm.innerText || '').slice(0, 80) : '',
    emptyState: (document.querySelector('.panel-empty') || {}).innerText || '',
  }
})()`

const chrome = launch()
try {
  await getBrowserWs()

  /* 1. 登录（mock 体验账号） */
  const cdp = await newPage(BASE + '/#/login')
  await sleep(2500)
  const login = await evaluate(cdp, DO_LOGIN)
  check('mock 体验账号已登录', login.ok === true, login.hash)
  check('登录后离开登录页', !/#\/login/.test(login.hash), login.hash)

  /* 2. 详情页 → 案例代码入口 */
  await evaluate(cdp, `location.hash = '#/p/p3'`)
  await sleep(2200)
  const ready = await evaluate(cdp, WAIT_READY)
  check('详情页桥接层就绪', ready === true)
  const trig = await evaluate(cdp, TRIGGER_CASE)
  check('已进入沙箱编辑页（路由跳转成功）', /#\/sandbox\/editor\//.test(trig.hash), trig.hash)

  /* 3. 沙箱真的把交接代码摆出来了 */
  const sb = await evaluate(cdp, PROBE_SANDBOX)
  check('沙箱顶部提示条标明案例代码', sb.handoff.includes('案例代码'), sb.handoff.replace(/\s+/g, ' ').slice(0, 60))
  check('左栏说明标明「本页草稿」', sb.caption.includes('草稿'), sb.caption)
  check('文件列表里有交接过来的 main.py', sb.files.some((f) => f.includes('main.py')), sb.files.join(' / '))
  check('编辑器已自动打开该文件', sb.breadcrumb.includes('main.py'), sb.breadcrumb)
  check('编辑器里真的是那段代码（长度 > 500）', sb.codeLen > 500, `${sb.codeLen} 字符：${sb.codeHead.slice(0, 40)}`)
  check('代码内容对得上（含 Python 特征）', /import|def |#/.test(sb.codeHead), sb.codeHead.slice(0, 40))

  const errs = pageErrors(cdp)
  check('沙箱页无未捕获异常', errs.length === 0, errs.slice(0, 3).join(' | '))
} finally {
  chrome.kill()
  await sleep(300)
}

const failed = results.filter((r) => !r.ok)
console.log(`\n合计 ${results.length} 项，通过 ${results.length - failed.length}，失败 ${failed.length}`)
process.exit(failed.length ? 1 : 0)
