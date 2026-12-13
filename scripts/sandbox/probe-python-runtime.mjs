import { browserExecutable } from '../browser-paths.mjs'
/**
 * Python 运行时探针（CDP，无第三方依赖）
 *
 * 为什么要有这一步：`public/python/*` 的体积文件不进仓库，只靠 fetch 状态码
 * 判断「资源在」并不能证明解释器真能起来 —— pyodide.js 拿得到、wasm 拿不到，
 * 或包不全导致 import numpy 失败，页面上都只表现成一句 NetworkError。
 * 这里直接建一个 worker 跑真实代码，验证 numpy / matplotlib 能加载并出图。
 *
 * 运行：node scripts/sandbox/probe-python-runtime.mjs [baseUrl]
 *   默认 http://127.0.0.1:5181
 */

import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const CHROME = browserExecutable()
const PORT = 18733
const BASE = process.argv[2] || 'http://127.0.0.1:5181'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const profile = mkdtempSync(join(tmpdir(), 'cdp-pyrun-'))

const CODE = [
  "import numpy as np",
  "import matplotlib",
  "matplotlib.use('Agg')",
  "import matplotlib.pyplot as plt",
  "a = np.array([[1, 2], [3, 4]])",
  "print('det=', round(float(np.linalg.det(a)), 3))",
  "plt.plot([1, 2, 3], [1, 4, 9])",
  "plt.savefig('probe.png')",
  "print('runtime ok')",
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
      }, 180000)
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

const RUN_WORKER = `(async () => {
  const code = ${JSON.stringify(CODE)}
  const indexURL = new URL('python/', location.href).href
  const probe = await fetch(indexURL + 'pyodide.js', { method: 'HEAD' })
  if (!probe.ok) return { ok: false, stage: 'static', error: 'pyodide.js HTTP ' + probe.status }

  return await new Promise((resolve) => {
    const log = []
    let settled = false
    const w = new Worker(new URL('python-worker.js', location.href))
    const finish = (payload) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      w.terminate()
      resolve(payload)
    }
    const timer = setTimeout(() => finish({ ok: false, stage: 'timeout', log }), 150000)
    w.onerror = (e) => log.push('worker.onerror: ' + (e.message || ''))
    w.onmessage = ({ data }) => {
      if (data.type === 'output') log.push(data.stream + ': ' + String(data.text).trim())
      else if (data.type === 'status') log.push('status: ' + data.text)
      else if (data.type === 'ready') log.push('ready: ' + data.version)
      else if (data.type === 'done') {
        finish({
          ok: data.exitCode === 0,
          stage: 'done',
          exitCode: data.exitCode,
          files: (data.files || []).map((f) => f.path),
          log,
        })
      }
    }
    w.postMessage({
      type: 'run',
      code,
      path: 'main.py',
      indexURL,
      files: [{ path: 'main.py', content: code }],
    })
  })
})()`

/** 负向用例：指向一个不存在的运行时目录，确认报错是人话而不是裸 NetworkError */
const BAD_RUNTIME = `(async () => {
  const indexURL = new URL('python-absent/', location.href).href
  return await new Promise((resolve) => {
    const log = []
    let settled = false
    const w = new Worker(new URL('python-worker.js', location.href))
    const finish = (payload) => { if (settled) return; settled = true; clearTimeout(timer); w.terminate(); resolve(payload) }
    const timer = setTimeout(() => finish({ log }), 20000)
    w.onmessage = ({ data }) => {
      if (data.type === 'output') log.push(String(data.text))
      else if (data.type === 'done') finish({ log })
    }
    w.postMessage({ type: 'init', indexURL })
  })
})()`

async function main() {
  const chrome = launch()
  let cdp
  try {
    await getBrowserWs()
    cdp = await newPage(BASE + '/')
    await sleep(2000)

    const result = await evaluate(cdp, RUN_WORKER)
    const log = (result?.log || []).join('\n')

    check('页面可访问（站点已起来）', !!cdp)
    check(
      'Python 解释器启动（ready = 3.11.x）',
      /ready: 3\.11\./.test(log),
      (log.match(/ready: \S+/) || ['未收到 ready'])[0],
    )
    check(
      'numpy 可用并算出结果',
      /det= -2\.0|det= -2/.test(log),
      (log.match(/det= .*/) || ['未打印 det'])[0],
    )
    check('matplotlib 出图并导出 png', (result?.files || []).some((p) => p.endsWith('.png')), (result?.files || []).join(',') || '无产物')
    check('整段脚本退出码 0', result?.ok === true, `exitCode=${result?.exitCode} stage=${result?.stage || '-'}`)

    const negative = await evaluate(cdp, BAD_RUNTIME)
    const negText = (negative?.log || []).join('\n')
    check(
      '运行时缺失时给出可操作提示（不是裸 NetworkError）',
      /python:prepare/.test(negText),
      (negText.split('\n')[0] || '没有任何输出').slice(0, 140),
    )

    if (result?.ok !== true) {
      console.log('\n--- worker 输出 ---\n' + log.slice(-2000))
      if (result?.error) console.log('error: ' + result.error)
    }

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
