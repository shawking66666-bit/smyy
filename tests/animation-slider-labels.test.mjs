import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const root = path.resolve(import.meta.dirname, '..')
const out = await build({ entryPoints: [path.join(root, 'src/utils/analysis/animationSliderLabels.ts')], bundle: true,
  platform: 'browser', format: 'esm', write: false })
const { withSliderAriaLabels } = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))

test('P08：只适配已确认的历史滑块绑定，幂等且不改原字符串', () => {
  const original = `function blockSlider(b,wrap){ label.textContent=formatTemplate(b.label||'',current); }`
  const adapted = withSliderAriaLabels(original)
  assert.ok(adapted.includes("input.setAttribute('aria-label',label.textContent||id);"))
  assert.equal(withSliderAriaLabels(adapted), adapted)
  assert.equal(original, `function blockSlider(b,wrap){ label.textContent=formatTemplate(b.label||'',current); }`)
  for (const html of ['', '<p>当前分位：%v %</p>', '<script>const label="%v";</script>']) {
    assert.equal(withSliderAriaLabels(html), html)
  }
})

test('P08：新生成模板已有正确绑定，显示适配不重复改写', () => {
  const template = fs.readFileSync(path.join(root, 'agent/数学建模解答助手/skills/mm-2-Web动画实现规范/templates/teaching_template.html'), 'utf8')
  assert.ok(template.includes("input.setAttribute('aria-label',label.textContent||id);"))
  assert.equal(withSliderAriaLabels(template), template)
})
