import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { createServer } from 'vite'

const require = createRequire('C:/Users/ASUS/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/package.json')
const { chromium } = require('playwright')
const root = path.resolve(import.meta.dirname, '../..')
const out = path.join(root, '.tmpaudit/support-lazy')
fs.mkdirSync(out, { recursive: true })
fs.writeFileSync(path.join(out, 'index.html'), `<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>支撑材料按需预览验证</title><body><main id="fixture" style="max-width:1040px;margin:24px auto;padding:12px"></main><script type="module">
import '/src/styles/global.scss'
import { renderUnifiedResultPanel, wireResultFiles, setDlvTab } from '/src/legacy/prototype/detail/result.ts'
import { state } from '/src/legacy/prototype/shared/state.ts'
import { mountPrototypeCss } from '/src/styles/prototypeCss.ts'
mountPrototypeCss()
state.detailId = 'p99'
const files = [
  { name: '结果表.csv', category: 'table', url: '/lazy-files/results.csv', size: 2048 },
  { name: '对照表.csv', category: 'table', url: '/lazy-files/other.csv' },
  { name: '证明.pdf', category: 'file', supportGroup: 'proof', url: '/lazy-files/proof.pdf' },
  { name: '图片.png', category: 'image', url: '/lazy-files/chart.png' },
  { name: '交互图.html', category: 'file', supportGroup: 'proof', url: '/lazy-files/chart.html' },
  { name: '复现说明.md', category: 'file', supportGroup: 'environment', text: '# 复现说明\\n按顺序运行代码' },
  { name: '计算结果.xlsx', category: 'table', url: '/lazy-files/results.xlsx' },
  { name: '缺失.csv', category: 'table', url: '/lazy-files/missing.csv' },
]
window.render = tab => {
  setDlvTab(tab)
  document.querySelector('#fixture').innerHTML = renderUnifiedResultPanel({}, { resultFilesJson: JSON.stringify(files) })
  wireResultFiles()
}
window.render('support')
window.ready = true
</script></body></html>`)

const server = await createServer({ root, server: { host: '127.0.0.1', port: 18812, strictPort: true, open: false } })
let browser
try {
  await server.listen()
  browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  const requests = []
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/lazy-files/**', async route => {
    const file = new URL(route.request().url()).pathname
    requests.push(file)
    if (file.endsWith('missing.csv')) return route.fulfill({ status: 503, body: 'Unavailable' })
    if (file.endsWith('.csv')) return route.fulfill({ contentType: 'text/csv', body: '指标,值\n产量,123' })
  if (file.endsWith('.xlsx')) {
    const JSZip = (await import('jszip')).default
    const zip = new JSZip()
    zip.file('xl/workbook.xml', '<?xml version="1.0"?><workbook><sheets><sheet name="结果" sheetId="1"/></sheets></workbook>')
    zip.file('xl/worksheets/sheet1.xml', '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>项目</t></is></c><c r="B1" t="inlineStr"><is><t>值</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>利润</t></is></c><c r="B2"><v>99</v></c></row></sheetData></worksheet>')
    return route.fulfill({ contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', body: await zip.generateAsync({ type: 'nodebuffer' }) })
  }
    if (file.endsWith('.html')) return route.fulfill({ contentType: 'text/html', body: '<h1>交互预览</h1>' })
    if (file.endsWith('.png')) return route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64') })
    return route.fulfill({ contentType: 'application/pdf', body: '%PDF-1.4\n%%EOF' })
  })
  await page.goto('http://127.0.0.1:18812/.tmpaudit/support-lazy/index.html')
  await page.waitForFunction(() => window.ready)
  const file = name => page.locator('details').filter({ has: page.locator('.case-support-name', { hasText: name }) })
  assert.equal(await page.locator('details:not([open])').count(), 8)
  assert.equal(await page.locator('#fixture iframe, #fixture img, #fixture [data-case-csv]').count(), 0)
  assert.deepEqual(requests, [])
  assert.ok((await page.locator('.case-support-preview').allTextContents()).every(text => text === ''))
  await file('结果表.csv').locator('summary').click()
  await page.waitForFunction(() => document.querySelector('.case-csv table')?.textContent.includes('123'))
  assert.deepEqual(requests, ['/lazy-files/results.csv'])
  assert.equal(await page.locator('details[open]').count(), 1)
  await file('结果表.csv').locator('summary').click()
  assert.equal((await file('结果表.csv').locator('.case-support-preview').textContent()), '')
  await file('结果表.csv').locator('summary').click()
  await page.waitForFunction(() => document.querySelector('.case-csv table')?.textContent.includes('123'))
  assert.equal(requests.length, 2)
  for (const [name, url] of [['图片.png', 'chart.png'], ['交互图.html', 'chart.html'], ['证明.pdf', 'proof.pdf']]) {
    await Promise.all([
      page.waitForRequest(request => request.url().endsWith('/lazy-files/' + url)),
      file(name).locator('summary').click(),
    ])
  }
  for (const name of ['chart.png', 'chart.html', 'proof.pdf']) assert.ok(requests.includes('/lazy-files/' + name))
  assert.ok(!requests.includes('/lazy-files/other.csv'))
  await file('复现说明.md').locator('summary').focus()
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => document.querySelector('.case-support-preview .case-document')?.textContent.includes('按顺序运行代码'))
  await page.keyboard.press('Space')
  assert.equal(await file('复现说明.md').getAttribute('open'), null)
  await file('计算结果.xlsx').locator('summary').click()
  await page.waitForFunction(() => document.querySelector('.case-xlsx table')?.textContent.includes('99'))
  assert.equal(await file('计算结果.xlsx').locator('a[download]').getAttribute('href'), '/lazy-files/results.xlsx')
  await file('缺失.csv').locator('summary').click()
  await page.waitForFunction(() => document.querySelector('#fixture').textContent.includes('表格载入失败'))
  assert.ok(await file('结果表.csv').locator('table').count())
  await page.evaluate(() => window.render('support'))
  assert.equal(await page.locator('details[open]').count(), 0)
  await page.waitForTimeout(250)
  await page.screenshot({ path: path.join(out, 'desktop.png'), fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await file('结果表.csv').locator('summary').click()
  await page.waitForTimeout(350)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.equal(await file('结果表.csv').evaluate(el => getComputedStyle(el, '::details-content').opacity), '1')
  await page.screenshot({ path: path.join(out, 'mobile.png'), fullPage: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  assert.equal(await file('结果表.csv').locator('summary').evaluate(el => getComputedStyle(el).transitionDuration), '0s')
  assert.deepEqual(errors, [])
  console.log('PASS: collapsed initial view; no initial resource requests; per-file CSV/PDF/image/HTML loading; cached reopen; keyboard; Markdown; downloads; failed CSV isolation; panel reset; mobile layout; reduced motion')
  console.log('Screenshots:', out)
} finally {
  await browser?.close()
  await server.close()
}
