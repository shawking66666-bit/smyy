import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const root = path.resolve(import.meta.dirname, '..')

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

class MiniClassList {
  constructor(el, initial = []) {
    this.el = el
    this.set = new Set(initial.filter(Boolean))
  }
  add(...names) { for (const n of names) if (n) this.set.add(n); this.el._syncClass() }
  remove(...names) { for (const n of names) this.set.delete(n); this.el._syncClass() }
  contains(name) { return this.set.has(name) }
  [Symbol.iterator]() { return this.set[Symbol.iterator]() }
}

function matchesSingle(el, sel) {
  if (!sel) return false
  if (sel.startsWith('.')) return el.classList.contains(sel.slice(1))
  const dotIdx = sel.indexOf('.')
  if (dotIdx > 0) {
    return el.tagName === sel.slice(0, dotIdx).toUpperCase() && el.classList.contains(sel.slice(dotIdx + 1))
  }
  return el.tagName === sel.toUpperCase()
}

class MiniRawHtml {
  constructor(html) { this.html = html }
  toHtml() { return this.html }
}

class MiniText {
  constructor(data, parentElement) {
    this.data = data
    this.parentElement = parentElement
  }
  replaceWith(content) {
    const idx = this.parentElement.nodes.indexOf(this)
    if (idx >= 0) this.parentElement.nodes.splice(idx, 1, new MiniRawHtml(content.rawHtml))
  }
  toHtml() { return escapeHtml(this.data) }
}

class MiniElement {
  constructor(tagName, className = '', ownerDocument = null, parentElement = null) {
    this.tagName = tagName.toUpperCase()
    this.classList = new MiniClassList(this, className.split(/\s+/))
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
  set innerHTML(val) { this._rawInner = String(val) }
  get content() { return { rawHtml: this._rawInner } }
  toHtml() {
    const cls = this.attrs.get('class')
    const open = cls ? `<${this.tagName.toLowerCase()} class="${escapeHtml(cls)}">` : `<${this.tagName.toLowerCase()}>`
    return `${open}${this.nodes.map(n => n.toHtml()).join('')}</${this.tagName.toLowerCase()}>`
  }
}

function createMiniDoc() {
  globalThis.NodeFilter = { SHOW_TEXT: 4, FILTER_ACCEPT: 1, FILTER_REJECT: 2 }
  return {
    createElement(tag) { return new MiniElement(tag, '', this) },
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
}

async function loadMathModules() {
  const [plainOut, docOut] = await Promise.all([
    build({ entryPoints: [path.join(root, 'src/legacy/prototype/detail/plainMath.ts')], bundle: true, write: false, format: 'esm', platform: 'node' }),
    build({ entryPoints: [path.join(root, 'src/legacy/prototype/detail/documentMath.ts')], bundle: true, write: false, format: 'esm', platform: 'node' }),
  ])
  const plainMod = await import(`data:text/javascript;base64,${Buffer.from(plainOut.outputFiles[0].text).toString('base64')}`)
  const docMod = await import(`data:text/javascript;base64,${Buffer.from(docOut.outputFiles[0].text).toString('base64')}`)
  return { plainMod, docMod }
}

test('2026国赛A PDE/边界/离散/物性公式全面转换为合法 MathML', async () => {
  const { plainMod, docMod } = await loadMathModules()
  const doc = createMiniDoc()
  const container = new MiniElement('div', 'guide-doc', doc)

  const fx = container.addChild('div', 'case-legacy-fx').addText(
    '圆柱径向非稳态传热传质方程组：ρc·∂T/∂t = (1/r)∂/∂r(k·r·∂T/∂r)，∂C/∂t = (1/r)∂/∂r(D·r·∂C/∂r)。' +
    '引入 ξ = r/R(t) 后算子变为 (1/(R²ξ))∂/∂ξ(ξ·∂/∂ξ)；表面 Robin 边界 -k∂T/∂r = h(T−T_air)、-D∂C/∂r = h_m(C−C_air)；' +
    'ξ 兼作材料坐标，干物质份额 ξ² 恒定，动边界无需另加对流项。离散：控制体权重 w_i = ∫ξ dξ（中心 dξ²/8、内部 i·dξ²、表面 (1−(1−dξ/2)²)/2，求和恒为 1/2）；传热全隐式三对角（Thomas 算法），传质显式。'
  )
  const propsP1 = container.addChild('p').addText('附录 2 常数物性（ρ=820、cp=2600、k=0.36、D=7e-9·exp(−0.89C)），从初值（28°C、2.55 kg/kg）推进')
  const propsP2 = container.addChild('p').addText('附录 3 变物性：ρ=650+128C、cp=1450+2736C/(C+1)、k=0.21+0.38C/(C+1)、D=2.4e-3·exp(−0.45C)·exp(−3850/T)')
  const propsP4 = container.addChild('p').addText('附录 4（ρ=760+90C、cp=1850+2150C/(C+1)、k=0.12+0.20C/(C+1)、D=4.2e-4·exp(−0.30C)·exp(−3850/T)）')
  const tbl = container.addChild('td').addText('T₀ = 28°C，C₀ = 2.55 kg/kg，h = 25 W/(m²·K)，h_m = 8e-7 m/s，判据 C < 0.15 kg/kg，∫₀¹ξ dξ，ξṘ/R，J₀')

  const changed = docMod.renderCaseHtmlMath(container, true)
  assert.equal(changed, true)

  for (const el of [fx, propsP1, propsP2, propsP4, tbl]) {
    const html = el.toHtml()
    assert.match(html, /<math\b/, `Expected <math> in ${html}`)
    assert.doesNotMatch(html, /case-math-error/, `Unexpected math error in ${html}`)
  }

  // Verify PDE structures in .fx
  const fxHtml = fx.toHtml()
  assert.match(fxHtml, /<mfrac>/)
  assert.match(fxHtml, /<msup>/)
  assert.match(fxHtml, /<msub>/)
  assert.match(fxHtml, /∫/)
  assert.match(fxHtml, /∂/)
  assert.match(fxHtml, /Robin/)
  assert.match(fxHtml, /Thomas/)

  // Verify partial derivative operator does not pull following (...) into denominator
  const pdeTex = plainMod.plainMathToTex('(1/r)∂/∂r(k·r·∂T/∂r)')
  assert.equal(pdeTex, '\\left(\\frac{1}{r}\\right)\\frac{\\partial}{\\partial r}\\left(k \\cdot r \\cdot \\frac{\\partial T}{\\partial r}\\right)')

  // Verify units stay outside <math> as prose
  const tblHtml = tbl.toHtml()
  assert.match(tblHtml, /°C/)
  assert.match(tblHtml, /W\/\(m²·K\)/)
  assert.match(tblHtml, /m\/s/)
  assert.match(tblHtml, /kg\/kg/)
  assert.match(propsP1.toHtml(), /10.*-9|<msup>/)
})

test('微网 / 物流 / SEM / 晶硅片 / 生成式AI 各赛题公式全面适配', async () => {
  const { docMod } = await loadMathModules()
  const doc = createMiniDoc()
  const container = new MiniElement('div', 'guide-doc', doc)

  const cases = [
    // 2026国赛C
    'b_t + g_t + d_t + e_t ≥ ℓ_t + c_t，S_t = S_{t-1} + 0.9·c_t − d_t/0.9，1200 ≤ S_t ≤ 10800，η ≠ 1',
    'min Σ p_t·b̃_t^(k) + Σ 0.5·p_t·z_t，z_t ≥ b̃_t^(k) − b̃_t^(k−1)，0.5p_t·|Δb|',
    // 华中杯18A
    'ρ̄ = 351.68 kg/m³，w = ρ̄ · v，v = w / ρ̄，k̄ = median( D[i][j] / ‖p_i − p_j‖ ) = 1.434',
    'n_c = max( ⌈W_c / 3000⌉ , ⌈V_c / 15⌉ )，Z = Σ车次，FPK(v) = 0.0025v² − 0.2554v + 31.75',
    'E[FPK(v)] = 0.0025(μ²+σ²) − 0.2554μ + 31.75 = FPK(μ) + 0.0025σ²，规模 O(n²)',
    't_i ≥ 16 − M·(2 − z_ki − y_k)，i ∈ Zone, ∀k，M = 30',
    // 2026国赛E / 华中杯17A / 2026美赛ICM-F
    'f(B)=A·B/(B+τ)，Q=a−bP，P*=a/(2b)+c/2，(1−φ)/(1+γα)，Σw·E·(1−σ)，p≈0.21，(1 ± 1.645×CV)',
  ]

  const nodes = cases.map(text => container.addChild('p').addText(text))
  const changed = docMod.renderCaseHtmlMath(container, true)
  assert.equal(changed, true)

  for (const node of nodes) {
    const html = node.toHtml()
    assert.match(html, /<math\b/, `Expected <math> in ${html}`)
    assert.doesNotMatch(html, /case-math-error/, `Unexpected error in ${html}`)
  }
})

test('显式 LaTeX 与纯文本公式混合排版，且仅显式错误 LaTeX 产生 case-math-error', async () => {
  const { docMod } = await loadMathModules()
  const doc = createMiniDoc()
  const container = new MiniElement('div', 'guide-doc', doc)

  const mixed = container.addChild('p').addText('显式 $\\frac{a}{b}$ 与纯文本 T₀ = 28°C、h_m = 8e-7 m/s 共存')
  const brokenExplicit = container.addChild('p').addText('错误公式 $\\frac{1$ 应保留报错标记')
  const mdHtml = docMod.renderCaseMarkdown('行内 $\\alpha + \\beta$ 与纯文本 $\\xi = r/R(t)$')

  docMod.renderCaseHtmlMath(container, true)
  const mixedHtml = mixed.toHtml()
  assert.match(mixedHtml, /<mfrac>/)
  assert.match(mixedHtml, /T/)
  assert.match(mixedHtml, /h/)
  assert.doesNotMatch(mixedHtml, /case-math-error/)

  assert.match(brokenExplicit.toHtml(), /case-math-error/)
  assert.match(mdHtml, /<math\b/)
})

test('代码、命令行、JSON、文件名、URL、单位、区间与英文词不被误判为公式', async () => {
  const { docMod } = await loadMathModules()
  const doc = createMiniDoc()
  const container = new MiniElement('div', 'guide-doc', doc)

  const safeSamples = [
    'python run_all.py  →  results.json + 5 张结果表',
    'python 验算/audit.py  →  {"checks":[…]}',
    '文件 case_config.py、common.py、q1.py、result1-4.xlsx、data_profile.json',
    '标识符 solve_day、eval_best、a_b_c、CASE_ID、load_air/load_radius',
    '区间 0–1800 s、2024–34、1-5、阶段 C0 → C1 → C2–C5、W1、2-opt、TN=5',
    '比例 7/10、85313/834815、1/2、A/B、FP/TN/FN、P/R/F1',
    '数量 28°C、2.55 kg/kg、432 m²、10368 m³、25 W/(m²·K)、100 km/h、60.00 g C/m²',
    '英文词汇 Robin、Thomas、Euler、SMOTE、CVaR、Landau、Prompt 2 · C1、Output 1',
  ]
  const els = safeSamples.map(t => container.addChild('p').addText(t))
  const codeEl = container.addChild('code').addText('T_air = 28; f(B)=A*B/(B+tau); ∂T/∂t')
  const linkEl = container.addChild('a').addText('https://example.com/a_b/p_t?x=1')

  docMod.renderCaseHtmlMath(container, true)
  for (const el of [...els, codeEl, linkEl]) {
    assert.doesNotMatch(el.toHtml(), /<math\b/, `Unexpected <math> in safe text: ${el.toHtml()}`)
  }
})

test('真实案例语料 2026国赛A guide.html 全文公式扫描无报错', async (t) => {
  const guidePath = path.resolve(root, '..', '05.案例', '国赛', '2026国赛A-药材的烘干问题-案例', 'guide.html')
  if (!fs.existsSync(guidePath)) {
    t.skip('工作区外未提供 2026国赛A guide.html')
    return
  }
  const { plainMod } = await loadMathModules()
  const temml = (await import('temml')).default
  let html = fs.readFileSync(guidePath, 'utf8')
  const mainMatch = /<main[^>]*>([\s\S]*?)<\/main>/.exec(html)
  if (mainMatch) html = mainMatch[1]
  html = html.replace(/<(pre|code|a|script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
  const texts = [...html.matchAll(/>([^<]+)</g)].map(m =>
    m[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&quot;/g, '"'),
  )

  let count = 0
  let hasFrac = false
  let hasSub = false
  let hasSup = false
  for (const text of texts) {
    for (const sp of plainMod.findPlainMathSpans(text, true)) {
      count++
      const tex = plainMod.plainMathToTex(sp.raw)
      const mml = temml.renderToString(tex, { displayMode: false, trust: false, throwOnError: true, xml: true })
      assert.doesNotMatch(mml, /case-math-error/)
      if (mml.includes('<mfrac>')) hasFrac = true
      if (mml.includes('<msub>')) hasSub = true
      if (mml.includes('<msup>')) hasSup = true
    }
  }
  assert.ok(count >= 20, `Expected >=20 math spans, got ${count}`)
  assert.equal(hasFrac, true)
  assert.equal(hasSub, true)
  assert.equal(hasSup, true)
})
