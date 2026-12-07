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
    disabled: false,
    innerHTML: '',
    offsetHeight: 0,
    get firstElementChild() { return this.children[0] || null },
    getBoundingClientRect() { return { width: 296, top: 0, bottom: 300 } },
    replaceChildren(...nodes) { this.children = nodes },
    cloneNode() { return makeElement(this.id + '-clone') },
    matches() { return false },
    addEventListener(type, handler, opts) {
      if (opts?.signal?.aborted) return
      const set = listeners.get(type) || new Set()
      set.add(handler)
      listeners.set(type, set)
      opts?.signal?.addEventListener('abort', () => set.delete(handler), { once: true })
    },
    listenerCount(type) { return listeners.get(type)?.size || 0 },
  }
}

test('pagedCarousel guards null cards, survives failed go(), and cleans up resize listener', async () => {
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

    // destroy() must remove window resize and viewport listeners via AbortController
    carousel.destroy()
    assert.equal(winListeners.get('resize')?.size, 0)
    assert.equal(elements.get('car-view').listenerCount('mouseenter'), 0)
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
  })

  // First call fetches p1 and p999; p1 resolves, p999 is remembered as missing
  await store.ensurePublicCaseTitles(['p1', 'p999'])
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
