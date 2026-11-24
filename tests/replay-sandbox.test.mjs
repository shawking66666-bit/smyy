import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'

const source = fs.readFileSync(new URL('../src/utils/replaySandbox.ts', import.meta.url), 'utf8')
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText

function bridge() {
  const listeners = new Set()
  const window = { addEventListener: (_, fn) => listeners.add(fn), removeEventListener: (_, fn) => listeners.delete(fn) }
  const exports = {}
  new Function('exports', 'window', compiled)(exports, window)
  const replies = [], opened = []
  const child = { postMessage: (...args) => replies.push(args) }
  const stop = exports.bindReplaySandbox({ contentWindow: child }, request => opened.push(request))
  return { child, opened, replies, stop, send(data, source = child) { for (const fn of listeners) fn({ data, source }) } }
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
