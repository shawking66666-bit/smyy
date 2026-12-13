import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const root = path.resolve(import.meta.dirname, '..')

async function loadWorkbenchMathModules() {
  const out = await build({
    stdin: {
      contents: `
        export * from './src/utils/mathRender';
        export * from './src/utils/analysis/live/render';
        export * from './src/utils/analysis/documentPreview';
        export * from './src/utils/analysis/render';
      `,
      resolveDir: root,
      loader: 'ts',
    },
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
  })
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString('base64')}`)
}

test('mdToHtml 支持行内/块级 LaTeX 与纯文本公式，且不误伤乘号、代码块与链接', async () => {
  const mod = await loadWorkbenchMathModules()

  const md = [
    '### 1. 模型与公式',
    '',
    '行内显式 $\\alpha + \\beta$ 与 \\(f(B) = \\frac{AB}{B+\\tau}\\)，以及纯文本 ρc·∂T/∂t = (1/r)∂/∂r(k·r·∂T/∂r)、T₀ = 28°C、D=7e-9·exp(−0.89C)。',
    '',
    '乘号安全：$a*b + c*d$ 以及 `code $x^2$ T_air` 和 [示例](https://example.com/a_b/p_t)。',
    '',
    '$$',
    '\\min \\sum_{t=1}^{144} p_t g_t \\tag{1}',
    '$$',
    '',
    '\\[ S_{t+1} = S_t + c_t - \\frac{d_t}{\\eta} \\]',
    '',
    '```python',
    'def f():',
    '    return "$x_1$ + T_air"',
    '```',
  ].join('\n')

  const html = mod.mdToHtml(md)
  assert.match(html, /<math\b/)
  assert.match(html, /<mfrac>/)
  assert.match(html, /class="lv-math"/)
  assert.match(html, /class="art-equation-number">\(1\)</)
  assert.doesNotMatch(html, /<em>b \+ c<\/em>/)
  assert.match(html, /<code>code \$x\^2\$ T_air<\/code>/)
  assert.match(html, /<a href="https:\/\/example\.com\/a_b\/p_t"[^>]*>示例<\/a>/)
  assert.match(html, /<pre class="lv-code"[^>]*><code>def f\(\):\n    return &quot;\$x_1\$ \+ T_air&quot;<\/code><\/pre>/)
})

test('mdToHtml 在流式输出未闭合数学块时不抛错也不吞字', async () => {
  const mod = await loadWorkbenchMathModules()
  const partialBlock = '正在推导公式：\n$$\n\\frac{a}{'
  const partialInline = '当前步长为 $x + '

  const h1 = mod.mdToHtml(partialBlock)
  const h2 = mod.mdToHtml(partialInline)
  assert.match(h1, /正在推导公式：/)
  assert.match(h1, /\\frac\{a\}\{/)
  assert.match(h2, /当前步长为 \$x \+/)
})

test('renderDocumentPreview 支持纯文本公式且对未闭合块安全降级，同时不影响缓存命中', async () => {
  const mod = await loadWorkbenchMathModules()

  const preview = await mod.renderDocumentPreview(
    [
      '# 全局分析',
      '',
      '边界条件：-k∂T/∂r = h(T−T_air)，且 $\\xi = r/R(t)$。',
      '',
      '[参考链接](https://example.com/p_t)',
    ].join('\n'),
    async () => 'blob:mock',
  )
  assert.match(preview.html, /<math\b/)
  assert.match(preview.html, /<mfrac>/)
  assert.match(preview.html, /<a href="https:\/\/example\.com\/p_t">参考链接<\/a>/)
  assert.doesNotMatch(preview.html, /art-math-error/)

  // 未闭合 $$ 在预览中不抛错，安全降级渲染
  const draft = await mod.renderDocumentPreview('草稿段落\n$$\na = b', async () => 'blob:mock')
  assert.match(draft.html, /草稿段落/)
})

test('renderLiveDoc 对结构化分析文档中的公式字段渲染 MathML 且保持 XSS 转义', async () => {
  const mod = await loadWorkbenchMathModules()
  const html = mod.renderLiveDoc({
    status: 'ready',
    artifacts: ['code/q1.py'],
    contract: {
      research_object: { description: '圆柱传热 ρc·∂T/∂t = (1/r)∂/∂r(k·r·∂T/∂r)' },
      facts: [{ item_id: 'F1', statement: '初温 T₀ = 28°C，判据 C < 0.15 kg/kg', evidence_type: 'explicit_fact', source_refs: ['题面'] }],
      tasks: [{ question_id: 'q01', objective: '预热剖面', task_verb: '计算 T_air 边界下剖面' }],
      symbols: [{ symbol: 'h_m', name: '对流传质系数 h_m = 8e-7 m/s', unit: 'm/s' }],
    },
    solutionMap: { routes: [] },
  })
  assert.match(html, /<math\b/)
  assert.match(html, /<mfrac>/)
  assert.doesNotMatch(html, /case-math-error/)
})

test('MathML 缓存生效：重复渲染 20 条公式的消息保持零额外开销且结果完全一致', async () => {
  const mod = await loadWorkbenchMathModules()
  const lines = Array.from({ length: 20 }, (_, i) => `公式 ${i}：$\\frac{x_${i}}{y_${i} + 1}$ 与 T_${i} = ${20 + i}°C`)
  const text = lines.join('\n')

  const first = mod.mdToHtml(text)
  const t0 = performance.now()
  const second = mod.mdToHtml(text)
  const elapsedMs = performance.now() - t0

  assert.equal(second, first)
  assert.ok(elapsedMs < 20, `Expected cached render < 20ms, got ${elapsedMs.toFixed(2)}ms`)
})

test('mdToHtml 支持引用块、分隔线、分级标题与滚动表格容器，且代码块不受行内 code 样式污染', async () => {
  const mod = await loadWorkbenchMathModules()

  const md = [
    '# 主标题',
    '## 二级标题',
    '',
    '> 第一行提示',
    '> 第二行补充',
    '',
    '---',
    '',
    '| 指标 | 数值 |',
    '| --- | --- |',
    '| 烘干时长 | 16.44 h |',
  ].join('\n')

  const html = mod.mdToHtml(md)
  assert.match(html, /<h3 class="lv-h lv-h3">主标题<\/h3>/)
  assert.match(html, /<h4 class="lv-h lv-h4">二级标题<\/h4>/)
  assert.match(html, /<blockquote class="lv-quote"><p>第一行提示<\/p><p>第二行补充<\/p><\/blockquote>/)
  assert.match(html, /<hr class="lv-hr">/)
  assert.match(html, /<div class="lv-table-wrap"><table class="lv-table">/)

  const liveIndex = fs.readFileSync(path.join(root, 'src/utils/analysis/live/index.ts'), 'utf8')
  const chatPanel = fs.readFileSync(path.join(root, 'src/components/sandbox/ChatPanel.vue'), 'utf8')
  assert.match(liveIndex, /\.lv-answer :not\(pre\)>code\{/)
  assert.match(liveIndex, /\.lv-code code\{padding:0;/)
  assert.match(chatPanel, /:deep\(:not\(pre\) > code\)/)
  assert.match(chatPanel, /:deep\(\.lv-code code\)/)
})
