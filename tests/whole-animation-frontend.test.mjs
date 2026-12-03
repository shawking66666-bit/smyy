import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'

function load(file, start, end, bindings = {}) {
  const source = fs.readFileSync(new URL(file, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
  const code = source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)))
  const name = /function (\w+)/.exec(code)[1]
  return new Function(...Object.keys(bindings), ts.transpile(code.replace('export ', ''), { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext }) + ';return ' + name)(...Object.values(bindings))
}

test('整题入口优先于旧分档，同名整题读取最新版本', () => {
  const collect = load('../src/api/animRun.ts', 'export function collectAnimationPaths(', '/**\n * 收集并读取', {
    normPath: p => p.replaceAll('\\', '/'), fileNameOf: p => p.split('/').pop(), ANIM_DIR_SEG: '/animation/', MAX_ANIMS: 8,
  })
  const paths = ['artifacts/a/animation/01.html', 'artifacts/a/animation/整题可视化分析.html', 'artifacts/b/animation/整题可视化分析.html']
  assert.deepEqual(collect(paths.map((path, i) => ({ path, updatedAt: i }))), [paths[2]])
  assert.deepEqual(collect([{ path: paths[0] }]), [paths[0]])
})

test('上传保留独立 HTML 并拒绝离线 ZIP', async () => {
  const read = load('../src/views/CaseManagementView.vue', 'async function readAnimationUpload(', 'async function applyAnimationFile(')
  const html = '<html><script>window.demo = true</script></html>'
  assert.deepEqual(await read({ name: 'demo.html', text: async () => html }), { name: 'demo.html', text: html })
  await assert.rejects(read({ name: 'animation-offline.zip' }), /请选择 HTML/)
})

test('大体积整题可视化 HTML 使用 srcdoc 沙箱渲染且不受 2MB URL 限制', () => {
  const viewerSrc = fs.readFileSync(new URL('../src/legacy/prototype/detail/animationViewer.ts', import.meta.url), 'utf8').replaceAll('\r\n', '\n')
  const start = viewerSrc.indexOf('export function renderCaseAnimationViewer(')
  const end = viewerSrc.indexOf('export function wireCaseAnimationViewer(')
  const code = ts.transpile(viewerSrc.slice(start, end).replace('export ', ''), { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext })
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  const renderCaseAnimationViewer = new Function(
    'esc', 'caseAnimationSandbox', 'caseAnimationFrameHtml',
    code + ';return renderCaseAnimationViewer',
  )(esc, 'allow-scripts allow-forms allow-downloads', (html) => html)

  const bigPayload = '[1,2,3],'.repeat(250_000)
  const bigHtml = `<!doctype html><html><body><script id="model-data" type="application/json">{"data":[${bigPayload}0]}</script></body></html>`
  assert.ok(encodeURIComponent(bigHtml).length > 2 * 1024 * 1024)

  const out = renderCaseAnimationViewer([{ label: '整题可视化分析', html: bigHtml }], '')
  assert.match(out, /sandbox="allow-scripts allow-forms allow-downloads"/)
  assert.doesNotMatch(out, /data:text\/html/)
  assert.match(out, /srcdoc="[^"]*model-data[^"]*&quot;data&quot;/)
})

test('可视化演示切换分段时通过 frame.srcdoc 更新内容', () => {
  const viewerSrc = fs.readFileSync(new URL('../src/legacy/prototype/detail/animationViewer.ts', import.meta.url), 'utf8').replaceAll('\r\n', '\n')
  const start = viewerSrc.indexOf('export function wireCaseAnimationViewer(')
  const code = ts.transpile(viewerSrc.slice(start).replace('export ', ''), { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext })
  const wireCaseAnimationViewer = new Function('caseAnimationFrameHtml', code + ';return wireCaseAnimationViewer')((html) => html)

  const frame = { src: '', srcdoc: '' }
  const makeTab = (pressed) => {
    const attrs = new Map([['aria-pressed', pressed]])
    const listeners = new Map()
    return {
      getAttribute: (k) => attrs.get(k) ?? null,
      setAttribute: (k, v) => attrs.set(k, v),
      addEventListener: (ev, fn) => listeners.set(ev, fn),
      click: () => listeners.get('click')?.(),
    }
  }
  const tab0 = makeTab('true')
  const tab1 = makeTab('false')
  const panel = {
    querySelector: (sel) => (sel === '.case-animation-frame' ? frame : null),
    querySelectorAll: (sel) => (sel === '[data-case-anim]' ? [tab0, tab1] : []),
  }

  wireCaseAnimationViewer(panel, [{ html: '<p>seg0</p>' }, { html: '<p>seg1</p>' }])
  tab1.click()
  assert.equal(frame.srcdoc, '<p>seg1</p>')
  assert.equal(frame.src, '')
  assert.equal(tab1.getAttribute('aria-pressed'), 'true')
  assert.equal(tab0.getAttribute('aria-pressed'), 'false')
})

test('CaseDocumentPreview 使用 :srcdoc="frameHtml" 而非 data:text/html', () => {
  const vueSrc = fs.readFileSync(new URL('../src/components/site/CaseDocumentPreview.vue', import.meta.url), 'utf8')
  assert.match(vueSrc, /:srcdoc="frameHtml"/)
  assert.doesNotMatch(vueSrc, /:src="frameUrl"/)
  assert.doesNotMatch(vueSrc, /data:text\/html/)
})

test('renderCaseAnimationViewer 去掉顶部标题行并将全屏按钮放入问题切换同行', () => {
  const viewerSrc = fs.readFileSync(new URL('../src/legacy/prototype/detail/animationViewer.ts', import.meta.url), 'utf8').replaceAll('\r\n', '\n')
  const start = viewerSrc.indexOf('export function renderCaseAnimationViewer(')
  const end = viewerSrc.indexOf('export function wireCaseAnimationViewer(')
  const code = ts.transpile(viewerSrc.slice(start, end).replace('export ', ''), { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext })
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  const renderCaseAnimationViewer = new Function(
    'esc', 'caseAnimationSandbox', 'caseAnimationFrameHtml',
    code + ';return renderCaseAnimationViewer',
  )(esc, 'allow-scripts allow-forms allow-downloads', (html) => html)

  const multiOut = renderCaseAnimationViewer([
    { label: '全局分析', html: '<p>0</p>' },
    { label: '问题一', html: '<p>1</p>' },
  ], '')
  assert.doesNotMatch(multiOut, /<div class="card-h">/)
  assert.doesNotMatch(multiOut, /<h3>可视化演示<\/h3>/)
  assert.match(multiOut, /<div class="case-animation-bar"><div class="case-animation-tabs"[^>]*>.*<\/div><button type="button" class="btn-ghost case-animation-fullscreen" data-case-anim-fullscreen>全屏<\/button><\/div>/)

  const singleOut = renderCaseAnimationViewer([{ label: '全局分析', html: '<p>0</p>' }], '')
  assert.doesNotMatch(singleOut, /<div class="card-h">/)
  assert.doesNotMatch(singleOut, /class="case-animation-tabs"/)
  assert.match(singleOut, /<div class="case-animation-bar"><button type="button" class="btn-ghost case-animation-fullscreen" data-case-anim-fullscreen>全屏<\/button><\/div>/)
})
