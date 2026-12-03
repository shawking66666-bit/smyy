import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'
import { updateCaseOriginalShell } from '../scripts/port/case-original.mjs'
import { updateCaseVideoShell } from '../scripts/port/case-video.mjs'

const source = fs.readFileSync(new URL('../src/legacy/prototype/detail/original.ts', import.meta.url), 'utf8')
const start = source.indexOf('export function renderOriginalPanel(')
const code = ts.transpile(source.slice(start).replace('export ', ''), { target: ts.ScriptTarget.ES2022 })
const renderOriginalPanel = new Function('esc', code + '; return renderOriginalPanel')(value => String(value ?? ''))

test('原题面板把 PDF 与 HTML 并排渲染', () => {
  const managed = {
    originalFilesJson: JSON.stringify([
      { name: '2026A.html', kind: 'text', path: 'p1/original/2026A.html', text: '<!doctype html><html><body>原题</body></html>', size: 64 },
      { name: '2026A.pdf', kind: 'binary', path: 'p1/original/2026A.pdf', url: '/case-files/p1/original/2026A.pdf', size: 2048, mime: 'application/pdf' },
    ]),
  }
  const result = renderOriginalPanel({ title: '测试题' }, managed)
  assert.equal(result.hasFiles, true)
  assert.match(result.html, /class="original-pair"/)
  assert.match(result.html, /data-original-format="pdf"/)
  assert.match(result.html, /data-original-format="html"/)
  assert.match(result.html, /\/case-files\/p1\/original\/2026A\.pdf/)
  assert.match(result.html, /<case-pdf-reader src="\/case-files\/p1\/original\/2026A\.pdf" file-name="2026A\.pdf" label="原题" no-download><\/case-pdf-reader>/)
  assert.doesNotMatch(result.html, /original-download/)
  assert.doesNotMatch(result.html, /\sdownload=/)
  assert.match(result.html, /srcdoc="[^"]*原题/)
  assert.doesNotMatch(result.html, /<div class="card-h">/)
  assert.ok(result.html.indexOf('data-original-format="pdf"') < result.html.indexOf('data-original-format="html"'))
})

test('旧案例没有原题时返回空面板', () => {
  assert.deepEqual(renderOriginalPanel({ title: '测试题' }, { originalFilesJson: null }), { html: '', hasFiles: false })
  assert.deepEqual(renderOriginalPanel({ title: '测试题' }, { originalFilesJson: '[]' }), { html: '', hasFiles: false })
})

test('详情页将原题标签和面板放在第一位且生成器幂等', () => {
  const shell = fs.readFileSync(new URL('../src/views/PrototypeShell.vue', import.meta.url), 'utf8')
  const tabSection = shell.slice(shell.indexOf('id="d-tabs"'), shell.indexOf('<div class="dbody">'))
  const panelSection = shell.slice(shell.indexOf('<div class="dbody">'), shell.indexOf('</section>', shell.indexOf('<div class="dbody">')))
  const originalTabIdx = tabSection.indexOf('data-tab="original"')
  const videoTabIdx = tabSection.indexOf('data-tab="video"')
  const guideTabIdx = tabSection.indexOf('data-tab="guide"')
  assert.ok(originalTabIdx >= 0 && videoTabIdx > originalTabIdx && guideTabIdx > videoTabIdx)

  const originalPanelIdx = panelSection.indexOf('id="panel-original"')
  const videoPanelIdx = panelSection.indexOf('id="panel-video"')
  const guidePanelIdx = panelSection.indexOf('id="panel-guide"')
  assert.ok(originalPanelIdx >= 0 && videoPanelIdx > originalPanelIdx && guidePanelIdx > videoPanelIdx)

  const baseShell = [
    '  <div class="tabs">',
    '    <div class="tabs-in" id="d-tabs">',
    '      <button class="tab on" data-tab="guide">实训指导书</button>',
    '    </div>',
    '  </div>',
    '  <div class="dbody">',
    '    <div class="panel on" id="panel-guide"></div>',
    '  </div>',
  ].join('\n')
  const generated = updateCaseOriginalShell(updateCaseVideoShell(baseShell))
  assert.ok(generated.indexOf('data-tab="original"') < generated.indexOf('data-tab="video"'))
  assert.ok(generated.indexOf('data-tab="video"') < generated.indexOf('data-tab="guide"'))
  assert.ok(generated.indexOf('id="panel-original"') < generated.indexOf('id="panel-video"'))
  assert.ok(generated.indexOf('id="panel-video"') < generated.indexOf('id="panel-guide"'))
  assert.equal(updateCaseOriginalShell(generated), generated)
})
