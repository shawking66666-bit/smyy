/**
 * 案例库加载的并发语义（2026-10-23 P0 回归）。
 *
 * 修的是首页竞态：`main.ts` 预取 + 页面外壳再 await 时，旧实现看到 loading=true
 * 就直接 return，外壳拿到「空列表」并把它应用成内置题库；等真正的响应回来，
 * 已经没有人再调 applyCaseLibrary。这里锁住两条规则：
 *   1. 相同 admin 口径的并发调用必须复用同一个 Promise；
 *   2. 不同口径必须排队，不能并发跑两个列表请求。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const root = path.resolve(import.meta.dirname, '..')

const mocks = {
  '@/api/outsourcedCases': `
    export const outsourcedCaseApi = {
      list: async (admin) => {
        globalThis.__oc.calls.push(admin)
        return globalThis.__oc.next(admin)
      },
      dicts: async () => ({ categories: [], problemTypes: [], problemCodes: [], yearMin: 1985, yearMax: 2026 })
    }`,
}

const bundled = await build({
  stdin: {
    contents: `export { loadOutsourcedCases, reloadOutsourcedCases, outsourcedCases } from '@/stores/outsourcedCases';`,
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  platform: 'browser',
  format: 'esm',
  write: false,
  define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [
    {
      name: 'test-alias',
      setup(api) {
        api.onResolve({ filter: /^@\// }, (a) =>
          mocks[a.path] ? { path: a.path, namespace: 'mock' } : { path: path.join(root, 'src', a.path.slice(2)) + '.ts' },
        )
        api.onLoad({ filter: /.*/, namespace: 'mock' }, (a) => ({ contents: mocks[a.path], loader: 'js' }))
      },
    },
  ],
})
const mod = await import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].text).toString('base64'))

const deferred = () => {
  let resolve
  const promise = new Promise((r) => (resolve = r))
  return { promise, resolve }
}

test('相同口径复用 Promise，不同口径排队；结果按最后一次覆盖', async () => {
  const first = deferred()
  globalThis.__oc = { calls: [], next: () => first.promise }

  const a = mod.loadOutsourcedCases()
  const b = mod.loadOutsourcedCases()
  assert.equal(globalThis.__oc.calls.length, 1, '并发的同口径调用不应重复请求')
  assert.deepEqual(mod.outsourcedCases(), [])

  /* 管理员口径在公共请求之后排队：此刻不能立刻发第二个请求 */
  globalThis.__oc.next = async () => [{ protoId: 'p-admin' }]
  const admin = mod.loadOutsourcedCases(true)
  assert.equal(globalThis.__oc.calls.length, 1, '不同口径必须等前一次结束')

  first.resolve([{ protoId: 'p-public' }])
  await Promise.all([a, b, admin])

  assert.deepEqual(globalThis.__oc.calls, [false, true])
  assert.deepEqual(mod.outsourcedCases(), [{ protoId: 'p-admin' }])

  /* 强制重载：必须真的再发一次，而不是拿在飞的旧结果 */
  globalThis.__oc.next = async () => [{ protoId: 'p-fresh' }]
  await mod.reloadOutsourcedCases(true)
  assert.deepEqual(globalThis.__oc.calls, [false, true, true])
  assert.deepEqual(mod.outsourcedCases(), [{ protoId: 'p-fresh' }])
})