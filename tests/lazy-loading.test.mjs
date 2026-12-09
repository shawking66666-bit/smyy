import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'

const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))

async function load(entry, plugins = []) {
  const output = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    plugins,
  })
  return import(`data:text/javascript;base64,${Buffer.from(output.outputFiles[0].text).toString('base64')}`)
}

test('CasePdfReader waits for IntersectionObserver visibility before loading PDF and disconnects on unmount', async (t) => {
  let getDocumentCalls = 0
  const observers = []
  const stubs = {
    'pdfjs-dist': `
      export const GlobalWorkerOptions = { workerSrc: '' };
      export function getDocument(opts) {
        globalThis.__pdfGetDocCalls = (globalThis.__pdfGetDocCalls || 0) + 1;
        globalThis.__pdfGetDocOpts = opts;
        return {
          promise: new Promise(() => {}),
          destroy: async () => {},
        };
      }
      export class TextLayer {}
    `,
    'file-saver': 'export const saveAs = () => {};',
  }
  globalThis.__pdfGetDocCalls = 0
  globalThis.__pdfGetDocOpts = null
  const defined = new Map()
  globalThis.customElements = {
    get: name => defined.get(name),
    define: (name, cls) => defined.set(name, cls),
  }
  class FakeHTMLElement {
    constructor() {
      this.attrs = new Map([['src', '/case-files/paper.pdf'], ['label', '论文']])
      this.isConnected = true
      const statusNode = { textContent: '', hidden: false }
      const toolbarNode = { addEventListener() {} }
      const viewportNode = { clientWidth: 800 }
      const linkNode = { href: '' }
      const rootNodes = {
        '.status': statusNode,
        '.toolbar': toolbarNode,
        '.viewport': viewportNode,
        a: linkNode,
      }
      this.shadow = {
        innerHTML: '',
        querySelector: sel => rootNodes[sel] ?? null,
        querySelectorAll: () => [],
      }
    }
    attachShadow() { return this.shadow }
    getAttribute(name) { return this.attrs.get(name) ?? null }
    hasAttribute(name) { return this.attrs.has(name) }
    addEventListener() {}
    removeEventListener() {}
  }
  globalThis.HTMLElement = FakeHTMLElement
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
  }
  globalThis.IntersectionObserver = class {
    constructor(cb, options) {
      this.cb = cb
      this.options = options
      this.observed = []
      this.disconnected = false
      observers.push(this)
    }
    observe(target) { this.observed.push(target) }
    unobserve() {}
    disconnect() { this.disconnected = true }
  }
  const OriginalURL = globalThis.URL
  globalThis.URL = class extends OriginalURL {
    constructor(input, base) {
      if (typeof base === 'string' && base.startsWith('data:')) {
        super(input, 'file:///e:/smyy/src/legacy/prototype/detail/casePdfReader.ts')
      } else {
        super(input, base)
      }
    }
  }
  t.after(() => {
    globalThis.URL = OriginalURL
    delete globalThis.__pdfGetDocCalls
    delete globalThis.__pdfGetDocOpts
    delete globalThis.customElements
    delete globalThis.HTMLElement
    delete globalThis.ResizeObserver
    delete globalThis.IntersectionObserver
  })

  const { registerCasePdfReader } = await load('src/legacy/prototype/detail/casePdfReader.ts', [{
    name: 'pdf-reader-stubs',
    setup(pluginBuild) {
      pluginBuild.onResolve({ filter: /.*/ }, ({ path }) => path in stubs ? { path, namespace: 'stub' } : undefined)
      pluginBuild.onLoad({ filter: /.*/, namespace: 'stub' }, ({ path }) => ({ contents: stubs[path], loader: 'js' }))
    },
  }])
  registerCasePdfReader()
  const Reader = defined.get('case-pdf-reader')
  assert.ok(Reader)

  const reader = new Reader()
  reader.connectedCallback()
  assert.equal(observers.length, 1)
  assert.equal(observers[0].options.rootMargin, '400px 0px')
  assert.deepEqual(observers[0].observed, [reader])
  assert.equal(reader.shadow.querySelector('.status').textContent, '滚动到此处后加载论文')
  await Promise.resolve()
  getDocumentCalls = globalThis.__pdfGetDocCalls
  assert.equal(getDocumentCalls, 0)

  observers[0].cb([{ target: reader, isIntersecting: true }])
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.equal(observers[0].disconnected, true)
  assert.equal(globalThis.__pdfGetDocCalls, 1)
  assert.equal(globalThis.__pdfGetDocOpts?.cMapPacked, true)
  assert.match(String(globalThis.__pdfGetDocOpts?.cMapUrl), /\/pdfjs\/cmaps\/$/)
  assert.match(String(globalThis.__pdfGetDocOpts?.standardFontDataUrl), /\/pdfjs\/standard_fonts\/$/)

  const unmountedReader = new Reader()
  unmountedReader.connectedCallback()
  assert.equal(observers.length, 2)
  unmountedReader.disconnectedCallback()
  assert.equal(observers[1].disconnected, true)
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.equal(globalThis.__pdfGetDocCalls, 1)
})

test('wireResultFiles defers CSV fetch until IntersectionObserver reports intersecting', async (t) => {
  const stubs = {
    '../shared/state': 'export const state={detailId:"test-case"}; export const runtime={};',
    '../data/problems': 'export const PROBLEMS=[];',
    '../data/ui': 'export const ART={},ICON={},SUP_COLOR={},SUP_GROUPS=[],SUP_ICON={};',
    '@/stores/outsourcedCases': 'export const caseDetail=()=>null; export const ensureCaseDetail=async()=>null; export const ensureCaseSection=async()=>null;',
    '@/data/caseInputs': 'export const caseInputFiles=()=>[];',
    'file-saver': 'export const saveAs=()=>{};',
    'html2pdf.js': 'export default ()=>{};',
  }
  const { wireResultFiles } = await load('src/legacy/prototype/detail/result.ts', [{
    name: 'csv-lazy-stubs',
    setup(pluginBuild) {
      pluginBuild.onResolve({ filter: /.*/ }, ({ path }) => path in stubs ? { path, namespace: 'stub' } : undefined)
      pluginBuild.onLoad({ filter: /.*/, namespace: 'stub' }, ({ path }) => ({ contents: stubs[path], loader: 'js' }))
    },
  }])

  const fetched = []
  t.mock.method(globalThis, 'fetch', async url => {
    fetched.push(url)
    return new Response('a,b\n1,2')
  })
  const observers = []
  globalThis.IntersectionObserver = class {
    constructor(cb, options) {
      this.cb = cb
      this.options = options
      this.observed = []
      this.unobserved = []
      observers.push(this)
    }
    observe(target) { this.observed.push(target) }
    unobserve(target) { this.unobserved.push(target) }
    disconnect() {}
  }
  t.after(() => {
    delete globalThis.IntersectionObserver
  })

  const csvNode = {
    dataset: {},
    innerHTML: '正在载入表格…',
    getAttribute: attr => (attr === 'data-case-csv' ? '/case-files/data.csv' : null),
  }
  const root = {
    querySelector: () => null,
    querySelectorAll: sel => (sel === '[data-case-csv]' ? [csvNode] : []),
  }

  wireResultFiles(root)
  assert.equal(fetched.length, 0)
  assert.equal(observers.length, 1)
  assert.equal(observers[0].options.rootMargin, '400px 0px')
  assert.deepEqual(observers[0].observed, [csvNode])

  observers[0].cb([{ target: csvNode, isIntersecting: true }])
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.deepEqual(observers[0].unobserved, [csvNode])
  assert.deepEqual(fetched, ['/case-files/data.csv'])
  assert.match(csvNode.innerHTML, /<table class="dtable">/)
})

test('renderDocumentPreview and renderCaseDocument add loading="lazy" and decoding="async" to images', async () => {
  const { renderDocumentPreview } = await load('src/utils/analysis/documentPreview.ts')
  const preview = await renderDocumentPreview('![图表](fig.png)', async () => 'blob:fig-1')
  assert.match(preview.html, /<img class="art-pv-img" src="blob:fig-1" alt="图表" loading="lazy" decoding="async">/)

  const source = await readFile('src/legacy/prototype/detail/caseDocument.ts', 'utf8')
  assert.match(source, /body\.querySelectorAll\('img'\)/)
  assert.match(source, /setAttribute\('loading',\s*'lazy'\)/)
  assert.match(source, /setAttribute\('decoding',\s*'async'\)/)
})

test('preview iframes use loading="lazy" and SavedAchievementPreview dynamically imports jszip', async () => {
  const { renderCaseAnimationViewer } = await load('src/legacy/prototype/detail/animationViewer.ts', [{
    name: 'anim-viewer-stubs',
    setup(pluginBuild) {
      pluginBuild.onResolve({ filter: /^@\/styles\/embedCss$/ }, ({ path }) => ({ path, namespace: 'stub' }))
      pluginBuild.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export const withDeckCss = html => html;', loader: 'js' }))
    },
  }])
  const animHtml = renderCaseAnimationViewer([{ label: '第1段', html: '<p>anim</p>' }], '')
  assert.match(animHtml, /<iframe[^>]*loading="lazy"/)

  const resultSource = await readFile('src/legacy/prototype/detail/result.ts', 'utf8')
  const iframeMatches = resultSource.match(/<iframe\b[^>]*>/g) || []
  assert.ok(iframeMatches.length >= 2)
  for (const tag of iframeMatches) {
    assert.match(tag, /loading="lazy"/)
  }

  const savedPreview = await readFile('src/components/SavedAchievementPreview.vue', 'utf8')
  assert.doesNotMatch(savedPreview, /^import JSZip from 'jszip'/m)
  assert.match(savedPreview, /import\('jszip'\)/)
  assert.match(savedPreview, /<iframe[^>]*loading="lazy"/)
})
