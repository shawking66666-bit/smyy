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
    contents: `export * from '@/utils/analysis/live/shadow'`,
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

test('[HITL_REQUIRED] 隐藏，保留闸门类别', () => {
  const raw = '[HITL_REQUIRED] 问题=选模型 选项=LP/MILP 影响=精度'
  const result = clean(raw)
  assert.equal(result.display, '')
  assert.ok(has(result, 'gate'))
  assert.ok(has(result, 'empty'))
})

test('【TASK_RESULT】整块隐藏，不留下 JSON 围栏', () => {
  const raw = [
    '结论：已完成。',
    '【TASK_RESULT】',
    '```json',
    '{"status":"COMPLETED","artifacts":["a.md"]}',
    '```',
    '【/TASK_RESULT】',
  ].join('\n')
  const result = clean(raw)
  assert.equal(result.display, '结论：已完成。')
  assert.ok(has(result, 'artifact'))
  assert.equal(has(result, 'empty'), false)
})

test('【TASK_RESULT】没有结束标记也会在收尾时折叠', () => {
  const raw = '结论。\n【TASK_RESULT】\n```json\n{"status":"COMPLETED"}\n```'
  const result = clean(raw)
  assert.equal(result.display, '结论。')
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

test('任务 ID、产物绝对路径、64 位哈希改成短写法', () => {
  const hash = 'a'.repeat(64)
  const raw = `已派发 task_8265bc9e…，产物在 \`artifacts/20261019_C_k3v9kt/analysis/facts_brief.md\`，校验 ${hash}。`
  const result = clean(raw)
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
  assert.match(kept.display, /后台任务/)
  assert.doesNotMatch(kept.display, /task_/)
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
  const view = filter.createDialogueView()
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
  shadow.resetShadowStats()
  const raw = '结论：先做 q01。\n[进度] 阶段=S1 完成=[收题] 状态=执行中'
  shadow.shadowText('live', raw, 'm-shadow-1')
  shadow.shadowText('live', raw, 'm-shadow-1')
  const result = shadow.getShadowStats()
  assert.equal(result.messages, 1)
  assert.equal(result.messagesWithNoise, 1)
  assert.equal(result.byCategory.progress, 1)
  assert.ok(result.samples.some((sample) => sample.category === 'progress'))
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
