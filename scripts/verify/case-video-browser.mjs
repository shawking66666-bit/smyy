import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { createServer } from 'vite'

const require = createRequire('C:/Users/ASUS/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/package.json')
const { chromium } = require('playwright')
const root = path.resolve(import.meta.dirname, '../..')
const out = path.join(root, '.artifacts/case-video')
fs.mkdirSync(out, { recursive: true })
const samplePath = path.join(out, 'fixture-video.webm')
if (!fs.existsSync(samplePath)) {
  const response = await fetch('https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.webm')
  if (!response.ok) throw new Error('Cannot download MDN CC0 test video: ' + response.status)
  fs.writeFileSync(samplePath, Buffer.from(await response.arrayBuffer()))
}
const shell = fs.readFileSync(path.join(root, 'src/views/PrototypeShell.vue'), 'utf8')
const tabs = shell.slice(shell.indexOf('  <div class="tabs">'), shell.indexOf('</section>', shell.indexOf('  <div class="tabs">')))
fs.writeFileSync(path.join(out, 'fixture.html'), `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>案例视频验收</title>
<style>body{margin:0;font-family:system-ui}#upload{max-width:800px;margin:30px auto;padding:0 16px}#view-detail{display:none}.tabs{position:static!important}</style>
<div class="smyy-proto"><section id="view-detail" class="view on">${tabs}</section></div><div id="upload"></div>
<script type="module">
import { createApp, ref, h } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
setActivePinia(createPinia())
import CaseVideoUpload from '/src/components/site/CaseVideoUpload.vue'
import '/src/styles/tokens.scss'
import { mountPrototypeCss } from '/src/styles/prototypeCss.ts'
import { ensureCaseDetail, invalidateCaseDetail } from '/src/stores/outsourcedCases.ts'
import { renderDetailPanels, setDetailTab } from '/src/legacy/prototype/detail/index.ts'
import { releaseCaseVideo } from '/src/legacy/prototype/detail/video.ts'
import { state } from '/src/legacy/prototype/shared/state.ts'
import { pcardHTML } from '/src/legacy/prototype/home.ts'
mountPrototypeCss()
document.querySelectorAll('#d-tabs button').forEach(button => button.onclick = () => setDetailTab(button.dataset.tab))
window.renderCase = async function(id) {
  invalidateCaseDetail(id)
  await ensureCaseDetail(id)
  state.detailId=id
  renderDetailPanels({id,title:'微网与外部电网的电力调控策略',tag:'2026国赛C题'})
  await setDetailTab(state.detailTab)
}
window.card = pcardHTML
window.releaseVideo = () => releaseCaseVideo(document.getElementById('panel-video'))
createApp({setup(){const file=ref(null),busy=ref(false),error=ref('');window.uploadState={file,busy,error};return()=>h(CaseVideoUpload,{modelValue:file.value,busy:busy.value,error:error.value,'onUpdate:modelValue':v=>file.value=v,'onUpdate:busy':v=>busy.value=v,'onUpdate:error':v=>error.value=v})}}).mount('#upload')
await window.renderCase('p900')
window.ready=true
</script></html>`)
console.log('Starting isolated video fixture')
const server = await createServer({ root, cacheDir: path.join(out, 'vite-cache'), optimizeDeps: { entries: ['.artifacts/case-video/fixture.html'] }, server: { port: 5197, strictPort: true, open: false, host: '127.0.0.1', watch: { ignored: ['**/.artifacts/verify/**', '**/outputs/**', '**/.cache/**'] } } })
await server.listen()
console.log('Fixture listening')
const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true })
const results = []
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 1000 }, reducedMotion: 'reduce' })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    let mediaRequests = 0
    let media = fs.readFileSync(samplePath)
    let uploads = 0
    await page.route('**/api/smyy/cases/p90*', route => {
      const withVideo = route.request().url().endsWith('p900')
      return route.fulfill({ json: { protoId: withVideo ? 'p900' : 'p901', status: 'PUBLISHED', title: '视频验收', guideHtml: '<h2>实训教程</h2><p>案例内容</p>', videoFile: withVideo ? { name: '案例讲解.webm', size: 1200, path: 'p900/video/test.webm', mime: 'video/webm' } : null } })
    })
    await page.route('**/api/smyy/admin/case-assets', async route => {
      uploads++
      assert.match(route.request().postDataBuffer().toString(), /name="category"\r\n\r\nvideo/)
      await route.fulfill({ json: { token: 'test-token', name: '讲解.mp4', size: 8, mime: 'video/mp4' } })
    })
    await page.route('**/case-files/p900/video/*', route => {
      mediaRequests++
      return route.fulfill({ status: 200, contentType: 'video/webm', body: media })
    })
    console.log('Checking viewport', width)
    await page.goto('http://127.0.0.1:5197/.artifacts/case-video/fixture.html', { waitUntil: 'domcontentloaded', timeout: 60000 })
    await page.waitForFunction(() => window.ready)
    assert.equal(mediaRequests, 0)
    assert.equal(await page.locator('#panel-video video').getAttribute('src'), null)
    assert.equal(await page.locator('#d-tabs .tab.on').getAttribute('data-tab'), 'video')
    await page.evaluate(() => { document.getElementById('view-detail').style.display = 'block' })
    await page.waitForFunction(() => document.querySelector('#panel-video video').poster.startsWith('data:image/jpeg'))
    assert.equal(await page.locator('#panel-video video').getAttribute('src'), null)
    assert.equal(await page.locator('#panel-video video').evaluate(v => v.paused), true)
    assert.equal(await page.locator('.case-video-start').isVisible(), true)
    assert.equal(await page.locator('.case-video-start').evaluate(b => b.classList.contains('has-poster')), true)
    const poster = await page.locator('#panel-video video').getAttribute('poster')
    const firstFrame = await page.evaluate(() => new Promise((resolve, reject) => {
      const reference = document.createElement('video')
      reference.preload = 'auto'
      reference.onloadeddata = () => {
        const canvas = document.createElement('canvas')
        const scale = Math.min(1, 1280 / reference.videoWidth)
        canvas.width = Math.round(reference.videoWidth * scale)
        canvas.height = Math.round(reference.videoHeight * scale)
        canvas.getContext('2d').drawImage(reference, 0, 0, canvas.width, canvas.height)
        resolve({ image: canvas.toDataURL('image/jpeg', .85), time: reference.currentTime })
        reference.removeAttribute('src')
        reference.load()
      }
      reference.onerror = () => reject(new Error('Reference video failed'))
      reference.src = '/case-files/p900/video/test.webm'
    }))
    assert.equal(firstFrame.time, 0)
    assert.equal(poster, firstFrame.image)
    assert.deepEqual(await page.locator('#d-tabs button[data-tab]:visible').allTextContents().then(a => a.map(s => s.trim())), ['讲解视频', '实训教程', '可视化演示', '代码', '成果'])
    assert.equal(await page.locator('#panel-video video').evaluate(v => v.controls), false)
    assert.equal(await page.locator('.case-video-start').innerText(), '')
    assert.ok((await page.locator('.case-video-card').boundingBox()).width <= 1360)

    // MDN CC0 example, downloaded into the project verification directory.
    media = fs.readFileSync(path.join(out, 'fixture-video.webm'))
    await page.screenshot({ path: path.join(out, `detail-${width}.png`), fullPage: true })
    await page.locator('.case-video-start').click()
    assert.equal(await page.locator('#panel-video video').evaluate(v => v.controls), true)
    await page.waitForFunction(() => document.querySelector('#panel-video video').readyState >= 2, undefined, { timeout: 10000 }).catch(async error => { console.log(await page.locator('#panel-video video').evaluate(v=>({src:v.getAttribute('src'),error:v.error?.message,ready:v.readyState})), mediaRequests, errors); throw error })
    assert.ok(mediaRequests > 0)
    assert.equal(await page.locator('#panel-video video').evaluate(v => v.error), null)
    await page.evaluate(() => window.releaseVideo())
    assert.equal(await page.locator('#panel-video video').getAttribute('src'), null)
    assert.equal(await page.locator('.case-video-start').getAttribute('hidden'), null)
    await page.locator('.case-video-start').click()
    await page.waitForFunction(() => document.querySelector('#panel-video video').readyState >= 2, undefined, { timeout: 10000 })
    await page.locator('[data-tab="guide"]').click()
    await page.waitForFunction(() => document.querySelector('#panel-video video').paused)
    assert.equal(await page.locator('#d-tabs .tab.on').getAttribute('data-tab'), 'guide')
    media = Buffer.from('invalid video')
    await page.evaluate(() => window.renderCase('p900'))
    await page.waitForTimeout(500)
    assert.equal(await page.locator('#panel-video video').getAttribute('poster'), null)
    assert.equal(await page.locator('.case-video-start').isVisible(), true)
    assert.equal(await page.locator('.case-video-error').isVisible(), false)
    media = fs.readFileSync(samplePath)
    await page.locator('.case-video-start').click()
    await page.waitForFunction(() => document.querySelector('#panel-video video').readyState >= 2)
    await page.evaluate(() => window.renderCase('p901'))
    assert.equal(await page.locator('[data-tab="video"]').isVisible(), false)
    assert.equal(await page.locator('#panel-video video').count(), 0)
    assert.equal(await page.locator('#d-tabs .tab.on').getAttribute('data-tab'), 'guide')

    const card = await page.evaluate(() => window.card({ id: 'p900', title: '案例', tag: '2026国赛C题', cat: '国赛', hasVideo: true }))
    assert.ok(card.indexOf('讲解视频') < card.indexOf('2026国赛C题'))
    assert.ok(card.includes('class="tag-c"'))
    assert.ok(!card.includes('可进入演示'))
    assert.ok(!await page.evaluate(() => window.card({ id: 'p901', title: '案例', cat: '国赛' })).then(s => s.includes('讲解视频')))

    const upload = page.locator('#upload input[type=file]')
    await upload.setInputFiles({ name: 'wrong.txt', mimeType: 'text/plain', buffer: Buffer.from('bad') })
    await page.waitForFunction(() => window.uploadState.error.value.length > 0)
    assert.equal(uploads, 0)
    await page.getByRole('button', { name: '不添加视频' }).click()
    await upload.setInputFiles({ name: '讲解.mp4', mimeType: 'video/mp4', buffer: Buffer.from('testfile') })
    await page.waitForFunction(() => window.uploadState.file.value?.token === 'test-token')
    assert.equal(uploads, 1)
    await page.getByRole('button', { name: '移除视频' }).click()
    assert.equal(await page.evaluate(() => window.uploadState.file.value), null)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
    assert.deepEqual(errors, [])
    results.push({ width, mediaRequestsWhileHidden: 0, firstFramePoster: 'passed', posterFailurePlayback: 'passed', playback: 'passed', defaultVideo: 'passed', noVideo: 'passed', uploadAndRemove: 'passed', tags: 'passed', errors })
    await page.close()
  }
  fs.writeFileSync(path.join(out, 'browser-report.json'), JSON.stringify(results, null, 2))
  console.log(JSON.stringify(results, null, 2))
} finally {
  await browser.close()
  await server.close()
}
