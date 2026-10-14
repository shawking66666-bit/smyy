/**
 * 动画浮窗 / 代码等待气泡的**实时区**探针（CDP，离线打法，2026-10-13）
 *
 * 为什么要单独一个探针：2026-10-13 把 kuaike 那套实时事件流移植到了这两条
 * 通道上，浮窗与气泡的 DOM 结构因此改了一处关键的地方 ——
 *
 *   状态区（.anf-body）每轮重画都整块重写；实时区（.anf-live）**是它的兄弟**，
 *   不参与重写。原因：事件流状态是挂在 DOM 节点上的（live 模块的 WeakMap），
 *   节点一被换掉，这一轮攒下来的思考/工具明细就全没了 —— 浮窗里只会剩
 *   最后一次重画之后的那一点。这个不变式静态检查看不出来（vue-tsc 全绿也照样错），
 *   必须真机跑一遍**跨若干次重画**采样。
 *
 * 验什么：
 *   1. 浮窗骨架是「状态区 + 实时区」两个并列孩子；
 *   2. 实时区里真的画出了思考折叠条与工具行；
 *   3. **跨 ≥3 次状态区重画，实时区里的工具行一条都不掉**（本探针的核心）；
 *   4. 动画的事件流**不漏进工作台对话区**（具名通道与「当前容器」互不干扰）。
 *
 * 怎么做到不烧模型：`Fetch` 域在浏览器网络层就地应答 ——
 *   · `/agui/run/*`：本站点**不响应**（不 fulfill）会让页面停在「正在跑」——
 *     即「智能体还在跑」的稳定态，便于反复重画状态区做断言。
 *   · 产物树与产物内容：回**真形状**（内容接口回 `{path,content,size}` 信封，
 *     不是裸文本 —— 回裸文本会被上层 catch 吞成空串，症状极误导）。
 * 有了这两条，S1 走 `reuse()` 直接判 done（一次 run 都不发），
 * S2 才开始真正的动画 run —— 而那个 run 的 SSE 由本探针提供。
 *
 * 运行：node scripts/port/probe-float-live.mjs [baseUrl] [user] [pass]
 */

import { spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const PORT = 18724 // 避开本机动态端口区（1024–15001）
const BASE = process.argv[2] || 'http://127.0.0.1:5181'
const USER = process.argv[3] || 'smyui0929test'
const PASS = process.argv[4] || 'Test0929a'
const OUT_DIR = process.env.SMYY_OUT_DIR || resolve(import.meta.dirname, '../../../outputs')

const PROBLEM = '某工厂要在四周内安排生产计划，已知每周产能上限与需求，求成本最小的排产方案。'

/* ── 假产物：只求「S1 判 done」，不求内容好看 ─────────────────────────── */

const CASE_DIR = 'artifacts/probe-case-20261013'
const CONTRACT = {
  schema_version: '1.0',
  case_id: 'probe-case-20261013',
  revision: 'r1',
  sources: [],
  research_object: { name: '探针题', summary: '只为把 S1 判成 done，不参与动画断言' },
  facts: [],
  tasks: [{ id: 'T1', title: '问题一', statement: '探针占位' }],
  dependencies: [],
  assumptions: [],
  unknowns: [],
  symbols: [],
}
const ANALYSIS_RESULT = {
  status: 'COMPLETED',
  case_id: 'probe-case-20261013',
  source_inventory: [],
  data_assessment: {},
  primary_artifacts: [],
}
/** 产物树（没有 animation/*.html —— 让 S2 的 reuse 必然落空，才会真起 run） */
const TREE = [
  { type: 'file', name: 'problem_contract.json', path: `${CASE_DIR}/truth/problem_contract.json`, size: 1024, updatedAt: 1 },
  { type: 'file', name: 'analysis_result.json', path: `${CASE_DIR}/analysis_result.json`, size: 512, updatedAt: 1 },
]
/** 内容接口按「路径结尾」取（后端内容接口是 JSON 信封） */
const CONTENT_BY_TAIL = [
  ['/truth/problem_contract.json', JSON.stringify(CONTRACT)],
  ['/analysis_result.json', JSON.stringify(ANALYSIS_RESULT)],
]

/* ── 假 SSE ───────────────────────────────────────────────────────────── */

/** 工具名做成探针专属，便于断言「有没有漏进对话区」 */
const ANIM_TOOL_A = 'anim_probe_tool_alpha'
const ANIM_TOOL_B = 'anim_probe_tool_beta'

const sseLine = (o) => 'data: ' + JSON.stringify(o) + '\n\n'

/** 非动画阶段的 run（会话登记之类）—— 一句话收尾即可 */
function readyStream(threadId, runId) {
  return [
    { type: 'RUN_STARTED', threadId, runId },
    { type: 'RUN_FINISHED', threadId, runId, outcome: { type: 'success' } },
  ]
    .map(sseLine)
    .join('')
}

/** 动画阶段：思考两段 + 工具两次 + 一句正文，然后正常收尾 */
function animStream(threadId, runId) {
  return [
    { type: 'RUN_STARTED', threadId, runId },
    { type: 'REASONING_MESSAGE_START', messageId: 'k1' },
    { type: 'REASONING_MESSAGE_CONTENT', messageId: 'k1', delta: '先读上游分析产物，确认这道题的模型路线。' },
    { type: 'REASONING_MESSAGE_END', messageId: 'k1' },
    { type: 'TOOL_CALL_START', toolCallId: 'tc-a', toolCallName: ANIM_TOOL_A },
    { type: 'TOOL_CALL_ARGS', toolCallId: 'tc-a', delta: '{"path":"truth/problem_contract.json"}' },
    { type: 'TOOL_CALL_END', toolCallId: 'tc-a' },
    { type: 'TOOL_CALL_RESULT', toolCallId: 'tc-a', content: '{"tasks":1}', isError: false },
    { type: 'REASONING_MESSAGE_START', messageId: 'k2' },
    { type: 'REASONING_MESSAGE_CONTENT', messageId: 'k2', delta: '按合同里的任务清单把每一问映射成场景，再交给渲染脚本。' },
    { type: 'REASONING_MESSAGE_END', messageId: 'k2' },
    { type: 'TOOL_CALL_START', toolCallId: 'tc-b', toolCallName: ANIM_TOOL_B },
    { type: 'TOOL_CALL_ARGS', toolCallId: 'tc-b', delta: '{"out":"animation/00_global.html"}' },
    { type: 'TOOL_CALL_END', toolCallId: 'tc-b' },
    { type: 'TOOL_CALL_RESULT', toolCallId: 'tc-b', content: 'rendered', isError: false },
    { type: 'TEXT_MESSAGE_START', messageId: 'm1', role: 'assistant' },
    { type: 'TEXT_MESSAGE_CONTENT', messageId: 'm1', delta: '这一档的脚本已经跑完，正在等后台把产物落盘。' },
    { type: 'TEXT_MESSAGE_END', messageId: 'm1' },
    { type: 'RUN_FINISHED', threadId, runId, outcome: { type: 'success' } },
  ]
    .map(sseLine)
    .join('')
}

/* ── CDP 骨架（与 probe-gate 同构，多一个 .on 订阅）────────────────────── */

const profile = mkdtempSync(join(tmpdir(), 'cdp-animlive-'))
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
      /* 本机挂着系统代理（HTTP_PROXY），Chrome 继承后连 127.0.0.1 也走代理 ⇒
         页面变 chrome-error://chromewebdata，所有断言一起灭。必须显式关掉。 */
      '--no-proxy-server',
      '--disable-gpu',
      '--window-size=1500,1000',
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
    this.handlers = new Map()
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : ev.data.toString())
      if (msg.method) {
        this.events.push(msg)
        const hs = this.handlers.get(msg.method)
        if (hs) for (const h of hs) h(msg.params)
      }
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id)
        this.pending.delete(msg.id)
        if (msg.error) reject(new Error(JSON.stringify(msg.error)))
        else resolve(msg.result)
      }
    })
  }
  on(method, fn) {
    if (!this.handlers.has(method)) this.handlers.set(method, [])
    this.handlers.get(method).push(fn)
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

async function getBrowserWs() {
  for (let i = 0; i < 60; i++) {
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
  if (r.exceptionDetails) {
    /* 报错要打全：截断会把关键名字截掉（只剩 "ReferenceErr…"），极难定位 */
    const d = r.exceptionDetails
    throw new Error('页面求值异常：' + (d.exception?.description || d.text || '').split('\n').slice(0, 3).join(' | '))
  }
  return r.result.value
}

function pageErrors(cdp, from = 0) {
  const out = []
  for (const e of cdp.events.slice(from)) {
    if (e.method === 'Runtime.exceptionThrown') {
      const d = e.params?.exceptionDetails
      out.push('uncaught: ' + (d?.exception?.description || d?.text || '').split('\n')[0])
    }
    if (e.method === 'Runtime.consoleAPICalled' && e.params?.type === 'error') {
      out.push('console.error: ' + (e.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 200))
    }
  }
  return out
}

const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`)
}

/** 页面快照：浮窗骨架 / 实时区明细 / 状态区重画凭据 / 对话区有没有被串流 */
const SNAP = `(() => {
  const fl = document.querySelector('.an-float')
  const body = fl ? fl.querySelector('.anf-body') : null
  const live = fl ? fl.querySelector('.anf-live') : null
  const stream = document.getElementById('stream-in')
  return {
    workOn: !!document.querySelector('#view-work.on'),
    float: !!fl,
    hasBody: !!body,
    hasLive: !!live,
    /* 骨架必须「两个并列孩子」—— 实时区不能住在状态区里面 */
    liveIsSibling: !!(body && live && body.parentElement === live.parentElement),
    liveInsideBody: !!(body && live && body.contains(live)),
    liveDisplay: live ? getComputedStyle(live).display : '',
    fold: live ? live.querySelectorAll('.lv-think').length : 0,
    tool: live ? live.querySelectorAll('.lv-tool').length : 0,
    answerLen: live ? [...live.querySelectorAll('.lv-answer')].map(a => a.textContent.length).reduce((a,b)=>a+b,0) : 0,
    /* 状态区每轮重画都会更新 data-st / data-line —— 用它当「重画发生过」的凭据 */
    st: fl ? (fl.getAttribute('data-st') || '') : '',
    line: fl ? (fl.getAttribute('data-line') || '') : '',
    /* 对话区：动画的工具名不许出现在这里 */
    chatText: stream ? stream.textContent : '',
    chatTool: stream ? stream.querySelectorAll('.lv-tool').length : -1,
  }
})()`

const chrome = launch()
let cdpRef = null
let shotPath = ''
/** 拦下来的 agui/run（记下来供断言「S2 真的起过 run」） */
const runHits = []
/** 产物树请求（记下 agentId/threadId：S1 与 S2 必须同一条会话、同一个 agent） */
const treeHits = []

/** 只认「接口」不认「路径里带这串字符」—— 否则会把 dev server 的源码模块也拦掉 */
const isAguiRun = (p) => p.startsWith('/agui/run')
const isArtifactTree = (p) => /^\/api\/agents\/[^/]+\/sessions\/[^/]+\/artifacts$/.test(p)
const isArtifactContent = (p) => /^\/api\/agents\/[^/]+\/sessions\/[^/]+\/artifacts\/content$/.test(p)

function onRequestPaused(params) {
  const url = new URL(params.request.url)
  const p = url.pathname
  const fulfill = (body, type) =>
    cdpRef
      .send('Fetch.fulfillRequest', {
        requestId: params.requestId,
        responseCode: 200,
        responseHeaders: [
          { name: 'Content-Type', value: type },
          { name: 'Cache-Control', value: 'no-cache' },
        ],
        body: Buffer.from(body, 'utf8').toString('base64'),
      })
      .catch(() => {
        /* 页面已取消这条请求 —— 不算错 */
      })

  /* 其余一律放行：拦截器里漏放一条，页面就会挂死、白屏得莫名其妙 */
  const pass = () => void cdpRef.send('Fetch.continueRequest', { requestId: params.requestId }).catch(() => {})

  if (isAguiRun(p)) {
    let body = {}
    try {
      body = JSON.parse(params.request.postData || '{}')
    } catch {
      /* 不是 JSON —— 按空体处理 */
    }
    const threadId = typeof body.threadId === 'string' ? body.threadId : ''
    const runId = typeof body.runId === 'string' ? body.runId : ''
    const prompt = body?.messages?.[0]?.content?.[0]?.text || ''
    const isAnim = typeof prompt === 'string' && (prompt.includes('S2') || prompt.includes('scene_map'))
    runHits.push({ stage: isAnim ? 'anim' : 'other', agentId: p.slice('/agui/run/'.length), threadId, runId })
    fulfill(isAnim ? animStream(threadId, runId) : readyStream(threadId, runId), 'text/event-stream')
    return
  }
  if (isArtifactTree(p)) {
    const m = p.match(/^\/api\/agents\/([^/]+)\/sessions\/([^/]+)\/artifacts$/)
    if (m) treeHits.push({ agentId: m[1], threadId: m[2] })
    fulfill(JSON.stringify(TREE), 'application/json')
    return
  }
  if (isArtifactContent(p)) {
    /* 内容接口必须回**信封**：{path, content, size}。回裸文本会被上层 catch
       吞成空串 —— 症状是「产物树请求到了、内容也请求了，页面却说没有产物」。 */
    const want = url.searchParams.get('path') || ''
    const hit = CONTENT_BY_TAIL.find(([tail]) => want.endsWith(tail))
    const content = hit ? hit[1] : ''
    fulfill(JSON.stringify({ path: want, content, size: content.length }), 'application/json')
    return
  }
  pass()
}

try {
  await getBrowserWs()

  /* 1. 登录接口拿 token（不碰表单 DOM） */
  const loginRes = await fetch(BASE + '/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: USER, password: PASS }),
  })
  const tokens = await loginRes.json().catch(() => ({}))
  check('登录接口返回 token', loginRes.ok && !!tokens.accessToken, `HTTP ${loginRes.status}`)
  if (!tokens.accessToken) throw new Error('拿不到 token，后面的用例没有意义')

  const cdp = await newPage('about:blank')
  cdpRef = cdp
  cdp.on('Fetch.requestPaused', onRequestPaused)

  /* 2. 注入 token（必须在导航前）。顺带清掉会话映射与任务仓 ——
        hash 路由下同文档导航不会重载，上一轮留下的产物会让 reuse 直接命中、
        一次 run 都不发，看着完全像「新功能没触发」。 */
  const info = JSON.stringify({ userId: tokens.userId, username: tokens.username ?? USER, role: tokens.role ?? '' })
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source:
      `try{localStorage.clear();` +
      `localStorage.setItem('access_token',${JSON.stringify(tokens.accessToken)});` +
      `localStorage.setItem('refresh_token',${JSON.stringify(tokens.refreshToken || '')});` +
      `localStorage.setItem('user_id',${JSON.stringify(tokens.userId || '')});` +
      `localStorage.setItem('user_info',${JSON.stringify(info)});}catch(e){}`,
  })

  /* 3. 网络层拦截：只按 pathname 判，其余一律放行 */
  await cdp.send('Fetch.enable', {
    patterns: [{ urlPattern: '*agui/run*' }, { urlPattern: '*artifacts*' }],
  })

  const stamp = Date.now()
  await cdp.send('Page.navigate', { url: `${BASE}/?probe=${stamp}#/` })
  await sleep(4000)

  check('token 已注入页面', await evaluate(cdp, `!!localStorage.getItem('access_token')`))
  const e1 = pageErrors(cdp)
  check('首页无未捕获异常', e1.length === 0, e1.slice(0, 2).join(' | '))

  /* 4. 首页写题面 → 开始演易（S1 会走 reuse 判 done，S2 起真 run） */
  const started = await evaluate(
    cdp,
    `(() => {
       const ta = document.getElementById('home-input')
       if (!ta) return { ok: false, why: 'no #home-input' }
       ta.value = ${JSON.stringify(PROBLEM)}
       ta.dispatchEvent(new Event('input', { bubbles: true }))
       const btn = document.getElementById('home-send')
       if (!btn) return { ok: false, why: 'no #home-send' }
       btn.click()
       return { ok: true }
     })()`,
  )
  check('首页可输入题面并点「开始演易」', started.ok, started.why || '')

  /* 5. 等浮窗出现（S1 reuse → done → animationBoot → S2 run → 浮窗 900ms 轮询建出来） */
  let cur = null
  const floatDeadline = Date.now() + 45_000
  while (Date.now() < floatDeadline) {
    cur = await evaluate(cdp, SNAP)
    if (cur.float && cur.fold > 0 && cur.tool >= 2) break
    await sleep(700)
  }

  check('已进入工作台（#view-work）', !!(cur && cur.workOn))
  check('动画浮窗已建出（.an-float）', !!(cur && cur.float))
  check('浮窗骨架＝状态区 + 实时区两个并列孩子', !!(cur && cur.hasBody && cur.hasLive && cur.liveIsSibling), cur ? `hasBody=${cur.hasBody} hasLive=${cur.hasLive} sibling=${cur.liveIsSibling}` : '')
  check('实时区不在状态区里面（否则会被重画冲掉）', !!(cur && cur.hasLive && !cur.liveInsideBody))
  check('实时区画出了思考折叠条（.lv-think）', !!(cur && cur.fold > 0), cur ? `fold=${cur.fold}` : '')
  check('实时区画出了工具行（.lv-tool）', !!(cur && cur.tool >= 2), cur ? `tool=${cur.tool}` : '')

  /* 6. 核心不变式：跨若干次**状态区重画**，实时区的工具行一条都不掉 */
  const samples = []
  const sampleDeadline = Date.now() + 9000
  while (Date.now() < sampleDeadline) {
    const s = await evaluate(cdp, SNAP)
    samples.push({ st: s.st, line: s.line, fold: s.fold, tool: s.tool, answerLen: s.answerLen, display: s.liveDisplay })
    await sleep(1200)
  }
  const lines = [...new Set(samples.map((s) => s.line))]
  const rewrites = lines.length
  const minTool = Math.min(...samples.map((s) => s.tool))
  const minFold = Math.min(...samples.map((s) => s.fold))
  check('采样期间状态区确实重画过（data-line 变过）', rewrites >= 2, `line 取值 ${rewrites} 种：${lines.map((l) => (l || '(空)').slice(0, 26)).join(' | ')}`)
  check('★ 重画期间实时区工具行一条都不掉', samples.length >= 4 && minTool >= 2, `${samples.length} 次采样 · 最少 ${minTool} 条（${samples.map((s) => s.tool).join(',')}）`)
  check('★ 重画期间思考折叠条也不掉', minFold >= 1, `最少 ${minFold} 条（${samples.map((s) => s.fold).join(',')}）`)
  /* 可见性必须是**每一次采样都可见**：事件比轮询快，若在轮询里切 display，
     会出现「已经有内容、却被上一次轮询设成的 none 藏着」的空窗（改前实测抓到过）。 */
  check(
    '实时区一直可见（有内容就没被藏着）',
    samples.length >= 4 && samples.every((s) => s.display !== 'none' && s.display !== ''),
    samples.map((s) => s.display || '(空)').join(','),
  )

  /* 7. 具名通道：动画的事件流不许漏进工作台对话区 */
  const last = await evaluate(cdp, SNAP)
  check('动画工具名没有漏进对话区', !last.chatText.includes(ANIM_TOOL_A) && !last.chatText.includes(ANIM_TOOL_B))
  check('对话区里没有实时区的工具行（0 条）', last.chatTool === 0, `chatTool=${last.chatTool}`)
  check('S2 动画 run 真的起过（探针拦到了）', runHits.some((h) => h.stage === 'anim'), `拦下 ${runHits.length} 条 run：${runHits.map((h) => h.stage).join(',')}`)

  /* 8. ★ 2026-10-13 改口径的核心不变式：S2 必须与 S1 **同一条会话、同一个 agent**
     （独立动画 agent 在现役 java 后端不存在；另开会话则 S2 读不到 S1 的产物）。
     判据用产物树请求（S1 侧留痕）与动画 run 的 (agentId, threadId) 对齐。 */
  const animHit = runHits.find((h) => h.stage === 'anim')
  const treeHit = treeHits[treeHits.length - 1]
  check(
    '★ S2 与 S1 同一条会话（threadId 一致）',
    !!(animHit && treeHit && animHit.threadId === treeHit.threadId),
    `anim=${animHit?.threadId || '(无)'} tree=${treeHit?.threadId || '(无)'}`,
  )
  check(
    '★ S2 与 S1 同一个 agentId（不再是第二个 agent）',
    !!(animHit && treeHit && animHit.agentId === treeHit.agentId),
    `anim=${animHit?.agentId || '(无)'} tree=${treeHit?.agentId || '(无)'}`,
  )

  /* 8. 截图留证 */
  mkdirSync(OUT_DIR, { recursive: true })
  shotPath = join(OUT_DIR, `probe-float-live-${Date.now()}.png`)
  const shot = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true })
  writeFileSync(shotPath, Buffer.from(shot.data, 'base64'))
  console.log(`\n截图：${shotPath}`)

  const e2 = pageErrors(cdp, e1.length)
  check('全流程无未捕获异常 / console.error', e2.length === 0, e2.slice(0, 3).join(' | '))
} catch (e) {
  check('探针本身跑通', false, e instanceof Error ? e.message : String(e))
} finally {
  if (cdpRef) {
    /* 有常驻监听（Fetch.requestPaused）时必须收干净，否则进程不退出 */
    await cdpRef.send('Fetch.disable').catch(() => {})
  }
  chrome.kill()
  await sleep(300)
}

const failed = results.filter((r) => !r.ok)
console.log(`\n合计 ${results.length} 项，通过 ${results.length - failed.length}，失败 ${failed.length}`)
process.exit(failed.length ? 1 : 0)
