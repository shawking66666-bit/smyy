import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const bundle = await build({ entryPoints: ['src/utils/analysis/artifact/render.ts'], bundle: true, write: false, format: 'esm', platform: 'node' })
const M = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`)
const file = (path, updatedAt = 100) => ({ path, name: path.split('/').at(-1), updatedAt, size: 20 })

test('五类产物跨子会话替换旧版本，三段版本和状态后缀正确比较', () => {
  const paths = ['analysis/analysis', 'animation/q01_demo', 'code/q01/main', 'results/q01/curve', 'paper/paper']
  const formats = ['md', 'html', 'py', 'png', 'docx']
  const current = paths.map((p, i) => file(`sub-new/custom/root/case/${p}_v1.10.2${i === 4 ? '_SELFTEST' : ''}.${formats[i]}`, 1))
  const old = paths.map((p, i) => file(`sub-old/custom/root/case/${p}_v1.9.9${i === 4 ? '_PARTIAL' : ''}.${formats[i]}`, 999))
  const shown = M.pickMainFiles([...old, ...current])
  assert.deepEqual(shown.map(f => f.path), current.map(f => f.path))
  assert.deepEqual(shown.map(M.categoryOf), Object.keys(M.ARTIFACT_CATEGORIES))
  assert.deepEqual(M.pickMainFiles([...current, ...old]).map(f => f.path), current.map(f => f.path))
})

test('同名更新按时间替换，不合并不同案例、小问、图表、论文框架与格式', () => {
  const paths = ['custom/case/results/q01/chart.png', 'custom/case/results/q01/table.csv',
    'custom/case/results/q02/chart.png', 'custom/another/results/q01/chart.png',
    'custom/case/paper/paper_v2.0.md', 'custom/case/paper/paper_v2.0.docx', 'custom/case/paper/paper_outline_v1.0.md',
    'custom/case/results/conv1.png', 'custom/case/results/conv2.png']
  const current = paths.map(p => file('sub-current/' + p, 200))
  const before = structuredClone(current)
  const shown = M.pickMainFiles([...paths.map(p => file(p)), ...current])
  assert.equal(shown.length, paths.length)
  assert.deepEqual(new Set(shown.map(f => f.path)), new Set(current.map(f => f.path)))
  assert.deepEqual(current, before)
})

test('分析台账指针优先于版本号，入口不被辅助模块或自检代码挤掉', () => {
  const official = { ...file('custom/case/questions/q01/analysis_v1.0.md'), analysisVisibility: 'complete' }
  const others = [file('sub-copy/custom/case/questions/q01/analysis_v9.0.md', 999),
    file('custom/case/code/q01/main_v1.0.py'), file('sub-new/custom/case/code/q01/main_v2.0.py'),
    file('sub-helper/custom/case/code/q01/helper.py', 999), file('custom/case/code/selftest/main.py', 999)]
  const shown = M.pickMainFiles([official, ...others])
  assert.deepEqual(shown.map(f => f.path), [official.path, others[2].path])
})

test('质量、盘点、日志和未知文件不通过空列表兜底；筛选数量来自去重后清单', () => {
  const noise = ['analysis/inventory_v2.0.md', 'analysis/input_digest.md', 'qa/qa_paper.json', 'other.bin',
    'paper/draft_spec.json', 'uploads/chart.png', 'process/scratch.html'].map(p => file('custom/case/' + p))
  assert.deepEqual(M.pickMainFiles(noise), [])
  const files = [...noise, file('custom/case/analysis/analysis_v1.0.md'), file('custom/case/code/q01/main.py')]
  const html = M.wallHTML({ files, loaded: true, loading: false, error: '', filter: 'code' })
  assert.match(html, /data-art-filter="code" aria-pressed="true"/)
  assert.match(html, /2 项/)
  assert.match(html, /data-path="custom\/case\/code\/q01\/main.py"/)
  assert.doesNotMatch(html, /data-path="custom\/case\/analysis/)
  assert.match(html, /过程文件或旧版本/)
})
