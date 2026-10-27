/**
 * 工作流顺序探针（2026-10-27）
 *
 * 验证两件事：
 *   1. 开题时**只**发一条 S1 分析 run，不再抢跑 S2 动画（旧版会在 10s 左右再发
 *      一条「S2 分析动画」）；
 *   2. 动画产物由智能体产出时，右栏「演示」能被动跟随出现 —— 站点自己不再发 run。
 *
 * 运行：node outputs/probe/watch-order.mjs
 * 依赖：本机 Chrome + 已在跑的 vite dev（:5181）+ 可登录的后端（:245:8081）。
 */
import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const PORT = 18719
const BASE = 'http://localhost:5181'
const USER = 'smyui0929test'
const PASS = 'Test0929a'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`)
}

const profile = mkdtempSync(join(tmpdir(), 'cdp-order-'))
const chrome = spawn(CHROME, [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${profile}`,
  '--no-first-run',
  '--no-default-browser-check',
  '--no-proxy-server',
  '--disable-gpu',
  '--window-size=1440,1100',
  'about:blank',
], { stdio: 'ignore' })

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
      }, 60000)
    })
  }
}

async function getWs() {
  for (let i = 0; i < 80; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/version`)
      const j = await res.json()
      if (j.webSocketDebuggerUrl) return j.webSocketDebuggerUrl
    } catch { /* retry */ }
    await sleep(250)
  }
  throw new Error('Chrome CDP 未就绪')
}

async function evaluate(cdp, expression) {
  const r = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text || 'evaluate 异常')
  return r.result?.value
}

/** 页面里装的东西：AG-UI / 产物树 / 会话探针全部存根 */
function installStub() {
  const orig = window.fetch
  window.__stub = { runs: [], art: false, analysis: false, treeCalls: 0 }
  const json = (obj, status = 200) =>
    new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } })
  const file = (name, path, content) => ({ type: 'file', name, path, size: content.length, content })
  const dir = (name, path, children) => ({ type: 'dir', name, path, children })
  const stamp = (list) => list.map((n) => ({
    ...n,
    updatedAt: Date.now(),
    ...(n.children ? { children: stamp(n.children) } : {}),
  }))

  const analysisFiles = () => {
    /* 开题前产物树是空的 —— 否则 analysis 的 reuse() 会直接接回「已有产物」，
       根本不会发 run，这一项就测不到 */
    if (!window.__stub.analysis && !window.__stub.art) return []
    const nodes = [
      dir('truth', 'artifacts/probe/truth', [
        file('problem_contract.json', 'artifacts/probe/truth/problem_contract.json', '{"case_id":"probe"}'),
        file('solution_map.json', 'artifacts/probe/truth/solution_map.json', '{"routes":[]}'),
      ]),
      dir('analysis', 'artifacts/probe/analysis', [
        file('analysis_v1.0.md', 'artifacts/probe/analysis/analysis_v1.0.md', '# 分析报告\n\n探针产物\n'),
      ]),
      file('analysis_result.json', 'artifacts/probe/analysis_result.json',
        '{"status":"COMPLETED","primary_artifacts":["artifacts/probe/analysis/analysis_v1.0.md"]}'),
    ]
    if (window.__stub.art) {
      nodes.push(dir('animation', 'artifacts/probe/animation', [
        file('01_全局问题分析.html', 'artifacts/probe/animation/01_全局问题分析.html', '<html><body><h1>全局动画</h1></body></html>'),
        file('02_问题一分析.html', 'artifacts/probe/animation/02_问题一分析.html', '<html><body><h1>问题一动画</h1></body></html>'),
      ]))
      nodes.push(dir('qa', 'artifacts/probe/qa', [
        file('qa_animation.json', 'artifacts/probe/qa/qa_animation.json', '{"ok":true}'),
      ]))
      nodes.push(file('scene_map.json', 'artifacts/probe/analysis/scene_map.json', '{"scenes":[]}'))
    }
    return stamp(nodes)
  }

  const contentOf = (p) => {
    if (p.endsWith('problem_contract.json')) return '{"case_id":"probe"}'
    if (p.endsWith('solution_map.json')) return '{"routes":[]}'
    if (p.endsWith('analysis_result.json')) return '{"status":"COMPLETED","primary_artifacts":["artifacts/probe/analysis/analysis_v1.0.md"]}'
    if (p.endsWith('analysis_v1.0.md')) return '# 分析报告\n\n探针产物\n'
    if (p.endsWith('scene_map.json')) return '{"scenes":[]}'
    if (p.endsWith('qa_animation.json')) return '{"ok":true}'
    if (p.endsWith('.html')) return '<html><body><h1>探针动画</h1></body></html>'
    return ''
  }

  window.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : (input && input.url) || ''
    const method = ((init && init.method) || (input && input.method) || 'GET').toUpperCase()

    /* ① AG-UI run：记录请求体，回一段立刻成功的 SSE */
    if (/\/agui\/run\//.test(url)) {
      try { window.__stub.runs.push(JSON.parse(init && init.body ? init.body : '{}')) } catch { window.__stub.runs.push({}) }
      /* 收到 run 之后才让分析产物「落盘」，跟随逻辑才有东西可收 */
      window.__stub.analysis = true
      const sse =
        'data: ' + JSON.stringify({ type: 'RUN_STARTED', threadId: 'probe', runId: 'probe' }) + '\n\n' +
        'data: ' + JSON.stringify({ type: 'TEXT_MESSAGE_START', messageId: 'pm1', role: 'assistant' }) + '\n\n' +
        'data: ' + JSON.stringify({ type: 'TEXT_MESSAGE_CONTENT', messageId: 'pm1', delta: '（探针合成答复）' }) + '\n\n' +
        'data: ' + JSON.stringify({ type: 'TEXT_MESSAGE_END', messageId: 'pm1' }) + '\n\n' +
        'data: ' + JSON.stringify({ type: 'RUN_FINISHED', outcome: { type: 'success' } }) + '\n\n'
      return Promise.resolve(new Response(sse, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }))
    }

    /* ② 产物树 / 正文 */
    if (/\/artifacts(\?|$)/.test(url) && !/\/artifacts\/content/.test(url)) {
      window.__stub.treeCalls += 1
      return Promise.resolve(json(analysisFiles()))
    }
    if (/\/artifacts\/content/.test(url)) {
      let p = ''
      try { p = new URL(url, location.origin).searchParams.get('path') || '' } catch { p = '' }
      const content = contentOf(p)
      return Promise.resolve(json({ path: p, content, size: content.length }))
    }

    /* ③ 会话探针：让跟随立刻收尾，不真打后端 */
    if (/\/run-status/.test(url)) return Promise.resolve(json({ running: false, pendingWork: false }))
    if (/\/progress/.test(url)) return Promise.resolve(json({ phase: 'S1', nextAction: 'DONE', progressLine: '' }))
    if (/\/transcript/.test(url)) return Promise.resolve(json({ messages: [] }))
    if (/\/extensions/.test(url)) return Promise.resolve(json({ entries: [] }))
    if (/\/interrupts/.test(url)) return Promise.resolve(json([]))
    if (/\/sessions(\?|$)/.test(url) && method === 'GET') return Promise.resolve(json([]))

    return orig.apply(this, arguments)
  }
}

function railState() {
  const pane = document.getElementById('rail-pane-anim')
  if (!pane) return { exists: false }
  const body = pane.querySelector('.rail-anim-body') || pane
  return {
    exists: true,
    hasFrame: !!pane.querySelector('iframe.anim-frame'),
    text: body.textContent.slice(0, 200),
    chips: pane.querySelectorAll('[data-animk]').length,
  }
}

let cdp
try {
  await getWs()

  const loginRes = await fetch(BASE + '/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: USER, password: PASS }),
  })
  const tokens = await loginRes.json().catch(() => ({}))
  check('登录接口返回 token', loginRes.ok && !!tokens.accessToken, `HTTP ${loginRes.status}`)
  if (!tokens.accessToken) throw new Error('拿不到 token')

  const page = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent('about:blank')}`, { method: 'PUT' })
    .then((r) => r.json())
  const pws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((r, j) => { pws.addEventListener('open', r); pws.addEventListener('error', j) })
  cdp = new CDP(pws)
  await cdp.send('Runtime.enable')
  await cdp.send('Page.enable')

  const info = JSON.stringify({ userId: tokens.userId, username: USER, role: tokens.role ?? '' })
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source:
      `(${installStub.toString()})();` +
      `try{localStorage.clear();` +
      `localStorage.setItem('access_token',${JSON.stringify(tokens.accessToken)});` +
      `localStorage.setItem('refresh_token',${JSON.stringify(tokens.refreshToken || '')});` +
      `localStorage.setItem('user_id',${JSON.stringify(tokens.userId || '')});` +
      `localStorage.setItem('user_info',${JSON.stringify(info)});}catch(e){}`,
  })
  await cdp.send('Page.navigate', { url: `${BASE}/?probe=${Date.now()}#/` })
  await sleep(3500)

  const started = await evaluate(cdp, `(() => {
    const ta = document.getElementById('home-input')
    if (!ta) return { ok:false, why:'no #home-input' }
    ta.value = '某工厂要在四周内安排生产计划，已知每周产能上限与需求，求成本最小的排产方案。'
    ta.dispatchEvent(new Event('input', { bubbles:true }))
    const btn = document.getElementById('home-send')
    if (!btn) return { ok:false, why:'no #home-send' }
    btn.click()
    return { ok:true }
  })()`)
  check('首页可输入题面并开题', started.ok, started.why || '')

  await sleep(4000)
  let runs = await evaluate(cdp, 'window.__stub ? window.__stub.runs : []')
  check('开题先发且只发一条 run', runs.length === 1, `runs=${runs.length}`)
  const firstText = runs[0]?.messages?.[0]?.content?.[0]?.text || ''
  check('第一条 run 是 S1 整题解析', /整题解析/.test(firstText), firstText.slice(0, 60))
  check('开题 run 不是 S2 阶段请求', !/下一阶段：\*\*S2 分析动画\*\*/.test(firstText))

  /* 旧版会在约 10 秒后再发 S2；等到确认窗口结束 */
  await sleep(16000)
  runs = await evaluate(cdp, 'window.__stub ? window.__stub.runs : []')
  check('16 秒内没有抢跑的动画 run', runs.length === 1, `runs=${runs.length}`)

  /* 模拟智能体自己产出动画：被动跟随应当把它登记进右栏 */
  await evaluate(cdp, 'window.__stub.art = true')
  let rail = { exists: false }
  for (let i = 0; i < 12; i++) {
    await sleep(2500)
    rail = await evaluate(cdp, `(${railState.toString()})()`)
    if (rail.hasFrame) break
  }
  check('右栏「演示」被动接上动画档位', !!rail.hasFrame, rail.text || '')
  check('跟随动画没有再发 run', (await evaluate(cdp, 'window.__stub.runs.length')) === 1,
    `runs=${await evaluate(cdp, 'window.__stub.runs.length')}`)

  const errors = cdp.events
    .filter((e) => e.method === 'Runtime.exceptionThrown')
    .map((e) => e.params?.exceptionDetails?.text || '')
    .filter(Boolean)
  check('全流程无未捕获异常', errors.length === 0, errors.slice(0, 2).join(' | '))
} catch (e) {
  check('探针执行完成', false, e instanceof Error ? e.message : String(e))
} finally {
  chrome.kill()
}

const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} 通过`)
process.exit(failed.length ? 1 : 0)