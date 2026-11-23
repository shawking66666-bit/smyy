import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { createServer } from 'vite'

const require = createRequire('C:/Users/ASUS/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/package.json')
const { chromium } = require('playwright')
const root = path.resolve(import.meta.dirname, '../..')
const out = path.join(root, '.tmpaudit/paper-reader')
fs.mkdirSync(out, { recursive: true })
fs.writeFileSync(path.join(out, 'index.html'), `<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>论文阅读验证</title><body><main id="fixture" style="max-width:1200px;margin:24px auto;padding:12px"></main><script type="module">
import '/src/styles/global.scss'
import { renderUnifiedResultPanel, wireResultFiles, setDlvTab } from '/src/legacy/prototype/detail/result.ts'
import { state } from '/src/legacy/prototype/shared/state.ts'
import { mountPrototypeCss } from '/src/styles/prototypeCss.ts'
mountPrototypeCss()
state.detailId='reader-test'
const files=[{name:'微网电力调控论文.pdf',category:'paper',url:'/samples/2026-national-c/C题.pdf'},
  {name:'支撑证明.pdf',category:'file',supportGroup:'proof',url:'/samples/2026-national-c/C题.pdf'}]
window.render=tab=>{setDlvTab(tab);document.querySelector('#fixture').innerHTML=renderUnifiedResultPanel({}, {resultFilesJson:JSON.stringify(files)});wireResultFiles()}
window.render('paper')
</script></body></html>`)
const server = await createServer({ root, server: { host: '127.0.0.1', port: 18816, strictPort: true, open: false } })
let browser
try {
  await server.listen()
  browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 1050 }, acceptDownloads: true })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto('http://127.0.0.1:18816/.tmpaudit/paper-reader/index.html')
  const reader = page.locator('case-pdf-reader')
  await reader.locator('canvas[aria-label="论文第 1 页"]').waitFor()
  await reader.locator('.textLayer span').first().waitFor({ state: 'attached' })
  assert.equal(await page.locator('#fixture iframe').count(), 0)
  const pixels = await reader.locator('canvas').first().evaluate(canvas => {
    const {data} = canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height)
    let ink=0
    for(let i=0;i<data.length;i+=4) if(data[i]<180 && data[i+1]<180 && data[i+2]<180) ink++
    return ink
  })
  assert.ok(pixels > 1000, 'actual PDF text must be rendered')
  assert.equal(await reader.locator('.paper').count(), 3)
  assert.equal(await reader.getByRole('button', { name: /上一页|下一页/ }).count(), 0)
  const layout = await reader.locator('.viewport').evaluate(viewport => ({
    height: viewport.clientHeight,
    contentHeight: viewport.scrollHeight,
    pages: [...viewport.querySelectorAll('.paper')].map(page => ({ top: page.getBoundingClientRect().top, bottom: page.getBoundingClientRect().bottom })),
  }))
  assert.ok(layout.height > 1050 && layout.contentHeight <= layout.height + 1, 'normal reader must grow with the document without an inner vertical scrollbar')
  for (let index = 1; index < layout.pages.length; index++) assert.ok(layout.pages[index].top > layout.pages[index - 1].bottom, 'PDF pages must be stacked in order')
  await reader.locator('.paper[data-page="2"]').scrollIntoViewIfNeeded()
  await reader.locator('canvas[aria-label="论文第 2 页"]').waitFor()
  assert.ok(await page.evaluate(() => window.scrollY > 500), 'reading the next page must scroll the document')
  assert.equal(await reader.locator('.viewport').evaluate(viewport => viewport.scrollTop), 0)
  await reader.locator('.paper[data-page="3"]').scrollIntoViewIfNeeded()
  await reader.locator('canvas[aria-label="论文第 3 页"]').waitFor()
  const width = await reader.locator('canvas[aria-label="论文第 1 页"]').evaluate(canvas => canvas.width)
  await reader.getByRole('button', { name: '放大', exact: true }).click()
  await page.waitForFunction(width => document.querySelector('case-pdf-reader').shadowRoot.querySelector('canvas')?.width > width, width)
  await reader.getByRole('button', { name: '适应宽度' }).click()
  await page.waitForFunction(width => document.querySelector('case-pdf-reader').shadowRoot.querySelector('canvas')?.width === width, width)
  await reader.getByRole('button', { name: '全屏', exact: true }).click()
  await page.waitForFunction(() => document.fullscreenElement?.tagName === 'CASE-PDF-READER')
  await reader.getByRole('button', { name: '退出全屏', exact: true }).click()
  await page.waitForFunction(() => !document.fullscreenElement)
  const [download] = await Promise.all([page.waitForEvent('download'), reader.getByRole('button', { name: '下载 PDF' }).click()])
  assert.equal(download.suggestedFilename(), '微网电力调控论文.pdf')
  assert.deepEqual(fs.readFileSync(await download.path()), fs.readFileSync(path.join(root, 'public/samples/2026-national-c/C题.pdf')))
  await page.waitForTimeout(300)
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.screenshot({ path: path.join(out, 'desktop.png'), fullPage: true, animations: 'disabled' })
  await page.setViewportSize({ width: 390, height: 844 })
  await reader.locator('canvas[aria-label="论文第 1 页"]').waitFor()
  await reader.locator('.textLayer span').first().waitFor({ state: 'attached' })
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'mobile reader must stay inside page')
  assert.ok(await reader.getByRole('button', { name: '下载 PDF' }).isVisible())
  const zoomBox = await reader.locator('.zoom-controls').boundingBox()
  const toolsBox = await reader.locator('.tools').boundingBox()
  assert.ok(toolsBox.y >= zoomBox.y + zoomBox.height, 'mobile toolbar groups must occupy separate rows')
  await page.screenshot({ path: path.join(out, 'mobile.png'), fullPage: true, animations: 'disabled' })
  await page.evaluate(() => window.render('support'))
  assert.equal(await page.locator('case-pdf-reader').count(), 0)
  await page.locator('summary').click()
  await reader.locator('canvas').first().waitFor()
  await page.evaluate(() => window.render('paper'))
  await reader.locator('canvas').first().waitFor()
  assert.deepEqual(errors, [])
  console.log('PASS: real PDF continuous pages, document scrolling without inner vertical scrolling or pagination, rendering after scrolling to last page, selectable text layer, zoom/fit, fullscreen, byte-identical original download, mobile layout and lazy support PDF')
  console.log('Screenshots:', out)
} finally {
  await browser?.close()
  await server.close()
}
