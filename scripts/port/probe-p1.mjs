import { browserExecutable } from '../browser-paths.mjs'
/**
 * P1 探针：前端性能基线 / 响应式 / 弱网 / 可访问性（CDP，无第三方依赖）
 *
 * 为什么不用 axe / Lighthouse：两者都要装依赖或起独立进程，而本项目红线是
 * 「不擅自加依赖」。这四项的判据都能精确实现（WCAG 2.1 AA 对比度公式、
 * 24px 触控目标、隐式 label 关联），自足比引入运行时外部依赖更可控。
 *
 * 判据来源（写死在这里，避免"感觉不行"式结论）：
 *   · Web Vitals：FCP ≤1.8s / LCP ≤2.5s 好、≤4s 可接受 / CLS ≤0.1
 *   · 首屏 JS 传输 ≤500KB、请求数 ≤120、DOM 节点 ≤1500（Lighthouse 经验线）
 *   · WCAG 2.1 AA：正文 4.5:1，大字（≥24px 或 ≥18.66px bold）3:1
 *   · WCAG 2.2 AA：触控目标 ≥24×24 CSS px
 *   · 横向溢出：scrollWidth > clientWidth + 1 即判失败
 *
 * dev（5181）数据只作参考：Vite 未压缩、逐模块请求，不代表线上。
 * 真正的基线取生产 nginx 站（默认第二个入参）。
 *
 * 运行：node scripts/port/probe-p1.mjs [devUrl] [prodUrl]
 */

import { spawn } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const CHROME = browserExecutable()
const PORT = 18731
const DEV = (process.argv[2] || 'http://localhost:5181').replace(/\/$/, '')
/* 第二个入参留空则只跑一个 base（本地没有生产前端时用 dist+preview 代替） */
const PROD = (process.argv[3] || '').replace(/\/$/, '')

const VIEWPORTS = [
  { w: 360, h: 640, mobile: true, label: '360×640 小屏手机' },
  { w: 390, h: 844, mobile: true, label: '390×844 iPhone' },
  { w: 768, h: 1024, mobile: true, label: '768×1024 平板竖' },
  { w: 1024, h: 768, mobile: false, label: '1024×768 平板横' },
  { w: 1440, h: 900, mobile: false, label: '1440×900 笔记本' },
  { w: 1920, h: 1080, mobile: false, label: '1920×1080 桌面' },
]

const profile = mkdtempSync(join(tmpdir(), 'cdp-p1-'))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const results = []
const rec = (section, name, level, detail = '') => {
  results.push({ section, name, level, detail })
  console.log(`${level.padEnd(4)} [${section}] ${name}${detail ? '  — ' + detail : ''}`)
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
      }, 40000)
    })
  }
}

async function browserWs() {
  for (let i = 0; i < 60; i++) {
    try {
      const j = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json()
      if (j.webSocketDebuggerUrl) return j.webSocketDebuggerUrl
    } catch {
      /* 起来之前一直等 */
    }
    await sleep(250)
  }
  throw new Error('Chrome CDP 未就绪')
}

async function newPage() {
  const res = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })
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
  await cdp.send('Performance.enable').catch(() => {})
  return cdp
}

async function evaluate(cdp, expression) {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (r.exceptionDetails) throw new Error('页面求值异常：' + JSON.stringify(r.exceptionDetails).slice(0, 240))
  return r.result.value
}

async function waitFor(cdp, expr, ms = 20000) {
  const t0 = Date.now()
  while (Date.now() - t0 < ms) {
    if (await evaluate(cdp, expr).catch(() => false)) return Date.now() - t0
    await sleep(100)
  }
  return -1
}

/* 注入 LCP/CLS 采集，必须在导航前挂上（buffered 只能补到已发生的条目） */
const VITALS_HOOK = `try{
  window.__p1={lcp:0,cls:0};
  new PerformanceObserver(l=>{for(const e of l.getEntries())window.__p1.lcp=e.startTime})
    .observe({type:'largest-contentful-paint',buffered:true});
  new PerformanceObserver(l=>{for(const e of l.getEntries())if(!e.hadRecentInput)window.__p1.cls+=e.value})
    .observe({type:'layout-shift',buffered:true});
}catch(e){}`

/** 冷启动：禁用缓存 + 清浏览器缓存 + 唯一 query 破 HTML 缓存 */
async function coldLoad(cdp, url) {
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
  await cdp.send('Network.clearBrowserCache').catch(() => {})
  await cdp.send('Page.navigate', { url: `${url}/?p1=${Date.now()}` })
  await sleep(6000) // 等懒加载与封面图落地，否则 LCP 会提前定格
}

/** 一段：性能（只在 1440×900、无 override 下跑） */
async function perfSection(cdp, base, tag) {
  await cdp.send('Emulation.clearDeviceMetricsOverride').catch(() => {})
  await coldLoad(cdp, base)
  const m = await evaluate(
    cdp,
    `(() => {
      const nav = performance.getEntriesByType('navigation')[0] || {};
      const paint = Object.fromEntries(performance.getEntriesByType('paint').map(e => [e.name, e.startTime]));
      const rs = performance.getEntriesByType('resource');
      const byType = {};
      let total = 0, js = 0, jsCount = 0, img = 0;
      for (const r of rs) {
        const t = r.initiatorType || 'other';
        const size = r.transferSize || 0;
        byType[t] = (byType[t] || 0) + size;
        total += size;
        if (/\\.m?js(\\?|$)/.test(r.name)) { js += size; jsCount++; }
        if (/\\.(png|jpe?g|webp|svg)(\\?|$)/.test(r.name)) img += size;
      }
      const big = rs.map(r => ({ n: r.name.split('/').pop().slice(0, 40), s: r.transferSize || 0 }))
        .sort((a, b) => b.s - a.s).slice(0, 5);
      return {
        ttfb: Math.round(nav.responseStart || 0),
        domContentLoaded: Math.round(nav.domContentLoadedEventEnd || 0),
        load: Math.round(nav.loadEventEnd || 0),
        fcp: Math.round(paint['first-contentful-paint'] || 0),
        lcp: Math.round((window.__p1 && window.__p1.lcp) || 0),
        cls: +(((window.__p1 && window.__p1.cls) || 0).toFixed(4)),
        reqCount: rs.length,
        transferKB: Math.round(total / 1024),
        jsKB: Math.round(js / 1024),
        jsCount,
        imgKB: Math.round(img / 1024),
        byTypeKB: Object.fromEntries(Object.entries(byType).map(([k, v]) => [k, Math.round(v / 1024)])),
        big,
        domNodes: document.getElementsByTagName('*').length,
        heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null,
      };
    })()`,
  )

  rec(tag, 'FCP', m.fcp <= 1800 ? 'PASS' : m.fcp <= 3000 ? 'WARN' : 'FAIL', `${m.fcp}ms（阈值 1800）`)
  rec(tag, 'LCP', m.lcp <= 2500 ? 'PASS' : m.lcp <= 4000 ? 'WARN' : 'FAIL', `${m.lcp}ms（阈值 2500）`)
  rec(tag, 'CLS', m.cls <= 0.1 ? 'PASS' : 'WARN', `${m.cls}（阈值 0.1）`)
  rec(tag, 'TTFB', m.ttfb <= 800 ? 'PASS' : 'WARN', `${m.ttfb}ms`)
  rec(tag, 'DOMContentLoaded / load', 'INFO', `${m.domContentLoaded}ms / ${m.load}ms`)
  rec(tag, '首屏 JS 传输', m.jsKB <= 500 ? 'PASS' : 'WARN', `${m.jsKB}KB / ${m.jsCount} 个文件（阈值 500KB）`)
  rec(tag, '总传输', 'INFO', `${m.transferKB}KB / ${m.reqCount} 个请求（图片 ${m.imgKB}KB）`)
  rec(tag, '请求数', m.reqCount <= 120 ? 'PASS' : 'WARN', `${m.reqCount}（阈值 120）`)
  rec(tag, 'DOM 节点', m.domNodes <= 1500 ? 'PASS' : 'WARN', `${m.domNodes}（阈值 1500）`)
  rec(tag, 'JS 堆', 'INFO', `${m.heapMB ?? 'n/a'}MB`)
  rec(tag, '最大 5 个资源', 'INFO', m.big.map((b) => `${b.n}:${Math.round(b.s / 1024)}KB`).join(' '))
  rec(tag, '按类型', 'INFO', JSON.stringify(m.byTypeKB))
  return m
}

/** 二段：响应式矩阵 */
async function responsiveSection(cdp, base, tag) {
  for (const vp of VIEWPORTS) {
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: vp.w,
      height: vp.h,
      deviceScaleFactor: 1,
      mobile: vp.mobile,
    })
    await coldLoad(cdp, base)
    await sleep(800)
    const r = await evaluate(
      cdp,
      `(() => {
        const de = document.documentElement;
        const vw = window.innerWidth;
        const overflowX = de.scrollWidth - de.clientWidth;
        /* 找出真正撑破视口右侧的元素；负 left 是横向轮播隐藏项，不算溢出 */
        const offenders = [];
        for (const el of document.querySelectorAll('body *')) {
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden' || cs.position === 'fixed') continue;
          const rect = el.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) continue;
          if (rect.right > vw + 1) {
            offenders.push({
              cls: (el.className && String(el.className).slice(0, 40)) || el.tagName,
              left: Math.round(rect.left), right: Math.round(rect.right), w: Math.round(rect.width),
            });
          }
        }
        /* 触控目标：只在 mobile 视口按 WCAG 2.2 的 24px 判 */
        const small = [];
        for (const el of document.querySelectorAll('button, a, [role="button"], input[type="checkbox"], .gcard')) {
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden') continue;
          const rect = el.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0) continue;
          if (rect.width < 24 || rect.height < 24) {
            small.push({ t: (el.textContent || el.tagName).trim().slice(0, 18), w: Math.round(rect.width), h: Math.round(rect.height) });
          }
        }
        const homeOn = !!document.querySelector('#view-home.on');
        const cards = document.querySelectorAll('#grid .gcard, #grid .pcard').length;
        const nav = document.querySelector('.nav') || document.querySelector('header');
        return {
          vw, overflowX, offenders: offenders.slice(0, 6), offenderCount: offenders.length,
          smallCount: small.length, small: small.slice(0, 6), homeOn, cards,
          navWidth: nav ? Math.round(nav.getBoundingClientRect().width) : null,
          bodyHeight: document.body.scrollHeight,
        };
      })()`,
    )
    const pf = `${tag} ${vp.label}`
    rec(pf, '无横向溢出', r.overflowX <= 1 ? 'PASS' : 'FAIL', `溢出 ${r.overflowX}px${r.offenderCount ? '；元凶 ' + JSON.stringify(r.offenders) : ''}`)
    rec(pf, '首页视图挂载', r.homeOn ? 'PASS' : 'FAIL', `题卡 ${r.cards} 张`)
    if (vp.mobile) {
      rec(pf, `触控目标 ≥24px`, r.smallCount === 0 ? 'PASS' : 'WARN', r.smallCount ? `${r.smallCount} 个偏小 ${JSON.stringify(r.small)}` : '')
    }
    rec(pf, '布局高度', 'INFO', `${r.bodyHeight}px / 视口 ${vp.w}×${vp.h}`)
  }
  await cdp.send('Emulation.clearDeviceMetricsOverride').catch(() => {})
}

/** 三段：弱网 */
async function networkSection(cdp, base, tag) {
  await cdp.send('Emulation.clearDeviceMetricsOverride').catch(() => {})
  /* Slow 3G：400ms RTT / 400kbps 下 / 400kbps 上，Chrome DevTools 同名预设 */
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false,
    latency: 400,
    downloadThroughput: (400 * 1024) / 8,
    uploadThroughput: (400 * 1024) / 8,
  })
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
  await cdp.send('Page.navigate', { url: `${base}/?p1slow=${Date.now()}` })
  const ttHome = await waitFor(cdp, `!!document.querySelector('#view-home.on')`, 40000)
  const ttFirst = await waitFor(cdp, `document.body.innerText.trim().length > 20`, 40000)
  const timing = await evaluate(
    cdp,
    `(() => { const n = performance.getEntriesByType('navigation')[0] || {};
      return { dcl: Math.round(n.domContentLoadedEventEnd || 0), load: Math.round(n.loadEventEnd || 0) }; })()`,
  )
  rec(`${tag} Slow3G`, '首屏有内容', ttFirst >= 0 ? 'PASS' : 'FAIL', `${ttFirst}ms`)
  rec(`${tag} Slow3G`, '首页视图可交互', ttHome >= 0 ? 'PASS' : 'FAIL', `${ttHome}ms（阈值 30000）`)
  rec(`${tag} Slow3G`, '导航时序', 'INFO', `DCL ${timing.dcl}ms / load ${timing.load}ms`)
  rec(`${tag} Slow3G`, '慢网无白屏', ttFirst >= 0 ? 'PASS' : 'FAIL', ttFirst < 0 ? '40s 内一直空白' : '')

  /* 离线：dev 无 Service Worker，必然失败；此项只为确认「不是崩溃而是加载态」 */
  await cdp.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 })
  await cdp.send('Page.navigate', { url: `${base}/?p1offline=${Date.now()}` }).catch(() => {})
  await sleep(2500)
  const offline = await evaluate(cdp, `({ text: document.body ? document.body.innerText.trim().slice(0, 60) : '', hasApp: !!document.querySelector('#app') })`).catch(() => ({ text: '', hasApp: false }))
  rec(`${tag} 离线`, '断网时不是应用级崩溃', 'INFO', `可见文本 ${offline.text ? '有' : '无'}；#app ${offline.hasApp ? '在' : '不在'}（无 SW，必然加载失败）`)
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: false })
}

/** 四段：可访问性（在首页 + 登录页各跑一遍） */
const A11Y_JS = (path) => `(() => {
  const label = ${JSON.stringify(path)};

  /* ── 相对亮度与对比度（WCAG 2.1 定义） ── */
  const parse = (c) => {
    const m = String(c).match(/rgba?\\(([^)]+)\\)/);
    if (!m) return null;
    const p = m[1].split(',').map(v => parseFloat(v));
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  };
  const lum = ({ r, g, b }) => {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const ratio = (a, b) => { const l1 = lum(a), l2 = lum(b); const hi = Math.max(l1, l2), lo = Math.min(l1, l2); return (hi + 0.05) / (lo + 0.05); };
  const blend = (top, under) => ({
    r: Math.round(top.r * top.a + under.r * (1 - top.a)),
    g: Math.round(top.g * top.a + under.g * (1 - top.a)),
    b: Math.round(top.b * top.a + under.b * (1 - top.a)),
    a: 1,
  });

  /* 背景色回溯：只认纯色。遇到背景图/渐变返回 null，宁可记 UNKNOWN 也不猜 */
  const bgOf = (el) => {
    let cur = el, layer = { r: 255, g: 255, b: 255, a: 1 };
    const stack = [];
    while (cur && cur !== document.documentElement.parentElement) {
      const cs = getComputedStyle(cur);
      if (cs.backgroundImage && cs.backgroundImage !== 'none') return null;
      const c = parse(cs.backgroundColor);
      if (c && c.a > 0) {
        stack.push(c);
        if (c.a >= 1) { for (let i = stack.length - 1; i >= 0; i--) layer = blend(stack[i], layer); return layer; }
      }
      cur = cur.parentElement;
    }
    for (let i = stack.length - 1; i >= 0; i--) layer = blend(stack[i], layer);
    return layer;
  };

  const visible = (el) => {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 2 && r.height > 2;
  };

  /* 只看「直接含文本」的叶子，避免父容器重复计数 */
  const textEls = [...document.querySelectorAll('body *')].filter(el => {
    if (!visible(el)) return false;
    const own = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim().length > 1);
    return own;
  });

  const lowContrast = [];
  let unknownBg = 0;
  for (const el of textEls) {
    const cs = getComputedStyle(el);
    const fg0 = parse(cs.color);
    if (!fg0) continue;
    const bg = bgOf(el);
    if (!bg) { unknownBg++; continue; }
    const fg = fg0.a < 1 ? blend(fg0, bg) : fg0;
    const size = parseFloat(cs.fontSize);
    const bold = (parseInt(cs.fontWeight) || 400) >= 700;
    const large = size >= 24 || (size >= 18.66 && bold);
    const need = large ? 3 : 4.5;
    const cr = ratio(fg, bg);
    if (cr < need) {
      lowContrast.push({
        text: (el.textContent || '').trim().slice(0, 24),
        ratio: +cr.toFixed(2), need, size: Math.round(size),
        cls: (el.className && String(el.className).slice(0, 30)) || el.tagName,
      });
    }
  }

  /* ── 图片替代文本 ── */
  const imgs = [...document.querySelectorAll('img')];
  const imgNoAlt = imgs.filter(i => !i.hasAttribute('alt'));
  const imgEmptyAlt = imgs.filter(i => i.hasAttribute('alt') && i.getAttribute('alt').trim() === '');

  /* ── 表单标签关联（显式 for / 隐式包裹 / aria）。
       隐藏控件（display:none 的 file input 由可见标签触发）不算无标签 ── */
  const fields = [...document.querySelectorAll('input:not([type=hidden]), select, textarea')].filter(visible);
  const noLabel = fields.filter(el => {
    if (el.getAttribute('aria-label') || el.getAttribute('aria-labelledby')) return false;
    if (el.closest('label')) return false;
    if (el.id && document.querySelector('label[for="' + el.id + '"]')) return false;
    return true;
  }).map(el => ({ type: el.type || el.tagName, ph: el.placeholder || '', cls: String(el.className).slice(0, 24) }));

  /* ── 标题层级 ── */
  const hs = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].filter(visible).map(h => +h.tagName[1]);
  let jump = null;
  for (let i = 1; i < hs.length; i++) if (hs[i] - hs[i - 1] > 1) { jump = hs[i - 1] + '→' + hs[i]; break; }

  /* ── 键盘可达：Tab 走 15 步，看焦点元素与可见焦点环 ── */
  const focusables = [...document.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter(visible);

  return {
    path: label,
    textCount: textEls.length,
    lowContrast: lowContrast.sort((a, b) => a.ratio - b.ratio).slice(0, 12),
    lowContrastCount: lowContrast.length,
    unknownBg,
    imgTotal: imgs.length,
    imgNoAlt: imgNoAlt.map(i => i.src.split('/').pop().slice(0, 40)),
    imgEmptyAlt: imgEmptyAlt.length,
    fieldTotal: fields.length,
    noLabel,
    h1Count: hs.filter(x => x === 1).length,
    headingSeq: hs.slice(0, 12),
    jump,
    lang: document.documentElement.lang || '',
    title: document.title.slice(0, 60),
    focusableCount: focusables.length,
    smallTargets: (() => {
      const out = [];
      for (const el of focusables) {
        const r = el.getBoundingClientRect();
        if (r.width < 24 || r.height < 24) out.push({ t: (el.textContent || el.tagName).trim().slice(0, 16), w: Math.round(r.width), h: Math.round(r.height) });
      }
      return out.slice(0, 8);
    })(),
  };
})()`

async function a11ySection(cdp, base, tag) {
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
  await coldLoad(cdp, base)
  await sleep(1200)

  for (const v of [
    { path: '/', hash: '#/', name: '首页' },
    { path: '/login', hash: '#/login', name: '登录页' },
  ]) {
    await evaluate(cdp, `location.hash = ${JSON.stringify(v.hash)}`)
    await sleep(1500)
    const r = await evaluate(cdp, A11Y_JS(v.name))
    const p = `${tag} ${v.name}`

    rec(p, '对比度 AA', r.lowContrastCount === 0 ? 'PASS' : 'WARN', r.lowContrastCount ? `${r.lowContrastCount}/${r.textCount} 个文本不达标，最差 ${JSON.stringify(r.lowContrast.slice(0, 5))}` : `检查 ${r.textCount} 个文本节点，背景无法判定的 ${r.unknownBg} 个已跳过`)
    rec(p, '图片 alt', r.imgNoAlt.length === 0 ? 'PASS' : 'FAIL', r.imgTotal ? `共 ${r.imgTotal} 张；缺 alt ${r.imgNoAlt.length} 个 ${JSON.stringify(r.imgNoAlt)}；空 alt（装饰）${r.imgEmptyAlt} 个` : '页面无 img')
    rec(p, '表单标签', r.fieldTotal === 0 ? 'INFO' : r.noLabel.length === 0 ? 'PASS' : 'FAIL', r.fieldTotal ? `${r.fieldTotal} 个控件，无标签 ${r.noLabel.length} 个 ${JSON.stringify(r.noLabel)}` : '页面无表单控件')
    rec(p, '标题层级', r.h1Count === 1 && !r.jump ? 'PASS' : 'WARN', `h1=${r.h1Count} 序列=${JSON.stringify(r.headingSeq)}${r.jump ? ' 跳级 ' + r.jump : ''}`)
    rec(p, '文档语言', r.lang ? 'PASS' : 'FAIL', `lang="${r.lang}"`)
    rec(p, '页面标题', r.title ? 'PASS' : 'FAIL', r.title)
    rec(p, '可聚焦元素', 'INFO', `${r.focusableCount} 个`)
    rec(p, '触控目标 ≥24px', r.smallTargets.length === 0 ? 'PASS' : 'WARN', JSON.stringify(r.smallTargets))
  }

  /* 键盘 Tab 实操：焦点是否真的移动、焦点环是否可见 */
  await evaluate(cdp, `location.hash = '#/'`)
  await sleep(1200)
  await evaluate(cdp, `document.body.focus(); window.scrollTo(0,0)`)
  const trail = []
  for (let i = 0; i < 12; i++) {
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 })
    await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 })
    await sleep(120)
    const f = await evaluate(
      cdp,
      `(() => { const el = document.activeElement; if (!el || el === document.body) return null;
        const cs = getComputedStyle(el);
        const ring = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || cs.boxShadow !== 'none';
        const r = el.getBoundingClientRect();
        return { t: (el.textContent || el.getAttribute('aria-label') || el.tagName).trim().slice(0, 20), ring, inView: r.top >= -2 && r.bottom <= window.innerHeight + 2 }; })()`,
    )
    if (f) trail.push(f)
  }
  const unique = new Set(trail.map((t) => t.t)).size
  const noRing = trail.filter((t) => !t.ring)
  rec(`${tag} 键盘`, 'Tab 能移动焦点', unique >= 3 ? 'PASS' : 'FAIL', `${trail.length} 步 / ${unique} 个不同元素：${JSON.stringify(trail.map((t) => t.t))}`)
  rec(`${tag} 键盘`, '焦点环可见', noRing.length === 0 ? 'PASS' : 'WARN', noRing.length ? `${noRing.length} 个元素无 outline/box-shadow：${JSON.stringify(noRing.map((t) => t.t))}` : '')
  await cdp.send('Emulation.clearDeviceMetricsOverride').catch(() => {})
}

const chrome = launch()
let cdp
const hostTag = (u) => u.replace(/^https?:\/\//, '')
try {
  await browserWs()
  cdp = await newPage()
  /* hook 只挂一次：每次 coldLoad 都挂会让 CLS 重复累加、LCP 被后注册的覆盖 */
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: VITALS_HOOK })

  const bases = [DEV, PROD].filter(Boolean)
  for (const base of bases) {
    const t = `${hostTag(base)} 性能`
    try {
      await perfSection(cdp, base, t)
    } catch (e) {
      rec(t, '执行', 'FAIL', String(e).slice(0, 160))
    }
  }

  /* 响应式/弱网/a11y 只对目标基址跑；给了第二个入参时以它为准（构建产物优先） */
  const main = PROD || DEV
  const mt = hostTag(main)
  try {
    await responsiveSection(cdp, main, mt)
  } catch (e) {
    rec(`${mt} 响应式`, '执行', 'FAIL', String(e).slice(0, 160))
  }
  try {
    await networkSection(cdp, main, mt)
  } catch (e) {
    rec(`${mt} 弱网`, '执行', 'FAIL', String(e).slice(0, 160))
  }
  try {
    await a11ySection(cdp, main, mt)
  } catch (e) {
    rec(`${mt} 可访问性`, '执行', 'FAIL', String(e).slice(0, 160))
  }

  const bad = results.filter((r) => r.level === 'FAIL')
  const warn = results.filter((r) => r.level === 'WARN')
  console.log(`\n合计 ${results.length} 项：PASS ${results.filter((r) => r.level === 'PASS').length} / WARN ${warn.length} / FAIL ${bad.length} / INFO ${results.filter((r) => r.level === 'INFO').length}`)
  if (bad.length) console.log('FAIL 明细：\n' + bad.map((b) => ` - [${b.section}] ${b.name} ${b.detail}`).join('\n'))
  process.exit(bad.length ? 1 : 0)
} catch (e) {
  rec('探针自身', '执行', 'FAIL', e.stack)
  process.exit(1)
} finally {
  if (cdp) await cdp.send('Browser.close').catch(() => {})
  chrome.kill()
}
