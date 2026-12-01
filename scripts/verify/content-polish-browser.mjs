import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { createServer } from 'vite'

const require = createRequire('C:/Users/ASUS/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/package.json')
const { chromium } = require('playwright')
const out = path.resolve('.artifacts/verify/content-polish')
fs.mkdirSync(out, { recursive: true })
fs.writeFileSync(path.join(out, 'index.html'), String.raw`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>内容阅读验证</title><div id="app"></div>
<script type="module">
import {createApp,h,ref} from 'vue';import {createPinia} from 'pinia';
import CaseDocumentPreview from '/src/components/site/CaseDocumentPreview.vue';
import {mountPrototypeCss} from '/src/styles/prototypeCss.ts';import {pcardHTML} from '/src/legacy/prototype/home.ts';import {BASE_PROBLEMS} from '/src/legacy/prototype/data/problems.ts';import '/src/styles/global.scss';
const sample=['# 建模方法与结果阅读样例','此页为排版测试内容 不代表真实实验结果','## 方法与假设','在限定条件下比较方案 保留原始公式与代码 用清晰的段落间距区分解释和证据 阅读时可以通过键盘访问长公式和代码区域','> 参数变化可能影响结论 应结合原始数据检查模型的适用范围','### 数据与实现','- 统一变量单位','- 保留输入文件和求解过程','变量使用行内代码 '+String.fromCharCode(96)+'load_kw'+String.fromCharCode(96)+' 表示','$$',Array(18).fill('x_i^2').join('+')+'=1','$$','| 方案 | 目标值 | 约束检查 |','| --- | ---: | --- |','| A | 12.5 | 满足 |','| B | 13.1 | 满足 |',String.fromCharCode(96).repeat(3)+'python','def solve(data):','    '+Array(35).fill('long_identifier').join(' + '),'    return data',String.fromCharCode(96).repeat(3),'结论仅用于检查正文排版 不包含有效的实验分析'].join('\n');
const original=await(await fetch('/cases/p3/guide/p3_microgrid-power-dispatch_guide_v21.html')).text();
const actual=ref(false);mountPrototypeCss();
createApp({setup(){return()=>h('main',{class:'smyy-proto',style:'max-width:1120px;margin:32px auto;padding:20px'},[
 h('h1',{style:'margin-bottom:16px'},'案例与阅读排版'),h('p','本地排版验收 使用原有插画和标明用途的样例内容'),
 h('div',{class:'reading-covers',style:'display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:16px;margin:24px 0',innerHTML:[BASE_PROBLEMS[2],BASE_PROBLEMS[4],{...BASE_PROBLEMS[2],id:'no-cover',coverImage:'',coverFallback:''}].map(p=>pcardHTML(p)).join('')}),
 h('button',{class:'btn-ghost',id:'switch',onClick:()=>actual.value=!actual.value},actual.value?'排版样例':'查看现有案例指导书'),
 h(CaseDocumentPreview,{name:actual.value?'现有微网指导书.html':'reading.md',text:actual.value?original:sample,section:'guide'})])}}).use(createPinia()).mount('#app');
</script>`)
const server = await createServer({ server: { host: '127.0.0.1', port: 5199, strictPort: true, open: false, hmr: false, watch: { ignored: ['**/.artifacts/**'] } } })
let browser, page
const results = []
try {
  await server.listen()
  browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true })
  page = await browser.newPage()
  page.setDefaultTimeout(60000)
  const errors = []
  page.on('pageerror', error => { errors.push(error.message); console.error(error.message) })
  for (const [name, width, reduced] of [['desktop', 1440, false], ['mobile', 390, false], ['reduced', 768, true]]) {
    await page.setViewportSize({ width, height: 1000 })
    await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' })
    await page.goto('http://127.0.0.1:5199/.artifacts/verify/content-polish/index.html')
    await page.locator('.case-document h1').waitFor()
    await page.waitForFunction(() => [...document.querySelectorAll('.cover-image')].every(img => img.complete && img.naturalWidth > 0))
    assert.equal(await page.locator('.pcard').count(), 3)
    assert.equal(await page.locator('.pcard .cover').first().evaluate(el => el.getBoundingClientRect().height), 88)
    assert.equal(await page.locator('.cover-image').first().evaluate(el => getComputedStyle(el).objectFit), 'cover')
    assert.equal(await page.locator('.case-document .case-math-error').count(), 0)
    assert.ok(await page.locator('.case-document math').count())
    assert.equal(await page.locator('.case-document pre').evaluate(el => getComputedStyle(el).whiteSpace), 'pre')
    assert.ok((await page.locator('.case-document pre').innerText()).includes('    return data'))
    assert.equal(await page.locator('.case-document .case-document-table').getAttribute('tabindex'), '0')
    const formula = page.locator('.case-math-block').first()
    assert.equal(await formula.getAttribute('tabindex'), '0')
    await formula.focus()
    assert.equal(await formula.evaluate(el => el === document.activeElement), true)
    if (width < 500) {
      await page.keyboard.press('ArrowRight')
      await page.waitForFunction(() => document.querySelector('.case-math-block').scrollLeft > 0)
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await page.screenshot({ path: path.join(out, name + '-covers.png'), animations: 'disabled' })
    await page.locator('.case-document h1').scrollIntoViewIfNeeded()
    await page.screenshot({ path: path.join(out, name + '-reading.png'), animations: 'disabled' })
    await page.locator('#switch').click()
    await page.waitForFunction(() => document.querySelector('.case-document').textContent.includes('微网'))
    assert.ok(await page.locator('.case-document').innerText())
    assert.equal(await page.locator('.case-math-error').count(), 0)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await page.locator('.case-document').scrollIntoViewIfNeeded()
    await page.screenshot({ path: path.join(out, name + '-original-guide.png'), animations: 'disabled' })
    results.push({ name, passed: true })
    console.log(name + ': PASS')
  }
  const originalSize = await page.locator('.case-document').evaluate(el => parseFloat(getComputedStyle(el).fontSize))
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%' })
  assert.ok(await page.locator('.case-document').evaluate((el, size) => parseFloat(getComputedStyle(el).fontSize) >= size * 1.9, originalSize))
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
  await page.screenshot({ path: path.join(out, 'text-scale-200.png'), animations: 'disabled' })
  results.push({ name: 'text-scale-200', passed: true })
  assert.deepEqual(errors, [])
} catch (error) {
  if (page) await page.screenshot({ path: path.join(out, 'failure.png'), animations: 'disabled' }).catch(() => {})
  throw error
} finally {
  fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(results, null, 2))
  await browser?.close()
  await server.close()
}
