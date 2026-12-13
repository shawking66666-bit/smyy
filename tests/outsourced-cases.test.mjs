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
    export const CASE_DETAIL_SECTIONS = ['guide','animation','code','result','original','attachment']
    export const outsourcedCaseApi = {
      list: async (admin) => {
        globalThis.__oc.calls.push(admin)
        return globalThis.__oc.next(admin)
      },
      get: async (protoId, signal) => globalThis.__oc.detail(protoId, signal),
      getSection: async (protoId, section, signal) => {
        globalThis.__oc.sections.push([protoId, section])
        return globalThis.__oc.section(protoId, section, signal)
      },
      getReplay: async (url, signal) => {
        globalThis.__oc.replays.push(url)
        return globalThis.__oc.replay(url, signal)
      },
      dicts: async () => ({ categories: [], problemTypes: [], problemCodes: [], yearMin: 1985, yearMax: 2026 })
    }`,
  '@/utils/memberPayment': `export const casePaymentLabel = () => '登录后查看'`,
}

const bundled = await build({
  stdin: {
    contents: `
      export { loadOutsourcedCases, reloadOutsourcedCases, outsourcedCases, caseDetail, ensureCaseDetail, ensureCaseSection, ensureCaseSections, ensureCaseReplay, invalidateCaseDetail } from '@/stores/outsourcedCases';
      export { applyCaseDicts, applyCaseLibrary, CATS, TYPES, pcardHTML, loadCarouselCovers } from '@/legacy/prototype/home';
      export { coverThumbnail, restoreOriginalCover } from '@/utils/coverThumbnail';
      export { createPinia, setActivePinia } from 'pinia';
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
  define: {
    'process.env.NODE_ENV': '"production"',
    'import.meta.env': JSON.stringify({ BASE_URL: '/smyy/', VITE_AUTH_MODE: 'local' }),
  },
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
const storage = new Map()
globalThis.localStorage = {
  getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: key => storage.delete(key),
}
mod.setActivePinia(mod.createPinia())

test('卡片使用两档缩略图，外部和内置资源保留原地址', () => {
  const src = '/case-files/p13/cover/cover-123.png'
  const thumbnail = mod.coverThumbnail(src)
  assert.equal(thumbnail.src, src + '/thumbnail.jpg?width=480')
  assert.match(thumbnail.srcset, /width=480 1x, .*width=960 2x$/)
  for (const other of ['/cases/p1/cover/cover.jpg', 'https://cdn.test/image.png', '/case-files/p1/cover/a.webp']) {
    assert.deepEqual(mod.coverThumbnail(other), { src: other })
  }
  const card = mod.pcardHTML({ id: 'p13', title: '封面测试', coverImage: src }, true)
  assert.match(card, /data-src="\/case-files\/p13\/cover\/cover-123.png\/thumbnail.jpg/)
  assert.doesNotMatch(card, /\ssrc="/)
  assert.match(card, /<div class="cover has-image">/)
  assert.match(card, /\.decode\(\)/)
})

test('缩略图失败后只回退一次原图并移除响应式候选', () => {
  const attributes = new Map([['srcset', 'thumbnail 1x']])
  const image = { hasAttribute: key => attributes.has(key), removeAttribute: key => attributes.delete(key) }
  assert.equal(mod.restoreOriginalCover(image, '/original.png'), true)
  assert.equal(image.src, '/original.png')
  assert.equal(mod.restoreOriginalCover(image, '/original.png'), false)
})

test('轮播首屏仅请求可见项和相邻项，跳转及循环后继续补齐', () => {
  const images = Array.from({ length: 30 }, (_, i) => ({
    dataset: { src: `/cover-${i}.jpg`, srcset: `/cover-${i}.jpg 1x` },
    attributes: {},
    setAttribute(key, value) { this.attributes[key] = value },
    removeAttribute(key) { if (key === 'data-src') delete this.dataset.src },
  }))
  const track = { children: images.map(image => ({ querySelector: () => image.dataset.src ? image : null })) }
  mod.loadCarouselCovers(track, 4)
  assert.deepEqual(images.flatMap((image, i) => image.src ? [i] : []), [3, 4, 5, 6, 7])
  assert.equal(images[4].attributes.fetchpriority, 'high')
  assert.equal(images[3].attributes.fetchpriority, 'low')
  assert.equal(images[4].loading, 'eager')
  mod.loadCarouselCovers(track, 20)
  assert.deepEqual(images.slice(19, 24).map(image => !!image.src), [true, true, true, true, true])
  mod.loadCarouselCovers(track, 0)
  assert.ok(images[0].src)
  assert.equal(images[15].src, undefined)
})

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
    assert.deepEqual(mod.PROBLEMS[0].tags, [])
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

test('案例库内容一致时重复应用不重建卡片', (t) => {
  const previousDocument = globalThis.document
  const grid = { dataset: {}, childElementCount: 1, innerHTML: '' }
  globalThis.document = {
    getElementById: id => id === 'grid' ? grid : id === 'filters' ? { innerHTML: '' } : null,
    querySelectorAll: () => [],
    baseURI: 'https://example.test/smyy/',
  }
  t.after(() => { globalThis.document = previousDocument })

  const item = {
    protoId: 'p99-dedupe', title: '去重测试', year: '2026', category: '国赛本科',
    problemCode: 'A', coverImage: '/case-files/p99/cover/cover.png',
  }
  mod.applyCaseLibrary([item])
  mod.PROBLEMS[0].desc = '保持未重建'
  mod.applyCaseLibrary([item])
  assert.equal(mod.PROBLEMS[0].desc, '保持未重建')
})

test('首页筛选栏同步接入 smyy_case_dict 并合并现有案例标签', (t) => {
  const previousDocument = globalThis.document
  const filters = { innerHTML: '' }
  const grid = { dataset: {}, childElementCount: 0, innerHTML: '' }
  globalThis.document = {
    getElementById: id => id === 'filters' ? filters : id === 'grid' ? grid : null,
    querySelectorAll: () => [],
    baseURI: 'https://example.test/smyy/',
  }
  t.after(() => {
    mod.applyCaseDicts({ categories: [], problemTypes: [] })
    mod.applyCaseLibrary(null)
    globalThis.document = previousDocument
  })

  mod.applyCaseLibrary([
    { protoId: 'p1', title: '案例1', year: '2026', category: '国赛', problemType: '机理建模' },
  ])
  mod.applyCaseDicts({
    categories: ['国赛', '美赛MCM', '空标签赛别'],
    problemTypes: ['机理建模', '空标签题型'],
  })
  assert.deepEqual(mod.CATS, ['全部', '国赛', '美赛MCM', '空标签赛别'])
  assert.deepEqual(mod.TYPES, ['全部', '机理建模', '空标签题型'])
  assert.match(filters.innerHTML, /空标签赛别/)
  assert.match(filters.innerHTML, /空标签题型/)
})

test('首屏公共列表失败后的自动补拉不会覆盖已加载的管理端列表', async (t) => {
  const originalSetTimeout = globalThis.setTimeout
  const originalClearTimeout = globalThis.clearTimeout
  const timers = new Map()
  let nextTimerId = 1
  globalThis.setTimeout = (fn) => {
    const id = nextTimerId++
    timers.set(id, fn)
    return id
  }
  globalThis.clearTimeout = (id) => {
    timers.delete(id)
  }
  t.after(() => {
    globalThis.setTimeout = originalSetTimeout
    globalThis.clearTimeout = originalClearTimeout
  })

  globalThis.__oc = { calls: [], next: async () => { throw new Error('public fail') } }
  await mod.reloadOutsourcedCases(false)
  assert.equal(timers.size, 1)

  globalThis.__oc.next = async () => [{ protoId: 'p-admin-ok' }]
  await mod.loadOutsourcedCases(true)
  assert.equal(timers.size, 0, '进入管理端应取消公共列表自动补拉定时器')
  assert.deepEqual(mod.outsourcedCases(), [{ protoId: 'p-admin-ok' }])
})

test('详情只取 meta，section 按 protoId:section 单飞，复现优先 replayUrl', async () => {
  globalThis.__oc = {
    sections: [],
    replays: [],
    detail: async id => ({
      protoId: id, title: '分段案例', version: 7, hasGuide: true,
      videoUrl: '/case-files/p9/video/a.mp4', videoName: 'a.mp4',
      replayUrl: '/case-files/p9/replay/r.html',
    }),
    section: async (id, section) => ({
      protoId: id, section, version: 7,
      guideFilesJson: '[{"name":"guide.md","text":"guide-body"}]',
    }),
    replay: async url => `<html>${url}</html>`,
  }

  const detail = await mod.ensureCaseDetail('p9')
  assert.equal(detail.guideFilesJson, null, 'meta 请求不应顺带拉正文')
  assert.equal(detail.videoFile.name, 'a.mp4', 'videoUrl/videoName 还原成老 videoFile')
  assert.equal(detail.videoFile.path, 'p9/video/a.mp4')

  const [first, second] = await Promise.all([
    mod.ensureCaseSection('p9', 'guide'),
    mod.ensureCaseSection('p9', 'guide'),
  ])
  assert.deepEqual(globalThis.__oc.sections, [['p9', 'guide']], '并发的同键 section 只打一次接口')
  assert.equal(first, second)
  assert.match(mod.caseDetail('p9').guideFilesJson, /guide-body/)

  assert.equal(await mod.ensureCaseReplay('p9'), '<html>/case-files/p9/replay/r.html</html>')
  assert.deepEqual(globalThis.__oc.replays, ['/case-files/p9/replay/r.html'])

  mod.invalidateCaseDetail('p9')
  assert.equal(mod.caseDetail('p9'), null, '失效同时清掉 meta/section/replay')
  assert.equal(await mod.ensureCaseReplay('p9'), '<html>/case-files/p9/replay/r.html</html>')
  assert.equal(globalThis.__oc.replays.length, 2, '失效后旧 URL 缓存不能继续命中')
})

test('旧完整详情保留正文和文件名，六板块直接复用响应，包括显式空板块', async () => {
  const legacy = {
    protoId: 'p-legacy', version: 34,
    guideHtml: null, guideFilesJson: '[{"name":"guide.html","text":"教程"}]', guideFileName: 'p-legacy/guide/guide.html',
    animationHtml: null, animationSegmentsJson: null,
    codeText: null, codeFilesJson: '[{"name":"main.py","text":"print(1)"}]',
    resultHtml: null, resultFilesJson: '[{"name":"main.pdf","category":"paper","path":"p-legacy/result/main.pdf"}]',
    originalFilesJson: null, attachmentFilesJson: null,
    replayHtml: '<html>复现</html>', replayFileName: 'p-legacy/replay/复现.html',
  }
  globalThis.__oc = { sections: [], detail: async () => legacy, section: async () => { throw Error('旧后端不支持分段') } }
  const detail = await mod.ensureCaseSections(legacy.protoId)
  for (const [key, value] of Object.entries(legacy)) assert.equal(detail[key], value, key)
  assert.deepEqual(globalThis.__oc.sections, [])
  assert.equal(await mod.ensureCaseReplay(legacy.protoId), legacy.replayHtml)
  assert.equal((await mod.ensureCaseSection(legacy.protoId, 'original')).originalFilesJson, null)
})

test('新接口正文加载失败时全量编辑读取拒绝，重试可以保留已加载板块并补齐', async () => {
  globalThis.__oc = {
    sections: [], detail: async id => ({ protoId: id, version: 1, replayUrl: '/case-files/p-section-error/replay/复现.html' }),
    section: async (id, section) => {
      if (section === 'result') throw Error('论文读取失败')
      return { protoId: id, section, version: 1, codeFilesJson: section === 'code' ? '[{"name":"main.py"}]' : undefined }
    },
  }
  await assert.rejects(mod.ensureCaseSections('p-section-error'), /论文读取失败/)
  globalThis.__oc.section = async (id, section) => ({ protoId: id, section, version: 1, resultFilesJson: '[{"name":"paper.pdf"}]' })
  const detail = await mod.ensureCaseSections('p-section-error')
  assert.match(detail.resultFilesJson, /paper.pdf/)
  assert.match(detail.codeFilesJson, /main.py/)
  assert.equal(detail.replayFileName, 'p-section-error/replay/复现.html')
})
