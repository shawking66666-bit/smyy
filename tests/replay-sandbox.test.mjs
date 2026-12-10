import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'

const source = fs.readFileSync(new URL('../src/utils/replaySandbox.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText

function bridge(load) {
  const listeners = new Set()
  const window = { addEventListener: (_, fn) => listeners.add(fn), removeEventListener: (_, fn) => listeners.delete(fn) }
  const exports = {}
  new Function('exports', 'window', compiled)(exports, window)
  const replies = [], opened = []
  const child = { postMessage: (...args) => replies.push(args) }
  const stop = load ? exports.bindReplayResources({ contentWindow: child }, load)
    : exports.bindReplaySandbox({ contentWindow: child }, request => opened.push(request))
  return { exports, child, opened, replies, stop, async send(data, source = child) { await Promise.all([...listeners].map(fn => fn({ data, source }))) } }
}

const request = { type: 'smyy:replay-sandbox-open', version: 1, codeName: 'run_all.py', files: [
  { path: 'case_config.py', content: 'CASE_ID = ""' }, { path: 'run_all.py', content: 'import q1' },
  { path: 'q1.py', content: 'print(42)' },
] }

test('当前复现窗口交出完整源码包和实际入口，并收到确认', () => {
  const b = bridge()
  b.send(request)
  assert.deepEqual(b.opened, [request])
  assert.deepEqual(b.replies, [[{ type: 'smyy:replay-sandbox-accepted', version: 1 }, '*']])
})

test('不接收其他 iframe、错误协议、缺失入口或非法文件路径', () => {
  const b = bridge()
  b.send(request, {})
  b.send({ ...request, version: 2 })
  b.send({ ...request, codeName: 'missing.py' })
  for (const path of ['../q1.py', '/q1.py', 'C:\\q1.py', './q1.py']) {
    b.send({ ...request, files: [...request.files, { path, content: '' }] })
  }
  b.send({ ...request, files: [null] })
  b.send({ ...request, files: [...request.files, request.files[0]] })
  assert.equal(b.opened.length, 0)
  assert.equal(b.replies.length, 0)
})

test('关闭复现后取消监听，再次打开仅有一个接收者', () => {
  const b = bridge()
  b.stop()
  b.send(request)
  assert.equal(b.opened.length, 0)
})

test('资源通道仅响应当前复现窗口的动画/论文请求，关闭后不回传未完成内容', async () => {
  const loaded = []
  const b = bridge(async kind => { loaded.push(kind); return { html: '<h1>本案例</h1>' } })
  const data = { type: 'smyy:replay-resource-request', version: 1, kind: 'animation' }
  await b.send(data, {})
  await b.send({ ...data, kind: 'arbitrary-url' })
  await b.send({ ...data, version: 2 })
  assert.equal(loaded.length, 0)
  await b.send(data)
  await b.send({ ...data, kind: 'paper' })
  assert.deepEqual(loaded, ['animation', 'paper'])
  assert.equal(b.replies[0][0].resource.html, '<h1>本案例</h1>')
  const pending = b.send(data)
  b.stop()
  await pending
  assert.equal(b.replies.length, 2)
})

test('平台读取失败明确回复错误，上传清单中的中文路径解析为当前站点地址', async () => {
  const b = bridge(async () => { throw new Error('network') })
  await b.send({ type: 'smyy:replay-resource-request', version: 1, kind: 'paper' })
  assert.match(b.replies[0][0].error, /失败/)
  const resource = b.exports.replayResourceFromCase('paper', { resultFilesJson: JSON.stringify([
    { name: '错误附件.pdf', category: 'paper', supportGroup: 'data', path: 'wrong.pdf' },
    { name: '正式论文.pdf', category: 'paper', path: 'p8/result/正式论文.pdf' },
    { name: 'main.tex', category: 'paper', url: '/case-files/p8/result/main.tex' },
  ]) }, 'https://smyy.example')
  assert.equal(resource.pdf, 'https://smyy.example/case-files/p8/result/' + encodeURIComponent('正式论文.pdf'))
  assert.equal(resource.texUrl, 'https://smyy.example/case-files/p8/result/main.tex')
  assert.deepEqual(b.exports.replayResourceFromCase('animation', { animationSegmentsJson: '[{"html":"<h1>整题</h1>"}]' }, 'https://smyy.example'), { html: '<h1>整题</h1>' })
  assert.throws(() => b.exports.replayResourceFromCase('paper', {}, 'https://smyy.example'), /尚未上传/)
})
