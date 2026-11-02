import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const JSZip = require('jszip')
const root = path.resolve(import.meta.dirname, '..')
const storage = new Map()
globalThis.localStorage = globalThis.sessionStorage = {
  getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: key => storage.delete(key),
}
globalThis.window = { location: { origin: 'http://localhost:5181' }, setTimeout, clearTimeout, addEventListener() {} }
let tree = [], bodies = {}, reads = []
globalThis.fetch = async raw => {
  const url = new URL(String(raw), window.location.origin)
  reads.push(url)
  if (url.pathname.endsWith('/artifacts')) return Response.json(tree)
  if (url.pathname.endsWith('/artifacts/content')) return Response.json({ content: bodies[url.searchParams.get('path')] })
  throw new Error('Unexpected request: ' + url)
}
const bundled = await build({
  stdin: { contents: `export * from '@/utils/analysis/artifact/render'; export * from '@/utils/analysis/report';
    export { reportViews } from '@/utils/analysis/report';
    export { refreshTaskScope } from '@/stores/taskScope';
    export { beginTask, setTaskCase, setTaskThread, removeTask } from '@/stores/tasks';`, resolveDir: root, loader: 'ts' },
  bundle: true, platform: 'browser', format: 'esm', write: false,
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' },
  plugins: [{ name: 'alias', setup(api) {
    api.onResolve({ filter: /^@\// }, ({ path: name }) => {
      const base = path.join(root, 'src', name.slice(2))
      return { path: [`${base}.ts`, path.join(base, 'index.ts')].find(fs.existsSync) }
    })
    api.onLoad({ filter: /[\\/]analysis[\\/]report\.ts$/ }, ({ path: file }) => ({
      contents: fs.readFileSync(file, 'utf8') + '\nexport { views as reportViews };', loader: 'ts',
    }))
  } }],
})
const M = await import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].text).toString('base64'))
const file = (name, dir = 'paper', updatedAt = 100) => ({ name, type: 'file', path: `artifacts/case/${dir}/${name}`, size: 100, updatedAt })
const paper = file('paper_v1.0_SELFTEST.md')
const oldPaper = file('paper_v0.9_PARTIAL.md', 'paper', 999)
const backfill = file('backfill_list_v1.0.md')
const tables = file('paper_tables.md')
const analysis = file('analysis_v1.0.md', 'analysis')

test('P02：现场文件名区分论文、回填清单、表格，保留版本与自检/未完成状态', () => {
  const main = M.pickMainFiles([paper, oldPaper, backfill, tables, analysis])
  assert.equal(main.length, 5)
  const byPath = p => main.find(f => f.path === p.path)
  assert.equal(byPath(paper).label, '论文稿 v1.0 自检版')
  assert.equal(byPath(oldPaper).label, '论文稿 v0.9 未完成')
  assert.equal(byPath(backfill).label, '待回填清单 v1.0')
  assert.equal(byPath(tables).label, '论文表格')
  assert.equal(byPath(analysis).label, '全局分析')
  assert.equal(byPath(paper).dlName, '论文稿 v1.0 自检版.md')
  const html = M.wallHTML({ files: [paper, backfill], loading: false, loaded: true, error: '' })
  assert.match(html, /data-label="论文稿 v1.0 自检版"/)
  assert.match(html, /data-path="artifacts\/case\/paper\/paper_v1.0_SELFTEST.md"/)
})

test('P02：分析与论文分别选稿，不跨类兜底，不把辅助件和逐问稿当主稿', () => {
  const auxiliary = [backfill, tables, file('README.md', 'analysis'), file('inventory.md', 'analysis'),
    file('DELIVERY.md', 'code'), file('analysis_v9.0.md', 'questions/q01'), file('paper_v9.0.md', 'input'),
    file('q01.md', 'analysis'), file('q2.md', 'analysis')]
  assert.equal(M.pickReportSource(auxiliary), null)
  assert.equal(M.pickReportSource(auxiliary, 'paper'), null)
  assert.equal(M.pickReportSource([paper]), null)
  assert.equal(M.pickReportSource([analysis], 'paper'), null)
  const all = [...auxiliary, analysis, paper, oldPaper]
  assert.equal(M.pickReportSource(all).path, analysis.path)
  assert.equal(M.pickReportSource(all, 'paper').path, paper.path)
  assert.equal(M.pickReportSource([...all].reverse(), 'paper').path, paper.path)
  const v110 = file('paper_v1.10.md', 'paper', 1)
  assert.equal(M.pickReportSource([file('paper_v1.9.md'), v110], 'paper').path, v110.path)
  const newer = { ...paper, path: 'child/artifacts/case/paper/paper_v1.0_SELFTEST.md', updatedAt: 101 }
  assert.equal(M.pickReportSource([paper, newer], 'paper').path, newer.path)
})

test('P02：切换报告类别后预览与真实 DOCX 字节使用同一主稿，缺稿清除旧缓存', async () => {
  const token = `header.${Buffer.from(JSON.stringify({ userId: 'paper-test', exp: 4000000000 })).toString('base64url')}.signature`
  localStorage.setItem('access_token', token)
  localStorage.setItem('agent_access_token', token)
  M.refreshTaskScope()
  const task = M.beginTask({ title: '论文来源验证', protoId: '', fromDetail: false })
  M.setTaskCase(task.id, 'case')
  M.setTaskThread(task.id, 'paper-session')
  const box = { innerHTML: '' }
  tree = [paper, oldPaper, analysis, backfill, tables]
  bodies = { [paper.path]: '# PAPER_SOURCE_ONLY\n论文自检稿', [analysis.path]: '# ANALYSIS_SOURCE_ONLY\n分析主稿' }
  reads = []
  try {
    M.reportMount(box, 'case')
    for (const [kind, source, marker, excluded] of [
      ['analysis', analysis, 'ANALYSIS_SOURCE_ONLY', 'PAPER_SOURCE_ONLY'],
      ['paper', paper, 'PAPER_SOURCE_ONLY', 'ANALYSIS_SOURCE_ONLY'],
    ]) {
      await M.reportRefresh(box, 'case', kind)
      const view = M.reportViews.get(box)
      assert.equal(view.stage, 'ready')
      assert.equal(view.source.path, source.path)
      assert.equal(view.doc.fileName, source.name.replace('.md', '.docx'))
      const zip = await JSZip.loadAsync(await view.doc.blob.arrayBuffer())
      const xml = await zip.file('word/document.xml').async('string')
      assert.ok(xml.includes(marker))
      assert.ok(!xml.includes(excluded))
      const preview = await M.reportPreview(box, 'case')
      assert.equal(preview.path, source.path)
      assert.ok(preview.html.includes(marker))
      assert.match(box.innerHTML, /data-report="paper"/)
    }
    tree = [paper, backfill, tables]
    await M.reportRefresh(box, 'case', 'analysis')
    assert.equal(M.reportViews.get(box).doc, null)
    assert.equal(await M.reportPreview(box, 'case'), null)
    assert.match(box.innerHTML, /还没有 Markdown 全局分析稿/)
    assert.ok(reads.every(url => !url.pathname.includes('/export')))
  } finally {
    M.reportMount(null)
    M.removeTask(task.id)
  }
})
