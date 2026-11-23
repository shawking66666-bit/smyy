import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { createServer } from 'vite'
import { updateHomeCaseSample } from '../port/home-case-sample.mjs'
const require = createRequire('C:/Users/ASUS/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/package.json')
const { chromium } = require('playwright')
const root = path.resolve(import.meta.dirname, '../..'), out = path.join(root, '.tmpaudit/home-case-sample')
fs.mkdirSync(out, { recursive: true })
const shell = fs.readFileSync(path.join(root, 'src/views/PrototypeShell.vue'), 'utf8')
assert.equal(updateHomeCaseSample(shell), shell)
assert.match(shell, /<div class="chips">\s*<HomeCaseSample \/>\s*<\/div>/)
assert.doesNotMatch(shell, /onclick="(?:demoProblem|useSample)\(/)
fs.writeFileSync(path.join(out, 'index.html'), `<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><base href="/"><meta name="viewport" content="width=device-width,initial-scale=1"><title>C题示例验证</title><body><div id="app"></div><script type="module">
import {createApp,h,onMounted} from 'vue'
import {createPinia} from 'pinia'
import Sample from '/src/components/site/HomeCaseSample.vue'
import {setPrototypeAnalysisHooks} from '/src/legacy/prototype/hooks.ts'
import {createAnalysisHooks} from '/src/legacy/bridge/analysisHooks.ts'
import {heldList,holdFiles,hasProblemFile} from '/src/stores/analysis.ts'
import {attachStripRemove} from '/src/legacy/prototype/workbench/attachments.ts'
import {mountPrototypeCss} from '/src/styles/prototypeCss.ts'
import '/src/styles/global.scss'
createApp({setup(){onMounted(()=>{mountPrototypeCss();setPrototypeAnalysisHooks(createAnalysisHooks());window.attachStripRemove=attachStripRemove;window.sampleTest={heldList,hasProblemFile};holdFiles('home',[new File(['user note'],'补充说明.txt')],'data');window.ready=true});return()=>h('main',{style:'max-width:900px;margin:40px auto;padding:20px'},[h('h2','首页 C 题填入'),h('div',{class:'composer big'},[h('textarea',{id:'home-input',rows:3}),h('div',{class:'cbar'},'上传题目 / 上传附件 / 开始演易')]),h('div',{class:'chips'},[h(Sample)]),h('div',{id:'toast',class:'toast'})])}}).use(createPinia()).mount('#app')
</script></body></html>`)
const server = await createServer({ root, server: { host: '127.0.0.1', port: 18815, strictPort: true, open: false } })
let browser
try {
  await server.listen()
  browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true })
  const page = await browser.newPage({ viewport: { width: 1280, height: 950 } })
  const methods = [], errors = []
  page.on('pageerror', error => { errors.push(error.message); console.error(error.message) })
  await page.route('**/api/**', route => {
    if (!new URL(route.request().url()).pathname.startsWith('/api/')) return route.continue()
    methods.push(route.request().method())
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ attachmentMaxBytes: 104857600 }) })
  })
  await page.goto('http://127.0.0.1:18815/.tmpaudit/home-case-sample/index.html')
  await page.waitForFunction(() => window.ready)
  await page.getByRole('button', { name: /填入题目与附件/ }).click()
  await page.waitForFunction(() => document.querySelectorAll('#attach-strip-home .at-chip').length === 11)
  const held = await page.evaluate(() => window.sampleTest.heldList('home'))
  assert.equal(held.filter(file => file.kind === 'problem').length, 1)
  assert.equal(held.find(file => file.kind === 'problem').name, 'C题.pdf')
  for (const name of ['附件1.xlsx','附件2.xlsx','附件3.xlsx','附件4.xlsx','result1.xlsx','result2.xlsx','result3.xlsx','result4-2.xlsx','result4-3.xlsx','补充说明.txt']) assert.ok(held.some(file => file.name === name))
  const text = await page.locator('#home-input').inputValue()
  assert.match(text, /微网与外部电网电力调控策略/)
  assert.match(text, /^请开始解答 /)
  assert.ok(text.length < 100)
  assert.doesNotMatch(text, /\f|\n{3,}/)
  assert.equal(await page.locator('#home-input').evaluate(input => input.scrollTop), 0)
  assert.equal(await page.locator('#home-input').evaluate(input => input.selectionStart), 0)
  const buttonBox = await page.locator('.home-case-sample').boundingBox()
  const inputBox = await page.locator('.composer.big').boundingBox()
  assert.ok(Math.abs(buttonBox.x - inputBox.x) < 2, 'sample button must align with composer left edge')
  assert.ok(await page.evaluate(() => window.sampleTest.hasProblemFile('home')))
  assert.ok(held.every(file => !file.uploaded))
  await page.getByRole('button', { name: /填入题目与附件/ }).click()
  await page.waitForFunction(() => !document.querySelector('.home-case-sample').disabled)
  assert.equal(await page.evaluate(() => window.sampleTest.heldList('home').length), 11)
  await page.locator('#attach-strip-home .at-chip').filter({ hasText: 'result1.xlsx' }).getByRole('button').click()
  await page.waitForFunction(() => window.sampleTest.heldList('home').length === 10)
  assert.ok(methods.every(method => method === 'GET'), 'prefill must not start, upload or charge')
  assert.deepEqual(errors, [])
  await page.screenshot({ path: path.join(out, 'prefilled.png'), fullPage: true })
  console.log('PASS: one sample button; short problem instruction; PDF and all nine XLSX staged through actual attachment store; existing file retained; repeated click has no duplicate; remove works; no uploads, runs or charges; generator idempotence')
} finally {
  await browser?.close()
  await server.close()
}
