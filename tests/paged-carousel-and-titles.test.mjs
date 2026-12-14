import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const vue = require('vue')

function loadModule(relativePath, mocks) {
  const source = fs.readFileSync(new URL(relativePath, import.meta.url), 'utf8')
  const compiled = ts.transpile(source, { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS })
  const mod = { exports: {} }
  const customRequire = (specifier) => {
    if (specifier === 'vue') return vue
    if (specifier in mocks) return mocks[specifier]
    return require(specifier)
  }
  new Function('exports', 'require', 'module', compiled)(mod.exports, customRequire, mod)
  return mod.exports
}

function makeElement(id = '') {
  const listeners = new Map()
  return {
    id,
    children: [],
    style: {
      props: {},
      setProperty(k, v) { this.props[k] = v },
      removeProperty(k) { delete this[k] },
    },
    clientWidth: 1000,
    offsetWidth: 296,
    disabled: false,
    innerHTML: '',
    offsetHeight: 0,
    get firstElementChild() { return this.children[0] || null },
    getBoundingClientRect() { return { width: 296, top: 0, bottom: 300 } },
    replaceChildren(...nodes) { this.children = nodes },
    cloneNode() { return makeElement(this.id + '-clone') },
    matches() { return !!this.hovered },
    addEventListener(type, handler, opts) {
      if (opts?.signal?.aborted) return
      const set = listeners.get(type) || new Set()
      set.add(handler)
      listeners.set(type, set)
      opts?.signal?.addEventListener('abort', () => set.delete(handler), { once: true })
    },
    removeEventListener(type, handler) {
      listeners.get(type)?.delete(handler)
    },
    listenerCount(type) { return listeners.get(type)?.size || 0 },
    dispatch(type) { for (const handler of listeners.get(type) || []) handler({ type }) },
  }
}

test('pagedCarousel guards null cards, survives failed go(), and cleans up resize listener', async (t) => {
  const elements = new Map([
    ['car-view', makeElement('car-view')],
    ['car-track', makeElement('car-track')],
    ['car-dots', makeElement('car-dots')],
    ['car-prev', makeElement('car-prev')],
    ['car-next', makeElement('car-next')],
  ])
  const heroBox = makeElement('hero-reco')
  const winListeners = new Map()

  const prevDoc = globalThis.document
  const prevWin = globalThis.window
  const prevStyle = globalThis.getComputedStyle

  globalThis.document = {
    hidden: false,
    getElementById: (id) => elements.get(id) || null,
    querySelector: (sel) => (sel === '.hero-reco' ? heroBox : null),
    createElement: (tag) => {
      if (tag === 'template') {
        let html = ''
        return {
          set innerHTML(v) { html = v },
          get innerHTML() { return html },
          get content() {
            return { firstElementChild: html ? makeElement('card') : null }
          },
        }
      }
      return makeElement(tag)
    },
  }
  globalThis.window = {
    innerHeight: 900,
    addEventListener(type, handler, opts) {
      if (opts?.signal?.aborted) return
      const set = winListeners.get(type) || new Set()
      set.add(handler)
      winListeners.set(type, set)
      opts?.signal?.addEventListener('abort', () => set.delete(handler), { once: true })
    },
  }
  globalThis.getComputedStyle = () => ({ columnGap: '16px' })

  let carousel = null
  try {
    let failPage2 = false
    let page1Empty = false
    const { createPagedCarousel } = loadModule('../src/legacy/prototype/pagedCarousel.ts', {
      '@/api/outsourcedCases': {
        outsourcedCaseApi: {
          featuredPage: async (page) => {
            if (page === 2 && failPage2) throw new Error('network error')
            if (page === 1 && page1Empty) {
              return { items: [], total: 35, page: 1, size: 10 }
            }
            const start = (page - 1) * 10
            const count = Math.max(0, Math.min(10, 35 - start))
            return {
              items: Array.from({ length: count }, (_, i) => ({
                protoId: `p${start + i + 1}`,
                title: `Case ${start + i + 1}`,
              })),
              total: 35,
              page,
              size: 10,
            }
          },
        },
      },
    })

    const states = []
    carousel = createPagedCarousel({
      toProblem: (c) => ({ id: c.protoId, title: c.title }),
      cardHTML: (p) => {
        if (!p || !p.title) throw new TypeError('Cannot read properties of null')
        return `<div class="pcard">${p.title}</div>`
      },
      loadCovers: () => {},
      isHome: () => true,
      onState: (...args) => states.push(args),
      onCards: () => {},
    })

    await carousel.init()
    carousel.install()
    assert.equal(winListeners.get('resize')?.size, 1)
    assert.ok(elements.get('car-track').children.length > 0)

    // Page 2 (items 11..20) has not been loaded when total=35; failure must not advance index
    failPage2 = true
    await carousel.go(12)
    assert.equal(states.at(-1)[0], 0, 'failed navigation should not advance index')

    // Even if a fetched page has missing cards (total > 0, items = []), render() must not throw
    const sparseCarousel = createPagedCarousel({
      toProblem: (c) => ({ id: c.protoId, title: c.title }),
      cardHTML: (p) => {
        if (!p || !p.title) throw new TypeError('Cannot read properties of null')
        return `<div class="pcard">${p.title}</div>`
      },
      loadCovers: () => {},
      isHome: () => true,
      onState: () => {},
      onCards: () => {},
    })
    page1Empty = true
    await sparseCarousel.init()
    assert.doesNotThrow(() => sparseCarousel.render())
    sparseCarousel.destroy()

    failPage2 = false
    await t.test('手动切换后等待完整间隔，避免旧自动计时造成连跳', async (t) => {
      carousel.stop()
      t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
      carousel.start()
      try {
        t.mock.timers.tick(3000)
        await carousel.go(5)
        t.mock.timers.tick(800)
        for (let i = 0; i < 12; i++) await Promise.resolve()
        t.mock.timers.tick(650)
        for (let i = 0; i < 12; i++) await Promise.resolve()
        assert.equal(states.at(-1)[0], 5, '手动操作后旧计时不应立即再切一张')
        t.mock.timers.tick(2350)
        for (let i = 0; i < 12; i++) await Promise.resolve()
        t.mock.timers.tick(650)
        for (let i = 0; i < 12; i++) await Promise.resolve()
        assert.equal(states.at(-1)[0], 6, '完整等待后应恢复自动播放')
      } finally { carousel.stop() }
    })

    await t.test('按钮和圆点所在的轮播整体悬停时暂停，移出后重新计时', async (t) => {
      t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
      heroBox.hovered = true
      heroBox.dispatch('mouseenter')
      carousel.start()
      try {
        const before = states.at(-1)[0]
        t.mock.timers.tick(4000)
        for (let i = 0; i < 12; i++) await Promise.resolve()
        t.mock.timers.tick(650)
        for (let i = 0; i < 12; i++) await Promise.resolve()
        assert.equal(states.at(-1)[0], before)
        heroBox.hovered = false
        heroBox.dispatch('mouseleave')
        t.mock.timers.tick(3800)
        for (let i = 0; i < 12; i++) await Promise.resolve()
        t.mock.timers.tick(650)
        for (let i = 0; i < 12; i++) await Promise.resolve()
        assert.equal(states.at(-1)[0], before + 1)
      } finally { heroBox.hovered = false; carousel.stop() }
    })

    await t.test('首屏从隐藏状态显示后先测量，再生成足够覆盖视口的卡片', () => {
      const viewport = elements.get('car-view')
      Object.defineProperty(viewport, 'clientWidth', {
        configurable: true,
        get: () => heroBox.style.display === 'none' ? 0 : 1600,
      })
      heroBox.style.display = 'none'
      carousel.measure()
      carousel.render()
      assert.equal(states.at(-1)[2], 4)
      assert.equal(elements.get('car-track').children.length, 9, '首屏必须包含四张可见卡片及两侧缓冲')
    })

    await t.test('卡片的视觉缩放不应改变布局步长', () => {
      elements.get('car-track').firstElementChild.getBoundingClientRect = () => ({ width: 285.64 })
      carousel.measure()
      assert.equal(states.at(-1)[3], 312, '步长应使用296px布局宽度加16px间隙')
    })

    // destroy() must remove window resize and hover listeners via AbortController
    carousel.destroy()
    assert.equal(winListeners.get('resize')?.size, 0)
    assert.equal(elements.get('car-view').listenerCount('mouseenter'), 0)
    assert.equal(heroBox.listenerCount('mouseenter'), 0)
  } finally {
    carousel?.destroy()
    globalThis.document = prevDoc
    globalThis.window = prevWin
    globalThis.getComputedStyle = prevStyle
  }
})

test('ensurePublicCaseTitles caches missing IDs, resets on invalidate, and retries on request error', async () => {
  let requestedBatches = []
  let shouldReject = false
  const store = loadModule('../src/stores/outsourcedCases.ts', {
    '@/api/outsourcedCases': {
      CASE_DETAIL_SECTIONS: ['guide', 'animation', 'code', 'result', 'original', 'attachment'],
      outsourcedCaseApi: {
        publicTitles: async (ids) => {
          requestedBatches.push([...ids])
          if (shouldReject) throw new Error('temporary 503')
          const out = {}
          if (ids.includes('p1')) out.p1 = 'Case One'
          // p999 is intentionally omitted (hidden or nonexistent)
          return out
        },
      },
    },
    '@/data/caseInputs': { invalidateCaseInputParseCache() {} },
    '@/utils/caseMaterialArchive': {
      invalidateCaseInputParseCache() {},
      invalidateCaseMaterialParseCache() {},
      invalidateCaseMaterialArchiveCache() {},
    },
  })

  // First call fetches p1 and p999; p1 resolves, p999 is remembered as missing
  const pending = store.ensurePublicCaseTitles(['p1', 'p999'])
  assert.equal(await store.resolvePaymentTitle('p1'), 'Case One')
  await pending
  assert.deepEqual(requestedBatches, [['p1', 'p999']])
  assert.equal(store.publicCaseTitle('p1'), 'Case One')
  assert.equal(store.publicCaseTitle('p999'), '')

  // Second call with same IDs must not trigger another request
  await store.ensurePublicCaseTitles(['p1', 'p999'])
  assert.equal(requestedBatches.length, 1)

  // Transient error must NOT mark IDs as permanently missing
  shouldReject = true
  await assert.rejects(() => store.ensurePublicCaseTitles(['p888']), /temporary 503/)
  shouldReject = false
  await store.ensurePublicCaseTitles(['p888'])
  assert.deepEqual(requestedBatches.slice(1), [['p888'], ['p888']])

  // invalidatePublicCaseCache clears remembered missing IDs
  store.invalidatePublicCaseCache()
  await store.ensurePublicCaseTitles(['p999'])
  assert.equal(requestedBatches.length, 4)
  assert.deepEqual(requestedBatches[3], ['p999'])
})

test('pagedCarousel clears cached pages when total changes and retries after initial failure', async () => {
  const elements = new Map([
    ['car-view', makeElement('car-view')],
    ['car-track', makeElement('car-track')],
    ['car-dots', makeElement('car-dots')],
    ['car-prev', makeElement('car-prev')],
    ['car-next', makeElement('car-next')],
  ])
  const heroBox = makeElement('hero-reco')
  const prevDoc = globalThis.document
  const prevWin = globalThis.window
  const prevStyle = globalThis.getComputedStyle

  globalThis.document = {
    hidden: false,
    getElementById: (id) => elements.get(id) || null,
    querySelector: (sel) => (sel === '.hero-reco' ? heroBox : null),
    createElement: (tag) => {
      if (tag === 'template') {
        let html = ''
        return {
          set innerHTML(v) { html = v },
          get innerHTML() { return html },
          get content() {
            return { firstElementChild: html ? makeElement('card') : null }
          },
        }
      }
      return makeElement(tag)
    },
  }
  globalThis.window = { innerHeight: 900, addEventListener() {} }
  globalThis.getComputedStyle = () => ({ columnGap: '16px' })

  let c1 = null
  let c2 = null
  try {
    // 1. Changing total must evict cached pages so page 1 is re-fetched fresh
    let page1Version = 1
    const fetchedPages = []
    const { createPagedCarousel } = loadModule('../src/legacy/prototype/pagedCarousel.ts', {
      '@/api/outsourcedCases': {
        outsourcedCaseApi: {
          featuredPage: async (page) => {
            fetchedPages.push(page)
            if (page === 1) {
              if (page1Version === 1) {
                return {
                  items: Array.from({ length: 10 }, (_, i) => ({ protoId: `p${i + 1}`, title: `Old ${i + 1}` })),
                  total: 25, page: 1, size: 10,
                }
              }
              return {
                items: Array.from({ length: 5 }, (_, i) => ({ protoId: `p${i + 100}`, title: `Fresh ${i + 100}` })),
                total: 5, page: 1, size: 10,
              }
            }
            if (page === 2) {
              // On page 2 fetch, total shrinks from 25 -> 5
              page1Version = 2
              return { items: [], total: 5, page: 2, size: 10 }
            }
            return {
              items: Array.from({ length: 5 }, (_, i) => ({ protoId: `p${i + 21}`, title: `Tail ${i + 21}` })),
              total: 25, page, size: 10,
            }
          },
        },
      },
    })

    const renderedTitles = []
    c1 = createPagedCarousel({
      toProblem: (c) => ({ id: c.protoId, title: c.title }),
      cardHTML: (p) => { renderedTitles.push(p.title); return `<div class="pcard">${p.title}</div>` },
      loadCovers: () => {},
      isHome: () => true,
      onState: () => {},
      onCards: () => {},
    })

    await c1.init()
    const beforeCalls = fetchedPages.length
    await c1.go(12) // triggers page 2 -> total shrinks 25 -> 5 -> pages cleared
    await c1.go(1) // page 1 must be re-fetched instead of serving stale "Old" cards
    assert.ok(fetchedPages.slice(beforeCalls).includes(1), 'expected page 1 to be re-fetched after total changed')
    assert.ok(renderedTitles.some(t => t.startsWith('Fresh ')), 'expected fresh page 1 cards after total change')
    c1.destroy()

    // 2. Failed init() hides carousel, and retryIfFailed() recovers when API succeeds
    let shouldFail = true
    const { createPagedCarousel: createRetryCarousel } = loadModule('../src/legacy/prototype/pagedCarousel.ts', {
      '@/api/outsourcedCases': {
        outsourcedCaseApi: {
          featuredPage: async (page) => {
            if (shouldFail) throw new Error('temporary network outage')
            return {
              items: [{ protoId: 'p1', title: 'Recovered 1' }, { protoId: 'p2', title: 'Recovered 2' }],
              total: 2, page, size: 10,
            }
          },
        },
      },
    })

    const retryCards = []
    const retryStates = []
    c2 = createRetryCarousel({
      toProblem: (c) => ({ id: c.protoId, title: c.title }),
      cardHTML: (p) => `<div class="pcard">${p.title}</div>`,
      loadCovers: () => {},
      isHome: () => true,
      onState: (...args) => retryStates.push(args),
      onCards: (items) => retryCards.push(...items),
    })

    await c2.init()
    assert.equal(heroBox.style.display, 'none')
    shouldFail = false
    await c2.retryIfFailed()
    assert.equal(heroBox.style.display, '')
    assert.equal(retryCards.length, 2)
    assert.equal(elements.get('car-track').children.length, 2)

    // BUG-016: on narrow viewports, two featured cases must never be tiled
    // into repeated copies merely to fill the carousel buffers.
    elements.get('car-view').clientWidth = 400
    c2.render()
    assert.equal(elements.get('car-track').children.length, 2, 'only the two actual featured cards should be rendered')
    assert.equal(elements.get('car-track').style.transform, 'translateX(0px)')
    await c2.go(1)
    assert.equal(elements.get('car-track').children.length, 2)
    assert.equal(elements.get('car-track').style.transform, 'translateX(-312px)')
    const returnToFirst = c2.go(2)
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(
      elements.get('car-track').style.transform,
      'translateX(0px)',
      'non-looping navigation should animate directly to the first card without crossing empty space',
    )
    elements.get('car-track').dispatch('transitionend')
    await returnToFirst
    assert.equal(elements.get('car-track').style.transform, 'translateX(0px)')

    // Widening the viewport reduces maxIndex. State observers must receive the clamped index.
    await c2.go(1)
    elements.get('car-view').clientWidth = 1600
    c2.measure()
    assert.equal(retryStates.at(-1)[0], 0, 'onState should receive the clamped index after a wider measurement')
    assert.equal(retryStates.at(-1)[1], 0, 'the clamped state should use the new maximum index')
    c2.render()
    assert.equal(elements.get('car-track').children.length, 2)
    assert.equal(elements.get('car-track').style.transform, 'translateX(0px)')
    assert.equal(elements.get('car-next').disabled, true)
  } finally {
    c1?.destroy()
    c2?.destroy()
    globalThis.document = prevDoc
    globalThis.window = prevWin
    globalThis.getComputedStyle = prevStyle
  }
})

test('BUG-012 台账类型选项和实际查询值一致，清空时不过滤', async () => {
  const calls = []
  const { memberAdminApi: api } = loadModule('../src/api/member.ts', {
    '@/api/http': { http: { get: (url, params) => calls.push([url, params.type]) } },
    '@/api/exportDoc': {},
  })
  for (const kind of ['邀请奖励', '平台扣费回滚']) {
    assert.ok(api.ledgerTypes.includes(kind))
    await api.ledger(0, 10, '', kind)
  }
  assert.ok(!api.ledgerTypes.includes('邀请赠送'))
  await api.ledger()
  assert.deepEqual(calls, ['邀请奖励', '平台扣费回滚', ''].map(type => ['/api/smyy/admin/member/ledger', type]))
})
