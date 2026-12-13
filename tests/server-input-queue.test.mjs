import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const bundle = await build({ entryPoints: [path.resolve('src/utils/analysis/serverInputQueue.ts')], bundle: true,
  platform: 'browser', format: 'esm', write: false, define: { 'process.env.NODE_ENV': '\"production\"' } })
const { createServerInputQueue } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'))
const snap = revision => ({ revision, autoDrain: true, pauseReason: null, items: [] })
function ports(command) {
  const data = new Map()
  return { key: 'user:task', read: async () => snap(1), command,
    storage: { getItem: k => data.get(k) ?? null, setItem: (k,v) => data.set(k,v), removeItem: k => data.delete(k) } }
}
test('陈旧修订用最新快照重试，命令身份保持不变', async () => {
  const calls = []
  const queue = createServerInputQueue(ports(async cmd => {
    calls.push(structuredClone(cmd))
    return calls.length === 1 ? { ack: 'stale', snapshot: snap(2) } : { ack: 'accepted', snapshot: snap(3) }
  }))
  await queue.run('enqueue', { blocks: [{ type: 'text', text: '补充' }] })
  assert.equal(calls[0].commandId, calls[1].commandId)
  assert.deepEqual(calls.map(c => c.baseRevision), [1,2])
  assert.equal(queue.state.snapshot.revision, 3)
})
test('回执丢失、页面重建后核对同一条命令，不产生新身份', async () => {
  const calls = []
  const p = ports(async cmd => {
    calls.push(structuredClone(cmd))
    if (calls.length === 1) throw Error('断网')
    return { ack: 'duplicate', snapshot: snap(2) }
  })
  const original = createServerInputQueue(p)
  await assert.rejects(original.run('enqueue', { blocks: [{ type: 'text', text: '原消息' }] }))
  original.dispose()
  const restored = createServerInputQueue(p)
  assert.equal(restored.state.uncertain, true)
  await restored.verify()
  assert.deepEqual(calls[0], calls[1])
  assert.equal(restored.state.uncertain, false)
  assert.equal(p.storage.getItem(p.key), null)
})
test('明确拒绝不保留未知命令；销毁后的响应不覆盖快照', async () => {
  const queue = createServerInputQueue(ports(async () => ({ ack: 'rejected', reason: 'locked', snapshot: snap(2) })))
  await assert.rejects(queue.run('edit', {}), /无法再编辑/)
  assert.equal(queue.state.uncertain, false)
  let resolve
  const p = ports(async () => ({ ack: 'accepted', snapshot: snap(2) }))
  p.read = () => new Promise(r => { resolve = r })
  const old = createServerInputQueue(p)
  const reading = old.refresh()
  old.dispose(); resolve(snap(7)); await reading
  assert.equal(old.state.snapshot, null)
})
