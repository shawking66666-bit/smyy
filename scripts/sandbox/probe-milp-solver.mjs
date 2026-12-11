import { browserExecutable } from '../browser-paths.mjs'
/**
 * MILP 求解能力探针（CDP，无第三方依赖）
 *
 * 背景：案例代码用 pulp，但 pulp 依赖 CBC 原生二进制，Pyodide(wasm) 无法执行 ——
 * 换 optlang + GLPK(swiglpk) 才能在线解 LP/MILP。这个脚本在真实浏览器 worker 里
 * 解一个带整数变量的最小模型，验证「换库之后真的能出最优解」，而不是只验证 import 成功。
 *
 * 运行：node scripts/sandbox/probe-milp-solver.mjs [baseUrl]
 *   默认 http://127.0.0.1:5181
 */

import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const CHROME = browserExecutable()
const PORT = 18735
const BASE = process.argv[2] || 'http://127.0.0.1:5181'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const profile = mkdtempSync(join(tmpdir(), 'cdp-milp-'))

/* min x + 2y ; x + y <= 7 ; x - y >= 1.5 ; y 为整数 ; 0<=x,y<=10
   最优解 x=1.5, y=0, 目标值 1.5 —— 若 GLPK 不可用会直接抛错或给出非整数 y */
const CODE = [
  "import optlang.glpk_interface as glpk",
  "m = glpk.Model('probe')",
  "x = glpk.Variable('x', lb=0, ub=10)",
  "y = glpk.Variable('y', lb=0, ub=10, type='integer')",
  "m.add([x, y])",
  "m.objective = glpk.Objective(x + 2 * y, direction='min')",
  "m.add(glpk.Constraint(x + y, ub=7))",
  "m.add(glpk.Constraint(x - y, lb=1.5))",
  "m.optimize()",
  "print('status', m.status)",
  "print('x', round(float(x.primal), 4), 'y', round(float(y.primal), 4))",
  "print('obj', round(float(m.objective.value), 4))",
].join('\n')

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
      '--window-size=1280,800',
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
      }, 240000)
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

const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`)
}

const RUN = `(async () => {
  const code = ${JSON.stringify(CODE)}
  const indexURL = new URL('python/', location.href).href
  return await new Promise((resolve) => {
    const log = []
    let settled = false
    const w = new Worker(new URL('python-worker.js', location.href))
    const finish = (payload) => { if (settled) return; settled = true; clearTimeout(timer); w.terminate(); resolve(payload) }
    const timer = setTimeout(() => finish({ ok: false, log }), 220000)
    w.onerror = (e) => log.push('worker.onerror: ' + (e.message || ''))
    w.onmessage = ({ data }) => {
      if (data.type === 'output') log.push(data.stream + ': ' + String(data.text).trim())
      else if (data.type === 'status') log.push('status: ' + data.text)
      else if (data.type === 'ready') log.push('ready: ' + data.version)
      else if (data.type === 'done') finish({ ok: data.exitCode === 0, exitCode: data.exitCode, log })
    }
    w.postMessage({ type: 'run', code, path: 'main.py', indexURL, files: [{ path: 'main.py', content: code }] })
  })
})()`

async function main() {
  const chrome = launch()
  let cdp
  try {
    await getBrowserWs()
    cdp = await newPage(BASE + '/')
    await sleep(2000)
    const result = await evaluate(cdp, RUN)
    const log = (result?.log || []).join('\n')

    check('optlang 模块可加载', /status optimal|status <Status/.test(log), (log.match(/status .*/) || [log.slice(-200)])[0])
    check('整数变量解出 y=0（MILP 生效，不是 LP 松弛）', /y 0(\.0+)?\b/.test(log), (log.match(/x .* y .*/) || ['未输出解'])[0])
    check('最优目标值 1.5', /obj 1\.5\b/.test(log), (log.match(/obj .*/) || ['未输出目标值'])[0])
    check('脚本退出码 0', result?.ok === true, `exitCode=${result?.exitCode}`)

    if (result?.ok !== true) console.log('\n--- worker 输出 ---\n' + log.slice(-2500))

    const failed = results.filter((r) => !r.ok)
    console.log(`\n${results.length - failed.length}/${results.length} 通过`)
    if (failed.length) process.exitCode = 1
  } finally {
    cdp?.ws?.close?.()
    chrome.kill()
  }
}

main().catch((e) => {
  console.error('探针异常：' + e.message)
  process.exitCode = 1
})
