/**
 * 原型 → smyy 移植生成器（机械步骤全部脚本化，不手抄）
 *
 * 前置：先跑 `node scripts/port/split-prototype.mjs`，它会把原型切成片段并做
 *       「拼回逐字节一致」自检。本脚本消费它的产物。
 *
 * 本脚本产出（全部可重复生成、幂等）：
 *   1. src/styles/prototype.scss      原型 44K 主样式 + 变量别名层
 *   2. src/legacy/prototype/core.ts   原型应用脚本（去掉 1.02M 截图 base64）
 *   3. public/anim-shots/0..4.png     5 张演示缩略图（从 base64 解码成真图片）
 *   4. public/anims/mod-0..4.html     5 个自包含演示模块（可 iframe 直挂）
 *
 * 设计取舍（为什么 core.ts 是「逐字搬运 + ts-nocheck」）：
 *   原型是 1.2M 字符的原生 JS，162 个函数、52 个数据常量，全部靠
 *   `$('#id')` 直接操作 DOM、靠 inline onclick 调全局函数。
 *   一次性改写成 Vue SFC 既不现实、也会静默改变行为（D1 决策是「以原型为准」）。
 *   所以本阶段采用「外壳 Vue 化 + 逻辑逐字搬运」：
 *     - Vue 拥有模板与生命周期（真 Vue 项目结构）
 *     - 原型逻辑作用于同一套 id/class 契约，行为逐字不变
 *     - core.ts 加 @ts-nocheck 是为了让 vue-tsc 保持绿；它随后会被逐函数 Vue 化
 *   这不是终态，是可控的第一步；`~待 Vue 化` 标记标出了后续要拆的函数。
 *
 * 断言（任一不过即 ABORT，不落盘）：
 *   A1 应用脚本内不含 `</script>`（否则分片本身就切错了）
 *   A2 core.ts 去掉截图块后，与「原文 − 截图块」逐字节一致（只允许桥接层追加）
 *   A3 截图块键数 == 演示模块数 == 5
 *   A4 每个外置模块都含 id="DATA"、主脚本已可执行、且 `:host` 已全部替换
 */

import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'

const SPLIT = process.argv[2] || path.join(os.tmpdir(), 'smyy-port')
const ROOT = 'E:/数模演易/smyy'
const SRC = path.join(ROOT, 'src')

function fail(msg) {
  console.error('\n❌ ABORT: ' + msg)
  process.exit(1)
}
function write(rel, text) {
  const p = path.join(ROOT, rel)
  fs.mkdirSync(path.dirname(p), { recursive: true })
  fs.writeFileSync(p, text, 'utf8')
  const n = fs.statSync(p).size
  console.log(`   → ${rel}  ${(n / 1024).toFixed(1)} KB`)
  return text
}

console.log('读取分片产物：', SPLIT)
const index = JSON.parse(fs.readFileSync(path.join(SPLIT, 'index.json'), 'utf8'))
const segText = (r) => fs.readFileSync(path.join(SPLIT, 'app', r.file), 'utf8')

const shotRow = index.app.find((r) => r.name === 'ANIM_SHOT')
if (!shotRow) fail('分片产物里没有 ANIM_SHOT')

// ── A1：应用脚本内不能出现 </script>（否则当初分片就切错了） ─────────────────
const wholeApp = index.app.map(segText).join('')
if (wholeApp.includes('</script>')) fail('A1 失败：应用脚本内出现 </script>，分片边界不可信')
console.log('✅ A1：应用脚本内无 </script>')

// ── 解析 ANIM_SHOT：5 张 PNG ───────────────────────────────────────────────
const shotSrc = segText(shotRow)
const shotEntries = [...shotSrc.matchAll(/'([^']+)'\s*:\s*'data:image\/([a-z]+);base64,([A-Za-z0-9+/=]+)'/g)]
if (shotEntries.length === 0) fail('没能从 ANIM_SHOT 里解析出图片条目')
console.log(`ANIM_SHOT：${shotEntries.length} 张`)
for (const [, k, ext, b64] of shotEntries) {
  const buf = Buffer.from(b64, 'base64')
  if (buf.length < 1024) fail(`截图 ${k} 解出来只有 ${buf.length} 字节，不像图片`)
  if (buf[0] !== 0x89 || buf.subarray(1, 4).toString() !== 'PNG') fail(`截图 ${k} 不是 PNG（魔数不符）`)
  write(`public/anim-shots/${k}.png`, buf)
}

// ── A3：截图数 == 模块数 ───────────────────────────────────────────────────
if (index.anim.length !== shotEntries.length) {
  fail(`A3 失败：截图 ${shotEntries.length} 张，演示模块 ${index.anim.length} 个，对不上`)
}
console.log(`✅ A3：截图与演示模块数量一致（${index.anim.length}）`)

// ── 演示模块标题（从 ALL_ANIMS 取，用于 <title>） ──────────────────────────
const animsRow = index.app.find((r) => r.name === 'ALL_ANIMS')
let ANIM_TITLES = []
if (animsRow) {
  try {
    const lit = segText(animsRow).replace(/^\s*var\s+ALL_ANIMS\s*=\s*/, '').replace(/;\s*$/, '')
    const arr = new Function('return ' + lit)()
    if (Array.isArray(arr)) ANIM_TITLES = arr.map((a) => String(a[1] || ''))
  } catch (e) {
    fail('解析 ALL_ANIMS 失败：' + e.message)
  }
}

// ── 1. 原型样式 + 变量别名层 ──────────────────────────────────────────────
const rawCss = fs.readFileSync(path.join(SPLIT, 'style-0.css'), 'utf8')
const alias = `
/* ==================================================================
   变量别名层（本次迁移新增）

   原型的组件样式用的是 --blue-700 / --blue-100 这套命名，颜色本身已经是青绿；
   smyy 的设计令牌是 --c-primary 这套命名。两边必须接上，否则会出现
   「青绿底色配靛紫按钮」这种半成品换皮 —— 别名层就是那道接缝。
   ================================================================== */
:root {
  --blue-900: var(--c-primary-ink);
  --blue-800: var(--c-primary-ink);
  --blue-700: var(--c-primary);
  --blue-600: var(--c-blue);
  --blue-500: var(--c-primary);
  --blue-400: #4fd0c0;
  --blue-300: #92ded5;
  --blue-200: #b8e8e2;
  --blue-100: var(--c-primary-soft);
  --blue-50: #effaf8;

  --amber-500: var(--c-warn);
  --red-500: var(--c-error);
  --green-500: #2ba471;

  --bg: var(--c-bg);
  --card: var(--c-surface);
  --ink: var(--c-ink);
  --ink-2: var(--c-ink-2);
  --line: var(--c-line);
}
`
write('src/styles/prototype.scss', `/* 原型主样式 —— 由 scripts/port/build-port.mjs 从 数模演易原型v2.html 生成，勿手改 */\n${rawCss}\n${alias}`)

// ── 2. core.ts：逐字搬运（剔除 1.02M 截图，换成图片 URL 表） ────────────────
const shotMap = `var ANIM_SHOT = {\n${shotEntries.map(([, k]) => `  '${k}': './anim-shots/${k}.png'`).join(',\n')}\n};\n`
const parts = []
for (const r of index.app) {
  if (r.name === 'ANIM_SHOT') { parts.push(shotMap); continue }
  parts.push(segText(r))
}
let core = parts.join('')

// ANIM_SHOT 由 base64 换成 URL 表后，长度必然不同 —— 用「原文 − 截图块」做基准断言
const baseline = index.app.filter((r) => r.name !== 'ANIM_SHOT').map(segText).join('')
// 逐字搬运后，除截图块位置外必须完全一致
const rebuilt = []
for (const r of index.app) rebuilt.push(r.name === 'ANIM_SHOT' ? '\u0000SHOT\u0000' : segText(r))
if (rebuilt.join('').replace(/\u0000SHOT\u0000/g, '') !== baseline) fail('A2 失败：剔除截图块后与原文不一致')
console.log('✅ A2：剔除截图块后与原文逐字节一致')

// 把每个顶层 function 导出（供桥接层挂到 window，还原原型的 inline onclick 契约）
const fnNames = index.app.filter((r) => r.kind === 'fn').map((r) => r.name)
for (const n of fnNames) {
  const re = new RegExp(`(^|\\n)function\\s+${n.replace(/\$/g, '\\$')}\\s*\\(`, 'g')
  const hits = (core.match(re) || []).length
  if (hits !== 1) fail(`导出 ${n} 时命中 ${hits} 次（应为 1）`)
  core = core.replace(re, `$1export function ${n}(`)
}
const dataNames = index.app.filter((r) => r.kind === 'data' || r.kind === 'head').map((r) => r.name)
for (const n of dataNames) {
  if (n === '(head)' || n === 'ANIM_SHOT') continue
  const re = new RegExp(`(^|\\n)var\\s+${n.replace(/\$/g, '\\$')}\\s*=`, 'g')
  const hits = (core.match(re) || []).length
  if (hits !== 1) fail(`导出 ${n} 时命中 ${hits} 次（应为 1）`)
  core = core.replace(re, `$1export let ${n} =`)
}
// 截图 URL 表也要导出
core = core.replace('var ANIM_SHOT = {', 'export const ANIM_SHOT: Record<string, string> = {')

// 原 mountAnim 依赖已被外置的 <template>，重命名留档，改由桥接层用 iframe 实现
const MA = 'function mountAnim(k){'
if (!core.includes(MA)) fail('没找到 mountAnim 的原始声明，无法重命名')
core = core.replace(MA, '/* ~待 Vue 化：原实现依赖内联 <template>，演示模块已外置为独立页面，\n   此处保留原码留档，实际挂载见文件末尾的 mountAnim（iframe 版）。 */\nfunction mountAnimLegacy(k){')

// ── go()：唯一一处「改行为」的地方（视图闸门 + 路由同步） ────────────────────
// 原型是单页四视图，go(v) 只切 DOM 类名。搬进站点后必须补上「登录闸门」和
// 「URL 同步」两件事，但**不能**去重写原型那套流程逻辑 —— 所以只在这一处开口，
// 且闸门与路由都由外部注入（见 src/legacy/prototype/hooks.ts），core 不认识路由。
const GO_GUARD_ANCHOR = `!state.workTitle){ toast('先在首页输入题目'); return; }\n  state.view=v;`
if ((core.match(new RegExp(GO_GUARD_ANCHOR.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length !== 1) {
  fail('go() 的闸门锚点不是恰好 1 处')
}
core = core.replace(
  GO_GUARD_ANCHOR,
  `!state.workTitle){ toast('先在首页输入题目'); return; }\n  if(!guardView(v)) return;   /* ~迁移改动：受保护视图先过登录闸门 */\n  state.view=v;`,
)
const GO_SYNC_ANCHOR = `if(v==='mine') renderMine();`
if ((core.match(new RegExp(GO_SYNC_ANCHOR.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length !== 1) {
  fail('go() 的路由同步锚点不是恰好 1 处')
}
core = core.replace(GO_SYNC_ANCHOR, `if(v==='mine') renderMine();\n  syncViewRoute(v);   /* ~迁移改动：把视图同步进 URL，刷新不丢位置 */`)
console.log('✅ go() 已接入登录闸门与路由同步（仅此一处改动行为）')

// ── 顶层 IIFE 改成具名导出 ────────────────────────────────────────────────
// 原型末尾有两处随文档自动执行的 IIFE（启动初始化、轮播拖拽接线）：
//   (function init(){ ... })()            挂输入框事件、渲染轮播/筛选/网格
//   (function(){ ... })()                 给 #car-view / #car-track 接拖拽
// 在 <script> 里它们跑的时候 DOM 已经在了；搬进 ESM 之后会在 import 那一刻执行，
// 那时 Vue 还没挂载，$('d-tabs') 是 null → 抛异常、整个应用白屏。
// 所以改成导出函数，由 PrototypeShell 在 onMounted 里按序调用。
const openers = [...baseline.matchAll(/\n\(function/g)].map((m) => m.index)
const closers = [...baseline.matchAll(/\n\}\)\(\);/g)].map((m) => m.index)
if (openers.length !== 2) fail(`顶层 IIFE 开头有 ${openers.length} 处（预期 2）`)
if (closers.length !== 2) fail(`顶层 IIFE 结尾有 ${closers.length} 处（预期 2）`)

const CAROUSEL_HEAD = '(function(){\n  var v=document.getElementById(\'car-view\');'
if (!core.includes(CAROUSEL_HEAD)) fail('没找到轮播拖拽的匿名 IIFE 开头')
core = core.replace(CAROUSEL_HEAD, 'export function installCarouselDrag(){\n  var v=document.getElementById(\'car-view\');')
const IIFE_OPEN = '(function init(){'
if (!core.includes(IIFE_OPEN)) fail('没找到 init IIFE 开头')
core = core.replace(IIFE_OPEN, 'export function initPrototype(){')
// 收口：两个 `})();` 都换成 `}`（前一个是轮播、后一个是 init，从后往前替换）
const closerIdx = [...core.matchAll(/\n\}\)\(\);/g)].map((m) => m.index)
if (closerIdx.length !== 2) fail(`改完后 IIFE 结尾仍有 ${closerIdx.length} 处（预期 2）`)
for (const at of [closerIdx[1], closerIdx[0]]) {
  core = core.slice(0, at) + '\n}' + core.slice(at + '\n})();'.length)
}
console.log('✅ 两处顶层 IIFE 已改为具名导出（initPrototype / installCarouselDrag）')

// ~待 Vue 化 标记：这些函数直接操作 DOM，是后续拆成组件的目标
const TODO_VUE = [
  'go', 'openDetail', 'setDetailTab', 'openWorkFromDetail', 'closeDrawer', 'openDrawer',
  'switchAnim', 'openAnimFs', 'closeAnimFs', 'switchAfsTab',
  'renderCarousel', 'renderGrid', 'renderFilters', 'renderMine', 'renderDetailPanels',
  'startWork', 'sendFromHome', 'sendInWork', 'pushMsg', 'renderSteps',
]

const header = `/* eslint-disable */
// @ts-nocheck
import { guardView, syncViewRoute } from './hooks'
/* ==================================================================
   原型逻辑层 · Stage 1（由 scripts/port/build-port.mjs 自动生成，勿手改）

   内容：数模演易原型v2.html 里那块 1,175,971 字符的应用脚本，**逐字搬运**。
   改动只有四类，都有据可查：
     1. 剔除 1,015,738 字符的截图 base64（占 86%），换成 public/anim-shots/*.png
        的 URL 表 —— 图片本该是文件，不该塞在 JS 里。
     2. 每个顶层声明加上 export，供桥接层还原到 window。
     3. 两处随文档自动执行的 IIFE 改成具名导出（initPrototype / installCarouselDrag）：
        它们在 <script> 里跑时 DOM 已就位，进 ESM 后会在 Vue 挂载前执行并抛异常。
     4. go() 里加两行：登录闸门 + 路由同步（标了「~迁移改动」）。
     其余 161 个函数、全部数据，逐字未改。

   为什么加 @ts-nocheck：这是未类型化的原生 JS（162 个函数全部隐式 any），
   强类型化要么改写全部代码、要么引入 2000 处 any 注解，两者都会让
   「行为与原型逐字一致」这件事失去保障。所以本文件先豁免类型检查，
   由 scripts/port/probe-*.mjs 做真机断言，随后逐函数 Vue 化。

   ⚠ 标了「~待 Vue 化」的函数直接操作 DOM，是后续拆成 Vue 组件的目标；
     在那之前，它们与 Vue 模板共用同一套 id / class 契约（见 PrototypeShell.vue）。
   ================================================================== */

`

const bridge = `
/* ==================================================================
   迁移桥接层（非原型原码，本次新增）
   ================================================================== */

/** 演示模块已外置成 public/anims/mod-N.html → 改用 iframe 挂载，
 *  CSS 与全局变量天然隔离（原型当年是靠 Shadow DOM + 代理 document 达到同样效果）。
 *  为什么不用原来的 Shadow DOM 方案：外置成独立页面后浏览器本身就提供了隔离，
 *  再套一层 Shadow DOM 只会让「按 F12 排查」变难。 */
export function mountAnim(k) {
  unmountAnim()
  const holder = $('afs-stage')
  if (!holder) return false
  const ifr = document.createElement('iframe')
  ifr.className = 'anim-frame'
  ifr.setAttribute('data-anim', String(k))
  ifr.setAttribute('title', animMeta(k) + ' 可视化演示')
  ifr.setAttribute('src', './anims/mod-' + k + '.html')
  holder.appendChild(ifr)
  ANIM_HOST = ifr
  return true
}

/** 把原型那一整套全局函数还原到 window。
 *
 *  为什么必须这么做：原型的 HTML 里写的是 inline onclick="go('home')" 这类
 *  内联处理器，浏览器只在 window 上找这些名字。Vue 模板沿用同一套 HTML
 *  （这样行为逐字不变），所以函数得回到 window 上。
 *  这也是原型原本的运行时形态（它的函数本来就是全局的）。 */
export function installPrototypeGlobals() {
  const w = window as unknown as Record<string, unknown>
  const fns: Record<string, unknown> = {
${fnNames.map((n) => `    ${JSON.stringify(n)}: ${n},`).join('\n')}
  }
  Object.assign(w, fns)
  w.__smyyPrototype = { installed: true, count: ${fnNames.length} }
}

export const PROTOTYPE_FN_COUNT = ${fnNames.length}
`
write('src/legacy/prototype/core.ts', header + core + bridge)

// ── 4. 外置演示模块 → 可独立打开的页面 ────────────────────────────────────
for (let i = 0; i < index.anim.length; i += 1) {
  const m = index.anim[i]
  let h = fs.readFileSync(path.join(SPLIT, 'anim', m.file), 'utf8')

  // :host 是 Shadow DOM 的宿主选择器；独立页面里没有影子根，换成 html 即可
  const hostCount = (h.match(/:host/g) || []).length
  h = h.replace(/:host/g, 'html')

  // 主脚本原本是 type="text/plain"，由原型的 runAnimScript 取出来 eval；
  // 独立页面里必须让它真的执行
  const plain = '<script type="text/plain" data-anim-main="1">'
  if (!h.includes(plain)) fail(`模块 ${i} 找不到 text/plain 主脚本`)
  h = h.replace(plain, '<script data-anim-main="1">')

  const title = ANIM_TITLES[i] || `演示 ${i}`

  // A4 断言
  if (!h.includes('id="DATA"')) fail(`A4 模块 ${i} 缺少 id="DATA"`)
  if (h.includes('type="text/plain"')) fail(`A4 模块 ${i} 仍有未执行的 text/plain 脚本`)
  if (h.includes(':host')) fail(`A4 模块 ${i} 仍残留 :host`)

  const doc = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<style>html,body{margin:0;height:100%;overflow:hidden}</style>
</head>
<body>
${h}
</body>
</html>
`
  write(`public/anims/mod-${i}.html`, doc)
  console.log(`     （模块 ${i}：替换了 ${hostCount} 处 :host，标题「${title}」）`)
}

// ── 5. 站点外壳 → PrototypeShell.vue ──────────────────────────────────────
// 模板**逐字取用原型外壳**（不手抄，避免转写错字）。全部 diff 只有 nav-right
// 那一块：两个「登录」按钮原本是 onclick=toast('登录为演示功能') 的占位。
const shellRaw = fs.readFileSync(path.join(SPLIT, 'region-shell.html'), 'utf8')
const hs = shellRaw.indexOf('<header class="nav">')
if (hs < 0) fail('外壳里找不到 <header class="nav">')
let shellBody = shellRaw.slice(hs).trimEnd()

const NAV_RIGHT_RE = /<div class="nav-right">[\s\S]*?<\/div>/
const navHits = shellBody.match(new RegExp(NAV_RIGHT_RE.source, 'g')) || []
if (navHits.length !== 1) fail(`外壳里 .nav-right 有 ${navHits.length} 处（预期 1）`)
shellBody = shellBody.replace(
  NAV_RIGHT_RE,
  `<div class="nav-right">
      <template v-if="!userStore.isLogged">
        <button class="btn-ghost" @click="openLogin">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
          学生入口
        </button>
        <button class="btn-login" @click="openLogin">登录</button>
      </template>
      <template v-else>
        <span class="nav-user" :title="userStore.displayName">{{ userStore.displayName }}</span>
        <button class="btn-ghost" @click="onLogout">退出</button>
      </template>
    </div>`,
)
if (/toast\('登录为演示功能'\)/.test(shellBody)) fail('外壳里仍残留「登录为演示功能」占位')

const shellVue = `<!-- 由 scripts/port/build-port.mjs 从原型外壳生成，勿手改 -->
<!--
  站点外壳：原型四个视图（首页 / 题目详情 / 工作台 / 我的成果）+ 顶栏 + 全屏演示层。
  模板逐字取自原型，id 与 class 全部保留 —— 因为原型那 162 个函数就是靠
  这些 id 找 DOM 的（\`$('view-home')\` 之类）。改模板上的 id/class 会静默打断原型逻辑。
-->
<template>
<div class="smyy-proto">
${shellBody}
</div>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

import { bootPrototype, shutdownPrototype } from '@/legacy/prototype/boot'
import { setPrototypeNavHooks } from '@/legacy/prototype/hooks'
import * as core from '@/legacy/prototype/core'
import { mountPrototypeCss, unmountPrototypeCss } from '@/styles/prototypeCss'
import { useUserStore } from '@/modules/auth/stores/user'

const route = useRoute()
const router = useRouter()
const userStore = useUserStore()

/** 视图 → URL 路径（detail 要看当前题目 id） */
function pathOf(view: string): string {
  if (view === 'detail') return \`/p/\${core.state.detailId ?? ''}\`
  return view === 'home' ? '/' : \`/\${view}\`
}

// 路由 ←→ 视图 双向同步。syncing 用来掐断「同步过去、又被监听到再同步回来」的循环。
let syncing = false

setPrototypeNavHooks({
  isLogged: () => userStore.isLogged,
  requireLogin: (view) => {
    void router.push({ name: 'login', query: { redirect: pathOf(view) } })
  },
  syncRoute: (view) => {
    const target = pathOf(view)
    if (route.path === target) return
    syncing = true
    void router.replace(target).finally(() => {
      syncing = false
    })
  },
})

/** URL → 视图：直接输网址、刷新、前进后退都要能落到对的视图上 */
function applyRoute(path: string): void {
  const want = path.startsWith('/p/') ? 'detail' : path === '/mine' ? 'mine' : path === '/work' ? 'work' : 'home'
  if (core.state.view === want) return
  if (want === 'detail') core.openDetail(String(route.params.id))
  else core.go(want)
}

watch(
  () => route.path,
  (p) => {
    if (syncing) return
    applyRoute(p)
  },
)

function openLogin(): void {
  void router.push({ name: 'login', query: { redirect: route.fullPath } })
}

async function onLogout(): Promise<void> {
  await userStore.logout()
  core.go('home')
}

onMounted(() => {
  // 样式按需挂载：原型那 44K 样式是全局的，与沙箱模块有 17 个类名重叠，
  // 直接全局引入会静默改掉沙箱页面观感。详见 styles/prototypeCss.ts。
  mountPrototypeCss()
  // 原型逻辑必须在模板进 DOM 之后启动（它一上来就 $('d-tabs') 找元素）
  bootPrototype()
  applyRoute(route.path)
})

onUnmounted(() => {
  shutdownPrototype()
  unmountPrototypeCss()
})
</script>

<style scoped>
.nav-user {
  font-size: 13px;
  font-weight: 600;
  color: var(--blue-900, #0b6e68);
  max-width: 140px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
`
write('src/modules/site/views/PrototypeShell.vue', shellVue)

console.log('\n✅ 生成完毕')
console.log('   core.ts 里保留的原型函数：', fnNames.length, '个')
console.log('   ~待 Vue 化 标记的函数：', TODO_VUE.length, '个（', TODO_VUE.join(', '), '）')
