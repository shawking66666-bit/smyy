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
    export { artifactPreview, artifactDownload, artifactRefresh } from '@/utils/analysis/artifact';
    export { resolveQuestionAnalyses } from '@/utils/analysis/artifact/questionAnalysis';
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

test('中文分析文件名支持全局选择和逐问当前版本指针', async () => {
  const global = file('全局分析_v1.0.md', 'analysis')
  const old = file('analysis_v1.0.md', 'questions/q01')
  const current = file('问题一分析_v1.1.md', 'questions/q01')
  const second = file('问题二分析_v1.0.md', 'questions/q02')
  const state = file('state.json', 'questions/q01')
  assert.equal(M.pickReportSource([second, current, global], 'analysis')?.path, global.path)
  const resolved = await M.resolveQuestionAnalyses([old, current, state], async () => JSON.stringify({
    status: 'ANALYSIS_DONE', primary_artifacts: ['问题一分析_v1.1.md'], supersedes: 'analysis_v1.0.md',
  }))
  assert.equal(resolved.find(f => f.path === current.path).analysisVisibility, 'complete')
  assert.equal(resolved.find(f => f.path === old.path).analysisVisibility, 'historical')
  const shown = M.pickMainFiles([...resolved, second, global])
  assert.ok(shown.some(f => f.path === current.path && f.kind === 'analysis'))
  assert.ok(shown.some(f => f.path === second.path && f.kind === 'analysis'))
})

test('问题四跨子会话只展示台账指向的完整分析，初析和更高版本旧稿不展示', async () => {
  const initial = { ...file('analysis_v1.0.md', 'questions/q04'), path: 'sub-initial/artifacts/case/questions/q04/analysis_v1.0.md' }
  const final = { ...file('analysis_v1.1.md', 'questions/q04'), path: 'sub-final/artifacts/case/questions/q04/analysis_v1.1.md' }
  const obsolete = file('analysis_v9.0.md', 'questions/q04')
  const state = file('state.json', 'questions/q04')
  const files = [initial, final, obsolete, state, file('analysis_v1.0.md', 'analysis')]
  const before = structuredClone(files)
  const resolved = await M.resolveQuestionAnalyses(files, async p => p === state.path
    ? JSON.stringify({ status: 'ANALYSIS_DONE', primary_artifacts: [final.path] }) : null)
  const shown = M.pickMainFiles(resolved)
  assert.deepEqual(shown.filter(f => f.label === '问题四分析').map(f => f.path), [final.path])
  assert.ok(shown.some(f => f.label === '全局分析'))
  assert.deepEqual(files, before)
  assert.doesNotMatch(M.wallHTML({ files: resolved, loaded: true, loading: false, error: '' }), /完整状态或当前版本待同步/)
})

test('只有初析/选模/STALE 时主要产物不会通过空列表兜底重新放出', async () => {
  for (const status of ['ANALYSIS_INITIAL', 'MODEL_PICKED', 'STALE']) {
    const analysis = file('analysis_v1.0.md', 'questions/q04')
    const state = file('state.json', 'questions/q04')
    const resolved = await M.resolveQuestionAnalyses([analysis, state], async () => JSON.stringify({ status, primary_artifacts: [analysis.path] }))
    assert.deepEqual(M.pickMainFiles(resolved), [])
    assert.doesNotMatch(M.wallHTML({ files: resolved, loaded: true, loading: false, error: '' }), /data-art-preview|这个会话还没有产物/)
  }
})

test('完整分析可以是 v1.0，主台账优先，缺台账/缺指针/读取失败保留稿件且提示未核实', async () => {
  const analysis = file('analysis_v1.0.md', 'questions/q01')
  const state = file('state.json', 'questions/q01')
  const childState = { ...state, path: 'sub-child/' + state.path, updatedAt: 999 }
  const manifest = file('analysis_result.json', 'questions/q01')
  const refs = { status: 'ANALYSIS_DONE', primary_artifacts: [analysis.path] }
  const resolved = await M.resolveQuestionAnalyses([analysis, state, childState], async p => JSON.stringify(p === state.path ? refs : { status: 'ANALYSIS_INITIAL' }))
  assert.equal(M.pickMainFiles(resolved)[0].path, analysis.path)
  const viaManifest = await M.resolveQuestionAnalyses([analysis, state, manifest], async p => JSON.stringify(p === state.path ? { status: 'ANALYSIS_DONE' } : { primary_artifacts: [analysis.path] }))
  assert.equal(M.pickMainFiles(viaManifest)[0].path, analysis.path)
  for (const read of [async () => null, async () => '{broken', async () => { throw Error('offline') },
    async () => JSON.stringify({ status: 'ANALYSIS_DONE' }),
    async () => JSON.stringify({ status: 'ANALYSIS_DONE', primary_artifacts: ['missing.md'] })]) {
    const pending = await M.resolveQuestionAnalyses([analysis, state], read)
    assert.deepEqual(M.pickMainFiles(pending).map(file => file.path), [analysis.path])
    assert.match(M.wallHTML({ files: pending, loaded: true, loading: false, error: '' }), /已保留最新稿供查看/)
  }
  const noState = await M.resolveQuestionAnalyses([analysis], async () => { throw Error('不应请求不存在的台账') })
  assert.deepEqual(M.pickMainFiles(noState).map(file => file.path), [analysis.path])
})

test('缺少台账时四问完整稿保留，问题四跨子会话初析 v1.0 不重复列出', async () => {
  const finals = [1, 2, 3, 4].map(q => ({ ...file('analysis_v1.1.md', `questions/q0${q}`),
    path: `sub-final-${q}/artifacts/case/questions/q0${q}/analysis_v1.1.md` }))
  const initial = { ...file('analysis_v1.0.md', 'questions/q04'), path: 'sub-initial/artifacts/case/questions/q04/analysis_v1.0.md', updatedAt: 999 }
  for (const read of [async () => null, async () => { throw Error('metadata offline') }]) {
    const resolved = await M.resolveQuestionAnalyses([...finals, initial], read)
    assert.deepEqual(new Set(M.pickMainFiles(resolved).map(f => f.path)), new Set(finals.map(f => f.path)))
    assert.equal(M.pickMainFiles(resolved).filter(f => f.label === '问题四分析').length, 1)
  }
})

test('实际产物刷新链路保留四问稿件并去除跨子会话的低版本重复', async () => {
  const token = `header.${Buffer.from(JSON.stringify({ userId: 'artifact-filter-test', exp: 4000000000 })).toString('base64url')}.signature`
  localStorage.setItem('access_token', token)
  localStorage.setItem('agent_access_token', token)
  M.refreshTaskScope()
  const task = M.beginTask({ title: '四问产物筛选', protoId: '', fromDetail: false })
  M.setTaskCase(task.id, 'artifact-case')
  M.setTaskThread(task.id, 'artifact-session')
  const finals = [1, 2, 3, 4].map(q => ({ ...file('analysis_v1.1.md', `questions/q0${q}`),
    path: `sub-final-${q}/artifacts/case/questions/q0${q}/analysis_v1.1.md` }))
  tree = [...finals, { ...file('analysis_v1.0.md', 'questions/q04'), path: 'sub-initial/artifacts/case/questions/q04/analysis_v1.0.md' }]
  const box = { innerHTML: '', dataset: {}, querySelector: () => null }
  try {
    await M.artifactRefresh(box, 'artifact-case')
    for (const f of finals) assert.ok(box.innerHTML.includes(f.path), f.path)
    assert.doesNotMatch(box.innerHTML, /sub-initial/)
    assert.match(box.innerHTML, /4 项/)
  } finally { M.removeTask(task.id); tree = [] }
})
test('真实会话仅返回两层空目录时，说明后端未返回文件，不误报为没有产物', async () => {
  const token = `header.${Buffer.from(JSON.stringify({ userId: 'empty-directory-test', exp: 4000000000 })).toString('base64url')}.signature`
  localStorage.setItem('access_token', token)
  localStorage.setItem('agent_access_token', token)
  M.refreshTaskScope()
  const task = M.beginTask({ title: '空目录诊断', protoId: '', fromDetail: false })
  M.setTaskCase(task.id, 'empty-directory-case')
  M.setTaskThread(task.id, 'empty-directory-session')
  tree = [{ name: 'artifacts', path: 'artifacts', type: 'dir', size: null, updatedAt: null, children: [
    { name: 'artifacts', path: 'artifacts/artifacts', type: 'dir', children: [] },
    { name: 'user-4mbvi2', path: 'artifacts/user-4mbvi2', type: 'dir', children: [] },
  ] }]
  const box = { innerHTML: '', dataset: {}, querySelector: () => null }
  try {
    await M.artifactRefresh(box, 'empty-directory-case')
    assert.match(box.innerHTML, /0 项/)
    assert.match(box.innerHTML, /后端只返回了空目录，未返回任何文件/)
    assert.match(box.innerHTML, /这不代表文件已被删除/)
    assert.doesNotMatch(box.innerHTML, /这个会话还没有产物|data-path=/)
  } finally { M.removeTask(task.id); tree = [] }
})

test('产物接口的非数组响应不再静默变成空清单，保留最后一次成功计数', async () => {
  const token = `header.${Buffer.from(JSON.stringify({ userId: 'invalid-tree-test', exp: 4000000000 })).toString('base64url')}.signature`
  localStorage.setItem('access_token', token)
  localStorage.setItem('agent_access_token', token)
  M.refreshTaskScope()
  const task = M.beginTask({ title: '异常产物响应', protoId: '', fromDetail: false })
  M.setTaskCase(task.id, 'invalid-tree-case')
  M.setTaskThread(task.id, 'invalid-tree-session')
  const box = { innerHTML: '', dataset: {}, querySelector: () => null }
  try {
    tree = [file('analysis_v1.0.md', 'analysis')]
    await M.artifactRefresh(box, 'invalid-tree-case')
    assert.match(box.innerHTML, /1 项/)
    for (const invalid of [null, { items: [] }, 'unexpected response']) {
      tree = invalid
      await M.artifactRefresh(box, 'invalid-tree-case')
      assert.match(box.innerHTML, /产物接口响应格式不正确/)
      assert.match(box.innerHTML, /1 项/)
      assert.doesNotMatch(box.innerHTML, /这个会话还没有产物/)
    }
  } finally { M.removeTask(task.id); tree = [] }
})

const paper = file('paper_v1.0_SELFTEST.md')
const oldPaper = file('paper_v0.9_PARTIAL.md', 'paper', 999)
const backfill = file('backfill_list_v1.0.md')
const tables = file('paper_tables.md')
const analysis = file('analysis_v1.0.md', 'analysis')

test('新版 S5a 框架与 S5b 正文分别选稿，版本和子会话名称不串类', () => {
  const outline = file('paper_outline_v9.0.md')
  const child = { ...outline, name: outline.name + ' · child', path: 'sub-child/' + outline.path }
  const shown = M.pickMainFiles([outline, child, paper, file('draft_spec.json')])
  assert.equal(shown.find(f => f.path === outline.path).kind, 'paper-outline')
  assert.equal(shown.find(f => f.path === outline.path).label, '论文初稿框架 v9.0')
  assert.equal(M.pickReportSource([outline, child], 'paper'), null)
  assert.equal(M.pickReportSource([outline, paper], 'paper')?.path, paper.path)
  assert.equal(M.pickReportSource([outline, paper], 'paper-outline')?.path, outline.path)
  assert.equal(M.pickReportSource([child], 'paper-outline')?.path, child.path)
  assert.equal(M.pickReportSource([outline], 'analysis'), null)
})

test('新版代码自检不能挤掉正式入口或冒充正式结果，纯自检清单不走兜底', () => {
  const selftest = [file('main.py', 'code/selftest'), file('curve.png', 'code/selftest/results'), file('paper_v9.0.md', 'code/selftest')]
  const entry = file('main.py', 'code/src')
  assert.deepEqual(M.pickMainFiles(selftest), [])
  const shown = M.pickMainFiles([...selftest, entry])
  assert.deepEqual(shown.map(f => f.path), [entry.path])
  assert.equal(M.pickReportSource(selftest, 'paper'), null)
  assert.equal(M.pickMainFiles([file('unknown.bin')]).length, 0)
})

test('质量与证据台账留作内部依赖，主要产物栏不再单列，不从文件存在推断审核通过', () => {
  const records = ['quality_contract.json', 'draft_spec.json', 'supporting_files.json', 'layout_review.json', 'qa_s3.json', 'qa_return.json', 'qa_paper_outline.json', 'qa_paper.json']
  const files = records.map(name => file(name))
  const shown = M.pickMainFiles(files)
  assert.deepEqual(shown, [])
  const html = M.wallHTML({ files, loaded: true, loading: false, error: '' })
  assert.match(html, /0 项/)
  assert.doesNotMatch(html, /data-path=/)
  assert.doesNotMatch(html, /已通过|已验证|审核通过<\/span>/)
})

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

test('同一分析跨子会话归并，多格式共存，辅助文件仍过滤，下载名保持真实扩展名', () => {
  const child = { ...analysis, name: analysis.name + ' · abcdef01', path: 'sub-abcdef01/' + analysis.path }
  const docs = [file('analysis_v0.9.md', 'analysis'), analysis, child,
    file('analysis_v1.0.docx', 'analysis'), file('analysis_v1.0.pdf', 'analysis'), file('结果说明.DOC', 'results')]
  const noise = [file('README.md', 'analysis'), { ...file('README.md', 'analysis'), name: 'README.md · abcdef01' },
    file('attachment.pdf', 'input'), file('log.pdf', 'logs')]
  const shown = M.pickMainFiles([...docs, ...noise])
  assert.equal(shown.length, 4)
  assert.ok(!shown.some(f => f.path.endsWith('analysis_v0.9.md')))
  for (const f of shown) assert.equal(path.extname(f.dlName).toLowerCase(), path.extname(f.path).toLowerCase())
  const md = shown.filter(f => f.path.endsWith('.md'))
  assert.equal(new Set(md.map(f => f.dlName)).size, 1)
  const html = M.wallHTML({ files: [analysis, ...docs.slice(3)], loading: false, loaded: true, error: '' })
  assert.match(html, /art-ico pdf/)
  assert.match(html, /art-ico doc/)
  const conflicting = { ...file('paper_v9.0.md'), path: 'child.with.dots\\results\\说明.PDF' }
  const actual = M.pickMainFiles([conflicting])[0]
  assert.equal(actual.kind, 'result')
  assert.equal(actual.label, '结果文件')
  assert.equal(path.extname(actual.dlName), '.pdf')
  assert.equal(actual.path, conflicting.path)
})

test('论文报告卡选择最新同版 PDF，只有 PDF 可用，不从历史 Word 生成论文', () => {
  const pdf = file('paper_v9.0.pdf')
  const md = file('paper_v9.0.md', 'paper', 200)
  assert.equal(M.pickReportSource([md, file('paper_v9.0.docx'), pdf], 'paper')?.path, pdf.path)
  assert.equal(M.pickReportSource([pdf], 'paper')?.path, pdf.path)
  assert.equal(M.pickReportSource([file('paper_v9.0.docx')], 'paper'), null)
  assert.equal(M.pickReportSource([pdf, file('paper_v10.0.md')], 'paper')?.path, file('paper_v10.0.md').path)
  const child = { ...pdf, name: pdf.name + ' · abcdef01', path: 'sub-abcdef01/' + pdf.path }
  assert.equal(M.pickReportSource([child], 'paper')?.path, child.path)
  const source = file('paper_v9.0_source.zip')
  assert.equal(M.pickMainFiles([pdf, source]).find(f => f.path === source.path)?.kind, 'paper')
})

test('论文只保留最新版本，回填清单和支撑表格不再占据主要产物栏', () => {
  const main = M.pickMainFiles([paper, oldPaper, backfill, tables, analysis])
  assert.equal(main.length, 2)
  const byPath = p => main.find(f => f.path === p.path)
  assert.equal(byPath(paper).label, '论文稿 v1.0 自检版')
  assert.equal(byPath(oldPaper), undefined)
  assert.equal(byPath(backfill), undefined)
  assert.equal(byPath(tables), undefined)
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
  const outline = file('paper_outline_v2.0.md')
  tree = [paper, oldPaper, analysis, backfill, tables, outline]
  bodies = { [paper.path]: '# PAPER_SOURCE_ONLY\n论文自检稿', [analysis.path]: '# ANALYSIS_SOURCE_ONLY\n分析主稿', [outline.path]: '# OUTLINE_SOURCE_ONLY\n论文框架与最低完成标准' }
  reads = []
  try {
    M.reportMount(box, 'case')
    for (const [kind, source, marker, excluded] of [
      ['analysis', analysis, 'ANALYSIS_SOURCE_ONLY', 'PAPER_SOURCE_ONLY'],
      ['paper-outline', outline, 'OUTLINE_SOURCE_ONLY', 'PAPER_SOURCE_ONLY'],
      ['paper', paper, 'PAPER_SOURCE_ONLY', 'ANALYSIS_SOURCE_ONLY'],
    ]) {
      await M.reportRefresh(box, 'case', kind)
      const view = M.reportViews.get(box)
      assert.equal(view.stage, 'ready')
      assert.equal(view.source.path, source.path)
      if (kind === 'paper') {
        assert.equal(view.doc, null)
        assert.doesNotMatch(box.innerHTML, /下载 Word/)
      } else {
      assert.equal(view.doc.fileName, source.name.replace('.md', '.docx'))
      const zip = await JSZip.loadAsync(await view.doc.blob.arrayBuffer())
      const xml = await zip.file('word/document.xml').async('string')
      assert.ok(xml.includes(marker))
      assert.ok(!xml.includes(excluded))
      }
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
    assert.equal(M.reportViews.get(box).doc, null)
    assert.equal((await M.reportPreview(box, 'case')).path, child.path)
    tree = [paper, backfill, tables]
    await M.reportRefresh(box, 'case', 'analysis')
    assert.equal(M.reportViews.get(box).doc, null)
    assert.equal(await M.reportPreview(box, 'case'), null)
    assert.match(box.innerHTML, /还没有可导出的全局分析文本稿/)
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
  globalThis.document = { getElementById() { return null }, head: { appendChild() {} }, body: { appendChild() {} }, createElement: () => ({ click() { clicks.push({ href: this.href, name: this.download }) }, remove() {} }) }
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
      assert.match(preview.html, ext === 'docx' ? /当前没有同版本 PDF/ : /<iframe/)
      if (ext === 'pdf') {
        const previewUrl = /src="([^"]+)"/.exec(preview.html)[1]
        assert.equal((await fetchBlob(previewUrl)).headers.get('content-type'), 'application/pdf')
        preview.dispose()
        await assert.rejects(fetchBlob(previewUrl))
      }
      const shown = M.pickMainFiles([analysis, f]).find(s => s.path === f.path)
      const requestedName = ext === 'pdf' ? shown.dlName.replace(/\.pdf$/, '.docx') : shown.dlName
      assert.equal(await M.artifactDownload(shown.path, null, 'binary-case', requestedName, ext === 'pdf' ? 'pdf' : undefined), '')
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

test('阅读稿下载复用 Word 导出和来源图片；缺图失败不触发下载', async () => {
  const token = `header.${Buffer.from(JSON.stringify({ userId: 'word-test', exp: 4000000000 })).toString('base64url')}.signature`
  localStorage.setItem('access_token', token)
  localStorage.setItem('agent_access_token', token)
  M.refreshTaskScope()
  const task = M.beginTask({ title: 'Word 产物下载', protoId: '', fromDetail: false })
  M.setTaskCase(task.id, 'word-case')
  M.setTaskThread(task.id, 'word-session')
  const originalDocument = globalThis.document
  const clicks = []
  globalThis.document = { getElementById() { return null }, head: { appendChild() {} }, body: { appendChild() {} }, createElement: () => ({ style: {}, click() { clicks.push({ href: this.href, name: this.download }) }, remove() {} }) }
  try {
    const source = 'sub-child/artifacts/case/analysis/analysis_v1.0.md'
    const image = 'sub-child/artifacts/case/analysis/figures/a.png'
    const png = new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aQ1sAAAAASUVORK5CYII=', 'base64'))
    bodies[source] = '# 论文\n\n$$\\frac{a}{b}$$\n\n![实际图片](figures/a.png)'
    binaries.set(image, png)
    reads = []
    assert.equal(await M.artifactDownload(source, null, 'word-case', '论文 v1.0 · child.md'), '')
    assert.equal(clicks[0].name, '论文 v1.0 · child.docx')
    const zip = await JSZip.loadAsync(await (await fetchBlob(clicks[0].href)).arrayBuffer())
    assert.match(await zip.file('word/document.xml').async('string'), /<m:f>/)
    assert.deepEqual(await zip.file('word/media/image1.png').async('uint8array'), png)
    assert.ok(reads.some(u => u.searchParams.get('path') === image))
    URL.revokeObjectURL(clicks[0].href)
    binaries.delete(image)
    assert.match(await M.artifactDownload(source, null, 'word-case'), /图片.*导出失败/)
    assert.equal(clicks.length, 1)
  } finally {
    globalThis.document = originalDocument
    M.removeTask(task.id)
    binaries.clear()
  }
})

test('PDF 论文卡读取真实子会话文件，不生成 Word；跨会话稿件和旧版本不误配', async () => {
  const token = `header.${Buffer.from(JSON.stringify({ userId: 'pdf-test', exp: 4000000000 })).toString('base64url')}.signature`
  localStorage.setItem('access_token', token); localStorage.setItem('agent_access_token', token); M.refreshTaskScope()
  const task = M.beginTask({ title: 'PDF 论文', protoId: '', fromDetail: false })
  M.setTaskCase(task.id, 'pdf-case'); M.setTaskThread(task.id, 'pdf-session')
  const box = { innerHTML: '' }, pdf = { ...file('paper_v2.0.pdf'), path: 'sub-author/' + file('paper_v2.0.pdf').path }
  const bytes = new TextEncoder().encode('%PDF-1.4\nfixture\n%%EOF')
  tree = [file('paper_v1.0.md'), pdf]; binaries.set(pdf.path, bytes); reads = []
  try {
    M.reportMount(box, 'pdf-case')
    await M.reportRefresh(box, 'pdf-case', 'paper')
    const view = M.reportViews.get(box)
    assert.equal(view.stage, 'ready'); assert.equal(view.doc, null)
    assert.equal(view.source.path, pdf.path); assert.equal(view.pdfSource.path, pdf.path)
    assert.match(box.innerHTML, /下载 PDF|预览论文/); assert.doesNotMatch(box.innerHTML, /下载 Word/)
    const preview = await M.reportPreview(box, 'pdf-case')
    assert.equal(preview.path, pdf.path); assert.match(preview.html, /<iframe/)
    const url = /src="([^"]+)"/.exec(preview.html)[1]
    assert.deepEqual(new Uint8Array(await (await fetchBlob(url)).arrayBuffer()), bytes)
    preview.dispose()
    assert.ok(!reads.some(url => url.pathname.endsWith('/content') || url.pathname.includes('/export')))
    const markdown = file('paper_v3.0.md')
    tree = [pdf, markdown]
    await M.reportRefresh(box, 'pdf-case', 'paper')
    assert.equal(view.source.path, markdown.path); assert.equal(view.pdfSource, null)
    assert.match(box.innerHTML, /等待 LaTeX 编译/)
    assert.doesNotMatch(box.innerHTML, /下载 Word|下载 PDF/)
    await M.reportRefresh(box, 'pdf-case', 'analysis')
    assert.equal(view.source, null); assert.equal(view.pdfSource, null)
  } finally { M.reportMount(null); M.removeTask(task.id); binaries.clear() }
})

test('论文 Markdown 下载保持原字节，不调用 Word 转换', async () => {
  const token = `header.${Buffer.from(JSON.stringify({ userId: 'paper-md-test', exp: 4000000000 })).toString('base64url')}.signature`
  localStorage.setItem('access_token', token); localStorage.setItem('agent_access_token', token); M.refreshTaskScope()
  const task = M.beginTask({ title: '论文源码', protoId: '', fromDetail: false })
  M.setTaskCase(task.id, 'raw-case'); M.setTaskThread(task.id, 'raw-session')
  const source = file('paper_v1.0.md'), bytes = new TextEncoder().encode('# 论文审查稿\n')
  binaries.set(source.path, bytes); reads = []
  const original = globalThis.document, timeout = globalThis.setTimeout, clicks = []
  globalThis.document = { body: { appendChild() {} }, createElement: () => ({ click() { clicks.push({ href: this.href, name: this.download }) }, remove() {} }) }
  globalThis.setTimeout = (callback, ms, ...args) => { const timer = timeout(callback, ms, ...args); if (ms === 60_000) timer.unref(); return timer }
  try {
    assert.equal(await M.artifactDownload(source.path, null, 'raw-case', source.name), '')
    assert.equal(clicks[0].name, source.name)
    assert.deepEqual(new Uint8Array(await (await fetchBlob(clicks[0].href)).arrayBuffer()), bytes)
    assert.ok(!reads.some(url => url.pathname.endsWith('/content')))
    URL.revokeObjectURL(clicks[0].href)
  } finally { globalThis.document = original; globalThis.setTimeout = timeout; M.removeTask(task.id); binaries.clear() }
})

test('Markdown 预览排版、数学、图片来源和释放；原文 HTML 与代码不执行', async () => {
  const token = `header.${Buffer.from(JSON.stringify({ userId: 'preview-test', exp: 4000000000 })).toString('base64url')}.signature`
  localStorage.setItem('access_token', token); localStorage.setItem('agent_access_token', token); M.refreshTaskScope()
  const task = M.beginTask({ title: '排版预览', protoId: '', fromDetail: false })
  M.setTaskCase(task.id, 'preview-case'); M.setTaskThread(task.id, 'preview-session')
  const source = 'sub-child/artifacts/case/paper/paper.md', image = 'sub-child/artifacts/case/paper/figures/a.png'
  binaries.set(image, new Uint8Array([1, 2, 3]))
  bodies[source] = '# 论文标题\n\n| 指标 | 值 |\n| --- | --- |\n| $x_i$ | 2 |\n\n$$\\frac{a}{b}\\tag{1}$$\n\n![图](figures/a.png)\n\n<script>alert(1)</script>\n\n```js\n<script>danger()</script>\n```'
  try {
    const preview = await M.artifactPreview(source, null, 'preview-case')
    assert.equal(preview.caseId, 'preview-case'); assert.equal(preview.path, source)
    assert.match(preview.html, /<h1>论文标题<\/h1>/); assert.match(preview.html, /<table>/)
    assert.match(preview.html, /<math/); assert.match(preview.html, /<mfrac>/); assert.match(preview.html, /\(1\)/)
    assert.doesNotMatch(preview.html, /<script>/); assert.match(preview.html, /&lt;script&gt;/)
    const url = /src="(blob:[^"]+)"/.exec(preview.html)[1]
    assert.deepEqual(new Uint8Array(await (await fetchBlob(url)).arrayBuffer()), new Uint8Array([1, 2, 3]))
    preview.dispose(); await assert.rejects(fetchBlob(url))
  } finally { M.removeTask(task.id); binaries.clear() }
})

test('逐问分析只在历史入口显示台账明确替代的稿件', async () => {
  const directory = 'artifacts/case/questions/q01'
  const current = file('analysis_v1.2_polished.md', directory)
  const previous = file('analysis_v1.1.md', directory)
  const initial = file('analysis_v1.0.md', directory)
  const state = file('state.json', directory)
  const manifest = file('analysis_result.json', directory)
  const records = new Map([
    [state.path, { status: 'ANALYSIS_DONE', primary_artifacts: ['analysis_v1.2_polished.md'] }],
    [manifest.path, { supersedes: 'analysis_v1.1.md' }],
  ])
  const files = await M.resolveQuestionAnalyses([current, previous, initial, state, manifest], async path => JSON.stringify(records.get(path)))
  assert.deepEqual(M.pickMainFiles(files).map(item => item.path), [current.path])
  assert.deepEqual(M.pickMainFiles(files, true).map(item => item.path), [previous.path])
})
