import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const root = path.resolve(import.meta.dirname, '..')

const out = await build({
  stdin: {
    contents: `export { performCaseCodeCopy, resolveCaseCodeText, writeClipboardText } from '@/legacy/prototype/detail/copyCode';`,
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  platform: 'browser',
  format: 'esm',
  write: false,
  alias: { '@': path.join(root, 'src') },
})
const mod = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`)

test('BUG-008：点击复制按钮按下标写入真实代码正文并提示成功', async (t) => {
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  let copied = ''
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      clipboard: {
        writeText: async (text) => { copied = text },
      },
    },
  })
  t.after(() => {
    if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator)
  })

  const notices = []
  const files = [{ text: 'import numpy as np\nprint("hello")' }, { text: 'print("second")' }]
  const ok = await mod.performCaseCodeCopy({ dataset: { codeIdx: '0' } }, files, 'fallback', (m) => notices.push(m))
  assert.equal(ok, true)
  assert.equal(copied, 'import numpy as np\nprint("hello")')
  assert.deepEqual(notices, ['代码已复制到剪贴板'])
})

test('BUG-008：没有下标时退回读取同卡片 pre.code，剪贴板不可用时不误报成功', async (t) => {
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  let copied = ''
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      clipboard: {
        writeText: async (text) => { copied = text },
      },
    },
  })
  t.after(() => {
    if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator)
  })

  const domBtn = {
    dataset: { codeIdx: '-1' },
    closest: (selector) => selector === '.card'
      ? { querySelector: (sel) => sel === 'pre.code' ? { textContent: 'def solve():\n    return 42' } : null }
      : null,
  }
  const notices = []
  const ok = await mod.performCaseCodeCopy(domBtn, [], '', (m) => notices.push(m))
  assert.equal(ok, true)
  assert.equal(copied, 'def solve():\n    return 42')
  assert.deepEqual(notices, ['代码已复制到剪贴板'])

  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      clipboard: {
        writeText: async () => { throw new Error('denied') },
      },
    },
  })
  const failNotices = []
  const failOk = await mod.performCaseCodeCopy({ dataset: {} }, [], 'print(1)', (m) => failNotices.push(m))
  assert.equal(failOk, false)
  assert.deepEqual(failNotices, ['复制失败，请手动选中复制'])

  const emptyNotices = []
  const emptyOk = await mod.performCaseCodeCopy({ dataset: {} }, [], '', (m) => emptyNotices.push(m))
  assert.equal(emptyOk, false)
  assert.deepEqual(emptyNotices, ['暂无可复制的代码'])
})
