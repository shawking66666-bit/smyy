/**
 * 意图路由探针（P1，2026-10-09）
 *
 * 两部分，都不烧模型、不依赖后端在跑：
 *   第一部分 · 判据（纯函数）—— `src/utils/analysis/intent.ts` 直接 import，
 *             断言「哪句话属于哪一类」以及「指令卡文案必须能被同一套判据认回来」。
 *   第二部分 · 接线（CDP + fetch 打桩）—— 把 `window.fetch` 里 `/agui/run/` 的
 *             请求**记录并存根**，回一段合成 SSE。于是判据变成：
 *             「本应只说话的那一类，有没有偷偷发请求」—— 这才是这条链路的分水岭。
 *               · 无关话题 → 对话区本地拒答，**一次 run 都不发**
 *               · 题目相关问答 → 发一次 run，请求体里带「随手一问」专线提示词
 *               · 问答不推进流程（不弹闸门）
 *               · 流程指令 → 不冒充「问一句」
 *
 * 为什么不真打后端：判据在前端，而真打一次 run 要几十秒、要烧模型、还要后端在跑。
 * 真实事件流的回归归 probe-live 管。
 *
 * 运行：node scripts/port/probe-intent.mjs [baseUrl] [user] [pass]
 */

import { spawn } from 'node:child_process'
import fs from 'node:fs'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve as pathResolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const PORT = 18709 // 避开本机动态端口区（1024–15001）
const BASE = process.argv[2] || 'http://localhost:5181'
const USER = process.argv[3] || 'smyui0929test'
const PASS = process.argv[4] || 'Test0929a'
const OUT_DIR = process.env.SMYY_OUT_DIR || pathResolve(import.meta.dirname, '../../../outputs')
const ROOT = pathResolve(import.meta.dirname, '../..')

/** 探针用的题面：短，不依赖附件 —— 只为把工作台开起来 */
const PROBLEM = '某工厂要在四周内安排生产计划，已知每周产能上限与需求，求成本最小的排产方案。'

const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`)
}

/* ==================================================================
   第一部分 · 判据（纯函数，不启浏览器）
   ================================================================== */

console.log('—— 第一部分：判据（utils/analysis/intent.ts）——')

const require = createRequire(join(ROOT, 'package.json'))
const ts = require(join(ROOT, 'node_modules/typescript/lib/typescript.js'))
const intentTs = join(ROOT, 'src/utils/analysis/intent.ts')
const transpiled = join(mkdtempSync(join(tmpdir(), 'intent-')), 'intent.mjs')
fs.writeFileSync(
  transpiled,
  ts.transpileModule(fs.readFileSync(intentTs, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
  }).outputText,
  'utf8',
)
const M = await import(pathToFileURL(transpiled).href)

function eq(label, got, want) {
  check(label, JSON.stringify(got) === JSON.stringify(want), `got=${JSON.stringify(got)} want=${JSON.stringify(want)}`)
}

/* 序数识别 */
eq('「分析问题一」→ 第 1 问', M.parseQuestionNo('分析问题一'), 1)
eq('「分析问题三」→ 第 3 问', M.parseQuestionNo('分析问题三'), 3)
eq('「第2问」→ 第 2 问', M.parseQuestionNo('第2问'), 2)
eq('「q4 怎么做」→ 第 4 问', M.parseQuestionNo('q4 怎么做'), 4)
eq('「1问的结果」→ 第 1 问', M.parseQuestionNo('1问的结果'), 1)
eq('「没问题，继续」→ 不是问号', M.parseQuestionNo('没问题，继续'), null)

/* 流程指令 */
eq('「开始演易」→ start', M.parseIntent('开始演易').command, 'start')
eq('「开始全局分析」→ start', M.parseIntent('开始全局分析').command, 'start')
eq('「分析问题一」→ analyzeQ(1)', [M.parseIntent('分析问题一').command, M.parseIntent('分析问题一').q], ['analyzeQ', 1])
eq('「先做一次全局分析」→ start', M.parseIntent('先做一次全局分析').command, 'start')
eq('「开始解答问题一」→ solveQ(1)', [M.parseIntent('开始解答问题一').command, M.parseIntent('开始解答问题一').q], ['solveQ', 1])
eq('「确认无误，开始解答问题一」→ solveQ', M.parseIntent('确认无误，开始解答问题一').command, 'solveQ')
eq('「生成代码」→ solveQ', M.parseIntent('生成代码').command, 'solveQ')
eq('「确认无误」→ confirm', M.parseIntent('确认无误').command, 'confirm')
eq('「生成论文初稿」→ makePaper', M.parseIntent('生成论文初稿').command, 'makePaper')
eq('「跳过这一步」→ skip', M.parseIntent('跳过这一步').command, 'skip')
eq('「继续」→ next', M.parseIntent('继续').command, 'next')

/* 题目相关问答：关键在「带流程词的问句也不能被当成推进」 */
eq('「约束条件有哪些？」→ question', M.parseIntent('这道题的约束条件有哪些？').kind, 'question')
eq('「储能递推公式怎么推导？」→ question', M.parseIntent('储能递推公式怎么推导？').kind, 'question')
eq('「这道题应该用什么模型？」→ question（含流程词「模型」）', M.parseIntent('这道题应该用什么模型？').kind, 'question')
eq('「附件1 的数据怎么理解」→ question', M.parseIntent('附件1 里的数据怎么理解').kind, 'question')
eq('「论文摘要该怎么写」→ question', M.parseIntent('论文摘要该怎么写').kind, 'question')
eq('「你好」→ question（宽松放过，交智能体）', M.parseIntent('你好').kind, 'question')

/* 无关话题 */
eq('「今天天气怎么样」→ offtopic', M.parseIntent('今天天气怎么样').kind, 'offtopic')
eq('「推荐个外卖吧」→ offtopic', M.parseIntent('推荐个外卖吧').kind, 'offtopic')
eq('「你是谁」→ offtopic', M.parseIntent('你是谁').kind, 'offtopic')
eq('「这道题能不能用股票价格预测的模型」→ question（题目特征词优先）', M.parseIntent('这道题能不能用股票价格预测的模型').kind, 'question')

/* 指令卡文案：每一颗按钮点下去，都必须还能被同一套判据认成指令 ——
   否则按钮就变成了「替用户问一句」，把流程带偏。 */
const phases = ['intro', 'needAnalysis', 'needPicks', 'needResultAngle', 'needSatisfaction', 'needPaper', 'needPaperStyle', 'picking', 'lab', 'done']
let chipCount = 0
let chipBad = []
for (const p of phases) {
  for (const t of M.chipsFor(p, 0)) {
    chipCount += 1
    if (M.parseIntent(t).kind !== 'command') chipBad.push(`${p}→「${t}」`)
  }
}
check(`指令卡文案共 ${chipCount} 颗，全部能被判据认回指令`, chipBad.length === 0, chipBad.join(' / ') || '')
eq('「picking」不给按钮（那一步必须点卡片）', M.chipsFor('picking', 0), [])
eq('「needAnalysis」按问号出文案', M.chipsFor('needAnalysis', 1), ['分析问题二'])
check('无关话题答复非空', typeof M.OFFTOPIC_REPLY === 'string' && M.OFFTOPIC_REPLY.length > 20)

/* ==================================================================
   第二部分 · 接线（CDP）
   ================================================================== */

console.log('')
console.log('—— 第二部分：接线（对话区三类分流）——')

const profile = mkdtempSync(join(tmpdir(), 'cdp-intent-'))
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
      '--window-size=1440,1000',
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
  if (r.exceptionDetails) throw new Error('页面求值异常：' + JSON.stringify(r.exceptionDetails).slice(0, 400))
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

/**
 * 页面里装的打桩脚本。
 *
 * 只拦 `/agui/run/` —— 其余（登录 / 附件 / 产物 / 会话）原样透传，探针不该改变别处行为。
 * 合成 SSE 只回三段：STARTED → 一段正文 → FINISHED(success)，够把「问答气泡」走完；
 * 真实事件形态由 probe-live 回归。
 */
const STUB = `(() => {
  window.__agui = [];
  const orig = window.fetch;
  window.fetch = function(input, init){
    const url = typeof input === 'string' ? input : (input && input.url) || '';
    if (/\\/agui\\/run\\//.test(url)) {
      window.__agui.push({ url: url, body: (init && init.body) ? String(init.body) : '', at: Date.now() });
      const sse =
        'data: ' + JSON.stringify({ type:'RUN_STARTED', threadId:'probe', runId:'probe' }) + '\\n\\n' +
        'data: ' + JSON.stringify({ type:'TEXT_MESSAGE_START', messageId:'pm1', role:'assistant' }) + '\\n\\n' +
        'data: ' + JSON.stringify({ type:'TEXT_MESSAGE_CONTENT', messageId:'pm1', delta:'（探针合成答复）' }) + '\\n\\n' +
        'data: ' + JSON.stringify({ type:'TEXT_MESSAGE_END', messageId:'pm1' }) + '\\n\\n' +
        'data: ' + JSON.stringify({ type:'RUN_FINISHED', outcome:{ type:'success' } }) + '\\n\\n';
      return Promise.resolve(new Response(sse, { status:200, headers:{ 'Content-Type':'text/event-stream' } }));
    }
    return orig.apply(this, arguments);
  };
})()`

/** 对话区读数：判据一律基于**可见文字**，不去猜内存状态 */
const PROBE_INTENT = `(() => {
  const stream = document.getElementById('stream-in')
  const txt = stream ? stream.textContent : ''
  const count = (needle) => txt.split(needle).length - 1
  return {
    hasInput: !!document.getElementById('work-input'),
    hasChipsBox: !!document.getElementById('work-chips'),
    offtopic: /我在这里只聊这道题/.test(txt),
    askBubbles: count('我来回答'),
    formCard: !!document.querySelector('#stream-in .flow-gate'),
    chips: (() => {
      const box = document.getElementById('work-chips')
      return box ? [...box.querySelectorAll('button.chip')].map(b => b.textContent.trim()) : []
    })(),
  }
})()`

const chrome = launch()
let shotPath = ''
try {
  await getBrowserWs()

  const loginRes = await fetch(BASE + '/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: USER, password: PASS }),
  })
  const tokens = await loginRes.json().catch(() => ({}))
  check('登录接口返回 token', loginRes.ok && !!tokens.accessToken, `HTTP ${loginRes.status}`)
  if (!tokens.accessToken) throw new Error('拿不到 token，后面的用例没有意义')

  const cdp = await newPage('about:blank')
  const info = JSON.stringify({ userId: tokens.userId, username: tokens.username ?? USER, role: tokens.role ?? '' })
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source:
      STUB +
      `;try{localStorage.clear();` +
      `localStorage.setItem('access_token',${JSON.stringify(tokens.accessToken)});` +
      `localStorage.setItem('refresh_token',${JSON.stringify(tokens.refreshToken || '')});` +
      `localStorage.setItem('user_id',${JSON.stringify(tokens.userId || '')});` +
      `localStorage.setItem('user_info',${JSON.stringify(info)});}catch(e){}`,
  })
  await cdp.send('Page.navigate', { url: `${BASE}/?probe=${Date.now()}#/` })
  await sleep(4000)

  check('token 已注入页面', await evaluate(cdp, `!!localStorage.getItem('access_token')`))
  check('fetch 打桩已就位', await evaluate(cdp, `Array.isArray(window.__agui)`))
  let errs = pageErrors(cdp)
  check('首页无未捕获异常', errs.length === 0, errs.slice(0, 2).join(' | '))

  /* 首页写题面 → 开始演易 */
  const started = await evaluate(
    cdp,
    `(() => {
       const ta = document.getElementById('home-input')
       if (!ta) return { ok:false, why:'no #home-input' }
       ta.value = ${JSON.stringify(PROBLEM)}
       ta.dispatchEvent(new Event('input', { bubbles:true }))
       const btn = document.getElementById('home-send')
       if (!btn) return { ok:false, why:'no #home-send' }
       btn.click()
       return { ok:true }
     })()`,
  )
  check('首页可输入题面并点「开始演易」', started.ok, started.why || '')
  await sleep(3000)
  let cur = await evaluate(cdp, PROBE_INTENT)
  check('已进入工作台且对话区可用', cur.hasInput && cur.hasChipsBox)

  const aguiCount = () => evaluate(cdp, `window.__agui.length`)
  const lastAgui = () => evaluate(cdp, `window.__agui.length ? window.__agui[window.__agui.length-1].body : ''`)

  /* 开题本身会发起全局分析 —— 记下基线，后面的判据一律看增量。
     基线**必须等它真的发出去再记**：run 是异步发的，开题后 3 秒未必已经发。
     不等的话基线记成 0，后面每一条「有没有多花一次模型调用」的判据都跟着错位 ——
     你会看到一堆假失败，而且每次失败的条目还不一样（2026-10-10 实测同代码在
     53/53 与 48/53 之间随机跳）。 */
  let base = 0
  for (let i = 0; i < 20; i += 1) {
    base = await aguiCount()
    if (base >= 1) break
    await sleep(500)
  }
  check('开题即发起全局分析 run（基线）', base >= 1, `已发 ${base} 次`)
  cur = await evaluate(cdp, PROBE_INTENT)
  const askBubbles0 = cur.askBubbles

  /* ── 1. 无关话题：本地拒答，且一次 run 都不发 ─────────────────────────── */
  await evaluate(cdp, `quickSay('今天天气怎么样？')`)
  await sleep(1300)
  cur = await evaluate(cdp, PROBE_INTENT)
  check('无关话题在对话区本地拒答', cur.offtopic)
  check('无关话题不烧模型调用（未新增 run）', (await aguiCount()) === base, `请求数仍为 ${base}`)
  check('无关话题不产生问答气泡', cur.askBubbles === askBubbles0)

  /* ── 2. 含流程词的问句：交给智能体，而不是被当成「开始分析」 ────────────── */
  await evaluate(cdp, `quickSay('这道题应该用什么模型？')`)
  await sleep(1600)
  cur = await evaluate(cdp, PROBE_INTENT)
  const n1 = await aguiCount()
  check('含流程词的问句走问答（发了 run）', n1 === base + 1, `请求数 ${base} → ${n1}`)
  check('该请求体是「随手一问」专线，不是流程推进', /随手一问/.test(await lastAgui()))
  check('对话区出现问答气泡', cur.askBubbles === askBubbles0 + 1, `气泡 ${askBubbles0} → ${cur.askBubbles}`)
  check('问答不弹闸门表单', !cur.formCard)

  /* ── 3. 普通问句：同样走问答 ─────────────────────────────────────────── */
  await evaluate(cdp, `quickSay('这个约束条件怎么理解？')`)
  await sleep(1600)
  cur = await evaluate(cdp, PROBE_INTENT)
  const n2 = await aguiCount()
  check('普通问句也走问答（不落回流程分流）', n2 === n1 + 1, `请求数 ${n1} → ${n2}`)
  check('第二个问答气泡上屏', cur.askBubbles === askBubbles0 + 2, `气泡 ${askBubbles0} → ${cur.askBubbles}`)

  /* ── 4. 流程指令：不冒充「问一句」 ────────────────────────────────────── */
  await evaluate(cdp, `quickSay('分析问题一')`)
  await sleep(1400)
  cur = await evaluate(cdp, PROBE_INTENT)
  const n3 = await aguiCount()
  if (n3 > n2) {
    check('流程指令发的是流程 run（不是随手一问专线）', !/随手一问/.test(await lastAgui()))
  } else {
    check('流程指令未借问答通道发请求', true, `请求数仍为 ${n3}`)
  }
  check('流程指令不产生新的问答气泡', cur.askBubbles === askBubbles0 + 2, `气泡仍为 ${cur.askBubbles}`)

  /* ── 5. 无关话题第二例：确认不是单一词命中 ───────────────────────────── */
  /* 基准要等上一步可能诱发的 run 落定再取 —— 那一步（流程指令）本身可能异步发一条，
     落在这一条的计时窗口里就会被算成「无关话题也发 run」（假失败）。 */
  let before = await aguiCount()
  for (let i = 0; i < 8; i += 1) {
    await sleep(400)
    const now = await aguiCount()
    if (now === before) break
    before = now
  }
  await evaluate(cdp, `quickSay('你是谁？介绍一下你自己')`)
  await sleep(1300)
  check('第二例无关话题同样本地拒答', (await evaluate(cdp, PROBE_INTENT)).offtopic)
  check('第二例无关话题也不发 run', (await aguiCount()) === before, `请求数仍为 ${before}`)

  /* ── 6. 指令卡容器：容器在对话区（文案由第一部分纯函数复核） ───────────── */
  check('对话区有指令卡容器 #work-chips', (await evaluate(cdp, PROBE_INTENT)).hasChipsBox)

  errs = pageErrors(cdp)
  check('全程无未捕获异常 / console.error', errs.length === 0, errs.slice(0, 2).join(' | '))

  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' })
  try {
    mkdirSync(OUT_DIR, { recursive: true })
    shotPath = join(OUT_DIR, `probe-intent-${Date.now()}.png`)
    writeFileSync(shotPath, Buffer.from(shot.data, 'base64'))
  } catch {
    shotPath = ''
  }
} catch (e) {
  check('探针执行未中断', false, String(e && e.message).slice(0, 200))
} finally {
  try {
    chrome.kill()
  } catch {
    /* ignore */
  }
}

const pass = results.filter((r) => r.ok).length
console.log('')
if (shotPath) console.log(`截图：${shotPath}`)
console.log(`合计 ${results.length} 项，通过 ${pass}，失败 ${results.length - pass}`)
process.exit(results.length - pass === 0 ? 0 : 1)
