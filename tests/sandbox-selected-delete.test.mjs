import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import vm from 'node:vm'

const require = createRequire(import.meta.url)
const { transformSync } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const panel = readFileSync(new URL('../src/components/sandbox/WorkspacePanel.vue', import.meta.url), 'utf8')
const handlers = panel.slice(panel.indexOf('async function askDeleteSelected()'), panel.indexOf('</script>'))
const compiledHandlers = transformSync(handlers, { loader: 'ts' }).code
const selected = 'output/result.csv'
const retained = 'output/keep/result.csv'
const ref = value => ({ value })

function setup() {
  const calls = []
  const ctx = {
    props: { protoId: 'p1' }, requestSeq: 1, busy: ref(false),
    selectedPaths: ref([]), files: ref([{ path: selected, size: 1 }, { path: retained, size: 2 }]),
    confirmClear: ref(false), confirmDelete: ref(false), deletingSelected: ref(false), clearing: ref(false),
    categories: ref({}), count: ref(2), totalBytes: ref(3), actionError: ref(''), saveMessage: ref(''),
    explain: error => error.message, emit: (...args) => calls.push(args),
    sandboxWorkspaceApi: {
      deleteSelected: async (id, paths) => { calls.push(['delete', id, ...paths]); return paths },
      clear: async id => { calls.push(['clear', id]); return 2 },
    },
  }
  vm.runInNewContext(compiledHandlers, ctx)
  return { ctx, calls }
}

test('selected deletion requires a selection and confirmation, and preserves the other file', async () => {
  const { ctx, calls } = setup()
  await ctx.askDeleteSelected()
  assert.deepEqual(calls, [])
  assert.equal(ctx.confirmDelete.value, false)
  ctx.selectedPaths.value = [selected]
  await ctx.askDeleteSelected()
  assert.deepEqual(calls, [])
  assert.equal(ctx.confirmDelete.value, true)
  await ctx.askDeleteSelected()
  assert.deepEqual(Array.from(calls[0]), ['delete', 'p1', selected])
  assert.deepEqual(Array.from(ctx.files.value, item => item.path), [retained])
  assert.equal(ctx.count.value, 1)
  assert.equal(ctx.totalBytes.value, 2)
})

test('switching from selected deletion to all requires a fresh confirmation', async () => {
  const { ctx, calls } = setup()
  ctx.selectedPaths.value = [selected]
  await ctx.askDeleteSelected()
  await ctx.askClear()
  assert.deepEqual(calls, [])
  assert.equal(ctx.confirmDelete.value, false)
  assert.equal(ctx.confirmClear.value, true)
  await ctx.askClear()
  assert.deepEqual(calls[0], ['clear', 'p1'])
  assert.equal(ctx.files.value.length, 0)
})

test('failed selected deletion keeps both files and never falls back to clearing', async () => {
  const { ctx, calls } = setup()
  ctx.selectedPaths.value = [selected]
  ctx.sandboxWorkspaceApi.deleteSelected = async () => { throw new Error('offline') }
  await ctx.askDeleteSelected()
  await ctx.askDeleteSelected()
  assert.deepEqual(calls, [])
  assert.equal(ctx.files.value.length, 2)
  assert.equal(ctx.actionError.value, 'offline')
})

test('browser worker unlinks only specified paths and keeps case inputs', async () => {
  const worker = readFileSync(new URL('../public/python-worker.js', import.meta.url), 'utf8')
  const nodes = new Map([
    ['/workspace/output', { mode: 1 }], ['/workspace/output/keep', { mode: 1 }],
    [`/workspace/${selected}`, { mode: 2 }], [`/workspace/${retained}`, { mode: 2 }],
    ['/workspace/data', { mode: 1 }], ['/workspace/data/example.csv', { mode: 2 }],
  ])
  const fs = {
    analyzePath(path) { return { exists: nodes.has(path), object: nodes.get(path) } },
    isLink: mode => mode === 3, isFile: mode => mode === 2,
    lstat: path => nodes.get(path), unlink: path => nodes.delete(path),
  }
  const messages = []
  const ctx = { fs, self: {}, performance, postMessage: message => messages.push(message) }
  vm.runInNewContext(worker + '\nruntime = { FS: fs }', ctx)
  await ctx.self.onmessage({ data: { type: 'deleteOutputs', paths: [selected, 'data/example.csv'] } })
  assert.equal(messages.at(-1).exitCode, 0)
  assert.equal(nodes.has(`/workspace/${selected}`), false)
  assert.equal(nodes.has(`/workspace/${retained}`), true)
  assert.equal(nodes.has('/workspace/data/example.csv'), true)
})
