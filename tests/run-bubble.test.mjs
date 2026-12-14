import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

const source = fs.readFileSync(new URL('../src/legacy/prototype/workbench/analysis.ts', import.meta.url), 'utf8')
const seal = source.slice(source.indexOf('export function sealRunBubble'), source.indexOf('export function stickEl')).replace('export ', '')

test('收尾保留正文和闸门，移除空气泡，失败状态复用原气泡', () => {
  const context = vm.createContext({ esc: (text) => text.replaceAll('<', '&lt;') })
  vm.runInContext(seal, context)
  for (const [active, gate, note, keep] of [[false, false, '', false], [true, false, '', true], [false, true, '', true], [false, false, '任务已暂停', true], [true, false, '<失败>', true]]) {
    const head = { innerHTML: '正在处理' }
    let removed = false
    const el = { querySelector: (selector) => selector === '.gate-card' ? gate : head, remove: () => { removed = true } }
    assert.equal(context.sealRunBubble(el, {}, { liveActive: () => active, liveRender() {} }, note), keep)
    assert.equal(removed, !keep)
    if (keep) assert.equal(head.innerHTML, note ? `<p class="src-note" role="status">${note.replaceAll('<', '&lt;')}</p>` : '')
  }
})

test('开题暂停后在原气泡收尾，不追加错误或报告消息', () => {
  let tick, sealed, artifacts = 0, completed = 0
  const el = { querySelector: () => ({}) }
  const hooks = { reuse: () => Promise.resolve(false), start() {}, status: () => 'failed', failureText: () => '你暂停了这个任务' }
  const context = vm.createContext({ runtime: {}, analysisHeadHTML: () => '', getAnalysisHooks: () => hooks, analysisRef: () => ({ caseId: 'case' }), document: { createElement: () => el }, workHost: () => ({ appendChild() {} }), scrollBottom() {}, syncHead() {}, liveBoxHTML: () => '', setInterval: (fn) => { tick = fn; return 1 }, clearInterval() {}, sealRunBubble: (...args) => { sealed = args }, artifactCardBoot: () => { artifacts++ }, syncGate() {}, syncSteps() {}, refreshArtCard() {}, attachStripSync() {}, scrollBottomIfStick() {}, isTransportErrorText: () => false })
  context.workKey = () => 'task'
  const boot = source.slice(source.indexOf('const analysisBoots'), source.indexOf('export function analysisCodeNote')).replaceAll('export function', 'function')
  vm.runInContext(boot, context)
  context.analysisBoot('题目', false, () => { completed++ })
  tick()
  assert.equal(sealed[0], el)
  assert.equal(sealed[3], '你暂停了这个任务')
  assert.equal(artifacts, 1)
  assert.equal(completed, 1)
})
