import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const root = path.resolve(import.meta.dirname, '..')

class FakeClassList {
  constructor(el, initial = []) {
    this.el = el
    this.set = new Set(initial.filter(Boolean))
  }
  add(...names) {
    for (const n of names) if (n) this.set.add(n)
    this.el._syncClass()
  }
  remove(...names) {
    for (const n of names) this.set.delete(n)
    this.el._syncClass()
  }
  contains(name) {
    return this.set.has(name)
  }
  toggle(name, force) {
    const next = force === undefined ? !this.set.has(name) : !!force
    if (next) this.set.add(name)
    else this.set.delete(name)
    this.el._syncClass()
    return next
  }
  [Symbol.iterator]() {
    return this.set[Symbol.iterator]()
  }
}

class FakeElement {
  constructor(tagName, ownerDocument) {
    this.tagName = tagName.toUpperCase()
    this.ownerDocument = ownerDocument
    this.children = []
    this.parentElement = null
    this.attrs = new Map()
    this.classList = new FakeClassList(this)
    this._text = ''
    this.tabIndex = 0
  }
  _syncClass() {
    const val = Array.from(this.classList).join(' ')
    if (val) this.attrs.set('class', val)
    else this.attrs.delete('class')
  }
  get className() {
    return this.attrs.get('class') || ''
  }
  set className(val) {
    this.classList = new FakeClassList(this, String(val || '').split(/\s+/))
    this._syncClass()
  }
  get childNodes() {
    return this.children
  }
  get textContent() {
    if (!this.children.length) return this._text
    return this._text + this.children.map(c => c.textContent).join('')
  }
  set textContent(val) {
    this.children = []
    this._text = String(val ?? '')
  }
  get innerHTML() {
    return this.children.map(c => c.outerHTML).join('') || escapeHtml(this._text)
  }
  get outerHTML() {
    const attrs = Array.from(this.attrs.entries())
      .map(([k, v]) => (v === '' ? k : `${k}="${escapeHtml(v)}"`))
      .join(' ')
    const open = attrs ? `<${this.tagName.toLowerCase()} ${attrs}>` : `<${this.tagName.toLowerCase()}>`
    const inner = this.children.length ? this.children.map(c => c.outerHTML).join('') : escapeHtml(this._text)
    return `${open}${inner}</${this.tagName.toLowerCase()}>`
  }
  setAttribute(k, v) {
    if (k === 'class') {
      this.className = v
      return
    }
    this.attrs.set(k, String(v))
  }
  getAttribute(k) {
    return this.attrs.get(k) ?? null
  }
  hasAttribute(k) {
    return this.attrs.has(k)
  }
  removeAttribute(k) {
    if (k === 'class') this.classList = new FakeClassList(this)
    this.attrs.delete(k)
  }
  append(...nodes) {
    for (const n of nodes) {
      if (typeof n === 'string') {
        const span = this.ownerDocument.createElement('span')
        span.textContent = n
        span.parentElement = this
        this.children.push(span)
      } else if (n) {
        n.parentElement = this
        this.children.push(n)
      }
    }
  }
  prepend(...nodes) {
    for (let i = nodes.length - 1; i >= 0; i--) {
      const n = nodes[i]
      if (n) {
        n.parentElement = this
        this.children.unshift(n)
      }
    }
  }
  before(node) {
    if (!this.parentElement || !node) return
    const idx = this.parentElement.children.indexOf(this)
    if (idx >= 0) {
      node.parentElement = this.parentElement
      this.parentElement.children.splice(idx, 0, node)
    }
  }
  replaceWith(...nodes) {
    if (!this.parentElement) return
    const idx = this.parentElement.children.indexOf(this)
    if (idx < 0) return
    for (const n of nodes) if (n) n.parentElement = this.parentElement
    this.parentElement.children.splice(idx, 1, ...nodes)
    this.parentElement = null
  }
  replaceChildren(...nodes) {
    this.children = []
    this._text = ''
    this.append(...nodes)
  }
  matches(sel) {
    return sel.split(',').some(part => matchesSingle(this, part.trim()))
  }
  querySelectorAll(sel) {
    const out = []
    const walk = node => {
      for (const child of node.children) {
        if (child.matches(sel)) out.push(child)
        walk(child)
      }
    }
    walk(this)
    return out
  }
  querySelector(sel) {
    return this.querySelectorAll(sel)[0] ?? null
  }
}

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function matchesSingle(el, sel) {
  if (!sel) return false
  if (sel === '[class]') return el.attrs.has('class')
  if (sel.startsWith('.')) return el.classList.contains(sel.slice(1))
  const dotIdx = sel.indexOf('.')
  if (dotIdx > 0) {
    const tag = sel.slice(0, dotIdx).toUpperCase()
    const cls = sel.slice(dotIdx + 1)
    return el.tagName === tag && el.classList.contains(cls)
  }
  return el.tagName === sel.toUpperCase()
}

class FakeDocument {
  constructor() {
    this.body = new FakeElement('body', this)
    this.documentElement = this.body
  }
  createElement(tag) {
    return new FakeElement(tag, this)
  }
  querySelectorAll(sel) {
    return this.body.querySelectorAll(sel)
  }
  querySelector(sel) {
    return this.body.querySelector(sel)
  }
  createTreeWalker() {
    return { nextNode: () => false }
  }
}

async function loadCaseDocumentWithMocks() {
  const sanitizeCalls = []
  globalThis.NodeFilter = { SHOW_TEXT: 4, FILTER_ACCEPT: 1, FILTER_REJECT: 2 }
  const out = await build({
    entryPoints: [path.join(root, 'src/legacy/prototype/detail/caseDocument.ts')],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    plugins: [
      {
        name: 'mocks',
        setup(api) {
          api.onResolve({ filter: /^dompurify$/ }, () => ({ path: 'dompurify', namespace: 'mock' }))
          api.onLoad({ filter: /^dompurify$/, namespace: 'mock' }, () => ({
            contents: `export default { sanitize(html, opts) { globalThis.__sanitizeCalls.push(opts); return globalThis.__mockSanitizedNode ?? html; } };`,
            loader: 'js',
          }))
          api.onResolve({ filter: /^@\/styles\/caseDocumentMath$/ }, () => ({ path: 'mathCss', namespace: 'mock' }))
          api.onLoad({ filter: /^mathCss$/, namespace: 'mock' }, () => ({ contents: 'export default "";', loader: 'js' }))
        },
      },
    ],
  })
  globalThis.__sanitizeCalls = sanitizeCalls
  const mod = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`)
  return { mod, sanitizeCalls }
}

test('splitPromptSegments splits 【段名】 headers and handles fallback text', async () => {
  const { mod } = await loadCaseDocumentWithMocks()
  const raw = '【角色】你是物流数据工程师。\n\n【任务】完成数据预处理。\n保持口径一致。\n\n【验收】\n1. 无缺失\n2. 可复现'
  const segs = mod.splitPromptSegments(raw)
  assert.deepEqual(segs, [
    { tag: '角色', body: '你是物流数据工程师。' },
    { tag: '任务', body: '完成数据预处理。\n保持口径一致。' },
    { tag: '验收', body: '1. 无缺失\n2. 可复现' },
  ])
  assert.deepEqual(mod.splitPromptSegments('单段纯文本提示词'), [{ tag: '', body: '单段纯文本提示词' }])
})

test('enhanceGuidePrompts builds segmented prompt cards with copy button and stats', async () => {
  const { mod } = await loadCaseDocumentWithMocks()
  const doc = new FakeDocument()

  // Case A: .dx-prompt with raw 【角色】【任务】 text
  const card = doc.createElement('div')
  card.className = 'dx-prompt'
  const head = doc.createElement('div')
  head.className = 'dx-prompt-head'
  const badge = doc.createElement('span')
  badge.className = 'dx-prompt-badge'
  badge.textContent = 'Prompt 1 · C0'
  const summary = doc.createElement('span')
  summary.className = 'dx-prompt-summary'
  summary.textContent = '数据预处理'
  head.append(badge, summary)
  const body = doc.createElement('div')
  body.className = 'dx-prompt-body'
  const pre = doc.createElement('pre')
  pre.className = 'dx-prompt-text'
  pre.textContent = '【角色】数据工程师\n【任务】清洗数据\n【约束】不写死路径'
  body.append(pre)
  card.append(head, body)
  doc.body.append(card)

  // Case B: <details class="prompt-card" open>
  const details = doc.createElement('details')
  details.className = 'prompt-card'
  details.setAttribute('open', '')
  const dBadge = doc.createElement('span')
  dBadge.className = 'badge'
  dBadge.textContent = 'C1'
  const dTitle = doc.createElement('span')
  dTitle.className = 'card-title'
  dTitle.textContent = '成本引擎'
  const dSub = doc.createElement('span')
  dSub.className = 'card-sub'
  dSub.textContent = '统一口径'
  const dPre = doc.createElement('pre')
  dPre.className = 'prompt-text'
  dPre.textContent = '【角色】运筹工程师\n【输出】cost_engine.py'
  details.append(dBadge, dTitle, dSub, dPre)
  doc.body.append(details)

  mod.enhanceGuidePrompts(doc.body)

  const cards = doc.body.querySelectorAll('.dx-prompt')
  assert.equal(cards.length, 2)

  // Verify Case A normalized to <details class="dx-prompt"> + <summary class="dx-prompt-head">
  const firstHead = cards[0].querySelector('.dx-prompt-head')
  assert.equal(cards[0].tagName, 'DETAILS')
  assert.equal(cards[0].hasAttribute('open'), false)
  assert.equal(firstHead.tagName, 'SUMMARY')
  assert.equal(cards[0].querySelectorAll('.dx-prompt-seg').length, 3)
  assert.equal(cards[0].querySelector('.dx-prompt-meta').textContent, '3 段 · 26 字')
  assert.equal(cards[0].querySelector('.dx-prompt-copy').tagName, 'BUTTON')
  assert.equal(cards[0].querySelector('.when-closed').textContent, '展开全文')
  assert.equal(cards[0].querySelector('.when-open').textContent, '收起')

  // Verify Case B normalized from <details class="prompt-card" open> is collapsed by default
  assert.equal(cards[1].tagName, 'DETAILS')
  assert.equal(cards[1].hasAttribute('open'), false)
  assert.equal(cards[1].querySelector('.dx-prompt-head').tagName, 'SUMMARY')
  assert.equal(cards[1].querySelector('.dx-prompt-badge').textContent, 'C1')
  assert.equal(cards[1].querySelector('.dx-prompt-summary').textContent, '成本引擎：统一口径')
  assert.equal(cards[1].querySelectorAll('.dx-prompt-seg').length, 2)
})

test('renderGuideBook parses numeric section badges into .toc-no while preserving legacy unnumbered headings', async () => {
  const out = await build({
    entryPoints: [path.join(root, 'src/legacy/prototype/detail/guide.ts')],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    plugins: [
      {
        name: 'stubs',
        setup(api) {
          api.onResolve({ filter: /caseDocument$/ }, () => ({ path: 'caseDoc', namespace: 'mock' }))
          api.onLoad({ filter: /^caseDoc$/, namespace: 'mock' }, () => ({
            contents: `export function renderCaseDocument() { return globalThis.__mockGuideBody; } export function copyPromptCard() {}`,
            loader: 'js',
          }))
          api.onResolve({ filter: /shared\/dom$/ }, () => ({ path: 'dom', namespace: 'mock' }))
          api.onLoad({ filter: /^dom$/, namespace: 'mock' }, () => ({
            contents: `export const $ = () => null; export const esc = s => String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');`,
            loader: 'js',
          }))
          api.onResolve({ filter: /shared\/state$/ }, () => ({ path: 'state', namespace: 'mock' }))
          api.onLoad({ filter: /^state$/, namespace: 'mock' }, () => ({ contents: `export const runtime = { bookCur: [] };`, loader: 'js' }))
        },
      },
    ],
  })

  const doc = new FakeDocument()
  const h2Num = doc.createElement('h2')
  h2Num.textContent = '3 需求分析'
  const h3Num = doc.createElement('h3')
  h3Num.textContent = '3.4 数据预处理'
  const h2Legacy = doc.createElement('h2')
  h2Legacy.textContent = '实训目标'
  doc.body.append(h2Num, h3Num, h2Legacy)

  globalThis.__mockGuideBody = doc.body
  globalThis.DOMParser = class {
    parseFromString() {
      return new FakeDocument()
    }
  }

  const guideMod = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`)
  const html = guideMod.renderGuideBook({ title: '城市绿色物流配送调度' }, { guideHtml: '<p>demo</p>', guideFileName: 'guide.html' })

  assert.match(html, /<span class="toc-no">3<\/span><span class="toc-tx">需求分析<\/span>/)
  assert.match(html, /<span class="toc-no">3\.4<\/span><span class="toc-tx">数据预处理<\/span>/)
  assert.match(html, /<button type="button" class="toc-item lvl2" data-gsec="gsec-2" title="实训目标"><span class="toc-tx">实训目标<\/span><\/button>/)
})

test('renderCaseDocument preserves dx-* classes while keeping strict DOMPurify forbids', async () => {
  const { mod, sanitizeCalls } = await loadCaseDocumentWithMocks()
  const doc = new FakeDocument()
  const main = doc.createElement('main')
  const prompt = doc.createElement('div')
  prompt.className = 'dx-prompt open evil-class'
  const head = doc.createElement('div')
  head.className = 'dx-prompt-head'
  const badge = doc.createElement('span')
  badge.className = 'dx-prompt-badge'
  badge.textContent = 'Prompt 1 · C0'
  const summary = doc.createElement('span')
  summary.className = 'dx-prompt-summary'
  summary.textContent = '数据预处理'
  head.append(badge, summary)
  const pBody = doc.createElement('div')
  pBody.className = 'dx-prompt-body'
  const seg = doc.createElement('div')
  seg.className = 'dx-prompt-seg'
  const tag = doc.createElement('span')
  tag.className = 'dx-prompt-seg-tag'
  tag.textContent = '角色'
  const pre = doc.createElement('pre')
  pre.className = 'dx-prompt-text'
  pre.textContent = '你是工程师'
  seg.append(tag, pre)
  pBody.append(seg)
  prompt.append(head, pBody)
  const outBox = doc.createElement('div')
  outBox.className = 'dx-out'
  main.append(prompt, outBox)
  doc.body.append(main)

  globalThis.__mockSanitizedNode = main
  globalThis.DOMParser = class {
    parseFromString() {
      return doc
    }
  }

  const rendered = mod.renderCaseDocument('<main>...</main>', 'guide.html', true)
  delete globalThis.__mockSanitizedNode
  const callOpts = sanitizeCalls[sanitizeCalls.length - 1]
  assert.equal(callOpts.ALLOW_DATA_ATTR, false)
  assert.ok(callOpts.FORBID_TAGS.includes('style'))
  assert.ok(callOpts.FORBID_TAGS.includes('button'))
  assert.ok(callOpts.FORBID_TAGS.includes('iframe'))

  const renderedPrompt = rendered.querySelector('.dx-prompt')
  assert.ok(renderedPrompt)
  assert.equal(renderedPrompt.tagName, 'DETAILS')
  assert.equal(renderedPrompt.hasAttribute('open'), false)
  assert.equal(renderedPrompt.classList.contains('evil-class'), false)
  assert.ok(rendered.querySelector('.dx-out'))
  assert.equal(rendered.querySelector('.dx-prompt-copy')?.tagName, 'BUTTON')
})

test('华中杯18A 点金风格示例文件包含全部 7 条提示词', (t) => {
  const demoPath = path.resolve(root, '..', '05.案例', '华中杯', '华中杯18届A-城市绿色物流配送调度-案例', '实训指导书', '实训指导书_点金风格示例.html')
  if (!fs.existsSync(demoPath)) {
    t.skip('本工作区未提供仓库外的华中杯18A示例文件')
    return
  }
  const content = fs.readFileSync(demoPath, 'utf8')
  for (const id of ['prompt-c0', 'prompt-c1', 'prompt-c2', 'prompt-c3', 'prompt-c4', 'prompt-w1', 'prompt-w2']) {
    assert.match(content, new RegExp(`id="${id}"`))
  }
  assert.match(content, /Output 1/)
  assert.match(content, /Output 7/)
})

test('实训教程解除 78ch 窄行限制，且提示词卡片自动换行不出现横向滚动条', () => {
  const readingScss = fs.readFileSync(path.join(root, 'src/styles/documentReading.scss'), 'utf8')
  const docCss = fs.readFileSync(path.join(root, 'src/styles/caseDocument.css'), 'utf8')
  const mobileScss = fs.readFileSync(path.join(root, 'src/styles/mobile.scss'), 'utf8')

  assert.match(readingScss, /&\.guide-doc\s*:is\(p,\s*ul,\s*ol,\s*blockquote\)\s*\{\s*max-inline-size:\s*none;\s*\}/)
  assert.match(readingScss, /pre:not\(\.dx-prompt-text\)\s*\{/)
  assert.doesNotMatch(readingScss, /^\s*pre\s*\{/m)

  assert.match(docCss, /\.case-document\s+pre:not\(\.dx-prompt-text\)\s*\{/)
  assert.match(docCss, /\.case-document\s+\.case-document-table,\s*\.case-document\s+pre:not\(\.dx-prompt-text\)\s*\{/)
  assert.match(docCss, /\.case-document\s+\.dx-prompt\s+\.dx-prompt-text\s*\{[^}]*white-space:\s*pre-wrap;[^}]*overflow:\s*visible;/s)

  assert.match(mobileScss, /\.doc\s+pre:not\(\.dx-prompt-text\)\s*\{\s*overflow-x:\s*auto;/)
})

test('renderCaseHtmlMath renders plain-text formulas in tables, callouts, and fx blocks without corrupting code or filenames', async () => {
  const out = await build({
    entryPoints: [path.join(root, 'src/legacy/prototype/detail/documentMath.ts')],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
  })
  const mathMod = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`)

  class MiniRawHtml {
    constructor(html) {
      this.html = html
    }
    toHtml() {
      return this.html
    }
  }

  class MiniText {
    constructor(data, parentElement) {
      this.data = data
      this.parentElement = parentElement
    }
    replaceWith(content) {
      const idx = this.parentElement.nodes.indexOf(this)
      if (idx >= 0) {
        this.parentElement.nodes.splice(idx, 1, new MiniRawHtml(content.rawHtml))
      }
    }
    toHtml() {
      return escapeHtml(this.data)
    }
  }

  class MiniElement {
    constructor(tagName, className = '', ownerDocument = null, parentElement = null) {
      this.tagName = tagName.toUpperCase()
      this.classList = new FakeClassList(this, className.split(/\s+/))
      this.attrs = new Map()
      this._syncClass()
      this.ownerDocument = ownerDocument
      this.parentElement = parentElement
      this.nodes = []
      this._rawInner = ''
    }
    _syncClass() {
      const val = Array.from(this.classList).join(' ')
      if (val) this.attrs.set('class', val)
      else this.attrs.delete('class')
    }
    addText(text) {
      this.nodes.push(new MiniText(text, this))
      return this
    }
    addChild(tagName, className = '') {
      const el = new MiniElement(tagName, className, this.ownerDocument, this)
      this.nodes.push(el)
      return el
    }
    matches(sel) {
      return sel.split(',').some(part => matchesSingle(this, part.trim()))
    }
    closest(sel) {
      let cur = this
      while (cur) {
        if (cur.matches(sel)) return cur
        cur = cur.parentElement
      }
      return null
    }
    set innerHTML(val) {
      this._rawInner = String(val)
    }
    get content() {
      return { rawHtml: this._rawInner }
    }
    toHtml() {
      const cls = this.attrs.get('class')
      const open = cls ? `<${this.tagName.toLowerCase()} class="${escapeHtml(cls)}">` : `<${this.tagName.toLowerCase()}>`
      return `${open}${this.nodes.map(n => n.toHtml()).join('')}</${this.tagName.toLowerCase()}>`
    }
  }

  const miniDoc = {
    createElement(tag) {
      return new MiniElement(tag, '', miniDoc)
    },
    createTreeWalker(rootNode, _whatToShow, filter) {
      const list = []
      const walk = el => {
        for (const n of el.nodes) {
          if (n instanceof MiniText) {
            if (filter.acceptNode(n) === 1) list.push(n)
          } else if (n instanceof MiniElement) {
            walk(n)
          }
        }
      }
      walk(rootNode)
      let i = 0
      return {
        nextNode() {
          if (i >= list.length) return false
          this.currentNode = list[i++]
          return true
        },
        currentNode: null,
      }
    },
  }
  globalThis.NodeFilter = { SHOW_TEXT: 4, FILTER_ACCEPT: 1, FILTER_REJECT: 2 }

  const container = new MiniElement('div', 'guide-doc', miniDoc)
  const td1 = container.addChild('td').addText('min Σp_t·b_t')
  const td2 = container.addChild('td').addText('S_0 = S_144 = 6000')
  const td3 = container.addChild('td').addText('min Σp_t·b_t + Σ_s w_s Σ_t 5p_t·e_{s,t}')
  const td4 = container.addChild('td').addText('各场景 S_144 ≥ 6000')
  const td5 = container.addChild('td').addText('min Σp_t·b̄_t + Σ0.5p_t·z_t')
  const note = container.addChild('div', 'case-legacy-wn').addText('计划费只用 p_t·b_t，紧急费按 5p_t·e_t，违约费按 0.5p_t·|Δb|；')
  const fx = container.addChild('div', 'case-legacy-fx').addText('S_t = S_{t-1} + ηc_t − d_t/η，负载 ℓ_t，边界 T_air、C_air、h_m')
  const safeCode = container.addChild('code').addText('solve_day data_profile.json case_config.py q_1.py a_b_c p_t')
  const safePara = container.addChild('p').addText('文件 solve_day、data_profile.json、case_config.py、q_1.py、a_b_c 不应转公式')
  const safeLink = container.addChild('a').addText('https://example.com/a_b/p_t')

  const changed = mathMod.renderCaseHtmlMath(container, true)
  assert.equal(changed, true)

  for (const el of [td1, td2, td3, td4, td5, note, fx]) {
    const outHtml = el.toHtml()
    assert.match(outHtml, /<math\b/, `Expected <math> in ${outHtml}`)
    assert.doesNotMatch(outHtml, /case-math-error/, `Unexpected math error in ${outHtml}`)
  }

  // Verify fraction rendering inside .case-legacy-fx
  assert.match(fx.toHtml(), /<mfrac>/)
  // Verify subscript/bar/sum/delta structures
  assert.match(td3.toHtml(), /<msub>/)
  assert.match(td5.toHtml(), /<mover>/)
  assert.match(note.toHtml(), /Δ/)

  // Verify code, links, filenames, and multi-letter snake_case are untouched
  assert.doesNotMatch(safeCode.toHtml(), /<math\b/)
  assert.doesNotMatch(safePara.toHtml(), /<math\b/)
  assert.doesNotMatch(safeLink.toHtml(), /<math\b/)
})

test('实训教程字体与数学公式排版规则已适配', () => {
  const tokensScss = fs.readFileSync(path.join(root, 'src/styles/tokens.scss'), 'utf8')
  const readingScss = fs.readFileSync(path.join(root, 'src/styles/documentReading.scss'), 'utf8')
  const docCss = fs.readFileSync(path.join(root, 'src/styles/caseDocument.css'), 'utf8')
  const mathTs = fs.readFileSync(path.join(root, 'src/styles/caseDocumentMath.ts'), 'utf8')
  const mobileScss = fs.readFileSync(path.join(root, 'src/styles/mobile.scss'), 'utf8')

  assert.match(tokensScss, /--font-math:/)
  assert.match(readingScss, /&\.guide-doc\s*\{[^}]*clamp\(/s)
  assert.match(readingScss, /math\s*\{\s*font-family:\s*var\(--font-math\)/)
  assert.match(docCss, /\.case-document\s+math\s*\{[^}]*font-family:\s*var\(--font-math/)
  assert.match(mathTs, /math\s*\{[^}]*font-family:\s*var\(--font-math/)
  assert.match(mobileScss, /\.doc:not\(\.guide-doc\)\s+h2/)
})

test('实训教程 KPI 卡片、章节强调条与语义提示框排版规则完整', () => {
  const readingScss = fs.readFileSync(path.join(root, 'src/styles/documentReading.scss'), 'utf8')
  const docCss = fs.readFileSync(path.join(root, 'src/styles/caseDocument.css'), 'utf8')

  assert.match(readingScss, /h2::before\s*\{/)
  assert.match(readingScss, /ol\s*>\s*li::before\s*\{\s*content:\s*none;\s*\}/)
  assert.match(docCss, /\.guide-doc\s+\.case-legacy-kpi\s*\{[^}]*display:\s*flex;\s*flex-direction:\s*column;/s)
  assert.match(docCss, /\.guide-doc\s+\.case-legacy-kpi\s+\.case-legacy-v\s*\{[^}]*font-size:\s*clamp\([^}]*line-height:\s*1\.38;[^}]*font-variant-numeric:\s*tabular-nums;/s)
  assert.match(docCss, /\.guide-doc\s+\.case-legacy-tp\s*\{[^}]*border-inline-start:\s*4px solid #12a594;/s)
  assert.match(docCss, /\.guide-doc\s+\.case-legacy-wn\s*\{[^}]*border-inline-start:\s*4px solid #d97706;/s)
  assert.match(docCss, /\.guide-doc\s+\.case-legacy-gd\s*\{[^}]*border-inline-start:\s*4px solid #d6962a;/s)
})
