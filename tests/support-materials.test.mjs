import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import JSZip from 'jszip'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'

const require = createRequire(import.meta.url)
const { build, transformSync } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
async function load(entry, plugins = []) {
  const output = await build({ entryPoints: [entry], bundle: true, write: false, format: 'esm', platform: 'node', plugins })
  return import(`data:text/javascript;base64,${Buffer.from(output.outputFiles[0].text).toString('base64')}`)
}
const { supportCategory } = await load('src/utils/sandbox/supportMaterials.ts')
const { supportArchive } = await load('src/utils/sandbox/supportArchive.ts')
const { CASE_SUPPORT_GROUPS, supportGroupOf } = await load('src/utils/caseSupportGroups.ts')

test('creating a case with a paper does not require any support group', async () => {
  const view = await readFile('src/views/CaseManagementView.vue', 'utf8')
  const fn = view.slice(view.indexOf('function missingSections()'), view.indexOf('function slugPreview()'))
  const output = await build({stdin: {contents: `
    const formFiles={guide:[{}],replay:[{}],result:[{category:'paper'}]};
    const stored={}; const animationSegments={value:[{html:'<p>模型</p>'}]};
    const sectionCount=()=>1;
    ${fn}
    export const missing=missingSections();
  `, loader:'ts'}, bundle:true, write:false, format:'esm', platform:'node'})
  const {missing} = await import(`data:text/javascript;base64,${Buffer.from(output.outputFiles[0].text).toString('base64')}`)
  assert.deepEqual(missing, [])
})

test('explicit purpose groups override file format in both archive folders', async () => {
  const groups = ['data', 'process']
  assert.deepEqual(CASE_SUPPORT_GROUPS.map(group => group.label), ['数据与参考资料', '过程文件和结果'])
  const folders = ['01_数据与参考资料', '02_过程文件和结果']
  const blob = await supportArchive(groups.map(supportGroup => ({name: 'record.md', category: 'file', supportGroup, text: supportGroup})))
  const zip = await JSZip.loadAsync(await blob.arrayBuffer())
  for (let i = 0; i < groups.length; i++) assert.equal(await zip.file(`${folders[i]}/record.md`).async('string'), groups[i])
})

test('old support groups and unclassified materials merge without losing files', async () => {
  const groups = ['source', 'proof', 'ai', 'environment', undefined]
  const files = groups.map((supportGroup, i) => ({ name: `${i}.md`, category: 'file', supportGroup, text: `record ${i}` }))
  const zip = await JSZip.loadAsync(await (await supportArchive(files)).arrayBuffer())
  for (let i = 0; i < files.length; i++) {
    assert.equal(supportGroupOf(files[i]), 'process')
    assert.equal(await zip.file(`02_过程文件和结果/${i}.md`).async('string'), files[i].text)
  }
  assert.equal(supportGroupOf({ category: 'data' }), 'data')
  assert.equal(supportGroupOf({ category: 'data', supportGroup: 'source' }), 'process')
})

test('infer source, image and ordinary file categories', () => {
  for (const path of ['output/main.py', 'output/model.R', 'output/work.ipynb']) assert.equal(supportCategory(path), 'code')
  for (const path of ['output/chart.PNG', 'output/figure.svg']) assert.equal(supportCategory(path), 'image')
  for (const path of ['output/data.csv', 'output/statistics.json', 'output/说明.txt', 'output/archive.zip']) assert.equal(supportCategory(path), 'file')
})

test('ZIP keeps real image and source bytes and groups materials', async (t) => {
  const png = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 255])
  const source = new TextEncoder().encode('print("成果")\n')
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.credentials, 'same-origin')
    return new Response(url.endsWith('.png') ? png : source)
  })
  const blob = await supportArchive([
    { name: 'chart.png', category: 'image', url: '/case-files/chart.png' },
    { name: 'main.py', category: 'code', url: '/case-files/main.py' },
    { name: 'data.csv', category: 'file', text: 'x,y\n1,2' },
    { name: 'statistics.json', category: 'file', text: '{"ok":true}' },
    { name: '说明.txt', category: 'file', text: '成果说明' },
  ])
  const zip = await JSZip.loadAsync(await blob.arrayBuffer())
  assert.deepEqual(await zip.file('02_过程文件和结果/chart.png').async('uint8array'), png)
  assert.deepEqual(await zip.file('02_过程文件和结果/main.py').async('uint8array'), source)
  assert.equal(await zip.file('02_过程文件和结果/说明.txt').async('string'), '成果说明')
  assert.equal(await zip.file('02_过程文件和结果/data.csv').async('string'), 'x,y\n1,2')
  assert.equal(await zip.file('02_过程文件和结果/statistics.json').async('string'), '{"ok":true}')
})

test('ZIP retains same-named files and sanitizes directory names', async () => {
  const blob = await supportArchive([
    { name: '../data.csv', category: 'file', text: 'first' },
    { name: '../data.csv', category: 'file', text: 'second' },
  ])
  const zip = await JSZip.loadAsync(await blob.arrayBuffer())
  assert.equal(await zip.file('02_过程文件和结果/.._data.csv').async('string'), 'first')
  assert.equal(await zip.file('02_过程文件和结果/2_.._data.csv').async('string'), 'second')
})

test('failed material download aborts instead of making a placeholder ZIP', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('missing', { status: 404 }))
  await assert.rejects(supportArchive([{ name: 'missing.png', category: 'image', url: '/missing' }]), /HTTP 404/)
  await assert.rejects(supportArchive([{ name: 'missing.py', category: 'code' }]), /没有可下载/)
})

test('editing a case retains saved material category, path and repeat-save identity', async () => {
  const view = await readFile('src/views/CaseManagementView.vue', 'utf8')
  const definitions = view.slice(view.indexOf('const RESULT_CATEGORY_DEFS:'), view.indexOf('/** 直接读成文本'))
  const functions = view.slice(view.indexOf('function restoreResultFiles('), view.indexOf('function formatBytes('))
  const output = await build({ stdin: { contents: `
    import { supportGroupOf } from './src/utils/caseSupportGroups'; ${definitions}
    const formFiles = {result: []}; const enabledResultKeys = {value: []}; const stored = {};
    ${functions}
    export function roundTrip(item) {restoreResultFiles(item); return resultFilesPayload();}
  `, loader: 'ts', resolveDir: process.cwd() }, bundle: true, write: false, format: 'esm', platform: 'node' })
  const { roundTrip } = await import(`data:text/javascript;base64,${Buffer.from(output.outputFiles[0].text).toString('base64')}`)
  const files = [
    { name: 'statistics.json', category: 'file', supportGroup: 'ai', kind: 'binary', path: 'p1/result/sandbox-support/id.json', sandboxSourceKey: 'stable-key', size: 10 },
    { name: 'chart.png', category: 'image', kind: 'binary', path: 'p1/result/sandbox-support/id.png', sandboxSourceKey: 'image-key', size: 20 },
    { name: 'main.py', category: 'code', kind: 'binary', path: 'p1/result/sandbox-support/id.py', sandboxSourceKey: 'code-key', size: 30 },
    { name: 'data.csv', category: 'file', supportGroup: 'data', kind: 'binary', path: 'p1/result/data.csv', size: 5 },
    { name: 'result.csv', category: 'file', supportGroup: 'process', kind: 'binary', path: 'p1/result/result.csv', size: 5 },
    { name: 'paper.pdf', category: 'paper', kind: 'binary', path: 'p1/result/paper.pdf', size: 5 },
    { name: 'ai-record.pdf', category: 'paper', supportGroup: 'ai', kind: 'binary', path: 'p1/result/ai-record.pdf', size: 5 },
  ]
  const restored = JSON.parse(roundTrip({resultFilesJson: JSON.stringify(files)}))
  assert.deepEqual(restored, files.map(file => file.category === 'paper' && !file.supportGroup ? file : { ...file, supportGroup: file.supportGroup === 'data' ? 'data' : 'process' }))
  assert.deepEqual(JSON.parse(roundTrip({resultFilesJson: JSON.stringify(restored)})), restored)
})

test('result panel groups collapsed support files without preview resources and keeps paper separate', async (t) => {
  const stubs = {
    '../shared/state': 'export const state={detailId:"test-case"}; export const runtime={};',
    '../data/problems': 'export const PROBLEMS=[];',
    '../data/ui': 'export const ART={},ICON={},SUP_COLOR={},SUP_GROUPS=[],SUP_ICON={};',
    '@/stores/outsourcedCases': 'export const caseDetail=()=>null; export const ensureCaseDetail=async()=>null; export const ensureCaseSection=async()=>null;',
    '@/data/caseInputs': 'export const caseInputFiles=()=>[];',
    'file-saver': 'export const saveAs=()=>{};',
    'html2pdf.js': 'export default ()=>{};',
  }
  const result = await load('src/legacy/prototype/detail/result.ts', [{
    name: 'render-test-boundaries',
    setup(build) {
      build.onResolve({ filter: /.*/ }, ({ path }) => path in stubs ? { path, namespace: 'stub' } : undefined)
      build.onLoad({ filter: /.*/, namespace: 'stub' }, ({ path }) => ({ contents: stubs[path], loader: 'js' }))
    },
  }])
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('render should not fetch') })
  globalThis.document = { getElementById: () => null }
  t.after(() => { delete globalThis.document })
  const managed = { resultFilesJson: JSON.stringify([
    { name: 'original-paper.pdf', category: 'paper', kind: 'binary', url: '/case-files/original-paper.pdf' },
    ...[['main.py', 'code'], ['chart.png', 'image'], ['data.csv', 'file'], ['statistics.json', 'file'], ['说明.txt', 'file']]
      .map(([name, category]) => ({ name, category, supportGroup: name === 'data.csv' ? 'data' : undefined, kind: 'binary', url: `/case-files/${name}` })),
  ]) }
  const paper = result.renderUnifiedResultPanel({}, managed)
  assert.doesNotMatch(paper, /result-title|成果 · 论文初稿与支撑材料/)
  assert.match(paper, /src="\/case-files\/original-paper\.pdf"/)
  assert.doesNotMatch(paper, /<img/)
  result.setDlvTab('support')
  const support = result.renderUnifiedResultPanel({}, managed)
  for (const text of ['数据与参考资料 · 1 个文件', '过程文件和结果 · 4 个文件', 'main.py', 'chart.png', 'data.csv', 'statistics.json', '说明.txt', '打包下载支撑材料']) assert.ok(support.includes(text), text)
  assert.doesNotMatch(support, /历史材料|补充结果与证明|AI 使用记录|运行环境与复现说明/)
  assert.equal((support.match(/class="case-support-heading"/g) || []).length, 2)
  const empty = result.supportEmptyHTML()
  for (const label of CASE_SUPPORT_GROUPS.map(group => group.label)) assert.ok(empty.includes(label))
  assert.doesNotMatch(empty, /源程序|补充结果与证明/)
  assert.equal((support.match(/<details class="case-support-file"/g) || []).length, 5)
  assert.doesNotMatch(support, /<details[^>]*\sopen(?:\s|=|>)/)
  assert.doesNotMatch(support, /<img|<iframe|data-case-csv=/)
  assert.doesNotMatch(support, /original-paper\.pdf/)
})

test('support materials lazy-load xlsx and text on expand and purge cache/DOM on close', async (t) => {
  const stubs = {
    '../shared/state': 'export const state={detailId:"test-case"}; export const runtime={};',
    '../data/problems': 'export const PROBLEMS=[];',
    '../data/ui': 'export const ART={},ICON={},SUP_COLOR={},SUP_GROUPS=[],SUP_ICON={};',
    '@/stores/outsourcedCases': 'export const caseDetail=()=>null; export const ensureCaseDetail=async()=>null; export const ensureCaseSection=async()=>null;',
    '@/data/caseInputs': 'export const caseInputFiles=()=>[];',
    'file-saver': 'export const saveAs=()=>{};',
    'html2pdf.js': 'export default ()=>{};',
  }
  const result = await load('src/legacy/prototype/detail/result.ts', [{
    name: 'support-lifecycle-stubs',
    setup(pluginBuild) {
      pluginBuild.onResolve({ filter: /.*/ }, ({ path }) => path in stubs ? { path, namespace: 'stub' } : undefined)
      pluginBuild.onLoad({ filter: /.*/, namespace: 'stub' }, ({ path }) => ({ contents: stubs[path], loader: 'js' }))
    },
  }])

  const zip = new JSZip()
  zip.file('xl/workbook.xml', '<?xml version="1.0"?><workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="结果表" sheetId="1" r:id="rId1"/><sheet name="明细表" sheetId="2" r:id="rId2"/></sheets></workbook>')
  zip.file('xl/_rels/workbook.xml.rels', '<?xml version="1.0"?><Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>')
  zip.file('xl/worksheets/sheet1.xml', '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>指标</t></is></c><c r="B1" t="inlineStr"><is><t>数值</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>总成本</t></is></c><c r="B2"><v>42.5</v></c></row></sheetData></worksheet>')
  zip.file('xl/worksheets/sheet2.xml', '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>明细项</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>方案B</t></is></c></row></sheetData></worksheet>')
  const xlsxBytes = await zip.generateAsync({ type: 'uint8array' })

  const requests = []
  const abortedSignals = []
  let resolvePendingCode
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    requests.push(url)
    if (url.endsWith('.xlsx')) return new Response(xlsxBytes)
    if (url.endsWith('slow.py')) {
      return new Promise((resolve, reject) => {
        resolvePendingCode = () => resolve(new Response('print("ok")'))
        init.signal?.addEventListener('abort', () => {
          abortedSignals.push(url)
          const err = new Error('Aborted')
          err.name = 'AbortError'
          reject(err)
        }, { once: true })
      })
    }
    return new Response('x = 1\nprint(x < 2)\n')
  })

  function makeNode(attrs = {}, selectorMap = {}) {
    const listeners = new Map()
    const classes = new Set()
    const node = {
      dataset: {},
      innerHTML: '',
      isConnected: true,
      open: false,
      classList: {
        toggle: (cls, force) => {
          const next = force === undefined ? !classes.has(cls) : Boolean(force)
          if (next) classes.add(cls); else classes.delete(cls)
          return next
        },
        contains: cls => classes.has(cls),
      },
      getAttribute: k => (k in attrs ? attrs[k] : null),
      setAttribute: (k, v) => { attrs[k] = String(v) },
      addEventListener: (type, fn) => {
        if (!listeners.has(type)) listeners.set(type, [])
        listeners.get(type).push(fn)
      },
      removeEventListener: (type, fn) => {
        const list = listeners.get(type) || []
        listeners.set(type, list.filter(x => x !== fn))
      },
      dispatch: (type, event = {}) => {
        for (const fn of listeners.get(type) || []) fn(event)
      },
      querySelector: sel => selectorMap[sel] ?? null,
      querySelectorAll: sel => selectorMap['all:' + sel] ?? [],
    }
    return node
  }

  globalThis.document = { getElementById: () => null }
  t.after(() => { delete globalThis.document })

  const managed = {
    resultFilesJson: JSON.stringify([
      { name: 'result1.xlsx', category: 'table', kind: 'binary', url: '/case-files/result1.xlsx', size: 326656 },
      { name: 'main.py', category: 'code', kind: 'text', url: '/case-files/main.py', size: 120 },
      { name: 'slow.py', category: 'code', kind: 'text', url: '/case-files/slow.py', size: 120 },
    ]),
  }

  result.setDlvTab('support')
  result.renderUnifiedResultPanel({}, managed)
  assert.deepEqual(requests, [])

  const xlsxPreview = makeNode()
  let xlsxNode = makeNode({ 'data-case-xlsx': '/case-files/result1.xlsx' })
  const tab0 = makeNode({ 'data-sheet-idx': '0' })
  const tab1 = makeNode({ 'data-sheet-idx': '1' })
  const tabsEl = makeNode({}, { 'all:[data-sheet-idx]': [tab0, tab1] })
  const bodyEl = makeNode()
  let xlsxPreviewHtml = ''
  Object.defineProperty(xlsxPreview, 'innerHTML', {
    get: () => xlsxPreviewHtml,
    set: value => {
      xlsxPreviewHtml = value
      if (value) {
        xlsxNode = makeNode({ 'data-case-xlsx': '/case-files/result1.xlsx' })
        xlsxNode.querySelector = sel => ({ '.case-sheet-tabs': tabsEl, '.case-sheet-body': bodyEl }[sel] ?? null)
      } else {
        xlsxNode.innerHTML = ''
      }
    },
  })
  xlsxPreview.querySelector = sel => (sel === '.case-xlsx' ? xlsxNode : null)
  xlsxPreview.querySelectorAll = sel => (sel === '[data-case-xlsx]' && xlsxPreviewHtml ? [xlsxNode] : [])
  const xlsxDetails = makeNode({ 'data-case-support': '0' }, { '.case-support-preview': xlsxPreview })
  xlsxDetails.dataset.caseSupport = '0'

  const pyPreview = makeNode()
  const pyNode = makeNode({ 'data-case-text': '/case-files/main.py', 'data-case-name': 'main.py' })
  pyPreview.querySelector = sel => (sel === '.case-text-preview' ? pyNode : null)
  pyPreview.querySelectorAll = sel => (sel === '[data-case-text]' ? [pyNode] : [])
  const pyDetails = makeNode({ 'data-case-support': '1' }, { '.case-support-preview': pyPreview })
  pyDetails.dataset.caseSupport = '1'

  const slowPreview = makeNode()
  const slowNode = makeNode({ 'data-case-text': '/case-files/slow.py', 'data-case-name': 'slow.py' })
  slowPreview.querySelector = sel => (sel === '.case-text-preview' ? slowNode : null)
  slowPreview.querySelectorAll = sel => (sel === '[data-case-text]' ? [slowNode] : [])
  const slowDetails = makeNode({ 'data-case-support': '2' }, { '.case-support-preview': slowPreview })
  slowDetails.dataset.caseSupport = '2'

  const root = makeNode({}, { 'all:[data-case-support]': [xlsxDetails, pyDetails, slowDetails] })
  result.wireResultFiles(root)
  assert.deepEqual(requests, [])

  // 1. Expand xlsx: loads and renders multi-sheet table, switches tabs
  xlsxDetails.open = true
  xlsxDetails.dispatch('toggle')
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.deepEqual(requests, ['/case-files/result1.xlsx'])
  assert.match(xlsxNode.innerHTML, /结果表/)
  assert.match(xlsxNode.innerHTML, /明细表/)
  assert.match(xlsxNode.innerHTML, /总成本/)
  assert.match(xlsxNode.innerHTML, /42\.5/)
  tabsEl.dispatch('click', { target: { closest: () => tab1 } })
  assert.match(bodyEl.innerHTML, /方案B/)
  assert.equal(tab1.classList.contains('is-active'), true)

  // 2. Collapse xlsx: clears DOM & previewLoaded; re-open fetches again
  xlsxDetails.open = false
  xlsxDetails.dispatch('toggle')
  assert.equal(xlsxPreview.innerHTML, '')
  assert.equal(xlsxNode.innerHTML, '')
  assert.equal(xlsxDetails.dataset.previewLoaded, undefined)

  xlsxDetails.open = true
  xlsxDetails.dispatch('toggle')
  await new Promise(resolve => setTimeout(resolve, 30))
  assert.equal(requests.length, 2)

  // 3. Expand URL-only code file: fetches and renders escaped code block
  pyDetails.open = true
  pyDetails.dispatch('toggle')
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.match(pyNode.innerHTML, /<pre class="case-text-pre">x = 1\nprint\(x &lt; 2\)\n<\/pre>/)

  // 4. Collapse pending file: aborts in-flight fetch and cleans preview
  slowDetails.open = true
  slowDetails.dispatch('toggle')
  assert.ok(requests.includes('/case-files/slow.py'))
  slowDetails.open = false
  slowDetails.dispatch('toggle')
  assert.deepEqual(abortedSignals, ['/case-files/slow.py'])
  assert.equal(slowPreview.innerHTML, '')
  resolvePendingCode?.()
})

test('WorkspacePanel hides and guards saveSupport when allowSaveSupport is false while defaulting to true', async () => {
  const panel = await readFile('src/components/sandbox/WorkspacePanel.vue', 'utf8')
  assert.match(panel, /allowSaveSupport:\s*true/)
  assert.match(panel, /<p v-if="allowSaveSupport && saveMessage"/)
  assert.match(panel, /<select v-if="allowSaveSupport" v-model="categories\[file\.path\]"/)
  assert.match(panel, /<button v-if="allowSaveSupport && files\.length"[\s\S]*?保存到支撑材料/)

  const fnSrc = panel.slice(panel.indexOf('async function saveSupport()'), panel.indexOf('function explain('))
  const compiled = transformSync(fnSrc, { loader: 'ts' }).code
  const ref = value => ({ value })

  const runSave = async (allowSaveSupport) => {
    const calls = []
    const ctx = {
      props: { protoId: 'p1', allowSaveSupport },
      busy: ref(false),
      selectedPaths: ref(['output/main.py']),
      categories: ref({ 'output/main.py': 'code' }),
      saving: ref(false),
      actionError: ref(''),
      saveMessage: ref(''),
      requestSeq: 1,
      supportCategory,
      explain: error => error.message,
      refreshCaseMaterials: async protoId => { calls.push(['refresh', protoId]) },
      sandboxWorkspaceApi: {
        saveSupport: async (protoId, selections) => {
          calls.push(['saveSupport', protoId, selections])
          return { saved: selections.length }
        },
      },
      ApiError: class extends Error {},
    }
    vm.runInNewContext(compiled, ctx)
    await ctx.saveSupport()
    return { calls, ctx }
  }

  const blocked = await runSave(false)
  assert.deepEqual(blocked.calls, [])
  assert.equal(blocked.ctx.saveMessage.value, '')
  assert.equal(blocked.ctx.saving.value, false)

  const allowed = await runSave(true)
  assert.deepEqual(JSON.parse(JSON.stringify(allowed.calls)), [
    ['saveSupport', 'p1', [{ path: 'output/main.py', category: 'code' }]],
    ['refresh', 'p1'],
  ])
  assert.match(allowed.ctx.saveMessage.value, /已保存 1 个文件/)
})

test('FileEditorView disables allowSaveSupport only for case-entered sandboxes while ArtifactPanel keeps workbench default', async () => {
  const editorView = await readFile('src/views/FileEditorView.vue', 'utf8')
  assert.match(editorView, /const isCaseSandbox = computed\(\(\) => \{[\s\S]*?handoff\.value\.source === 'case'[\s\S]*?smyy\.sandbox\.return[\s\S]*?startsWith\('\/p\/'\)/)
  assert.match(editorView, /<WorkspacePanel[\s\S]*?:allow-save-support="!isCaseSandbox"/)

  const artifactPanel = await readFile('src/components/sandbox/ArtifactPanel.vue', 'utf8')
  assert.match(artifactPanel, /<WorkspacePanel\b/)
  assert.doesNotMatch(artifactPanel, /allow-save-support/)
})
