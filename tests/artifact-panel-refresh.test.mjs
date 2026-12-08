import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const root = path.resolve(import.meta.dirname, '..')

const storage = new Map()
globalThis.localStorage = globalThis.sessionStorage = {
  getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: key => storage.delete(key),
}
globalThis.window = { location: { origin: 'http://localhost:5181' }, setTimeout, clearTimeout, addEventListener() {} }

let tree = []
let fetchTreeCalls = 0
globalThis.fetch = async raw => {
  const url = new URL(String(raw), window.location.origin)
  if (url.pathname.endsWith('/artifacts')) {
    fetchTreeCalls++
    return Response.json(tree)
  }
  throw new Error('Unexpected request: ' + url)
}

const headNodes = new Map()
const docListeners = new Map()
globalThis.document = {
  hidden: false,
  head: {
    appendChild(node) {
      if (node.id) headNodes.set(node.id, node)
    },
  },
  getElementById(id) {
    return headNodes.get(id) ?? null
  },
  createElement(tag) {
    return {
      tagName: tag.toUpperCase(),
      id: '',
      textContent: '',
      remove() {
        if (this.id) headNodes.delete(this.id)
      },
    }
  },
  addEventListener(type, fn) {
    docListeners.set(type, fn)
  },
  removeEventListener(type, fn) {
    if (docListeners.get(type) === fn) docListeners.delete(type)
  },
}

const bundled = await build({
  stdin: {
    contents: `export * from '@/utils/analysis/artifact/render';
      export { ARTIFACT_AUTO_REFRESH_MS, artifactMount, artifactRefresh, artifactReset } from '@/utils/analysis/artifact';
      export { refreshTaskScope } from '@/stores/taskScope';
      export { beginTask, setTaskCase, setTaskThread, removeTask } from '@/stores/tasks';`,
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  platform: 'browser',
  format: 'esm',
  write: false,
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' },
  plugins: [{
    name: 'alias',
    setup(api) {
      api.onResolve({ filter: /^@\// }, ({ path: name }) => {
        const base = path.join(root, 'src', name.slice(2))
        return { path: [`${base}.ts`, path.join(base, 'index.ts')].find(fs.existsSync) }
      })
    },
  }],
})

const M = await import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].text).toString('base64'))

function makeBox() {
  const listeners = new Map()
  return {
    isConnected: true,
    innerHTML: '',
    dataset: {},
    dispatched: [],
    querySelector: () => null,
    closest: () => ({ classList: { contains: name => name === 'on' } }),
    contains: () => false,
    addEventListener(type, fn) { listeners.set(type, fn) },
    removeEventListener(type, fn) { if (listeners.get(type) === fn) listeners.delete(type) },
    dispatchEvent(ev) { this.dispatched.push(ev.type) },
  }
}

test('开题生成阶段展示生成中与每 5 分钟自动刷新提示，且不误报未返回或没有产物', () => {
  const initialHtml = M.wallHTML({ files: [], loaded: false, loading: false, error: '', generating: true })
  assert.match(initialHtml, /智能体正在分析与生成中/)
  assert.match(initialHtml, /每 5 分钟自动刷新/)
  assert.doesNotMatch(initialHtml, /这个会话还没有产物|当前会话的产物接口未返回文件/)

  const generatingLoadedHtml = M.wallHTML({ files: [], loaded: true, loading: false, error: '', generating: true })
  assert.match(generatingLoadedHtml, /智能体正在分析与生成中/)
  assert.doesNotMatch(generatingLoadedHtml, /这个会话还没有产物/)

  const idleEmptyHtml = M.wallHTML({ files: [], loaded: true, loading: false, error: '', generating: false })
  assert.match(idleEmptyHtml, /当前会话的产物接口未返回文件/)
  assert.doesNotMatch(idleEmptyHtml, /这个会话还没有产物/)

  const nonEmptyHtml = M.wallHTML({
    files: [{ name: 'analysis_v1.0.md', path: 'artifacts/case/analysis/analysis_v1.0.md', size: 128, updatedAt: 100 }],
    loaded: true,
    loading: false,
    error: '',
  })
  assert.match(nonEmptyHtml, /每 5 分钟自动刷新/)
})

test('artifactMount 注册每 5 分钟自动刷新定时器并在卸载/重置时清理', async () => {
  assert.equal(M.ARTIFACT_AUTO_REFRESH_MS, 5 * 60 * 1000)

  const token = `header.${Buffer.from(JSON.stringify({ userId: 'auto-refresh-test', exp: 4000000000 })).toString('base64url')}.signature`
  localStorage.setItem('access_token', token)
  localStorage.setItem('agent_access_token', token)
  M.refreshTaskScope()
  const task = M.beginTask({ title: '自动刷新测试', protoId: '', fromDetail: false })
  M.setTaskCase(task.id, 'auto-refresh-case')
  M.setTaskThread(task.id, 'auto-refresh-session')

  const origSetInterval = globalThis.setInterval
  const origClearInterval = globalThis.clearInterval
  const intervals = new Map()
  let nextId = 1
  const cleared = []

  globalThis.setInterval = (fn, ms) => {
    const id = nextId++
    intervals.set(id, { fn, ms })
    return id
  }
  globalThis.clearInterval = id => {
    cleared.push(id)
    intervals.delete(id)
  }

  const box = makeBox()
  try {
    fetchTreeCalls = 0
    tree = [{ name: 'analysis_v1.0.md', type: 'file', path: 'artifacts/case/analysis/analysis_v1.0.md', size: 120, updatedAt: 100 }]

    M.artifactMount(box, 'auto-refresh-case')
    assert.equal(intervals.size, 1)
    const [firstId, entry] = [...intervals.entries()][0]
    assert.equal(entry.ms, 5 * 60 * 1000)

    // 触发一次 5 分钟定时刷新
    entry.fn()
    await new Promise(resolve => setTimeout(resolve, 20))
    assert.equal(fetchTreeCalls, 1)
    assert.match(box.innerHTML, /1 项/)
    assert.ok(box.dispatched.includes('artifacts-refreshed'))

    // 卸载时清理定时器
    M.artifactMount(null)
    assert.deepEqual(cleared, [firstId])
    assert.equal(intervals.size, 0)

    // 再次挂载后通过 artifactReset 清理定时器
    M.artifactMount(box, 'auto-refresh-case')
    assert.equal(intervals.size, 1)
    const secondId = [...intervals.keys()][0]
    M.artifactReset(box)
    assert.deepEqual(cleared, [firstId, secondId])
    assert.equal(intervals.size, 0)
  } finally {
    globalThis.setInterval = origSetInterval
    globalThis.clearInterval = origClearInterval
    M.removeTask(task.id)
    tree = []
  }
})
