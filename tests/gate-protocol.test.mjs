/**
 * 闸门表单协议归一化的离线用例（零后端、零浏览器）。
 *
 * 覆盖 `utils/analysis/gate.ts` —— 它是「中断 → 卡片字段」的唯一解析层，
 * 渲染层（`core.ts` 的桥接段、`ChatPanel.vue`）都只认它给的平铺描述。
 * 这里钉住三件容易回退的事：
 *   ① `other-text` 必须**保留**成独立 kind（早先被并进 radio-group，
 *      于是闸门 1'A 的「动画档数方案」、1'B 的「自填模型」都画不出输入框，
 *      用户选了「其他」却没地方写）；
 *   ② 没有候选的 other-text 要退化成单行文本（画一个只有「其他」的空组等于没得选）；
 *   ③ 字段级约束（minLength / maxLength / pattern）要透传，渲染层据此当场拦。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const root = path.resolve(import.meta.dirname, '..')

const bundled = await build({
  stdin: {
    contents: `export { gateFromInterrupts, gatePayload, OTHER_PICK } from '@/utils/analysis/gate';`,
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
      api.onResolve({ filter: /^@\// }, (a) => ({ path: path.join(root, 'src', a.path.slice(2)) + '.ts' }))
    },
  }],
})
const mod = await import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].text).toString('base64'))

/** 造一条表单中断 */
const intr = (toolName, input, id = 'reply:call_1') => ({
  id,
  toolCallId: 'call_1',
  message: '',
  metadata: { toolName, toolInput: input },
})

const pageOf = (...items) => ({ pages: [{ items }], title: '整题确认' })

test('other-text 保留成独立控件，并带上候选列表', () => {
  const spec = mod.gateFromInterrupts([intr('ui_form_advanced', pageOf(
    { key: 'tier_plan', kind: 'other-text', label: '动画档数方案', options: ['全局一档', '每问一档'], required: true },
  ))])
  assert.ok(spec)
  const f = spec.fields[0]
  assert.equal(f.kind, 'other-text', '不能退化成 radio-group（那样「其他」没有输入框）')
  assert.deepEqual(f.options, ['全局一档', '每问一档'])
  assert.equal(f.required, true)
  assert.equal(mod.OTHER_PICK, '__other__', '渲染层与取值层靠这个字面量对齐')
})

test('other-text 没有候选 → 退化成单行文本（只剩自由填写）', () => {
  const spec = mod.gateFromInterrupts([intr('ui_form_advanced', pageOf(
    { key: 'model_other', kind: 'other-text', label: '自填模型' },
  ))])
  assert.equal(spec.fields[0].kind, 'text')
})

test('下拉 / 单选没有候选也退化成文本（不许画空控件）', () => {
  const spec = mod.gateFromInterrupts([intr('ui_form_advanced', pageOf(
    { key: 'a', kind: 'select', label: 'A' },
    { key: 'b', kind: 'radio-group', label: 'B' },
    { key: 'c', kind: 'checkbox-group', label: 'C' },
  ))])
  assert.deepEqual(spec.fields.map((f) => f.kind), ['text', 'text', 'text'])
})

test('字段级约束透传（minLength / maxLength / pattern / min / max / step）', () => {
  const spec = mod.gateFromInterrupts([intr('ui_form_advanced', pageOf(
    { key: 'q', kind: 'text', label: '题号', minLength: 2, maxLength: 8, pattern: '^[0-9]+$' },
    { key: 'n', kind: 'number', label: '问数', min: 1, max: 6, step: 1 },
  ))])
  const [q, n] = spec.fields
  assert.equal(q.minLength, 2)
  assert.equal(q.maxLength, 8)
  assert.equal(q.pattern, '^[0-9]+$')
  assert.equal(n.min, 1)
  assert.equal(n.max, 6)
  assert.equal(n.step, 1)
})

test('ui_gate 没给 pages → 按平台约定补 decision + feedback', () => {
  const spec = mod.gateFromInterrupts([intr('ui_gate', { title: '闸门 1\'C · 满意度确认' })])
  assert.equal(spec.title, '闸门 1\'C · 满意度确认')
  assert.deepEqual(spec.fields.map((f) => f.key), ['decision', 'feedback'])
  assert.equal(spec.fields[0].required, true)
  assert.deepEqual(spec.fields[0].options, ['通过', '不通过'])
})

test('没有 id / 没有可用字段 → null（调用方必须如实收尾，不许假装已处理）', () => {
  assert.equal(mod.gateFromInterrupts([]), null)
  assert.equal(mod.gateFromInterrupts([{ id: '', metadata: { toolName: 'ui_gate' } }]), null)
  assert.equal(mod.gateFromInterrupts([intr('ui_form_advanced', { pages: [{ items: [{ label: '没有 key' }] }] })]), null)
})

test('提交载荷：值是 JSON 字符串，字段少的也照样带出去', () => {
  const payload = mod.gatePayload({ pairing: '题面与附件一致', tier_plan: '每问一档' })
  assert.deepEqual(JSON.parse(payload.output), { pairing: '题面与附件一致', tier_plan: '每问一档' })
  assert.deepEqual(JSON.parse(mod.gatePayload(null).output), {})
})
