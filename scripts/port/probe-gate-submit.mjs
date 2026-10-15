/**
 * 闸门「提交结果回写」探针 —— 离线，不登录、不发 run、不烧模型。
 *
 * 覆盖 2026-10-15 的修复：**提交/取消失败了要写在卡上，不能定格成假的「已提交」**。
 *
 * 事故形态（真机实测）：转录重建的闸门要自己发一次 resume，失败时后端一个请求都没收到，
 * 而渲染层是乐观 UI —— 一点就把卡片 gateFreeze 成「已提交，智能体继续处理…」，
 * 用户盯着一条永远不动的记录等了半小时，直到闸门被后端超时销毁。
 *
 * 做法与 probe-gate-card.mjs 同款：从**生成物 core.ts 里现抽**函数（真正在线上跑的那份），
 * 配真实样式表渲进 headless Chrome，用**真实鼠标事件**点提交按钮，量 DOM 与文案。
 *
 * 反向开关 SMY_GATE_OLD=1：把三处修复就地还原成改动前的样子（不接 promise、短路只认 '1'），
 * 用来确认本探针**确实测得出来**（否则「全绿」可能只是探针没打到点上）。
 *
 * 端口 18726（187xx 是本站点探针的保留段）。
 */
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { setTimeout as sleep } from 'node:timers/promises'

const PORT = 18726
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const profile = mkdtempSync(join(tmpdir(), 'cdp-gatesubmit-'))
const OLD = !!process.env.SMY_GATE_OLD

const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail ? '— ' + detail : ''}`)
}

/* ── 1. 从生成物里抽函数 ─────────────────────────────────────────────────── */
let coreSrc = readFileSync(join(ROOT, 'src/legacy/prototype/core.ts'), 'utf8')
if (OLD) {
  coreSrc = coreSrc
    /* 还原①：提交不回写（只 freeze，不接 promise） */
    .replace(/settleGate\(card,H\.gateSubmit\(values\),'提交没有成功'\);/, 'H.gateSubmit(values);')
    /* 还原②：取消不回写 */
    .replace(/settleGate\(card,H\.gateCancel\(\),'取消没有送到后端'\);/, 'H.gateCancel();')
    /* 还原③：对账短路只认定格值 '1'（失败态 'err' 于是会被重画/收掉） */
    .replace(/(function syncGate\(host,H\)\{[\s\S]{0,600}?)if\(box&&box\.getAttribute\('data-locked'\)\) return;/, "$1if(box&&box.getAttribute('data-locked')==='1') return;")
    /* 还原④：去掉「已定格就忽略重复点击」的守卫（双击会把成功卡打成失败） */
    .replace(/\n[ \t]*if\(card\.getAttribute\('data-locked'\)\) return;/, '')
}

function extractFn(src, name) {
  const at = src.indexOf(`function ${name}(`)
  if (at < 0) throw new Error(`core.ts 里找不到 function ${name}(`)
  let depth = 0
  for (let i = src.indexOf('{', at); i < src.length; i += 1) {
    if (src[i] === '{') depth += 1
    else if (src[i] === '}') {
      depth -= 1
      if (depth === 0) return src.slice(at, i + 1)
    }
  }
  throw new Error(`${name} 的花括号没配平`)
}

const NEEDED = [
  'esc', 'gateInitText', 'gateInitChecked', 'gateFieldHTML', 'gateCardHTML',
  'gateReadValues', 'gateMissing', 'paintGateOpts', 'gateGroupPick',
  'gateFreeze', 'gateFail', 'settleGate', 'bindGateCard',
  'railGateDecide', 'railGateBadge', 'syncGate',
]
const impl = NEEDED.map((n) => extractFn(coreSrc, n)).join('\n\n')
/* 抽出来的是 module 里的 `export let IC_WARN = …`；注入的是普通内联 script，
   export 是语法错（会让整个 script 块不执行、后面所有定义消失）—— 去掉它 */
const icWarn = /export let IC_WARN\s*=\s*'[^']*';/.exec(coreSrc)?.[0].replace(/^export\s+/, '')
if (!icWarn) throw new Error('core.ts 里抓不到 IC_WARN 定义')
/* 自检：抽出来的确实是「带回写」的那版（反证模式下故意没有，跳过） */
if (!OLD && !/settleGate\(card,H\.gateSubmit/.test(impl + coreSrc)) {
  throw new Error('core.ts 里没有 settleGate(card,H.gateSubmit(...)) —— 提交回写没落上？')
}

const FIELD = { key: 'note', label: '备注', kind: 'textarea', options: [], required: false, placeholder: '' }

const html = `<!doctype html><html><head><meta charset="utf-8"><style>${readFileSync(join(ROOT, 'src/styles/prototype.scss'), 'utf8')}</style></head>
<body style="margin:0;padding:18px;background:#f3fafa;font-family:system-ui,sans-serif">
  <div id="host"></div>
  <span id="rail-gate-badge" style="display:none"></span>
  <span id="rail-tab-gate"></span>
  <script>
    window.$ = function(id){ return document.getElementById(id) };
    window.__toasts = [];
    function toast(msg){ window.__toasts.push(msg) }
    /* 这几个不是本探针的验证对象：桩掉，专注「提交结果怎么落到卡上」 */
    function railGateHost(){ return null }
    function scrollBottomIfStick(){}
    function railExpand(){}
    function railTabSoft(){}
    ${icWarn}
    ${impl}

    window.__host = document.getElementById('host');
    window.__submitted = null;
    window.__submitCalls = 0;
    window.__cancelCalls = 0;
    window.__canceled = 0;
    window.__mode = 'ok';                 /* ok | fail | reject | plain */
    window.__reason = '后端没有确认这次提交';
    window.__gate = null;                 /* H.gate() 给 syncGate 用 */
    window.__resultFor = function(){
      if (window.__mode === 'plain') return undefined;                       /* 老接口：返回 void */
      if (window.__mode === 'reject') return Promise.reject(new Error('网络断了'));
      if (window.__mode === 'fail') return Promise.resolve({ ok: false, reason: window.__reason });
      return Promise.resolve({ ok: true, reason: '' });
    };
    window.__make = function(rail){
      var host = window.__host;
      window.__submitCalls = 0;
      window.__cancelCalls = 0;
      window.__submitted = null;
      var g = { interruptId: 'reply:t1', title: '确认样章', message: '', fields: [${JSON.stringify(FIELD)}], submitLabel: '提交' };
      window.__gate = g;
      if (rail) {
        host.id = 'rail-gate-list';
        host.innerHTML = '<div class="rail-gate-card"></div>';
        host.firstChild.innerHTML = gateCardHTML(g);
      } else {
        host.id = 'host';
        host.innerHTML = gateCardHTML(g);
      }
      var card = host.querySelector('.gate-card');
      /* ⚠ 参数形状以**磁盘产物**为准：这份 core.ts 的 bindGateCard 是 (card,g,H) 三参
         （build-port.mjs 里那份是多 scope 的 (card,g,scope,qi,H)，两代已失同步） */
      bindGateCard(card, g, {
        gateCancel: function(){ window.__canceled += 1; window.__cancelCalls += 1; return window.__resultFor() },
        gateSubmit: function(v){ window.__submitted = v; window.__submitCalls += 1; return window.__resultFor() }
      });
      return card;
    };
    window.__card = function(){
      var c = document.querySelector('.gate-card');
      if (!c) return null;
      var n = c.querySelector('.gate-note');
      return {
        cls: c.className,
        locked: c.getAttribute('data-locked'),
        note: n ? n.textContent : null,
        buttons: c.querySelectorAll('button').length,
      };
    };
    window.__rail = function(){
      var list = document.getElementById('rail-gate-list');
      var badge = document.getElementById('rail-gate-badge');
      var tab = document.getElementById('rail-tab-gate');
      return {
        cards: list ? list.querySelectorAll('.rail-gate-card').length : 0,
        decided: list ? list.querySelectorAll('.rail-gate-card.decided').length : 0,
        open: list ? list.querySelectorAll('.rail-gate-card:not(.decided)').length : 0,
        badge: badge ? badge.textContent : '(无)',
        tabHot: tab ? tab.classList.contains('hot') : null,
      };
    };
    /* 对账那一轮：把「闸门还在」与「闸门已被后端销毁」两种形态都跑一遍。
       H.gate 返回 null = 后端已经没有这张闸门了（超时销毁 / 已被消费）。 */
    window.__syncWith = function(spec){
      var H = { gate: function(){ return spec }, gateSubmit: function(){}, gateCancel: function(){} };
      syncGate(window.__host, H);
      return window.__card();
    };
    window.__errors = [];
    window.addEventListener('error', function(e){ window.__errors.push(String(e.message)) });
    window.addEventListener('unhandledrejection', function(e){ window.__errors.push('unhandled: ' + e.reason) });
  </script>
</body></html>`

/* ── 2. CDP ─────────────────────────────────────────────────────────────── */
const chrome = spawn(CHROME, [
  '--headless=new',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check',
  '--window-size=900,900',
  'about:blank',
], { stdio: 'ignore' })

let ws = null
let msgId = 0
const pending = new Map()
const pageExceptions = []

function send(method, params = {}) {
  const id = (msgId += 1)
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params }))
  })
}

async function evaluate(expression) {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + (r.exceptionDetails.exception?.description ?? ''))
  return r.result?.value
}

async function waitForCdp() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`)
      const list = await res.json()
      const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
      if (page) return page.webSocketDebuggerUrl
    } catch { /* 还没起来 */ }
    await sleep(250)
  }
  throw new Error('Chrome CDP 未就绪')
}

/** 用真实鼠标点某个 data-act 按钮 */
async function clickAct(act) {
  const box = await evaluate(`(function(){
    var b = document.querySelector('[data-act="${act}"]');
    if (!b) return null;
    var r = b.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`)
  if (!box) throw new Error(`找不到 [data-act="${act}"]`)
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 })
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 })
  await sleep(160)   /* 让 promise 的 then 落地 */
}

let shot = ''
try {
  const url = await waitForCdp()
  ws = new WebSocket(url)
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', reject, { once: true })
  })
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString('utf8'))
    if (!m.id) {
      if (m.method === 'Runtime.exceptionThrown') {
        pageExceptions.push(m.params?.exceptionDetails?.text || 'unknown')
      }
      return
    }
    const p = pending.get(m.id)
    if (!p) return
    pending.delete(m.id)
    if (m.error) p.reject(new Error(m.error.message))
    else p.resolve(m.result)
  })

  await send('Page.enable')
  await send('Runtime.enable')
  const tree = await send('Page.getFrameTree')
  await send('Page.setDocumentContent', { frameId: tree.frameTree.frame.id, html })
  await sleep(250)

  /* ── ① 结构 ── */
  await evaluate('window.__make(false)')
  const c0 = await evaluate('window.__card()')
  check('① 卡片就绪：有 .gate-note 与两个按钮', !!c0 && c0.buttons === 2 && c0.note !== null, JSON.stringify(c0))

  /* ── ② 提交成功：保持「已提交」定格（rail 布局下顺带看待办数） ── */
  await evaluate('window.__make(true); window.__toasts=[]; window.__mode="ok"')
  await clickAct('submit')
  const c1 = await evaluate('window.__card()')
  const t1 = await evaluate('window.__toasts')
  const r1 = await evaluate('window.__rail()')
  check('② 提交成功：仍定格为「已提交」', /done/.test(c1.cls) && c1.locked === '1' && c1.note === '已提交，智能体继续处理…', JSON.stringify(c1))
  check('② 提交成功不报错、不弹告警', t1.length === 0, `toasts=${JSON.stringify(t1)}`)
  check('② 用户填的值确实交给了通道', !!(await evaluate('window.__submitted')), `submitted=${JSON.stringify(await evaluate('window.__submitted'))}`)
  check('② 成功后右栏那张卡从待办里划掉（badge 清空、页签不再高亮）',
    r1.decided === 1 && r1.badge === '' && r1.tabHot === false, JSON.stringify(r1))

  /* ── ⑩ 定格后重复点击：不许把成功卡改成失败提示 ── */
  await clickAct('submit')
  const c1b = await evaluate('window.__card()')
  const calls = await evaluate('window.__submitCalls')
  check('⑩ 手抖再点一次：卡片仍是「已提交」，通道没有被二次调用',
    /done/.test(c1b.cls) && c1b.note === '已提交，智能体继续处理…' && calls === 1,
    JSON.stringify({ cls: c1b.cls, note: c1b.note, calls }))

  /* ── ③ 提交失败（ok=false）：必须解除定格并写明原因 ── */
  await evaluate('window.__make(false); window.__toasts=[]; window.__mode="fail"')
  await clickAct('submit')
  const c2 = await evaluate('window.__card()')
  const t2 = await evaluate('window.__toasts')
  check('③ 提交失败：**解除**「已提交」定格（不再伪装成功）',
    !!c2 && !/done/.test(c2.cls), `cls=${c2?.cls}`)
  check('③ 失败卡片仍留在页面上当记录（data-locked=err）', c2.locked === 'err', `locked=${c2.locked}`)
  check('③ 失败原因写在卡上（含 ⚠ 与后端给的原因）',
    !!c2.note && c2.note.includes('⚠') && c2.note.includes('后端没有确认这次提交'), `note=${c2.note}`)
  check('③ 同时弹一次告警，别只改卡片（用户可能没盯右栏）',
    t2.length === 1 && String(t2[0]).includes('提交没有成功'), `toasts=${JSON.stringify(t2)}`)

  /* ── ④ rail 布局：失败要把这张卡放回待办数 ── */
  await evaluate('window.__make(true); window.__toasts=[]; window.__mode="fail"')
  await clickAct('submit')
  const rail = await evaluate('window.__rail()')
  check('④ 失败后右栏这张卡回到「待办」（decided 被撤销）',
    rail.cards === 1 && rail.decided === 0 && rail.open === 1, JSON.stringify(rail))
  check('④ 右栏待办数回到 1、页签恢复高亮',
    rail.badge === '1' && rail.tabHot === true, JSON.stringify(rail))

  /* ── ⑤ 对账那一轮：失败定格后不再被重画/收掉 ── */
  const after1 = await evaluate('window.__syncWith(window.__gate)')
  check('⑤ 闸门还在时：对账不动这张卡（不重画）',
    !!after1 && !/done/.test(after1.cls) && after1.note === c2.note, JSON.stringify(after1))
  const after2 = await evaluate('window.__syncWith(null)')
  check('⑤ 闸门已被后端销毁时：失败卡**不被收掉**（否则用户看不到原因）',
    !!after2 && after2.note === c2.note, JSON.stringify(after2))

  /* ── ⑥ 异常拒绝（网络断）也要走失败态 ── */
  await evaluate('window.__make(false); window.__toasts=[]; window.__mode="reject"')
  await clickAct('submit')
  const c3 = await evaluate('window.__card()')
  check('⑥ 通道抛异常时同样解除定格，并把异常意思带出来',
    !!c3 && !/done/.test(c3.cls) && String(c3.note).includes('网络断了'), `note=${c3?.note}`)

  /* ── ⑦ 老接口（钩子返回 undefined）保持原乐观行为 ── */
  await evaluate('window.__make(false); window.__toasts=[]; window.__mode="plain"')
  await clickAct('submit')
  const c4 = await evaluate('window.__card()')
  const t4 = await evaluate('window.__toasts')
  check('⑦ 通道返回 void（未注册真实通道 / 老版本）时行为与改动前一致',
    /done/.test(c4.cls) && c4.note === '已提交，智能体继续处理…' && t4.length === 0, JSON.stringify({ c4, t4 }))

  /* ── ⑧ 取消失败：文案要说「取消没送到」而不是「提交没有成功」 ── */
  await evaluate('window.__make(false); window.__toasts=[]; window.__mode="fail"')
  await clickAct('cancel')
  const c5 = await evaluate('window.__card()')
  check('⑧ 取消失败：文案区分于提交（取消没有送到后端）',
    !!c5 && !/done/.test(c5.cls) && String(c5.note).includes('取消没有送到后端'), `note=${c5?.note}`)
  check('⑧ 取消也确实送进了通道（不是只改卡片）', (await evaluate('window.__canceled')) === 1)

  check('⑨ 全程没有未捕获异常', pageExceptions.length === 0, JSON.stringify(pageExceptions))
  check('⑨ 页面没有 unhandledrejection', (await evaluate('window.__errors')).length === 0, JSON.stringify(await evaluate('window.__errors')))

  const outDir = join(ROOT, '..', 'outputs')
  if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true })
  shot = join(outDir, `probe-gate-submit-${Date.now()}.png`)
  const cap = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(shot, Buffer.from(cap.data, 'base64'))
} catch (e) {
  check('探针执行', false, e instanceof Error ? e.message : String(e))
} finally {
  try { ws?.close() } catch { /* ignore */ }
  chrome.kill()
  await sleep(200)
}

const pass = results.filter((r) => r.ok).length
console.log(`\n${pass}/${results.length} 通过${OLD ? '（反证模式：应有多条 FAIL）' : ''}`)
if (shot) console.log(`截图：${shot}`)
process.exit(pass === results.length ? 0 : 1)
