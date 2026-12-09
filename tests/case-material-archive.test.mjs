import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'
import JSZip from 'jszip'

const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const root = path.resolve(import.meta.dirname, '..')

async function loadArchiveBuilder() {
  const output = await build({
    entryPoints: [path.join(root, 'src/utils/caseMaterialArchive.ts')],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    define: {
      'import.meta.env': JSON.stringify({ BASE_URL: '/', VITE_AUTH_MODE: 'local' }),
    },
    plugins: [
      {
        name: 'alias-at',
        setup(api) {
          api.onResolve({ filter: /^@\// }, (args) => ({
            path: path.join(root, 'src', args.path.slice(2)) + '.ts',
          }))
        },
      },
    ],
  })
  return import(`data:text/javascript;base64,${Buffer.from(output.outputFiles[0].text).toString('base64')}`)
}

const { buildCaseMaterialArchive, hasCaseMaterialFiles } = await loadArchiveBuilder()

test('buildCaseMaterialArchive packages all case categories cleanly and excludes legacy support materials', async (t) => {
  const videoBytes = Uint8Array.from([0, 0, 0, 24, 102, 116, 121, 112])
  const originalPdfBytes = Uint8Array.from([37, 80, 68, 70, 45, 49, 46, 55])
  const dataCsvBytes = new TextEncoder().encode('col1,col2\n1,2\n')
  const paperPdfBytes = Uint8Array.from([37, 80, 68, 70, 45, 50, 46, 48])

  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(options.credentials, 'same-origin')
    if (url.includes('video.mp4')) return new Response(videoBytes)
    if (url.includes('2026C.pdf')) return new Response(originalPdfBytes)
    if (url.includes('data1.csv')) return new Response(dataCsvBytes)
    if (url.includes('paper.pdf')) return new Response(paperPdfBytes)
    return new Response('not found', { status: 404 })
  })

  const managed = {
    protoId: 'p3',
    title: '微网与外部电网电力调控策略',
    videoFile: { name: '讲解视频.mp4', path: 'p3/video/video.mp4', size: videoBytes.length },
    originalFilesJson: JSON.stringify([
      { name: '2026C.pdf', kind: 'binary', path: 'p3/original/2026C.pdf', url: '/case-files/p3/original/2026C.pdf' },
      { name: '2026C.html', kind: 'text', text: '<html><body>原题</body></html>' },
    ]),
    guideFilesJson: JSON.stringify([
      { name: 'guide.md', text: '# 实训教程' },
    ]),
    animationSegmentsJson: JSON.stringify([
      { label: '整题演示', fileName: 'whole.html', html: '<html>anim1</html>' },
      { label: '第二段/敏感名称', html: '<html>anim2</html>' },
    ]),
    codeFilesJson: JSON.stringify([
      { name: 'main.py', step: 'problem1', groupLabel: '问题一', order: 1, text: 'print("q1")' },
      { name: 'prep.py', step: 'global', order: 0, text: 'print("prep")' },
    ]),
    attachmentFilesJson: JSON.stringify([
      { name: 'readme.txt', text: 'text-only attachment' },
    ]),
    resultFilesJson: JSON.stringify([
      { name: 'data1.csv', category: 'data', kind: 'binary', url: '/case-files/p3/result/data/data1.csv', size: dataCsvBytes.length },
      { name: 'paper.pdf', category: 'paper', kind: 'binary', url: '/case-files/p3/result/paper/paper.pdf' },
      { name: 'paper.md', category: 'paper', kind: 'text', text: '# 论文初稿' },
      { name: 'old-support.py', category: 'code', supportGroup: 'source', text: 'should be excluded' },
      { name: 'legacy-support.txt', category: 'file', text: 'should also be excluded' },
    ]),
    replayFileName: 'replay.html',
    replayHtml: '<html>replay</html>',
  }

  const progressUpdates = []
  const result = await buildCaseMaterialArchive(managed, {
    onProgress: (done, total) => progressUpdates.push([done, total]),
  })

  assert.equal(result.fileName, '微网与外部电网电力调控策略_案例资料.zip')
  assert.equal(result.fileCount, 13)
  assert.deepEqual(progressUpdates[0], [0, 13])
  assert.deepEqual(progressUpdates[progressUpdates.length - 1], [13, 13])

  const zip = await JSZip.loadAsync(await result.blob.arrayBuffer())
  assert.deepEqual(await zip.file('01_视频/讲解视频.mp4').async('uint8array'), videoBytes)
  assert.deepEqual(await zip.file('02_原题/2026C.pdf').async('uint8array'), originalPdfBytes)
  assert.equal(await zip.file('02_原题/2026C.html').async('string'), '<html><body>原题</body></html>')
  assert.equal(await zip.file('03_实训教程/guide.md').async('string'), '# 实训教程')
  assert.equal(await zip.file('04_可视化/whole.html').async('string'), '<html>anim1</html>')
  assert.equal(await zip.file('04_可视化/02_第二段_敏感名称.html').async('string'), '<html>anim2</html>')
  assert.equal(await zip.file('05_代码/全局 _ 预处理/prep.py').async('string'), 'print("prep")')
  assert.equal(await zip.file('05_代码/问题一/main.py').async('string'), 'print("q1")')
  assert.deepEqual(await zip.file('05_代码/data/data1.csv').async('uint8array'), dataCsvBytes)
  assert.equal(await zip.file('05_代码/data/readme.txt').async('string'), 'text-only attachment')
  assert.deepEqual(await zip.file('06_论文/paper.pdf').async('uint8array'), paperPdfBytes)
  assert.equal(await zip.file('06_论文/paper.md').async('string'), '# 论文初稿')
  assert.equal(await zip.file('07_复现/replay.html').async('string'), '<html>replay</html>')

  for (const name of Object.keys(zip.files)) {
    assert.ok(!name.includes('old-support.py'), 'support group file must be excluded')
    assert.ok(!name.includes('legacy-support.txt'), 'legacy support file must be excluded')
  }
})

test('buildCaseMaterialArchive omits empty folders, deduplicates collisions, and aborts on HTTP error or empty case', async (t) => {
  assert.equal(await hasCaseMaterialFiles({ protoId: 'p9' }), false)
  const managed = {
    protoId: 'p9',
    title: 'a/b:c',
    guideFilesJson: JSON.stringify([
      { name: '../dup.md', text: 'one' },
      { name: '../dup.md', text: 'two' },
    ]),
  }
  assert.equal(await hasCaseMaterialFiles(managed), true)
  const result = await buildCaseMaterialArchive(managed)
  assert.equal(result.fileName, 'a_b_c_案例资料.zip')
  const zip = await JSZip.loadAsync(await result.blob.arrayBuffer())
  const keys = Object.keys(zip.files)
  assert.deepEqual(keys.sort(), ['03_实训教程/', '03_实训教程/dup.md', '03_实训教程/2_dup.md'].sort())

  t.mock.method(globalThis, 'fetch', async () => new Response('missing', { status: 404 }))
  await assert.rejects(
    buildCaseMaterialArchive({ protoId: 'p9', videoFile: { name: 'v.mp4', path: 'p9/v.mp4', size: 1 } }),
    /HTTP 404/,
  )
  await assert.rejects(buildCaseMaterialArchive({ protoId: 'p9' }), /当前案例暂无可打包下载的资料/)
})

test('detail UI modules remove download controls while preserving achievement PDF reader downloads and navbar admin pack button', async () => {
  const [guideSrc, codeSrc, videoSrc, indexSrc, pdfReaderSrc, shellSrc, achievementSrc] = await Promise.all([
    readFile(path.join(root, 'src/legacy/prototype/detail/guide.ts'), 'utf8'),
    readFile(path.join(root, 'src/legacy/prototype/detail/code.ts'), 'utf8'),
    readFile(path.join(root, 'src/legacy/prototype/detail/video.ts'), 'utf8'),
    readFile(path.join(root, 'src/legacy/prototype/detail/index.ts'), 'utf8'),
    readFile(path.join(root, 'src/legacy/prototype/detail/casePdfReader.ts'), 'utf8'),
    readFile(path.join(root, 'src/views/PrototypeShell.vue'), 'utf8'),
    readFile(path.join(root, 'src/components/SavedAchievementPreview.vue'), 'utf8'),
  ])

  assert.doesNotMatch(guideSrc, /guide-download/)
  assert.doesNotMatch(guideSrc, /下载排版版|下载原件/)
  assert.doesNotMatch(codeSrc, /下载 \.py/)
  assert.match(videoSrc, /controlsList="nodownload"/)
  assert.doesNotMatch(indexSrc, /下载 PDF/)

  assert.match(pdfReaderSrc, /hasAttribute\('no-download'\)/)
  assert.doesNotMatch(achievementSrc, /no-download/)

  const tabsBlock = shellSrc.slice(shellSrc.indexOf('<div class="tabs-in" id="d-tabs">'), shellSrc.indexOf('<div class="dbody">'))
  assert.match(tabsBlock, /v-if="canDownloadCasePack"/)
  assert.match(tabsBlock, /casePackLabel/)
  assert.match(shellSrc, /打包下载资料/)
  // 按钮上的积分必须来自会员配置快照，不能写死 200
  assert.match(shellSrc, /memberStore\.priceCasePack/)
  assert.match(shellSrc, /打包下载资料（\$\{memberStore\.priceCasePack\} 积分）/)
  assert.doesNotMatch(shellSrc, /打包下载资料（200 积分）/)
  assert.doesNotMatch(tabsBlock, /class="tab[^"]*case-pack-download/)
})

test('result panel removes paper and data download buttons while keeping support tab intact', async (t) => {
  const stubs = {
    '../shared/state': 'export const state={detailId:"p1"}; export const runtime={};',
    '../data/problems': 'export const PROBLEMS=[];',
    '../data/ui': 'export const ART={paper:{icon:""}},ICON={};',
    '@/stores/outsourcedCases': 'export const caseDetail=()=>null; export const ensureCaseDetail=async()=>null; export const ensureCaseSection=async()=>null;',
    '@/data/caseInputs': 'export const caseInputFiles=()=>[{name:"input.csv",url:"/case-files/p1/result/data/input.csv",size:1024,origin:"data"}];',
    'file-saver': 'export const saveAs=()=>{};',
    'html2pdf.js': 'export default ()=>{};',
  }
  const output = await build({
    entryPoints: [path.join(root, 'src/legacy/prototype/detail/result.ts')],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    plugins: [
      {
        name: 'result-test-boundaries',
        setup(api) {
          api.onResolve({ filter: /.*/ }, ({ path: p }) => {
            if (p in stubs) return { path: p, namespace: 'stub' }
            if (p.startsWith('@/')) return { path: path.join(root, 'src', p.slice(2)) + '.ts' }
            return undefined
          })
          api.onLoad({ filter: /.*/, namespace: 'stub' }, ({ path: p }) => ({ contents: stubs[p], loader: 'js' }))
        },
      },
    ],
  })
  const result = await import(`data:text/javascript;base64,${Buffer.from(output.outputFiles[0].text).toString('base64')}`)
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('render should not fetch') })
  globalThis.document = { getElementById: () => null }
  t.after(() => { delete globalThis.document })

  const managed = {
    resultFilesJson: JSON.stringify([
      { name: 'original-paper.pdf', category: 'paper', kind: 'binary', url: '/case-files/original-paper.pdf' },
      { name: 'main.py', category: 'code', kind: 'binary', url: '/case-files/main.py' },
    ]),
  }

  result.resetDlvTab()
  const paperHtml = result.renderUnifiedResultPanel({}, managed)
  assert.match(paperHtml, /<case-pdf-reader src="\/case-files\/original-paper\.pdf" file-name="original-paper\.pdf" no-download><\/case-pdf-reader>/)
  assert.match(paperHtml, /支撑材料/)
  for (const forbidden of ['下载 PDF', '下载 Word', '新窗口打开', 'download=']) {
    assert.ok(!paperHtml.includes(forbidden), `paper tab should not contain ${forbidden}`)
  }

  const builtinHtml = result.renderUnifiedResultPanel({}, null)
  assert.match(builtinHtml, /24 页 · 图 14 张/)
  assert.doesNotMatch(paperHtml, /24 页 · 图 14 张/)
  const emptyManaged = result.renderUnifiedResultPanel({}, { protoId: 'p1', resultFilesJson: null })
  assert.match(emptyManaged, /暂无论文初稿/)
  assert.doesNotMatch(emptyManaged, /24 页 · 图 14 张/)
  for (const forbidden of ['下载 PDF', '下载 Word', '下载 .docx', '下载论文初稿']) {
    assert.ok(!builtinHtml.includes(forbidden), `builtin paper should not contain ${forbidden}`)
  }

  result.setDlvTab('support')
  const supportHtml = result.renderUnifiedResultPanel({}, managed)
  assert.match(supportHtml, /打包下载支撑材料/)
  assert.match(supportHtml, /main\.py/)

  const dataCard = result.renderCaseDataCard(managed)
  assert.match(dataCard, /input\.csv/)
  for (const forbidden of ['全部下载', 'download=', 'downloadCaseDataZip']) {
    assert.ok(!dataCard.includes(forbidden), `data card should not contain ${forbidden}`)
  }
})
