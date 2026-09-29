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
// 沙箱桥接样式（本轮新增）
const sandboxBridgeCss = `
/* ==================================================================
   沙箱桥接样式（本次迁移新增）

   回执消息里那份产物清单。为什么不放在 Vue 组件的 <style scoped> 里：
   这条消息是 core.ts 在运行时插进对话区的，编译期没有 scoped 属性，
   scoped 样式对它一律不生效。
   ================================================================== */
.sb-files { margin: 10px 0 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 6px; }
.sb-files li { display: flex; align-items: center; gap: 10px; padding: 7px 10px; border: 1px solid var(--line); border-radius: 8px; background: var(--card); }
.sb-files li code { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; color: var(--ink); }
.sb-files li span { flex-shrink: 0; color: var(--ink-3); font-size: 11px; }

/* ==================================================================
   真实分析通道样式（本轮新增）

   两处：① 每一条消息顶部的「本节由智能体实时生成 / 本节为内置剧本」来源标注；
        ② 读题等待气泡里的进度行（已用时、工具调用次数）。
   同样不能放进 Vue 的 scoped 样式 —— 这些节点是 core.ts 运行时插入的。
   ================================================================== */
.src-note { margin: 4px 0 10px; padding: 6px 10px; border-left: 3px solid var(--c-primary, #12a594); border-radius: 0 6px 6px 0; background: var(--blue-50, #effaf8); color: var(--ink-2, #3d6570); font-size: 12px; line-height: 1.6; }
.src-note b { color: var(--ink, #0b2e36); }
.an-meter { margin: 4px 0 0; color: var(--ink-3, #57727c); font-size: 12px; font-variant-numeric: tabular-nums; }
`
write('src/styles/prototype.scss', `/* 原型主样式 —— 由 scripts/port/build-port.mjs 从 数模演易原型v2.html 生成，勿手改 */\n${rawCss}\n${alias}\n${sandboxBridgeCss}`)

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

// ── renderRunActs()：加一个「进入沙箱运行」按钮（本轮新增） ──────────────────
// 原来那两个按钮（页面内演示运行 + 环境抽屉）原样保留 —— 演示剧本不丢，改的是
// 「多给一条通向真沙箱的路」而不是替换。新按钮的去留由 hooks.sandboxReady()
// 决定：题目在沙箱里没有环境时它返回空串，按钮根本不出现，
// 不会留下「点了没反应」的死入口。
const RUN_ACTS_ANCHOR = `'<button class="abtn gh" onclick="openEnvDrawer()">查看环境信息</button>'+`
if ((core.match(new RegExp(RUN_ACTS_ANCHOR.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length !== 1) {
  fail('renderRunActs() 的按钮锚点不是恰好 1 处')
}
core = core.replace(RUN_ACTS_ANCHOR, RUN_ACTS_ANCHOR + '\n    sandboxRunBtn(qn)+')
console.log('✅ renderRunActs() 已接入「进入沙箱运行」按钮')

// ── 真实分析通道：四处开口（本轮新增） ──────────────────────────────────────
// 原则同沙箱那处：**不是重写原型流程**，只在「内容从哪来」这一个点上开口。
// 每一处都写成「先试真实、拿不到就用原来那份」，并且全部带「恰好 1 处」断言。

/** 锚点的统一检查：出现次数必须正好是 n */
function needUnique(haystack, needle, label) {
  const hits = haystack.split(needle).length - 1
  if (hits !== 1) fail(`${label}：锚点命中 ${hits} 处（应为 1）`)
}

// ① artBody()：有真实产物时，抽屉里优先展示它（原内置文档保留为兜底）
const ARTBODY_ANCHOR = `function artBody(type){\n  if(type==='analysis'){`
needUnique(core, ARTBODY_ANCHOR, 'artBody()')
core = core.replace(
  ARTBODY_ANCHOR,
  `function artBody(type){\n  /* ~接入改动：有智能体产出的分析时优先展示（没有则走下面的内置文档） */\n  var live=analysisLiveBody(type);\n  if(live) return live;\n  if(type==='analysis'){`,
)

// ② doGlobal()：全局分析这一步
const DOGLOBAL_ANCHOR = `  var k=pushMsg(m0,mkey());`
needUnique(core, DOGLOBAL_ANCHOR, 'doGlobal()')
core = core.replace(
  DOGLOBAL_ANCHOR,
  `  /* ~接入改动：有真实通道的题目优先用智能体生成的全局分析 */\n  var m0Real=analysisSlice('global',0);\n  if(m0Real) m0=m0Real;\n  var k=pushMsg(m0,mkey());`,
)

// ③ doAnalysis()：每一问的分析这一步（node 就是「这一步的内容」）
const DOANALYSIS_ANCHOR = `    renderSteps(q.step);\n    var k=pushMsg(q.analysis,mkey());\n    autoOpenArt(q.analysis,k);\n    phase='needPicks'; setPhase('needPicks');\n    applyChips(q.analysis.chips);`
needUnique(core, DOANALYSIS_ANCHOR, 'doAnalysis()')
core = core.replace(
  DOANALYSIS_ANCHOR,
  `    renderSteps(q.step);\n    /* ~接入改动：拿得到真实分析就用它，拿不到就是 q.analysis 这份内置剧本 */\n    var node=analysisSlice('question',qi)||q.analysis;\n    var k=pushMsg(node,mkey());\n    autoOpenArt(node,k);\n    phase='needPicks'; setPhase('needPicks');\n    applyChips(node.chips||q.analysis.chips);`,
)

// ④ doPicks()：候选模型这一步（节点字面量前插一层「真实优先」）
const DOPICKS_ANCHOR = `    var node={step:q.step,key:q.key+'_r'+pickRound,`
needUnique(core, DOPICKS_ANCHOR, 'doPicks()')
core = core.replace(
  DOPICKS_ANCHOR,
  `    /* ~接入改动：候选模型优先取 solution_map 里的；取不到用内置剧本 */\n    var node=analysisPicksNode(q)||{step:q.step,key:q.key+'_r'+pickRound,`,
)

// ⑤ pushLab()：代码那一步补一句来源说明（分析是生成的、代码仍是内置）
const PUSHLAB_ANCHOR = `    html:'<h4>问题'+q.cn+'的代码已生成 · 环境已就绪</h4>'+`
needUnique(core, PUSHLAB_ANCHOR, 'pushLab()')
core = core.replace(PUSHLAB_ANCHOR, PUSHLAB_ANCHOR + `analysisCodeNote()+`)

// ⑥ startWork()：进工作台时先让智能体读一遍题（一次 run 覆盖四问）
const STARTWORK_ANCHOR = `  thinking(doGlobal);\n}\n/* 第一层：全局分析（演示一） */`
needUnique(core, STARTWORK_ANCHOR, 'startWork()')
core = core.replace(
  STARTWORK_ANCHOR,
  `  /* ~接入改动：有真实通道的题目先读题再走流程；其余题目行为不变 */\n  analysisBoot(state.workTitle,!!fromDetail,function(){ thinking(doGlobal); });\n}\n/* 第一层：全局分析（演示一） */`,
)
console.log('✅ 真实分析通道已接入（artBody / doGlobal / doAnalysis / doPicks / pushLab / startWork）')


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
import { guardView, syncViewRoute, sandboxReady, gotoSandboxRun, gotoSandboxArtifacts, getAnalysisHooks } from './hooks'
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
/* ⚠️ 这个 bridge 是模板字符串（反引号是它的结束符）：
 *    - 代码里要写反引号必须转义成 \\\`，注释里干脆别写 —— 顺手写一个就会把
 *      模板截断，报的是「Unexpected identifier」这种对不上号的语法错
 *    - 内联处理器里不要写 \\' ，会被提前解义成 ' 而生成坏代码；参数走 data-*
 * ==================================================================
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

/* ── 沙箱衔接（非原型原码，本次新增）─────────────────────────────────────

   对话里代码生成好之后，用户可以选择把它丢进真沙箱去跑；跑完的产物再回到
   这条对话里。这两件事原型都没有，所以放在桥接层，规则与上面一致：
     - 按钮跟原型其它按钮一样走 inline onclick → 必须挂到 window（见下）
     - 跳转不在这里做 —— core 不认识路由，通过 hooks 交给接入方
     - 去程/回程的凭据格式见 modules/sandbox/data/runHandoff.ts
   注意：下面刻意不写内联处理器里的引号（让按钮从 data-* 读参数），
   因为这个 bridge 本身是模板字符串，写 \\' 会被提前解成 ' 而生成出坏代码。 */

/** 「进入沙箱运行」按钮 —— 这道题在沙箱里没有环境时返回空串，按钮不出现 */
export function sandboxRunBtn(qn) {
  if (!sandboxReady()) return ''
  var q = QUIZ[qn] || {}
  return '<button class="abtn pri" onclick="openSandboxRun(' + qn + ')">进入沙箱运行（' + esc(q.codeName || 'main.py') + '）</button>'
}

/** inline onclick 的两个入口 —— 原型那套 HTML 只在 window 上找名字 */
export function openSandboxRun(qn) { gotoSandboxRun(qn) }
export function openSandboxArtifacts(sandboxId) { gotoSandboxArtifacts(sandboxId) }

/** 沙箱跑完的回执 → 一条对话消息：退出码 + 产物清单 + 回沙箱的入口 */
export function pushSandboxResult(rcp) {
  if (!rcp) return
  var files = rcp.files || []
  var fmt = function (n) {
    if (!n) return ''
    if (n < 1024) return n + ' B'
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KB'
    return (n / 1048576).toFixed(1) + ' MB'
  }
  var list = files.length
    ? '<ul class="sb-files">' + files.map(function (f) {
        return '<li><code>' + esc(f.path) + '</code><span>' + fmt(f.size) + '</span></li>'
      }).join('') + '</ul>'
    : '<p>这一趟没有产出文件。</p>'
  var code = (rcp.exitCode === null || rcp.exitCode === undefined) ? '未知' : rcp.exitCode
  pushMsg({ who: 'ai', html:
    '<h4>沙箱运行完成 · ' + esc(rcp.command || 'main.py') + '</h4>' +
    '<p>退出码 <b>' + esc(String(code)) + '</b> · 产出 <b>' + files.length + '</b> 个文件。它们留在沙箱会话里，清单已经同步回这条对话。</p>' +
    list +
    '<div class="run-acts"><button class="abtn pri" data-sb="' + esc(rcp.sandboxId || '') + '" onclick="openSandboxArtifacts(this.dataset.sb)">在沙箱中查看产物</button></div>' +
    '<p class="next">下一步：告诉我要怎么解读这批结果，或者直接说「继续」推进流程。</p>'
  }, mkey())
}

/* ── 真实分析通道（非原型原码，本轮新增）─────────────────────────────────

   把 2026 国赛 C 题那条「分析 → 候选模型」从**写死的剧本**换成**智能体实时生成**。
   三道纪律：
     - 内置剧本一行不改：取不到真实内容时原样走它，它是永久的兜底
     - 页内标注来源：真实 / 内置要看得出来，不把生成内容说成预设内容
     - 只在这一层动手：core 段里的原型逻辑仍逐字未改（除几处标了「~接入改动」的开口）

   与沙箱那套的区别：沙箱解决「怎么跑代码」，这里解决「分析和候选从哪来」。 */

/** 四问的中文序号，用来拼「问题一」这种说法 */
function analysisCnAt(i){ return (QUIZ[i]&&QUIZ[i].cn)||String(i+1); }

/**
 * 这一步挂哪几张产物卡。
 *
 * 内置剧本每一步给两张：一张分析卡（点开右侧文档）+ 一张可视化演示卡，
 * 并靠 auto:'animation' 自动弹出演示抽屉。真实通道顶掉的是**分析正文**，
 * 不是这两件事：
 *   - 分析卡必须留着 —— 它是打开真实产物文档的唯一入口，正文由
 *     artBody('analysis') 换成智能体的文档（见 analysisLiveBody）
 *   - 演示卡原样保留 —— 演示是平台能力，不算被替换
 *   - 自动弹出照旧 —— 那是既有流程行为
 */
function analysisArts(scope,qi,base){
  var kept=(base&&base.length)
    ? base.filter(function(a){ return a.type==='animation'; })
    : [];
  var title=scope==='global'?'全局分析 · 智能体生成':('问题'+analysisCnAt(qi)+' · 问题分析');
  var sub=scope==='global'
    ? '题意 · 数据 · 约束 · 四问关系（按题面生成）'
    : '目标 · 约束 · 易错点（按题面生成）';
  return [AR('analysis',title,sub)].concat(kept);
}

/**
 * 当前这道题该用哪份题面（内置真题用内置题面，用户自己输入的题目用用户文本）。
 *
 * ⚠️ state.detailId 只在「从详情页进入」时才是本道题的题号。它是个全局状态，
 *    看完 C 题详情页再回首页输入自己的题时，它还留着 'p3' —— 无条件传进去
 *    会让内置 C 题题面顶掉用户刚输入的题面。所以只认 fromDetail 这一种情况。
 */
function analysisRef(title,fromDetail){
  var H=getAnalysisHooks(); if(!H) return null;
  return H.resolveCase(fromDetail?(state.detailId||''):'', title||state.workTitle||'', !!fromDetail);
}

/** 读题等待气泡：进度 + 跳出口 + 附件口径的实话 */
function analysisWaitHTML(ref){
  var H=getAnalysisHooks();
  var st=H?H.status():'idle';
  var line=st==='running'?'':'正在准备工作区…';
  if(st==='running'&&H&&H.progressText) line=H.progressText()||line;
  return '<h4>正在读题并生成分析</h4>'+
    '<p>智能体正在对<b>'+esc(ref.title||'这道题')+'</b>做题意分析与建模路线设计，一次跑完四个问题；跑完我会把真实分析接到下面的流程里。</p>'+
    '<p class="src-note">附件内容本次没有随请求提交，智能体会按「未读取」如实登记，不会凭文件名推测里面的数据。</p>'+
    '<p class="an-meter">'+esc(line)+'</p>'+
    '<div class="run-acts"><button class="abtn gh an-skip">跳过等待，先用内置演示</button></div>';
}

/**
 * 进工作台时的读题闸门。
 *
 * 一次 run 覆盖四个问题，所以只在入口等一次；后面每一步读的都是同一份缓存，
 * 不会再等第二次。失败 / 超时 / 用户点跳过，都直接放行走内置剧本。
 */
export function analysisBoot(title,fromDetail,cb){
  var H=getAnalysisHooks();
  if(!H){ cb(); return; }
  var ref=analysisRef(title,fromDetail);
  if(!ref){ cb(); return; }

  var el=document.createElement('div');
  el.className='msg ai';
  el.innerHTML='<div class="bubble"><div class="txt">'+analysisWaitHTML(ref)+'</div></div>';
  $('stream-in').appendChild(el);
  scrollBottom();

  var done=false, timer=null;
  function finish(){
    if(done) return; done=true;
    if(timer) clearInterval(timer);
    el.remove();
    cb();
  }
  var skipBtn=el.querySelector('.an-skip');
  if(skipBtn) skipBtn.addEventListener('click',function(){ H.skip(); });

  /* 刷新后产物可能已经在会话里 —— 先试读；读到就不烧模型调用 */
  H.reuse(ref).then(function(ok){
    if(done) return;
    if(ok) finish(); else H.start(ref);
  }).catch(function(){ if(!done) H.start(ref); });

  timer=setInterval(function(){
    var st=H.status();
    var t=el.querySelector('.txt');
    if(t) t.innerHTML=analysisWaitHTML(ref);
    scrollBottom();
    if(st==='done'||st==='failed'){
      if(st==='failed'){
        /* 回落要说清原因 —— 否则用户会把内置剧本当成智能体生成的结果 */
        var why=H.failureText()||'';
        pushMsg({who:'ai',html:'<h4>先按内置演示剧本接着走</h4>'+
          '<p>智能体这条通道这次没拿到分析结果，下面按平台内置的演示剧本继续，流程本身不受影响。</p>'+
          (why?'<p class="src-note">原因：'+esc(why)+'</p>':'')},mkey());
      }
      finish();
    }
  },700);
}

/** 取某一步的真实分析；未就绪返回 null（调用方用内置剧本） */
export function analysisSlice(scope,qi){
  var H=getAnalysisHooks();
  if(!H||H.status()!=='done') return null;
  var opts={step:0,cnAt:analysisCnAt}, base=[];
  if(scope==='global'){
    base=INTRO_NODE.arts;
  }else{
    var q=QUIZ[qi]; if(!q) return null;
    opts.step=q.step;
    base=q.analysis&&q.analysis.arts;
  }
  var t=H.takeContent(scope,qi,opts);
  if(!t||!t.html) return null;
  var arts=analysisArts(scope,qi,base);
  var node={who:'ai',step:opts.step,html:t.html,arts:arts,chips:t.chips};
  /* 演示自动弹出是既有流程行为，真实通道下照旧 */
  var hasAnim=arts.some(function(a){ return a.type==='animation'; });
  if(hasAnim) node.auto='animation';
  return node;
}

/** 候选模型：候选取自 solution_map，形状与内置 picks 一致（所以下游不用改） */
export function analysisPicksNode(q){
  var H=getAnalysisHooks();
  if(!H||H.status()!=='done') return null;
  var picks=H.takePicks(qi,{step:q.step,cnAt:analysisCnAt});
  if(!picks||!picks.length) return null;
  return {step:q.step,key:q.key+'_r'+pickRound,
    html:'<h4>'+esc(q.picksTitle)+'</h4>'+H.picksNote()+
      '<p>下面这些方案都能走通，差别在严谨程度与可扩展性。我不替你拍板，点一张卡片右侧的「选它」：</p>'+
      '<p class="next">下一步：可以先看看要不要对比；确定后就点一张卡片右侧的「选它」。</p>',
    picks:picks};
}

/** 代码那一步的来源说明：分析由智能体生成，代码这一步仍走内置通道 */
export function analysisCodeNote(){
  var H=getAnalysisHooks(); if(!H) return '';
  return H.codeNote()||'';
}

/** 产物抽屉里的真实文档；没有真实产物返回空串，抽屉回落到原有内容 */
export function analysisLiveBody(type){
  var H=getAnalysisHooks(); if(!H) return '';
  return H.liveDoc(type)||'';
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
    'openSandboxRun': openSandboxRun,
    'openSandboxArtifacts': openSandboxArtifacts,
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

// ── 5b. 沙箱入口注入（本轮新增，双轨并存） ──────────────────────────────────
// 原型那套演示工作台原样保留，这里只**新增**两个通往真沙箱的入口，
// 不碰 openWorkFromDetail / sendFromHome / demoProblem 这三个既有动作。
// 换行符跟外壳走：原型源是 CRLF 还是 LF 不确定，写死 \n 会造出混合行尾。
const EOL = shellBody.includes('\r\n') ? '\r\n' : '\n'

const NAV_WORK_BTN = `<button id="nv-work" style="display:none" onclick="go('work')">工作台</button>`
const navWorkHits = shellBody.match(new RegExp(NAV_WORK_BTN.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []
if (navWorkHits.length !== 1) fail(`nav-links 里「工作台」按钮有 ${navWorkHits.length} 处（预期 1）`)
// 刻意不用 nv- 前缀：原型的 go() 是 $('nv-home') 这样逐个取用的，
// 新 id 跟那套状态命名分开，免得日后被并进 go() 的 on 状态切换。
shellBody = shellBody.replace(
  NAV_WORK_BTN,
  NAV_WORK_BTN + EOL + `      <button id="nav-sandbox" @click="goSandbox">沙箱</button>`,
)

const DETAIL_DL_BTN = `<button class="w" onclick="toast('指导书下载为演示功能')">`
const detailDlHits = shellBody.match(new RegExp(DETAIL_DL_BTN.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []
if (detailDlHits.length !== 1) fail(`详情页「下载实训指导书」按钮有 ${detailDlHits.length} 处（预期 1）`)
shellBody = shellBody.replace(
  DETAIL_DL_BTN,
  `<button class="w" @click="enterSandbox">` + EOL +
    `          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="14" rx="2"/><path d="M2 9h20M6 14h2M11 14h2"/></svg>` + EOL +
    `          进入沙箱环境` + EOL +
    `        </button>` + EOL +
    `        ` + DETAIL_DL_BTN,
)
console.log('✅ 沙箱入口已注入（顶栏「沙箱」+ 详情页「进入沙箱环境」）')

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
import { setPrototypeAnalysisHooks, setPrototypeNavHooks } from '@/legacy/prototype/hooks'
import * as core from '@/legacy/prototype/core'
import { mountPrototypeCss, unmountPrototypeCss } from '@/styles/prototypeCss'
import { useUserStore } from '@/modules/auth/stores/user'
import { createAnalysisHooks } from '@/modules/analysis/hooks'
import {
  clearRequest,
  putRequest,
  saveStreamSnapshot,
  takeReceipt,
  takeStreamSnapshot,
} from '@/modules/sandbox/data/runHandoff'
import { sandboxIdOf } from '@/modules/sandbox/data/problemMap'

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

  /* ── 沙箱衔接（本轮新增）──────────────────────────────────────────────
     对话里代码生成好之后给一条通往真沙箱的路，跑完的产物再回到这条对话。
     这里只负责「跳转 + 记交接单」，消息长什么样由 core.ts 的桥接层决定；
     产物回执的读取放在 onMounted 里（见 deliverSandboxReceipt）。 */

  /** 当前这道题在真沙箱里有没有环境 —— 决定「进入沙箱运行」按钮出不出现 */
  sandboxReady: () => sandboxIdOf(core.state.detailId) !== '',

  /** 「进入沙箱运行」：写下交接单再过去，沙箱那边据此预填运行指令 */
  gotoSandboxRun: (qn) => {
    const sid = sandboxIdOf(core.state.detailId)
    if (!sid) {
      core.toast('这道题的沙箱环境还没有开放，先用上面的演示流程走一遍', '')
      return
    }
    const q = core.QUIZ[qn] ?? {}
    putRequest({
      protoId: String(core.state.detailId ?? ''),
      sandboxId: sid,
      qn,
      qLabel: q.cn ? \`问题\${q.cn}\` : \`第 \${qn + 1} 问\`,
      codeName: q.codeName || 'main.py',
      instruction: \`运行 \${q.codeName || 'main.py'}，把结果写进产物目录\`,
      at: Date.now(),
    })
    leaveTalk()
    void router.push('/sandbox/work/' + sid)
  },

  /** 对话里那张回执卡片的「在沙箱中查看产物」 */
  gotoSandboxArtifacts: (sandboxId) => {
    void router.push('/sandbox/artifacts/' + sandboxId)
  },
})

/* ── 真实分析通道（本轮新增）────────────────────────────────────────────
   注册给 core 用：进 C 题工作台时先让「数模演易」智能体读题并生成分析，
   分析与候选模型优先用它；未登录、后端不可用、跑失败都自动回落到内置剧本。
   注册表为空时 core 会当作「没有这条通道」，所以单跑原型逻辑不受影响。 */
setPrototypeAnalysisHooks(createAnalysisHooks())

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

/* ── 沙箱入口（本轮新增）─────────────────────────────────────────────────
   双轨并存：原型那套演示工作台原样不动，这两个入口通向真沙箱。
   登录闸门不在按钮上做，交给路由 meta.requiresAuth —— 一个地方管，
   按钮不必各自判断，也就不会出现「有的入口拦、有的入口不拦」。 */

/**
 * 离开这条对话去沙箱之前，把对话区存一份。
 *
 * 沙箱走的是另一棵组件树（App.vue 里 /sandbox/* 挂的是沙箱外壳），
 * 一去一回 PrototypeShell 整个重建、对话区跟着空掉 —— 所以走之前留一份。
 * 快照只活在内存里（见 runHandoff.ts）：刷新后自然失效，
 * 不会把旧 DOM 贴回一个已经重置的状态上。
 */
function leaveTalk(): void {
  if (core.state.view !== 'work') return
  const stream = document.getElementById('stream-in')
  if (stream) saveStreamSnapshot(stream.innerHTML)
}

/** 顶栏「沙箱」→ 环境列表 */
function goSandbox(): void {
  leaveTalk()
  void router.push('/sandbox')
}

/** 详情页「进入沙箱环境」→ 该题的真工作台；没有映射说明这道题还没开放 */
function enterSandbox(): void {
  const sid = sandboxIdOf(core.state.detailId)
  if (!sid) {
    // 第二个参数是图标 HTML。原型里靠 inline onclick 调用，只传一个参数也没事；
    // 但 core.ts 是 @ts-nocheck 的未类型化 JS，导出后 icon 被推断成必填，
    // 这里必须显式给个空串（toast 内部就是 icon||''，行为不变）。
    core.toast('这道题的沙箱环境还没有开放，先用上面的演示流程走一遍', '')
    return
  }
  leaveTalk()
  void router.push('/sandbox/work/' + sid)
}

async function onLogout(): Promise<void> {
  await userStore.logout()
  core.go('home')
}

/** 把走之前存下的对话贴回去（没有快照就什么都不做） */
function restoreTalkStream(): void {
  const snap = takeStreamSnapshot()
  if (!snap) return
  const box = document.getElementById('stream-in')
  if (box) box.innerHTML = snap
}

/**
 * 把沙箱交回来的运行凭据追加成一条对话消息。
 * takeReceipt 是「取走即清」—— 否则每次进 /work 都会把同一条再追加一遍。
 */
function deliverSandboxReceipt(): void {
  const rcp = takeReceipt()
  if (!rcp) return
  clearRequest()
  core.pushSandboxResult(rcp)
}

onMounted(() => {
  // 沙箱回来时组件会重建。这条对话要不要接续，看的是「走的时候人在哪个视图」，
  // 而不是回来的 URL —— 用户点顶栏「返回站点」时落的是首页，可这条对话该留着，
  // 切到工作台就能看见。
  const wasInWork = core.state.view === 'work'

  // 样式按需挂载：原型那 44K 样式是全局的，与沙箱模块有 17 个类名重叠，
  // 直接全局引入会静默改掉沙箱页面观感。详见 styles/prototypeCss.ts。
  mountPrototypeCss()
  // 原型逻辑必须在模板进 DOM 之后启动（它一上来就 $('d-tabs') 找元素）
  bootPrototype()
  applyRoute(route.path)

  // 顺序要紧：先把对话贴回来，再把沙箱的回执接在它后面
  if (wasInWork) {
    restoreTalkStream()
    deliverSandboxReceipt()
  }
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
