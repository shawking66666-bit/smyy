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
const binaries = new Map()
const fetchBlob = globalThis.fetch
globalThis.fetch = async raw => {
  const url = new URL(String(raw), window.location.origin)
  reads.push(url)
  if (url.pathname.endsWith('/artifacts')) return Response.json(tree)
  if (url.pathname.endsWith('/artifacts/download')) return new Response(binaries.get(url.searchParams.get('path')))
  if (url.pathname.endsWith('/artifacts/content')) return Response.json({ content: bodies[url.searchParams.get('path')] })
  throw new Error('Unexpected request: ' + url)
}
const bundled = await build({
  stdin: { contents: `export * from '@/utils/analysis/artifact/render'; export * from '@/utils/analysis/report';
    export { artifactPreview, artifactDownload } from '@/utils/analysis/artifact';
    export { markdownToDocx } from '@/utils/analysis/docxWriter';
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

test('P06：复现调查清单，保留论文二进制和子会话 Markdown，路径不变', () => {
  const input = [analysis, paper, file('paper.docx'), file('paper.pdf'),
    { ...analysis, name: analysis.name + ' · abcdef01', path: 'sub-abcdef01/artifacts/case/questions/q01/analysis_v1.0.md' }]
  const before = structuredClone(input)
  const shown = M.pickMainFiles(input)
  assert.equal(shown.length, 5)
  assert.deepEqual(input, before)
  for (const f of input) assert.ok(shown.some(s => s.path === f.path))
  assert.equal(shown.find(f => f.path.endsWith('paper.docx')).kind, 'paper')
  assert.equal(shown.find(f => f.path.includes('sub-abcdef01')).label, '问题一分析')
})

test('P06：同一分析的多格式、子会话共存，辅助文件仍过滤，下载名保持真实扩展名', () => {
  const child = { ...analysis, name: analysis.name + ' · abcdef01', path: 'sub-abcdef01/' + analysis.path }
  const docs = [file('analysis_v0.9.md', 'analysis'), analysis, child,
    file('analysis_v1.0.docx', 'analysis'), file('analysis_v1.0.pdf', 'analysis'), file('结果说明.DOC', 'results')]
  const noise = [file('README.md', 'analysis'), { ...file('README.md', 'analysis'), name: 'README.md · abcdef01' },
    file('attachment.pdf', 'input'), file('log.pdf', 'logs')]
  const shown = M.pickMainFiles([...docs, ...noise])
  assert.equal(shown.length, 5)
  assert.ok(!shown.some(f => f.path.endsWith('analysis_v0.9.md')))
  for (const f of shown) assert.equal(path.extname(f.dlName).toLowerCase(), path.extname(f.path).toLowerCase())
  const md = shown.filter(f => f.path.endsWith('.md'))
  assert.equal(new Set(md.map(f => f.dlName)).size, 2)
  const html = M.wallHTML({ files: [analysis, ...docs.slice(3)], loading: false, loaded: true, error: '' })
  assert.match(html, /art-ico pdf/)
  assert.match(html, /art-ico doc/)
  const conflicting = { ...file('paper_v9.0.md'), path: 'child.with.dots\\results\\说明.PDF' }
  const actual = M.pickMainFiles([conflicting])[0]
  assert.equal(actual.kind, 'document')
  assert.equal(actual.label, 'PDF 文档')
  assert.equal(path.extname(actual.dlName), '.pdf')
  assert.equal(actual.path, conflicting.path)
})

test('P06：子会话展示名不影响选稿，二进制稿不进入 Markdown 重导出', () => {
  const child = { ...paper, name: paper.name + ' · abcdef01', path: 'sub-abcdef01/' + paper.path }
  assert.equal(M.pickReportSource([child, file('paper_v9.0.docx'), file('paper_v9.0.pdf')], 'paper')?.path, child.path)
  assert.equal(M.pickReportSource([file('paper_v9.0.docx'), file('paper_v9.0.pdf')], 'paper'), null)
  const childAnalysis = { ...analysis, name: analysis.name + ' · abcdef01', path: 'sub-abcdef01/' + analysis.path }
  assert.equal(M.pickReportSource([childAnalysis])?.path, childAnalysis.path)
})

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
    const child = { ...paper, name: paper.name + ' · abcdef01', path: 'sub-abcdef01/' + paper.path }
    tree = [child]
    bodies[child.path] = '# CHILD_PAPER_SOURCE'
    await M.reportRefresh(box, 'case', 'paper')
    assert.equal(M.reportViews.get(box).source.path, child.path)
    assert.equal(M.reportViews.get(box).doc.fileName, 'paper_v1.0_SELFTEST.docx')
    assert.equal((await M.reportPreview(box, 'case')).path, child.path)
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

test('P06：实际预览与二进制下载保留完整子会话路径和字节', async () => {
  const token = `header.${Buffer.from(JSON.stringify({ userId: 'binary-test', exp: 4000000000 })).toString('base64url')}.signature`
  localStorage.setItem('access_token', token)
  localStorage.setItem('agent_access_token', token)
  M.refreshTaskScope()
  const task = M.beginTask({ title: '二进制产物验证', protoId: '', fromDetail: false })
  M.setTaskCase(task.id, 'binary-case')
  M.setTaskThread(task.id, 'binary-session')
  const originalDocument = globalThis.document, originalTimeout = globalThis.setTimeout
  const clicks = []
  globalThis.document = { body: { appendChild() {} }, createElement: () => ({ click() { clicks.push({ href: this.href, name: this.download }) }, remove() {} }) }
  globalThis.setTimeout = (callback, ms, ...args) => {
    const timer = originalTimeout(callback, ms, ...args)
    if (ms === 60_000) timer.unref()
    return timer
  }
  try {
    const docx = new Uint8Array(await (await M.markdownToDocx('# BINARY_WORD_FIXTURE')).arrayBuffer())
    const pdf = new TextEncoder().encode('%PDF-1.4\n% download byte fixture\n%%EOF')
    for (const [ext, bytes] of [['docx', docx], ['pdf', pdf]]) {
      const f = { ...file('paper_v1.0.' + ext), name: 'paper_v1.0.' + ext + ' · abcdef01', path: 'sub-abcdef01/artifacts/case/paper/paper_v1.0.' + ext }
      binaries.set(f.path, bytes)
      bodies[f.path] = null
      const preview = await M.artifactPreview(f.path, null, 'binary-case')
      assert.equal(preview.path, f.path)
      assert.match(preview.html, /没有可预览的文本内容/)
      const shown = M.pickMainFiles([analysis, f]).find(s => s.path === f.path)
      assert.equal(await M.artifactDownload(shown.path, null, 'binary-case', shown.dlName), '')
      const click = clicks.at(-1)
      assert.equal(path.extname(click.name), '.' + ext)
      assert.deepEqual(new Uint8Array(await (await fetchBlob(click.href)).arrayBuffer()), bytes)
      URL.revokeObjectURL(click.href)
      assert.ok(reads.some(url => url.pathname.endsWith('/artifacts/download') && url.searchParams.get('path') === f.path))
    }
  } finally {
    globalThis.document = originalDocument
    globalThis.setTimeout = originalTimeout
    M.removeTask(task.id)
    binaries.clear()
  }
})
