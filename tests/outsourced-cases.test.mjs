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
    contents: `
      export { loadOutsourcedCases, reloadOutsourcedCases, outsourcedCases } from '@/stores/outsourcedCases';
      export { applyCaseLibrary, pcardHTML } from '@/legacy/prototype/home';
      export { PROBLEMS, BASE_PROBLEMS } from '@/legacy/prototype/data/problems';
      export { caseCoverOf } from '@/utils/caseCover';
    `,
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  platform: 'browser',
  format: 'esm',
  write: false,
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env.BASE_URL': '"/smyy/"' },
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

  await mod.loadOutsourcedCases(true)
  assert.deepEqual(globalThis.__oc.calls, [false, true, true], '页面往返应复用已加载的同口径案例')
  globalThis.__oc.next = async () => [{ protoId: 'p-public-again' }]
  await mod.loadOutsourcedCases(false)
  assert.deepEqual(globalThis.__oc.calls, [false, true, true, false], '不能把管理员结果当成公共案例缓存')
  assert.deepEqual(mod.outsourcedCases(), [{ protoId: 'p-public-again' }])
})

test('空列表也是成功缓存；强制刷新等待在飞请求后仍重新请求', async () => {
  globalThis.__oc = { calls: [], next: async () => [] }
  await mod.reloadOutsourcedCases()
  await mod.loadOutsourcedCases()
  assert.deepEqual(globalThis.__oc.calls, [false])

  const pending = deferred()
  globalThis.__oc.next = () => pending.promise
  const first = mod.reloadOutsourcedCases()
  const second = mod.reloadOutsourcedCases()
  globalThis.__oc.next = async () => [{ protoId: 'p-after-pending' }]
  pending.resolve([{ protoId: 'p-pending' }])
  await Promise.all([first, second])
  assert.deepEqual(globalThis.__oc.calls, [false, false, false])
  assert.deepEqual(mod.outsourcedCases(), [{ protoId: 'p-after-pending' }])
})

test('失败不作为成功缓存，下一次访问可重新加载', async () => {
  globalThis.__oc = { calls: [], next: async () => { throw new Error('offline') } }
  await mod.reloadOutsourcedCases()
  globalThis.__oc.next = async () => [{ protoId: 'p-retry' }]
  await mod.loadOutsourcedCases()
  assert.deepEqual(globalThis.__oc.calls, [false, false])
  assert.deepEqual(mod.outsourcedCases(), [{ protoId: 'p-retry' }])
})

test('管理列表切回公共页面，等待期间不能把管理列表当公共缓存展示', async () => {
  globalThis.__oc = { calls: [], next: async () => [{ protoId: 'draft-admin' }] }
  await mod.reloadOutsourcedCases(true)
  const pending = deferred()
  globalThis.__oc.next = () => pending.promise
  const publicLoad = mod.loadOutsourcedCases()
  assert.deepEqual(mod.outsourcedCases(), [])
  pending.resolve([{ protoId: 'published-public' }])
  await publicLoad
  assert.deepEqual(mod.outsourcedCases(), [{ protoId: 'published-public' }])
})

test('首页与案例管理只为身份吻合的案例回填内置资料', (t) => {
  const previousDocument = globalThis.document
  const nodes = { filters: {}, grid: {} }
  globalThis.document = { getElementById: id => nodes[id] ?? null, baseURI: 'https://example.test/smyy/' }
  t.after(() => {
    mod.applyCaseLibrary(null)
    globalThis.document = previousDocument
  })

  const builtin = mod.BASE_PROBLEMS.find(problem => problem.id === 'p3')
  const original = {
    protoId: builtin.id, title: builtin.title, year: builtin.year,
    category: builtin.cat, problemCode: 'C', coverImage: null,
  }
  const migrated = {
    protoId: 'p12', title: '与星共舞（DWTS）', year: '2026',
    category: '美赛MCM', problemCode: 'C', coverImage: null,
  }
  const reused = { ...original, title: '独立赛题', summary: '新题简介', coverImage: '/case-files/own.png' }
  const sameTitle = { ...original, protoId: 'p30' }
  const anotherYear = { ...original, year: '2025' }
  const unrelatedMigrationId = { ...migrated, title: '独立赛题' }
  mod.applyCaseLibrary([reused])
  assert.equal(mod.PROBLEMS[0].desc, reused.summary)
  for (const item of [reused, sameTitle, anotherYear, unrelatedMigrationId]) {
    mod.applyCaseLibrary([item])
    assert.equal(mod.PROBLEMS[0].coverFallback, '')
    assert.equal(mod.PROBLEMS[0].demo, undefined)
    assert.deepEqual(mod.PROBLEMS[0].tags, [item.category])
    assert.equal(mod.caseCoverOf(item), item.coverImage || '')
  }
  mod.applyCaseLibrary([migrated])
  assert.equal(mod.PROBLEMS[0].id, 'p12')
  assert.equal(mod.PROBLEMS[0].coverFallback, 'https://example.test/smyy/cases/p8/cover/cover.jpg')
  assert.equal(mod.caseCoverOf(migrated), mod.PROBLEMS[0].coverFallback)

  mod.applyCaseLibrary([original])
  assert.equal(mod.PROBLEMS[0].desc, builtin.desc)
  assert.equal(mod.PROBLEMS[0].coverFallback, mod.caseCoverOf(original))
  assert.equal(mod.PROBLEMS[0].demo, true)

  mod.applyCaseLibrary([])
  assert.deepEqual(mod.PROBLEMS, [])
})

test('首页列表与轮播过滤封面报错，使用正常简介', (t) => {
  const previousDocument = globalThis.document
  const nodes = { filters: {}, grid: {} }
  globalThis.document = { getElementById: id => nodes[id] ?? null }
  t.after(() => {
    mod.applyCaseLibrary(null)
    globalThis.document = previousDocument
  })

  const builtin = mod.BASE_PROBLEMS.find(problem => problem.id === 'p3')
  mod.applyCaseLibrary([
    { protoId: builtin.id, title: builtin.title, summary: '生图服务响应超时，请稍后重试' },
    {
      protoId: 'p30', title: '独立赛题', summary: '封面生图服务调用失败，请检查服务配置或稍后重试',
      guideHtml: '<html><body><p class="lead">本实训按七个步骤推进。</p></body></html>',
    },
    { protoId: 'p31', title: '另一道赛题', summary: '生图服务返回 HTTP 503，请检查上游服务状态' },
    {
      protoId: 'p32', title: '自定义赛题', summary: '  分析配送失败对路线和成本的影响。  ',
      guideHtml: '<html><body><p class="lead">本实训按七个步骤推进。</p></body></html>',
    },
  ])

  assert.match(nodes.grid.innerHTML, /独立赛题<\/h4><div class="mtags">/)
  assert.match(nodes.grid.innerHTML, /另一道赛题<\/h4><div class="mtags">/)
  assert.match(nodes.grid.innerHTML, /自定义赛题<\/h4><p>分析配送失败对路线和成本的影响。<\/p>/)
  assert.doesNotMatch(nodes.grid.innerHTML, /生图服务/)
  assert.doesNotMatch(nodes.grid.innerHTML, /本实训/)
  const [builtinCard, independentCard, anotherCard, customCard] = mod.PROBLEMS
  assert.equal(builtinCard.desc, builtin.desc)
  assert.ok(mod.pcardHTML(builtinCard).includes(`<p>${builtin.desc}</p>`))
  assert.doesNotMatch(mod.pcardHTML(independentCard), /<p>/)
  assert.doesNotMatch(mod.pcardHTML(anotherCard), /<p>/)
  assert.match(mod.pcardHTML(customCard), /<p>分析配送失败对路线和成本的影响。<\/p>/)
})
