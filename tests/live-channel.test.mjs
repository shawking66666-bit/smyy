/**
 * 实时区「具名通道」的并发护栏（2026-10-13，移植 kuaike 链路的配套用例）
 *
 * 背景：动画浮窗与代码等待气泡是**与工作台对话区并发**存在的。
 * 它们如果走 `liveBegin()` / `liveFeed(ev)`（缺省落在全局「当前容器」），
 * 就会出两件坏事之一：
 *   · 抢容器 —— 浮窗的渲染把「下一轮 run 该画哪」改到浮窗里，对话区那条流被截；
 *   · 串流   —— 动画的思考/工具事件漏进工作台对话区（用户看到不属于这道题的明细）。
 *
 * 本套用例把这两件事钉死：通道之间互不可见、未登记的通道静默丢弃、
 * 而「工作台对话区那条老路径」（liveFeed 缺省落 mounted）语义不变。
 *
 * 零模型调用、零网络：只跑归约 + 通道路由，DOM 用一个最小桩。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const root = path.resolve(import.meta.dirname, '..')

globalThis.window = globalThis

const bundled = await build({
  stdin: {
    contents: `export * from '@/utils/analysis/live'\nexport * as render from '@/utils/analysis/live/render'\nexport { reconcileWorkbenchTranscript } from '@/utils/analysis/live/workbenchTranscript'`,
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  platform: 'browser',
  format: 'esm',
  write: false,
  define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [{
    name: 'test-alias',
    setup(api) {
      /* `@/utils/analysis/live` 是**目录**（真实入口是 index.ts），
         不能一律补 `.ts` —— 先看 xx.ts，再退 xx/index.ts。 */
      api.onResolve({ filter: /^@\// }, (a) => {
        const base = path.join(root, 'src', a.path.slice(2))
        return { path: [base + '.ts', path.join(base, 'index.ts')].find((p) => fs.existsSync(p)) ?? base + '.ts' }
      })
    },
  }],
})
const live = await import(
  'data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].text).toString('base64')
)

/**
 * 最小 DOM 桩。
 *
 * live 模块碰的 DOM 只有这几样：`innerHTML`（读改写）、`querySelectorAll`（找回
 * 折叠条的展开态、填 `.lv-elapsed`）、`children` + `dataset.lvk`（按块 patch 的
 * 结构比对）、`style.display`。桩住这些就够跑通「归约 → 通道路由」，不必拉真
 * jsdom（那会把用例拖成慢测）。
 *
 * `children` 恒为空数组：真浏览器里它由 innerHTML 解析填充，桩里不填 ——
 * 于是按块 patch 的「结构没变」这条路在桩里永不成立，每次都走整块重写。
 * 那对本套用例是无害的（它只断言归约结果与通道路由），真正的 patch 行为由
 * 真机探针 `probe-flicker.mjs` 把关。
 */
class El {
  constructor(name) {
    this.name = name
    this.innerHTML = ''
    this.style = {}
    this.children = []
    this.dataset = {}
  }
  querySelectorAll() {
    return []
  }
}

test('闸门续跑固定插在原消息后面，不跟随后来挂载的追问移到末尾', () => {
  const original = { parentElement: null, nextSibling: null }
  const queued = { parentElement: null, nextSibling: null }
  const children = [original, queued]
  const host = {
    closest: () => null,
    insertBefore: (el, next) => children.splice(children.indexOf(next), 0, el),
    appendChild: el => children.push(el),
  }
  original.parentElement = queued.parentElement = host
  original.nextSibling = queued
  const box = new El('original')
  box.closest = () => original
  live.liveMount(box)
  const anchor = live.liveMessageAnchor()
  const nextBox = new El('queued')
  nextBox.closest = () => queued
  live.liveMount(nextBox)
  globalThis.document = { createElement: () => ({ querySelector: () => null }) }
  try {
    live.liveBeginResume(anchor)
    assert.equal(children[0], original)
    assert.equal(children[1].className, 'msg ai resume-run')
    assert.doesNotMatch(children[1].innerHTML, /已收到你的选择|闸门已提交/)
    assert.match(children[1].innerHTML, /class="lv-stream"/)
    assert.equal(children[2], queued)
  } finally {
    delete globalThis.document
  }
})

const text = (el) =>
  live.liveBlocks(el)
    .filter((b) => b.kind === 'text')
    .map((b) => b.text)
    .join('')

/**
 * 结算某个容器的打字机缓冲。
 *
 * 正文块是**逐字吐**的（20ms 一 tick），刚喂完事件时字符还在打字机里 ——
 * 要断言「最终文本」必须先把缓冲结清（`liveClose` 做的正是这件事，
 * 顺带停掉转圈）。这本身就是打字机接对了的一个证据：不结清就吐不完。
 */
const settle = (el) => live.liveClose(el)

const kinds = (el) => live.liveBlocks(el).map((b) => b.kind)

/** 一条完整的正文消息（三件套），用来验证打字机结算后文本无损 */
const say = (id, s) => [
  { type: 'TEXT_MESSAGE_START', messageId: id },
  { type: 'TEXT_MESSAGE_CONTENT', messageId: id, delta: s },
  { type: 'TEXT_MESSAGE_END', messageId: id },
]
const think = (id, s) => [
  { type: 'REASONING_MESSAGE_START', messageId: id },
  { type: 'REASONING_MESSAGE_CONTENT', messageId: id, delta: s },
  { type: 'REASONING_MESSAGE_END', messageId: id },
]

async function waitForText(el) {
  const until = Date.now() + 3000
  while (live.liveBlocks(el).some(b => b.kind === 'text' && b.text !== b.raw)) {
    assert.ok(Date.now() < until, '真实打字机应排空文本')
    await new Promise(resolve => setTimeout(resolve, 20))
  }
}

test('没有可见正文的连续事件共用思考区，工具或单段思考结束后仍持续运行', async () => {
  const el = new El('continuous-process')
  live.liveMount(el)
  live.liveFeedOn(el, { type: 'RUN_STARTED' })
  const events = [
    ...think('r1', '核对输入'),
    ...say('hidden', '<analysis>内部分析</analysis>'),
    ...say('empty', '   '),
    ...say('progress', '[进度] 阶段=S1a 状态=执行中'),
    { type: 'TOOL_CALL_START', toolCallId: 'read', toolCallName: 'read_file' },
    { type: 'TOOL_CALL_END', toolCallId: 'read' },
    ...think('r2', '核对模型'),
  ]
  for (const ev of events) {
    live.liveFeedOn(el, ev)
    await waitForText(el)
    live.liveRender(el)
    assert.equal((el.innerHTML.match(/<details /g) || []).length, 1)
    assert.equal((el.innerHTML.match(/class="lv-spin"/g) || []).length, 1)
    assert.match(el.innerHTML, /data-lvk="f0"/)
  }
  live.liveFeedOn(el, { type: 'RUN_FINISHED' })
  settle(el)
  live.liveRender(el)
  assert.equal((el.innerHTML.match(/<details /g) || []).length, 1)
  assert.doesNotMatch(el.innerHTML, /lv-spin/)
  assert.match(el.innerHTML, /内部分析/)
})

test('只有可见正文分隔思考，完成的前段不转圈，运行的后段只有一个转圈', async () => {
  const el = new El('answer-separates-process')
  live.liveMount(el)
  for (const ev of [...think('before', '检查条件'), ...say('answer', '建议采用线性规划'),
    ...think('after', '核对约束')]) live.liveFeedOn(el, ev)
  await waitForText(el)
  live.liveRender(el)
  assert.equal((el.innerHTML.match(/<details /g) || []).length, 2)
  assert.equal((el.innerHTML.match(/class="lv-spin"/g) || []).length, 1)
  assert.match(el.innerHTML, /<\/details>[\s\S]*lv-answer[\s\S]*<details/)
  settle(el)
  live.liveRender(el)
  assert.doesNotMatch(el.innerHTML, /lv-spin/)
})

test('错误结束连续思考并显示错误原因', () => {
  const el = new El('failed-process')
  live.liveMount(el)
  for (const ev of [...think('r', '核对输入'), { type: 'RUN_ERROR', message: '附件读取失败' }]) live.liveFeedOn(el, ev)
  live.liveRender(el)
  assert.doesNotMatch(el.innerHTML, /lv-spin/)
  assert.match(el.innerHTML, /lv-error[\s\S]*附件读取失败/)
  settle(el)
})

test('实时事件流隐藏协议正文，保留答案、原始块、思考过程与错误', () => {
  const el = new El('filtered-live')
  live.liveMount(el)
  for (const ev of [
    ...say('protocol', '[进度] 阶段=S1a 状态=执行中'),
    ...think('reason', '保留可展开的思考'),
    ...say('answer', '[进度] 阶段=S1b 状态=执行中\n结论：输入已核对'),
    { type: 'RUN_ERROR', message: '连接失败' },
  ]) live.liveFeedOn(el, ev)
  settle(el)
  live.liveRender(el) // 结算后的最终重画（浏览器由节流回调 / 页面轮询驱动）。
  assert.match(el.innerHTML, /结论：输入已核对/)
  assert.match(el.innerHTML, /保留可展开的思考/)
  assert.match(el.innerHTML, /连接失败/)
  assert.doesNotMatch(el.innerHTML, /\[进度\]|data-lvk="b0"/)
  const blocks = live.liveBlocks(el)
  assert.equal(blocks[0].raw, '[进度] 阶段=S1a 状态=执行中')
  assert.equal(blocks[0].text, '[进度] 阶段=S1a 状态=执行中')
})

test('模型流中断的错误块带一行「继续任务」小字提示', () => {
  const el = new El('transport-hint')
  live.liveMount(el)
  live.liveFeedOn(el, {
    type: 'RUN_ERROR',
    message: 'HTTP transport error during streaming: SSE/NDJSON stream failed: java.io.IOException: RST_STREAM received',
  })
  live.liveRender(el)
  assert.match(el.innerHTML, /lv-error/)
  assert.match(el.innerHTML, /transport-retry-hint/)
  assert.match(el.innerHTML, /继续任务/)
})

for (const tag of ['thinking', 'analysis', 'summary']) {
test(`${tag}：普通文本中的思考进入折叠条，答案单独显示，原始块不改写`, () => {
  const el = new El('mixed-thinking')
  live.liveMount(el)
  const raw = `<${tag}>INTERNAL_PROCESS</${tag}>论文已生成`
  for (const ev of say('mixed', raw)) live.liveFeedOn(el, ev)
  settle(el)
  live.liveRender(el)
  assert.match(el.innerHTML, /<details class="lv-think"[^>]*>/)
  assert.doesNotMatch(el.innerHTML, /<details[^>]*\bopen\b/)
  assert.match(el.innerHTML, /class="lv-thought">INTERNAL_PROCESS/)
  assert.match(el.innerHTML, /class="lv-answer"><p>论文已生成<\/p>/)
  assert.doesNotMatch(el.innerHTML, /&lt;\/?(?:thinking|analysis|summary)&gt;/)
  assert.equal(live.liveBlocks(el)[0].raw, raw)
  assert.equal(live.liveBlocks(el)[0].text, raw)
})
}

test('等待问题一确认直接显示在正文，收尾提示依据真实进度且不改原文', () => {
  const el = new El('waiting-q1')
  live.liveMount(el)
  const raw = '[进度] 阶段=S1b 完成=[q01完整分析] 进行中=[q01待确认] 剩余=[q02,q03] 下步=请确认问题一分析，或提出修改意见 状态=等待人工'
  for (const ev of say('wait-q1', raw)) live.liveFeedOn(el, ev)
  settle(el)
  live.liveRender(el)
  assert.match(el.innerHTML, /<strong>等待你确认下一步<\/strong>/)
  assert.match(el.innerHTML, /请确认问题一分析，或提出修改意见/)
  assert.doesNotMatch(el.innerHTML, /\[进度\]|右栏/)
  assert.equal(live.liveBlocks(el)[0].raw, raw)

  const notes = []
  const msg = { querySelector: selector => selector === '.txt' ? { appendChild: node => notes.push(node) } : null }
  el.closest = () => msg
  globalThis.document = { createElement: () => ({}) }
  try {
    live.liveFinishResume(el)
    assert.match(notes[0].textContent, /等待你确认下一步/)
    assert.match(notes[0].textContent, /请确认问题一分析/)
    assert.doesNotMatch(notes[0].textContent, /右栏|下一题|整题完成/)
  } finally { delete globalThis.document }
})

test('TASK_RESULT 原始协议进入默认折叠过程，正文只显示状态缺口及下一步', () => {
  const el = new El('task-result')
  live.liveMount(el)
  const raw = '【TASK_RESULT】\n```yaml\nstatus: PARTIAL\nartifacts:\n  - sub-abc/artifacts/case/private.json\nmissing_inputs:\n  - path: facts.json\n    impact: 电价缺失，无法计算实际成本\nnext_action: 请确认问题二模型\n```\n正常后续回复'
  for (const ev of say('report', raw)) live.liveFeedOn(el, ev)
  settle(el)
  live.liveRender(el)
  const answer = el.innerHTML.slice(el.innerHTML.indexOf('<div class="lv-answer">'))
  assert.match(answer, /部分完成/)
  assert.match(answer, /电价缺失，无法计算实际成本/)
  assert.match(answer, /请确认问题二模型/)
  assert.match(answer, /正常后续回复/)
  assert.doesNotMatch(answer, /TASK_RESULT|status:|private\.json|artifacts:/)
  assert.match(el.innerHTML, /<details class="lv-think"/)
  assert.doesNotMatch(el.innerHTML, /<details[^>]*\bopen\b/)
  assert.match(el.innerHTML, /private\.json/)
  assert.equal(live.liveBlocks(el)[0].raw, raw)
})

test('P05：标准 THINKING_TEXT_MESSAGE 事件进入过程，重放已结束消息不重复', () => {
  const el = new El('legacy-thinking-events')
  live.liveMount(el)
  const events = ['START', 'CONTENT', 'END'].map(phase => ({
    type: 'THINKING_TEXT_MESSAGE_' + phase, messageId: 'thinking-1', delta: 'PROCESS_ONLY',
  }))
  for (const ev of [...events, ...events, ...say('final', 'Final answer in English')]) live.liveFeedOn(el, ev)
  settle(el)
  live.liveRender(el)
  const blocks = live.liveBlocks(el)
  assert.deepEqual(blocks.map(b => b.kind), ['thinking', 'text'])
  assert.equal(blocks[0].text, 'PROCESS_ONLY')
  assert.match(el.innerHTML, /class="lv-thought">PROCESS_ONLY/)
  assert.match(el.innerHTML, /class="lv-answer"><p>Final answer in English/)
})

test('普通错误块不显示「继续任务」提示', () => {
  const el = new El('plain-hint')
  live.liveMount(el)
  live.liveFeedOn(el, { type: 'RUN_ERROR', message: '参数错误：缺少字段' })
  live.liveRender(el)
  assert.match(el.innerHTML, /参数错误/)
  assert.doesNotMatch(el.innerHTML, /继续任务/)
})

test('具名通道：事件落在通道宿主，不动「当前容器」', () => {
  const chat = new El('chat')     // 工作台对话区（挂在 mounted 上）
  const anim = new El('anim')     // 动画浮窗
  live.liveMount(chat)

  live.liveBind('anim', anim)
  live.liveFeedChannel('anim', { type: 'TEXT_MESSAGE_START', messageId: 'a1' })
  live.liveFeedChannel('anim', { type: 'TEXT_MESSAGE_CONTENT', messageId: 'a1', delta: '动画正文' })

  assert.equal(live.liveActive(anim), true)
  assert.equal(live.liveBlocks(chat).length, 0, '对话区不能收到浮窗的事件')
  settle(anim)
  assert.equal(text(anim), '动画正文')
  assert.equal(live.liveBlocks(chat).length, 0, '结清浮窗也不该波及对话区')
})

test('缺省路径语义不变：liveFeed 无 box 时仍落到「当前容器」', () => {
  const chat = new El('chat')
  live.liveMount(chat)
  for (const ev of say('c1', '对话区的正文')) live.liveFeed(ev)
  settle(chat)
  assert.equal(text(chat), '对话区的正文')
})

test('liveFeedOn(null) 丢弃事件 —— 绝不回退到对话区', () => {
  const chat = new El('chat')
  live.liveMount(chat)
  const before = live.liveBlocks(chat).length
  live.liveFeedOn(null, { type: 'TEXT_MESSAGE_START', messageId: 'x' })
  live.liveFeedOn(null, { type: 'TEXT_MESSAGE_CONTENT', messageId: 'x', delta: '不该出现' })
  assert.equal(live.liveBlocks(chat).length, before, 'null 就是「没人在看」，不能落进对话区')
})

test('通道未登记时静默丢弃（不抛、不串流）', () => {
  const chat = new El('chat')
  live.liveMount(chat)
  const before = live.liveBlocks(chat).length
  live.liveBind('code:0', null)
  live.liveFeedChannel('code:0', { type: 'TEXT_MESSAGE_START', messageId: 'y' })
  assert.equal(live.liveBlocks(chat).length, before)
})

test('liveBeginChannel 只清自己那条通道，对话区不受影响', () => {
  const chat = new El('chat')
  const anim = new El('anim')
  live.liveMount(chat)
  for (const ev of say('c1', '对话区已有内容')) live.liveFeed(ev)
  settle(chat)
  live.liveBind('anim', anim)
  live.liveFeedChannel('anim', { type: 'TEXT_MESSAGE_START', messageId: 'a1' })
  live.liveFeedChannel('anim', { type: 'TEXT_MESSAGE_CONTENT', messageId: 'a1', delta: '上一轮' })

  live.liveBeginChannel('anim')

  assert.equal(live.liveBlocks(anim).length, 0, '新一轮：浮窗清空')
  assert.equal(text(chat), '对话区已有内容', '对话区纹丝不动')
})

test('liveBeginChannel 不把「当前容器」带偏（再发一轮仍画在对话区）', () => {
  const chat = new El('chat')
  const anim = new El('anim')
  live.liveMount(chat)
  live.liveBind('anim', anim)
  live.liveBeginChannel('anim')       // 动浮窗
  live.liveFeed({ type: 'TEXT_MESSAGE_START', messageId: 'c9' })
  live.liveFeed({ type: 'TEXT_MESSAGE_CONTENT', messageId: 'c9', delta: '还是对话区' })
  settle(chat)
  assert.equal(text(chat), '还是对话区')
  assert.equal(live.liveBlocks(anim).length, 0)
})

test('liveCloseChannel 结清打字机：正文一字不差不缺尾', () => {
  const anim = new El('anim')
  live.liveBind('anim', anim)
  live.liveBeginChannel('anim')
  for (const ev of think('t1', '先看一眼题目')) live.liveFeedChannel('anim', ev)
  for (const ev of say('a1', '结论：这道题按储能套利建模。')) live.liveFeedChannel('anim', ev)

  live.liveCloseChannel('anim')

  assert.equal(text(anim), '结论：这道题按储能套利建模。', '缓冲必须结清，不能留半句')
  assert.deepEqual(kinds(anim), ['thinking', 'text'], '折叠条在前、正文在后')
  assert.equal(live.liveClosed(anim), true)
})

test('两条通道同时投递互不干扰（浮窗 + 代码气泡 + 对话区）', () => {
  const chat = new El('chat')
  const anim = new El('anim')
  const code = new El('code')
  live.liveMount(chat)
  live.liveBind('anim', anim)
  live.liveBind('code:0', code)

  for (const ev of say('c1', '对话')) live.liveFeed(ev)
  for (const ev of say('a1', '动画')) live.liveFeedChannel('anim', ev)
  for (const ev of say('q1', '代码')) live.liveFeedChannel('code:0', ev)
  settle(chat)
  live.liveCloseChannel('anim')
  live.liveCloseChannel('code:0')

  assert.equal(text(chat), '对话')
  assert.equal(text(anim), '动画')
  assert.equal(text(code), '代码')
})

test('代码通道按问分开：第 0 问的事件画不进第 1 问的气泡', () => {
  const q0 = new El('code:0')
  const q1 = new El('code:1')
  live.liveBind('code:0', q0)
  live.liveBind('code:1', q1)
  for (const ev of say('x1', '问题一的代码')) live.liveFeedChannel('code:0', ev)
  live.liveCloseChannel('code:0')
  assert.equal(text(q0), '问题一的代码')
  assert.equal(live.liveBlocks(q1).length, 0)
})

/* ── 模具与时间无关（2026-10-13：「不闪」的前提） ─────────────────────────
 *
 * 实时区整块重写的等值守卫靠「HTML 模具」比对。秒数一旦进了模具，模具就每秒
 * 必然不等 ⇒ 每秒必然整块重建 ⇒ 里面的 `<i class="lv-spin">` 重生、CSS 动画
 * 从 0° 重头转 —— 肉眼就是「闪」。所以这里把口径钉死：**还在跑的那些段落，
 * 秒数只留一个空壳 `.lv-elapsed` 节点**，由 paintElapsed 走 textContent 补；
 * 已结束的段落用时是终值，可以写进模具。
 */

test('转圈模具不含秒数：只留 data-since 空壳（否则每秒必然整块重建）', () => {
  const html = live.render.busyHTML(1_800_000_000_000)
  assert.match(html, /class="lv-busy"/)
  assert.match(html, /class="lv-elapsed" data-since="1800000000000"/, '要留 data-since 给 paintElapsed')
  assert.doesNotMatch(html, /已\s*\d+\s*秒/, '秒数不许写进模具')
})

test('还在跑的过程段：留空壳，不写死秒数', () => {
  const bs = [{ kind: 'thinking', text: '正在想', startedAt: 1_700_000_000_000 }]
  const html = live.render.procFoldHTML(bs, 0)
  assert.match(html, /正在思考…（已 <span class="lv-elapsed" data-since="1700000000000">/)
  assert.doesNotMatch(html, /已\s*\d+\s*秒/)
})

test('已结束的过程段：用时是终值，写进模具（与时间无关）', () => {
  const bs = [{ kind: 'thinking', text: '想完了', startedAt: 1_000_000, endedAt: 1_012_000 }]
  const html = live.render.procFoldHTML(bs, 0)
  assert.match(html, /已思考 12 秒/)
  assert.doesNotMatch(html, /lv-elapsed/)
})

test('RAW.event.message 不误报错误卡，错误块按类型显示中文标题', () => {
  const el = new El('raw-and-error-classify')
  live.liveMount(el)
  live.liveFeedOn(el, { type: 'RAW', event: { message: '心跳同步' } })
  live.liveRender(el)
  assert.doesNotMatch(el.innerHTML, /lv-error/)

  live.liveFeedOn(el, { type: 'RUN_ERROR', message: '该会话有正在执行的任务，请等待其完成后再试' })
  live.liveFeedOn(el, { type: 'RUN_ERROR', message: 'HTTP 429 rate limit exceeded' })
  live.liveRender(el)
  assert.match(el.innerHTML, /当前会话正在执行其他任务/)
  assert.match(el.innerHTML, /模型服务繁忙或触发限流/)
})

test('liveFinishResume 在末块为错误时给出异常提示，不误报本轮回复已结束', () => {
  const el = new El('finish-error')
  live.liveMount(el)
  live.liveFeedOn(el, { type: 'RUN_ERROR', message: '参数缺失' })
  settle(el)
  const notes = []
  const msg = { querySelector: selector => selector === '.txt' ? { appendChild: node => notes.push(node) } : null }
  el.closest = () => msg
  globalThis.document = { createElement: () => ({}) }
  try {
    live.liveFinishResume(el)
    assert.match(notes[0].textContent, /本轮执行出现异常/)
    assert.doesNotMatch(notes[0].textContent, /本轮回复已结束/)
  } finally { delete globalThis.document }
})

test('subagent.thinking 自定义事件归约进思考块并自动触发节流重绘', () => {
  const el = new El('subagent-thinking-paint')
  live.liveMount(el)
  live.liveFeedOn(el, {
    type: 'CUSTOM',
    name: 'subagent.thinking',
    value: { sessionId: 'sub-1', delta: '正在核查约束条件' },
  })
  const blocks = live.liveBlocks(el)
  assert.equal(blocks.length, 1)
  assert.equal(blocks[0].kind, 'thinking')
  assert.match(blocks[0].text, /正在核查约束条件/)
  assert.match(el.innerHTML, /正在核查约束条件/)
  live.liveReset(el)
})

test('恢复历史转录消息时，尚无 transcriptId 的活跃思考气泡始终留在历史消息之后', () => {
  const inserted = []
  const liveMsg = {
    parentElement: null,
    className: 'msg ai resume-run',
    querySelector: () => null,
  }
  const host = {
    children: [liveMsg],
    ownerDocument: null,
    querySelectorAll: () => [],
    insertBefore(node, before) {
      inserted.push({ node, before })
      const idx = before ? this.children.indexOf(before) : this.children.length
      if (idx >= 0) this.children.splice(idx, 0, node)
      else this.children.push(node)
    },
  }
  liveMsg.parentElement = host
  const makeEl = (tag) => {
    const node = {
      tagName: tag,
      className: '',
      dataset: {},
      children: [],
      _html: '',
      textContent: '',
      get innerHTML() { return this._html },
      set innerHTML(v) {
        this._html = String(v)
        this.textContent = this._html.replace(/<[^>]+>/g, '')
      },
      append(...items) {
        for (const it of items) {
          if (typeof it === 'string') this.textContent += it
          else {
            this.children.push(it)
            this.textContent += it.textContent || ''
          }
        }
      },
      querySelector() { return null },
    }
    return node
  }
  host.ownerDocument = { createElement: makeEl }
  const liveBox = new El('active-box')
  liveBox.childElementCount = 1
  liveBox.dataset.runId = 'run-2'
  liveBox.closest = () => liveMsg
  live.liveBeginOn(liveBox)
  live.reconcileWorkbenchTranscript(liveBox, [
    { id: 'old-a1', role: 'assistant', content: [{ type: 'text', text: '旧消息回复' }] },
  ], { mode: 'reconnect', host })
  assert.equal(inserted.length, 1)
  assert.equal(inserted[0].before, liveMsg)
  assert.equal(host.children[0].dataset.transcriptId, 'old-a1')
  assert.equal(host.children[1], liveMsg)
})

test('重连恢复转录时，SSE 临时 ID 与落库 ID 不一致的已上屏正文不会重复创建气泡', () => {
  const inserted = []
  const liveMsg = {
    parentElement: null,
    className: 'msg ai',
    classList: { contains: (c) => c === 'msg' || c === 'ai' },
    dataset: {},
    querySelector: () => null,
  }
  const makeAnswer = (transcriptId, text) => {
    const block = {
      dataset: { transcriptId },
      closest: (sel) => (sel === '.msg' ? liveMsg : sel === '[data-transcript-id]' ? block : null),
    }
    const answer = {
      dataset: {},
      textContent: text,
      closest: (sel) => {
        if (sel === '.msg') return liveMsg
        if (sel === '[data-transcript-id]') return answer.dataset.transcriptId ? answer : block
        return null
      },
    }
    return { block, answer }
  }
  const first = makeAnswer('sse-1', '计划已写入 plan/PLAN.md')
  const second = makeAnswer('sse-2', 'S0 登记与执行环境定位一起做完。')
  const liveAnswers = [first, second]
  const createdMessages = []
  const host = {
    children: [liveMsg],
    ownerDocument: null,
    querySelectorAll(sel) {
      if (sel.includes('[data-transcript-id]')) {
        const nodes = []
        for (const { block, answer } of liveAnswers) {
          nodes.push(block)
          if (answer.dataset.transcriptId) nodes.push(answer)
        }
        for (const msg of createdMessages) {
          if (msg.dataset.transcriptId) nodes.push(msg)
        }
        return nodes
      }
      if (sel.includes('.lv-answer')) return liveAnswers.map(item => item.answer)
      return []
    },
    insertBefore(node, before) {
      inserted.push({ node, before })
      const idx = before ? this.children.indexOf(before) : this.children.length
      if (idx >= 0) this.children.splice(idx, 0, node)
      else this.children.push(node)
    },
  }
  liveMsg.parentElement = host
  const makeEl = (tag) => {
    const node = {
      tagName: tag,
      className: '',
      dataset: {},
      children: [],
      _html: '',
      textContent: '',
      get innerHTML() { return this._html },
      set innerHTML(v) {
        this._html = String(v)
        this.textContent = this._html.replace(/<[^>]+>/g, '')
      },
      append(...items) {
        for (const it of items) {
          if (typeof it === 'string') this.textContent += it
          else {
            this.children.push(it)
            this.textContent += it.textContent || ''
          }
        }
      },
      querySelector(sel) {
        if (sel === '.lv-answer' && this._html.includes('lv-answer')) {
          const m = this._html.match(/<div class="lv-answer">([\s\S]*?)<\/div>/)
          return { textContent: (m ? m[1] : this._html).replace(/<[^>]+>/g, '') }
        }
        return null
      },
      closest(sel) {
        return sel === '.msg' && this.className.includes('msg') ? this : null
      },
    }
    if (tag === 'div') createdMessages.push(node)
    return node
  }
  host.ownerDocument = { createElement: makeEl }
  const liveBox = new El('active-box')
  liveBox.dataset.runId = 'run-1'
  liveBox.closest = () => liveMsg
  live.liveBeginOn(liveBox)
  const messages = [
    { id: 'db-1', role: 'assistant', content: [{ type: 'text', text: '计划已写入 plan/PLAN.md' }] },
    { id: 'db-2', role: 'assistant', content: [{ type: 'text', text: 'S0 登记与执行环境定位一起做完。' }] },
  ]
  live.reconcileWorkbenchTranscript(liveBox, messages, { mode: 'reconnect', host })
  live.reconcileWorkbenchTranscript(liveBox, messages, { mode: 'reconnect', host })
  assert.equal(inserted.length, 0)
  assert.equal(first.answer.dataset.transcriptId, 'db-1')
  assert.equal(second.answer.dataset.transcriptId, 'db-2')

  live.reconcileWorkbenchTranscript(liveBox, [
    ...messages,
    { id: 'db-3', role: 'assistant', content: [{ type: 'text', text: '后台补充回复' }] },
  ], { mode: 'reconnect', host })
  assert.equal(inserted.length, 1)
  assert.equal(inserted[0].node.dataset.transcriptId, 'db-3')
})
