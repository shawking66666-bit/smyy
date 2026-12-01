import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'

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
  assert.match(result.html, /<case-pdf-reader src="\/case-files\/p1\/original\/2026A\.pdf" file-name="2026A\.pdf" label="原题"><\/case-pdf-reader>/)
  assert.match(result.html, /href="\/case-files\/p1\/original\/2026A\.pdf" download="2026A\.pdf"/)
  assert.match(result.html, /href="\/case-files\/p1\/original\/2026A\.html" download="2026A\.html"/)
  assert.match(result.html, /src="data:text\/html;charset=utf-8,/)
  assert.match(result.html, /PDF 原件 \+ HTML 版式/)
  assert.ok(result.html.indexOf('data-original-format="pdf"') < result.html.indexOf('data-original-format="html"'))
})

test('旧案例没有原题时返回空面板', () => {
  assert.deepEqual(renderOriginalPanel({ title: '测试题' }, { originalFilesJson: null }), { html: '', hasFiles: false })
  assert.deepEqual(renderOriginalPanel({ title: '测试题' }, { originalFilesJson: '[]' }), { html: '', hasFiles: false })
})
