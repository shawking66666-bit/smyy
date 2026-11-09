/**
 * 智能体输出过滤 · Phase 0/1 回归
 *
 * 只跑纯规则内核：零网络、零模型、零 DOM。
 * 覆盖协议块、普通代码围栏、路径/哈希清洗、流式切分一致性、
 * 以及「只统计不隐藏」的影子参数。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const root = path.resolve(import.meta.dirname, '..')

const bundled = await build({
  stdin: {
    contents: `export * from '@/utils/analysis/live/filter'`,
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
      api.onResolve({ filter: /^@\// }, (a) => {
        const base = path.join(root, 'src', a.path.slice(2))
        return {
          path: [base + '.ts', path.join(base, 'index.ts')].find((p) => fs.existsSync(p)) ?? base + '.ts',
        }
      })
    },
  }],
})

const filter = await import(
  'data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].text).toString('base64')
)

const shadowBundle = await build({
  stdin: {
    contents: `export * from '@/utils/analysis/live/shadow'
      export * from '@/utils/analysis/live/display'
      export { blockHTML } from '@/utils/analysis/live/render'`,
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  platform: 'browser',
  format: 'esm',
  write: false,
  define: { 'process.env.NODE_ENV': '\"production\"', 'import.meta.env': '{}' },
  plugins: [{
    name: 'test-alias-shadow',
    setup(api) {
      api.onResolve({ filter: /^@\// }, (a) => {
        const base = path.join(root, 'src', a.path.slice(2))
        return {
          path: [base + '.ts', path.join(base, 'index.ts')].find((p) => fs.existsSync(p)) ?? base + '.ts',
        }
      })
    },
  }],
})

const shadow = await import(
  'data:text/javascript;base64,' + Buffer.from(shadowBundle.outputFiles[0].text).toString('base64')
)

const clean = (raw, options) => filter.filterDialogueText(raw, options)
const has = (result, category) => result.items.some((item) => item.category === category)
const normalize = (s) => s.replace(/\n{3,}/g, '\n\n').trim()

test('DSML 工具参数在逐字显示和历史正文中均被隐藏', () => {
  const dsml = '< | DSML | invoke name="ui_form_advanced">\n' +
    '< | DSML | parameter name="pages" string="false">\n' +
    '[{"title":"内部表单","items":[]}]\n' +
    '</ | DSML | parameter>\n</ | DSML | invoke>'
  const raw = `请选择建模路线\n${dsml}\n提交后继续分析`
  const view = filter.createDialogueView()
  for (let end = 1; end <= raw.length; end++) {
    assert.doesNotMatch(view.sync(raw.slice(0, end)).display, /DSML|内部表单|ui_form_advanced|"items"/)
  }
  assert.equal(view.sync(raw, true).display, '请选择建模路线\n提交后继续分析')
  const chat = shadow.createChatDisplay()
  const message = { role: 'assistant', id: 'tool', text: raw }
  assert.deepEqual(chat([message]), [{ ...message, text: '请选择建模路线\n提交后继续分析' }])
  assert.equal(message.text, raw)
  assert.equal(clean(dsml.slice(0, dsml.indexOf('</'))).display, '')
})

test('DSML calls 外壳不会出现在工作台气泡中', () => {
  const wrapper = '< | DSML | calls>\n</ | DSML | calls>'
  const view = filter.createDialogueView()
  for (let end = 1; end <= wrapper.length; end++) {
    assert.equal(view.sync(wrapper.slice(0, end)).display, '')
  }
  assert.equal(shadow.blockHTML({ kind: 'text', id: 'calls', raw: wrapper, text: wrapper, pending: '', done: true }), '')
  assert.equal(clean(`前文\n${wrapper}\n后文`).display, '前文\n后文')
})

test('DSML 外层标签缺失闭合时，工具参数之后的正常回复仍然显示', () => {
  const raw = '< | DSML | calls>\n< | DSML | invoke name="ui_form_advanced">\n' +
    '< | DSML | parameter name="pages">\n{"title":"内部表单"}\n</ | DSML | parameter>\n' +
    '请选择模型，我会按你的选择继续分析。'
  const answer = '请选择模型，我会按你的选择继续分析。'
  const view = filter.createDialogueView()
  for (let end = 1; end <= raw.length; end++) {
    assert.doesNotMatch(view.sync(raw.slice(0, end)).display, /DSML|内部表单/)
  }
  assert.equal(view.sync(raw).display, answer)
  assert.equal(view.sync(raw, true).display, answer)
  assert.equal(shadow.blockHTML({ kind: 'text', id: 'reply', raw, text: raw, pending: '', done: true }),
    `<div class="lv-answer"><p>${answer}</p></div>`)
})

test('DSML 参数缺失闭合时，下一个外层标记或截断参数头不会吞掉正文', () => {
  const raw = '<|DSML|calls><|DSML|invoke name="ui_form_advanced">\n' +
    '<|DSML|parameter name="pages">内部参数\n</|DSML|invoke>建模建议已准备好。'
  assert.equal(clean(raw).display, '建模建议已准备好。')
  assert.equal(clean('<|DSML|parameter name="pages"\n建模建议已准备好。').display, '建模建议已准备好。')
})

test('DSML 外层工具块和孤立参数均过滤，代码示例保留', () => {
  const param = '<|DSML|parameter name="title">内部值</|DSML|parameter>'
  const invoke = `<｜DSML｜invoke name="ui_form_advanced">${param}</｜DSML｜invoke>`
  for (const tag of ['calls', 'tool_calls', 'function_calls']) {
    const wrapped = `<｜DSML｜${tag}>${invoke}\n${invoke}</｜DSML｜${tag}>`
    assert.equal(clean(`前文${wrapped}后文`).display, '前文\n后文')
    assert.equal(clean(wrapped, { dropProtocol: false }).display, wrapped)
  }
  assert.equal(clean(`说明 ${param}结束`).display, '说明 结束')
  assert.equal(clean('<|DSML|invoke name="ui_form_ad').display, '')
  for (const example of [`\`${param}\``, `\`\`\`xml\n${invoke}\n\`\`\``]) {
    assert.equal(clean(example).display, example)
  }
})

test('P05：明确思考段与残缺行首标记归类，答案和代码保持原样', () => {
  const raw = 'Before\n<thinking>Now write files.\nKeep final answer concise.\n</thinking>\n论文已生成'
  const result = clean(raw)
  assert.equal(normalize(result.display), 'Before\n\n论文已生成')
  assert.ok(has(result, 'thinking'))
  assert.ok(result.items.some(item => item.category === 'thinking' && item.text.includes('Now write files.')))
  assert.equal(clean('<thinkingAll good. Update state.json\nThen declare.').display, '')
  assert.equal(clean('<thinking>process</thinking>Answer in English').display, 'Answer in English')
  for (const text of ['Answer in English. 请核对结果', '`<thinking>example</thinking>`',
    '`example\n<thinking>code</thinking>`', '~~~xml\n<thinking>example</thinking>\n~~~',
    '```xml\n<thinking>example</thinking>\n```']) {
    assert.equal(clean(text).display, text)
  }
})

for (const tag of ['thinking', 'analysis', 'ANALYSIS', 'summary', 'SUMMARY']) {
test(`${tag}：逐字符加载不闪出思考段，最终与一次性过滤一致`, () => {
  const raw = `结论前缀 <${tag}>INTERNAL_PROCESS\nmore process</${tag}>最终答案`
  const view = filter.createDialogueView()
  let input = ''
  for (const ch of raw) {
    input += ch
    const shown = view.sync(input).display
    assert.ok(!shown.includes('<') && !shown.includes('INTERNAL_PROCESS') && !shown.includes('more process'))
  }
  assert.equal(view.sync(raw, true).display, '结论前缀 最终答案')
  for (let split = 0; split <= raw.length; split++) {
    const f = filter.createDialogueFilter()
    const chunks = [f.push(raw.slice(0, split)), f.push(raw.slice(split)), f.flush()]
    assert.equal(chunks.map(c => c.display).join('').trimEnd(), clean(raw).display)
  }
})
}

test('截图中的 analysis 复盘归入思考，闭合后答案及代码引用保留', () => {
  const process = 'Let me chronologically reconstruct the whole conversation.\nTurn 1 (system context): The system prompt establishes me as 数学建模解答助手'
  const raw = `<analysis>\n${process}\n</analysis>\n已收到你的选择，接着往下做`
  const result = clean(raw)
  assert.equal(result.display.trim(), '已收到你的选择，接着往下做')
  assert.ok(result.items.some(item => item.category === 'thinking' && item.text.includes('chronologically')))
  assert.equal(clean(`<analysis>\n${process}`).display, '')
  for (const text of ['`<analysis>example</analysis>`',
    '```xml\n<analysis>example</analysis>\n```', '~~~xml\n<analysis>example</analysis>\n~~~']) {
    assert.equal(clean(text).display, text)
  }
  const messages = [
    { id: 'analysis', role: 'assistant', text: raw },
    { id: 'user', role: 'user', text: '<analysis>用户引用</analysis>', local: true },
    { id: 'next', role: 'assistant', text: '下一条正文' },
  ]
  const before = structuredClone(messages)
  assert.deepEqual(shadow.createChatDisplay()(messages).map(m => m.text),
    ['\n已收到你的选择，接着往下做', messages[1].text, '下一条正文'])
  assert.deepEqual(messages, before)
})

test('截图中的 summary 会话摘要不铺到正文，普通摘要与代码引用保留', () => {
  const internal = '1. Primary Request and Intent:\nI am the orchestrator (总控) of a math-modeling solution pipeline\nStanding user constraints (verbatim, still in force):'
  const raw = `<analysis>会话复盘</analysis>\n<summary>\n${internal}\n</summary>\n已完成整题分析，请确认下一步`
  assert.equal(clean(raw).display.trim(), '已完成整题分析，请确认下一步')
  assert.equal(clean(`<summary>\n${internal}`).display, '')
  for (const text of ['## 摘要\n本题研究微网与外部电网的电力调控策略',
    'Summary: 已完成整题解析', '`<summary>example</summary>`',
    '```html\n<details><summary>点击展开</summary>内容</details>\n```',
    '~~~xml\n<summary>example</summary>\n~~~']) {
    assert.equal(clean(text).display, text)
  }
  const messages = [
    { id: 'summary-only', role: 'assistant', text: `<summary>\n${internal}` },
    { id: 'summary-answer', role: 'assistant', text: raw },
    { id: 'summary-user', role: 'user', text: '<summary>用户引用</summary>', local: true },
    { id: 'next', role: 'assistant', text: '下一条正常回复' },
  ]
  const before = structuredClone(messages)
  const shown = shadow.createChatDisplay()(messages)
  assert.deepEqual(shown.map(m => m.id), ['summary-answer', 'summary-user', 'next'])
  assert.equal(shown[0].text.trim(), '已完成整题分析，请确认下一步')
  assert.equal(shown[1].text, messages[2].text)
  assert.equal(shown[2].text, '下一条正常回复')
  assert.deepEqual(messages, before)
})

test('P05：历史消息过滤不污染下一消息或用户原文', () => {
  const raw = '<thinking>未闭合过程'
  const messages = [{ id: 'a1', role: 'assistant', text: raw },
    { id: 'u1', role: 'user', text: '<thinking>用户引用</thinking>', local: true },
    { id: 'a2', role: 'assistant', text: 'Final answer 保留' }]
  const before = structuredClone(messages)
  const shown = shadow.createChatDisplay()(messages)
  assert.deepEqual(shown.map(m => m.id), ['u1', 'a2'])
  assert.equal(shown[0].text, messages[1].text)
  assert.equal(shown[1].text, messages[2].text)
  assert.deepEqual(messages, before)
})

test('普通正文与 Markdown 表格原样保留', () => {
  const raw = [
    '结论：先做 q01。',
    '',
    '| 模型 | 理由 |',
    '|---|---|',
    '| LP | 线性 |',
  ].join('\n')
  const result = clean(raw)
  assert.equal(result.display, raw)
  assert.equal(result.items.length, 0)
})

test('裸行 [进度] 被识别并解析成状态', () => {
  const raw = [
    '结论：先做 q01。',
    '[进度] 阶段=S1a 完成=[收题,输入登记] 进行中=[整题分析] 剩余=[代码] 下步=等回报 状态=执行中',
  ].join('\n')
  const result = clean(raw)
  assert.equal(result.display, '结论：先做 q01。')
  assert.equal(result.progress.phase, 'S1a')
  assert.deepEqual(result.progress.done, ['收题', '输入登记'])
  assert.deepEqual(result.progress.doing, ['整题分析'])
  assert.deepEqual(result.progress.remaining, ['代码'])
  assert.equal(result.progress.next, '等回报')
  assert.equal(result.progress.status, '执行中')
  assert.ok(has(result, 'progress'))
})

test('代码围栏里的协议进度整段折叠', () => {
  const raw = '结论：先做 q01。\n```\n[进度] 阶段=S1 状态=执行中\n```'
  const result = clean(raw)
  assert.equal(result.display, '结论：先做 q01。')
  assert.ok(has(result, 'progress'))
  assert.equal(result.progress.phase, 'S1')
})

test('普通代码围栏原样保留，不把示例当协议', () => {
  const raw = '```python\nprint("[进度] 示例")\n```'
  const result = clean(raw)
  assert.equal(result.display, raw)
  assert.equal(result.items.length, 0)
})

test('普通 JSON 的 status 字段不单独触发协议', () => {
  const raw = '```json\n{"status":"COMPLETED"}\n```'
  const result = clean(raw)
  assert.equal(result.display, raw)
  assert.equal(result.items.length, 0)
})

test('代码围栏内的连续空行原样保留', () => {
  const raw = '```text\na\n\nb\n```'
  const result = clean(raw)
  assert.equal(result.display, raw)
})

test('围栏与协议块之后的行号按原文递增', () => {
  const fenced = clean(['```', 'code', '```', '[进度] 阶段=S1 状态=执行中'].join('\n'))
  assert.equal(fenced.items.find((item) => item.category === 'progress').line, 4)

  const task = clean([
    '【TASK_RESULT】',
    '```json',
    '{"status":"COMPLETED"}',
    '```',
    '【/TASK_RESULT】',
    '[进度] 阶段=S1 状态=执行中',
  ].join('\n'))
  assert.equal(task.items.find((item) => item.category === 'progress').line, 6)
})

test('[HITL_REQUIRED] 转成可读确认提示，表单缺失时仍能看见决策要求', () => {
  const raw = '[HITL_REQUIRED] 问题=选模型 选项=LP/MILP 影响=精度'
  const result = clean(raw)
  assert.equal(result.display, '需要你确认：问题=选模型 选项=LP/MILP 影响=精度')
  assert.ok(has(result, 'gate'))
  assert.equal(has(result, 'empty'), false)
})

test('【TASK_RESULT】显示中文状态，原始产物清单从正文收起', () => {
  const raw = [
    '结论：已完成。',
    '【TASK_RESULT】',
    '```json',
    '{"status":"COMPLETED","artifacts":["a.md"]}',
    '```',
    '【/TASK_RESULT】',
  ].join('\n')
  const result = clean(raw)
  assert.equal(result.display, '结论：已完成。\n**任务回报：已完成**')
  assert.doesNotMatch(result.display, /TASK_RESULT|artifacts|a\.md/)
  assert.ok(has(result, 'artifact'))
  assert.equal(has(result, 'empty'), false)
})

test('【TASK_RESULT】没有结束标记也生成中文回报', () => {
  const raw = '结论。\n【TASK_RESULT】\n```json\n{"status":"COMPLETED"}\n```'
  const result = clean(raw)
  assert.equal(result.display, '结论。\n**任务回报：已完成**')
  assert.ok(has(result, 'artifact'))
})

test('普通 JSON 代码围栏不误判成产物协议', () => {
  const raw = '```json\n{"name":"demo","value":1}\n```'
  const result = clean(raw)
  assert.equal(result.display, raw)
  assert.equal(result.items.length, 0)
})

test('就绪默认保留；打开 dropAck 才丢', () => {
  const kept = clean('就绪')
  assert.equal(kept.display, '就绪')
  assert.ok(has(kept, 'ack'))

  const dropped = clean('就绪', { dropAck: true })
  assert.equal(dropped.display, '')
  assert.ok(has(dropped, 'ack'))
  assert.ok(has(dropped, 'empty'))
})

test('只有显式开启短写，才改写任务 ID、产物路径和哈希', () => {
  const hash = 'a'.repeat(64)
  const raw = `已派发 task_8265bc9e…，产物在 \`artifacts/20261019_C_k3v9kt/analysis/facts_brief.md\`，校验 ${hash}。`
  assert.equal(clean(raw).display, raw)
  const result = clean(raw, { sanitizeInline: true })
  assert.match(result.display, /已派发 后台任务/)
  assert.doesNotMatch(result.display, /task_/)
  assert.match(result.display, /facts_brief\.md/)
  assert.doesNotMatch(result.display, new RegExp(hash))
  assert.ok(has(result, 'ops'))
  assert.ok(has(result, 'path'))
})

test('纯运维播报默认保留；dropOps 打开后才丢', () => {
  const raw = '第二段（完整分析）仍在后台跑（task_abc123…）。'
  const kept = clean(raw)
  assert.equal(kept.display, raw)
  assert.ok(has(kept, 'ops'))

  const dropped = clean(raw, { dropOps: true })
  assert.equal(dropped.display, '')
  assert.ok(has(dropped, 'empty'))
})

test('行内示例 [进度] 不误判为协议行', () => {
  const raw = '这是一段说明，[进度] 只是举例。'
  const result = clean(raw)
  assert.equal(result.display, raw)
  assert.equal(has(result, 'progress'), false)
})

test('整行 [进度] 示例不误判为协议', () => {
  const raw = '[进度] 只是示例'
  const result = clean(raw)
  assert.equal(result.display, raw)
  assert.equal(has(result, 'progress'), false)
})

test('整行 [HITL_REQUIRED] 示例不误判为协议', () => {
  const raw = '[HITL_REQUIRED] 只是示例'
  const result = clean(raw)
  assert.equal(result.display, raw)
  assert.equal(has(result, 'gate'), false)
})

test('CRLF 归一化后结果与 LF 一致', () => {
  const crlf = clean('结论\r\n[进度] 阶段=S1 状态=执行中\r\n')
  const lf = clean('结论\n[进度] 阶段=S1 状态=执行中\n')
  assert.equal(crlf.display, lf.display)
  assert.equal(crlf.display, '结论\n')
  assert.ok(has(crlf, 'progress'))
})

test('只有协议内容时 display 为空并标记 empty', () => {
  const result = clean('[进度] 阶段=S1 状态=执行中')
  assert.equal(result.display, '')
  assert.ok(has(result, 'progress'))
  assert.ok(has(result, 'empty'))
})

test('dropProtocol=false：保留原文但标记 dropped=false', () => {
  const raw = '[进度] 阶段=S1 状态=执行中'
  const result = clean(raw, { dropProtocol: false })
  assert.equal(result.display, raw)
  const item = result.items.find((entry) => entry.category === 'progress')
  assert.ok(item)
  assert.equal(item.dropped, false)
})

test('流式视图：普通正文不等到换行，协议行不闪现', () => {
  const view = filter.createDialogueView()
  assert.equal(view.sync('结论：先', false).display, '结论：先')

  const first = view.sync('结论：先做 q01。\n[进度] 阶段=S1', false)
  assert.equal(first.display, '结论：先做 q01。\n')

  const raw = '结论：先做 q01。\n[进度] 阶段=S1 状态=执行中'
  const streaming = view.sync(raw, false)
  assert.equal(streaming.display, '结论：先做 q01。\n')

  const final = view.sync(raw, true)
  assert.equal(final.display, '结论：先做 q01。')
  assert.ok(final.items.some((item) => item.category === 'progress'))
})

test('流式视图收尾时补做行内短写', () => {
  const raw = '产物在 artifacts/20261019_C_k3v9kt/analysis/facts_brief.md'
  const view = filter.createDialogueView({ sanitizeInline: true })
  const streaming = view.sync(raw, false)
  assert.equal(streaming.display, raw)

  const final = view.sync(raw, true)
  assert.match(final.display, /facts_brief\.md/)
  assert.doesNotMatch(final.display, /artifacts\//)
})

test('任意 delta 切分下过滤结果一致', () => {
  const raw = [
    '结论：先做 q01。',
    '[进度] 阶段=S1a 完成=[收题] 状态=执行中',
    '',
    '| 模型 | 理由 |',
    '|---|---|',
    '| LP | 线性 |',
    '',
  ].join('\n')
  const expected = clean(raw).display

  for (const size of [1, 2, 3, 5, 7, 16, 64]) {
    const stream = filter.createDialogueFilter()
    let out = ''
    for (let i = 0; i < raw.length; i += size) {
      out += stream.push(raw.slice(i, i + size)).display
    }
    out += stream.flush().display
    assert.equal(out, expected, `chunk size ${size}`)
  }
})

test('超长单行在 maxLineHold 后仍能吐出', () => {
  const raw = '普通正文'.repeat(40)
  const stream = filter.createDialogueFilter({ maxLineHold: 32 })
  const first = stream.push(raw)
  const last = stream.flush()
  assert.equal(`${first.display}${last.display}`.trim(), raw)
})

test('流式入口重复 flush 不重复输出', () => {
  const stream = filter.createDialogueFilter()
  const first = stream.push('结论：先做 q01。\n')
  const second = stream.flush()
  const third = stream.flush()
  assert.equal(`${first.display}${second.display}${third.display}`.trim(), '结论：先做 q01。')
})

test('影子统计：同一消息 id 只计一次，协议命中可读', () => {
  globalThis.localStorage = { getItem: () => 'shadow' }
  try {
    shadow.resetShadowStats()
    const raw = '结论：先做 q01。\n[进度] 阶段=S1 完成=[收题] 状态=执行中'
    shadow.shadowText('live', raw, 'm-shadow-1')
    shadow.shadowText('live', raw, 'm-shadow-1')
    const result = shadow.getShadowStats()
    assert.equal(result.messages, 1)
    assert.equal(result.messagesWithNoise, 1)
    assert.equal(result.byCategory.progress, 1)
    assert.ok(result.samples.some((sample) => sample.category === 'progress'))
  } finally {
    delete globalThis.localStorage
    shadow.resetShadowStats()
  }
})

test('影子统计：off 模式不计数', () => {
  shadow.resetShadowStats()
  globalThis.localStorage = { getItem: () => 'off', setItem: () => {}, removeItem: () => {} }
  try {
    shadow.shadowText('live', '[进度] 阶段=S1 状态=执行中', 'm-shadow-off')
    assert.equal(shadow.getShadowStats().messages, 0)
  } finally {
    delete globalThis.localStorage
    shadow.resetShadowStats()
  }
})

test('URL 里的 artifacts 片段不被误清洗', () => {
  const raw = '参考 https://example.com/artifacts/a.md'
  const result = clean(raw)
  assert.equal(result.display, raw)
  assert.equal(has(result, 'path'), false)
})

test('dropProtocol=false 时 TASK_RESULT 标记完整保留', () => {
  const raw = '【TASK_RESULT】\n```json\n{"status":"COMPLETED"}\n```\n【/TASK_RESULT】'
  const result = clean(raw, { dropProtocol: false })
  assert.match(result.display, /【TASK_RESULT】/)
  assert.match(result.display, /【\/TASK_RESULT】/)
  assert.ok(has(result, 'artifact'))
})

test('SMYY 平台明确的框架通知整条隐藏，包含多行任务详情', () => {
  for (const marker of ['[异步任务完成通知]', '[停滞自检]', '[HITL_RECOVERY]']) {
    const raw = `  ${marker}\n内部任务详情\n{"task":"internal"}`
    assert.equal(clean(raw).display, '')
    assert.ok(has(clean(raw), 'system'))
    assert.equal(clean(raw, { dropProtocol: false }).display, raw)
  }
})

test('模型决策和计划不因英文标签被删除，代码和 JSON 也保留', () => {
  const markers = ['DECISION', 'LOG', 'PLAN', 'PROGRESS']
  const code = '```text\n[LOG] 这是代码示例\n<system-notification>示例</system-notification>\n```'
  const raw = ['建议先核对输入。', ...markers.map((m) => `[${m}] internal`), '|模型|结果|', '|---|---|', '|LP|可行|', code].join('\n')
  assert.equal(clean(raw).display, raw)
  assert.equal(clean('文中提及 [LOG] 和 <system-notification> 标签。').display, '文中提及 [LOG] 和 <system-notification> 标签。')
})

test('系统通知块隐藏多行内容，闭合后的结论保留；未闭合到消息结束', () => {
  const raw = '结论一\n<system-notification>\n内部任务\n</system-notification>结论二\n结论三'
  assert.equal(clean(raw).display, '结论一\n结论二\n结论三')
  assert.equal(clean('结论\n<system-notification>\n未闭合内容').display, '结论')
  assert.equal(clean(raw, { dropProtocol: false }).display, raw)
})

test('系统标记任意分片不闪现，流式与完整文本的结果一致', () => {
  const samples = [
    '[异步任务完成通知]\n任务详情\n',
    '[停滞自检]\n检查详情\n',
    '[进度] 阶段=S1a 状态=执行中\n结论\n',
    '[进度] 阶段=S1a 状态=执行中\r\n结论\r\n',
    '<system-notification>内部通知\n更多详情\n</system-notification>\n结论\n',
    '结论一\n[进度] 阶段=S1a 状态=执行中\n结论二\n',
    '```text\n[LOG] example\n```\n',
  ]
  for (const raw of samples) {
    const expected = clean(raw).display
    for (let split = 0; split <= raw.length; split += 1) {
      const stream = filter.createDialogueFilter()
      const actual = stream.push(raw.slice(0, split)).display + stream.push(raw.slice(split)).display + stream.flush().display
      assert.equal(actual, expected, `split ${split}: ${raw}`)
    }
    const view = filter.createDialogueView()
    for (let n = 1; n <= raw.length; n += 1) {
      const shown = view.sync(raw.slice(0, n), false).display
      assert.ok(expected.startsWith(shown), `不得先泄漏协议内容: ${raw.slice(0, n)}`)
    }
    assert.equal(view.sync(raw, true).display, expected)
  }
})

test('长协议行不经 maxLineHold 泄漏到显示', () => {
  const stream = filter.createDialogueFilter({ maxLineHold: 8 })
  assert.equal(stream.push('[进度] 阶段=S1a 下步=' + 'internal'.repeat(20) + ' 状态=执行中').display, '')
  assert.equal(stream.flush().display, '')
})

test('显示默认开启，off / shadow 可以回退到原文', () => {
  assert.equal(shadow.dialogueFilterMode(), 'on')
  const raw = '[进度] 阶段=S1a 状态=执行中\n结论'
  const view = shadow.createAssistantTextView()
  assert.equal(view(raw), '结论')
  for (const mode of ['off', 'shadow']) {
    globalThis.localStorage = { getItem: () => mode }
    try {
      assert.equal(shadow.dialogueFilterMode(), mode)
      assert.equal(view(raw), raw)
    } finally { delete globalThis.localStorage }
  }
  assert.equal(view(raw), '结论')
})

test('实时块按过滤结果渲染，纯通知不留空壳，错误保持可见且原文不变', () => {
  const raw = '[进度] 阶段=S1a 状态=执行中\n结论'
  const block = { kind: 'text', id: 'a', raw, text: raw, pending: '', done: true }
  const before = structuredClone(block)
  const html = shadow.blockHTML(block)
  assert.match(html, /结论/)
  assert.doesNotMatch(html, /\[进度\]/)
  assert.deepEqual(block, before)
  assert.equal(shadow.blockHTML({ ...block, raw: '[停滞自检] internal', text: '[停滞自检] internal' }), '')
  assert.match(shadow.blockHTML({ kind: 'error', id: 'err', text: '[LOG] 连接失败' }), /连接失败/)
})

test('沙箱实时与历史显示同源，伪 user 隐藏，真实输入与原始消息保留', () => {
  const display = shadow.createChatDisplay()
  const messages = [
    { id: 'u1', role: 'user', text: '请分析' },
    { id: 'injected', role: 'user', text: '[异步任务完成通知]\n任务详情' },
    { id: 'real', role: 'user', text: '[LOG] 我输入的示例', local: true },
    { id: 'confirmed', role: 'user', text: '[LOG] 已确认的真实输入', userAuthored: true },
    { id: 'a1', role: 'assistant', text: '[进度] 阶段=S1a 状态=执行中\n建议核对数据' },
    { id: 'a2', role: 'assistant', text: '[停滞自检]\ninternal' },
  ]
  const before = structuredClone(messages)
  const shown = display(messages)
  assert.deepEqual(shown.map((m) => m.id), ['u1', 'real', 'confirmed', 'a1'])
  assert.equal(shown.at(-1).text, '建议核对数据')
  assert.deepEqual(messages, before)

  const partial = { id: 'stream', role: 'assistant', text: '', local: true }
  for (const ch of '[进度] 阶段=S1a 状态=执行中\n建议核对数据') {
    partial.text += ch
    const current = display([partial], true)
    assert.ok(!current.length || '建议核对数据'.startsWith(current[0].text))
  }
  assert.equal(display([{ ...partial, local: false }])[0].text, '建议核对数据')
  // 后端轮询替换正文 / 切会话后可以重建缓存。
  assert.equal(display([{ ...partial, text: '新的结论' }])[0].text, '新的结论')
  assert.deepEqual(display([]), [])
})

test('新消息流式生成时，不把之前已完成的本地回复退回半成品', () => {
  const display = shadow.createChatDisplay()
  const previous = { id: 'previous', role: 'assistant', text: '产物在 artifacts/book/analysis/result.md', local: true }
  const expected = display([previous])[0].text
  const shown = display([previous, { id: 'current', role: 'assistant', text: '正在分析', local: true }], true)
  assert.equal(shown[0].text, expected)
  assert.equal(shown[1].text, '正在分析')
})

test('逐问模型结果、QA 与产物指针 JSON 不按字段名整段删除', () => {
  const payload = {
    question_id: 'q03', selected_model_id: 'm02', question_status: 'PENDING',
    candidates: [{ name: 'MILP', reason: '存在整数决策变量' }],
    primary_artifacts: ['artifacts/case/questions/q03/analysis_v2.md'],
    qa_report: { status: 'NOT_TESTED', note: '尚未收到用户实际运行结果' },
  }
  const raw = '```json\n' + JSON.stringify(payload, null, 2) + '\n```'
  assert.equal(clean(raw).display, raw)
  const view = shadow.createAssistantTextView()
  assert.equal(view(raw), raw)
})

test('等待人工、阻塞、部分完成与未知进度状态必须可见', () => {
  for (const status of ['已阻塞', '部分完成', 'WAIT_USER_RUN', 'NEEDS_INPUT']) {
    const raw = `[进度] 阶段=S4 剩余=[用户回传] 下步=请上传真实运行结果 状态=${status}`
    if (['已阻塞', '部分完成'].includes(status)) {
      assert.match(clean(raw).display, new RegExp(status))
      assert.match(clean(raw).display, /请上传真实运行结果/)
      assert.doesNotMatch(clean(raw).display, /\[进度\]|状态=/)
    } else assert.equal(clean(raw).display, raw)
    assert.equal(clean('```\n' + raw + '\n```').display, '```\n' + raw + '\n```')
  }
  assert.equal(clean('[进度] 阶段=S4 下步=请上传结果').display, '[进度] 阶段=S4 下步=请上传结果')
})

test('等待确认进度显示明确交接，保留全部字段且不虚构右栏表单', () => {
  const raw = '[进度] 阶段=S1b 完成=[S1a整题解析,q01完整分析] 进行中=[q01待确认] 剩余=[q02,q03,q04] 下步=等你确认问题一或直接说继续 状态=等待人工'
  const result = clean(raw)
  assert.match(result.display, /等待你确认下一步/)
  for (const field of ['S1b', 'S1a整题解析', 'q01完整分析', 'q01待确认', 'q02、q03、q04', '等你确认问题一或直接说继续']) {
    assert.ok(result.display.includes(field), field)
  }
  assert.doesNotMatch(result.display, /\[进度\]|右栏|已批准/)
  assert.equal(result.progress.status, '等待人工')
  assert.equal(clean(raw, { dropProtocol: false }).display, raw)
  const view = filter.createDialogueView()
  let input = ''
  for (const ch of raw) {
    input += ch
    assert.equal(view.sync(input).display, '')
  }
  assert.equal(view.sync(raw, true).display, result.display)
  const shown = shadow.createChatDisplay()([{ id: 'wait-q1', role: 'assistant', text: raw }])
  assert.equal(shown[0].text, result.display)
})

test('混有普通说明的围栏不因一条进度协议被整块隐藏', () => {
  const raw = '```text\n[进度] 阶段=S3 状态=执行中\n注意：本代码仅完成静态检查，用户仍须运行\n```'
  assert.equal(clean(raw).display, raw)
})

test('建模人工请求即使没有表单也可见，围栏中的决策内容原样保留', () => {
  const raw = '[HITL_REQUIRED] 问题=附件3缺失 选项=[补充附件, 使用示意数据并标注] 影响=问题三的可信度'
  const view = shadow.createAssistantTextView()
  const shown = view(raw)
  for (const part of ['需要你确认', '附件3缺失', '补充附件', '问题三的可信度']) assert.ok(shown.includes(part))
  const fenced = '```text\n' + raw + '\n```'
  assert.equal(clean(fenced).display, fenced)
})

test('任务回报的失败、缺件和下一步信息保留，包括未闭合回报', () => {
  for (const status of ['COMPLETED', 'PARTIAL', 'BLOCKED', 'FAILED']) {
    const raw = `【TASK_RESULT】\nstatus: ${status}\nmissing_artifacts: ["用户回传结果"]\nnext_action: 上传 results.csv\nsummary: 尚未经过数值验证\n【/TASK_RESULT】`
    const result = clean(raw)
    assert.doesNotMatch(result.display, /TASK_RESULT|missing_artifacts|next_action|summary:/)
    for (const text of ['用户回传结果', '上传 results.csv', '尚未经过数值验证']) assert.ok(result.display.includes(text))
    const open = raw.replace('\n【/TASK_RESULT】', '')
    assert.equal(clean(open).display, result.display)
  }
})

test('截图 YAML 回报隐藏内部字段路径，缺口影响与下一步保留且围栏后的正文不丢', () => {
  const raw = ['说明：问题二初析已完成。',
    '[进度] 阶段=QB 完成=[q02候选清单,初析正文,state] 进行中=[] 剩余=[模型选择,完整分析] 下步=请为问题二选择模型 状态=部分完成',
    '【TASK_RESULT】', '```yaml', 'status: PARTIAL', 'case_id: user-4mbvi2', 'question_id: q02',
    'artifacts:', '  - sub-abc/artifacts/user-4mbvi2/questions/q02/candidate_models.json',
    'missing_inputs:', '  - path: 父会话 analysis/facts.json', '    impact: 电价、负荷、光伏具体值缺失，本稿不含任何数值引用',
    'next_action: 请在右栏选择问题二模型，或在对话区说明你的选择', 'resumable: true', '```',
    '', '问题一已标记为通过，问题二初析已派发（后台运行）。'].join('\n')
  const result = clean(raw)
  assert.doesNotMatch(result.display, /TASK_RESULT|\[进度\]|status:|case_id:|question_id:|artifacts:|sub-abc|resumable:/)
  for (const text of ['部分完成', '模型选择', '请为问题二选择模型', '电价、负荷、光伏具体值缺失', '请在右栏选择问题二模型', '问题一已标记为通过']) assert.ok(result.display.includes(text), text)
  assert.ok(result.items.some(item => item.category === 'artifact' && item.dropped && item.text.includes('candidate_models.json')))
  assert.equal(clean(raw, { dropProtocol: false }).display, raw)
  const view = filter.createDialogueView()
  let input = ''
  for (const ch of raw) {
    input += ch
    assert.doesNotMatch(view.sync(input).display, /TASK_RESULT|status:|candidate_models\.json|resumable:/)
  }
  assert.equal(view.sync(raw, true).display, result.display)
  for (let split = 0; split <= raw.length; split++) {
    const stream = filter.createDialogueFilter()
    assert.equal([stream.push(raw.slice(0, split)), stream.push(raw.slice(split)), stream.flush()].map(chunk => chunk.display).join('').trimEnd(), result.display)
  }
})

test('数模运行路径、相对链接和代码版本哈希默认完整保留', () => {
  const hash = 'a'.repeat(64)
  const raw = `[运行说明](sub-1234/artifacts/case/code/README_RUN.md)\n代码 SHA256: ${hash}\n核对 task_abc123 的结果版本`
  const view = shadow.createAssistantTextView()
  assert.equal(view(raw), raw)
})

test('平台 synthetic 与压缩摘要用于过滤，普通标签用户消息在刷新后保留', () => {
  const display = shadow.createChatDisplay()
  const messages = [
    { id: 'synthetic', role: 'user', text: '运维补发，无约定前缀', metadata: { synthetic: true } },
    { id: '__compaction_summary__:old', role: 'user', text: '压缩摘要' },
    ...['PLAN', 'DECISION', 'LOG', 'PROGRESS'].map((tag) => ({ id: tag, role: 'user', text: `[${tag}] 请比较模型` })),
    { id: 'answer', role: 'assistant', text: '[DECISION] 推荐 MILP，因为含整数变量', metadata: { synthetic: true } },
  ]
  const result = display(messages)
  assert.deepEqual(result.map((m) => m.id), ['PLAN', 'DECISION', 'LOG', 'PROGRESS', 'answer'])
  assert.equal(result.at(-1).text, messages.at(-1).text)
})

test('审批超时平台留痕保留并标为系统，真实用户引用不会改身份', () => {
  const display = shadow.createChatDisplay()
  const text = '[平台留痕] 等待用户审核超时，模型选择表单已自动关闭'
  const [trace, user] = display([
    { id: 'trace', role: 'user', text, metadata: { synthetic: true } },
    { id: 'real-user', role: 'user', text, local: true },
  ])
  assert.equal(trace.displayRole, 'system')
  assert.equal(trace.text, '等待用户审核超时，模型选择表单已自动关闭')
  assert.equal(user.displayRole, undefined)
  assert.equal(user.text, text)
})
