import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { build, preview } from 'vite'
import { browserExecutable, loadPlaywright } from '../browser-paths.mjs'

const root = path.resolve(import.meta.dirname, '../..')
const work = path.join(root, '.artifacts/project-cleanup-round3/browser')
const output = path.join(work, 'dist')
fs.mkdirSync(work, { recursive: true })
const entry = path.join(work, 'fixture.html')
fs.writeFileSync(entry, `<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>案例管理拆分回归</title><div id="app"></div><script type="module">
import { createApp } from 'vue'; import { createPinia } from 'pinia';
import { createRouter, createMemoryHistory, RouterView } from 'vue-router';
import View from '/src/views/CaseManagementView.vue';
import { useUserStore } from '/src/stores/user'; import { ALL_PERMISSION_CODES } from '/src/config/permissions';
import '/src/styles/global.scss';
const pinia=createPinia(); const app=createApp(RouterView); app.use(pinia);
useUserStore(pinia).user={username:'local-fixture',name:'本地夹具',permissions:ALL_PERMISSION_CODES};
const router=createRouter({history:createMemoryHistory(),routes:[{path:'/case-admin',component:View},{path:'/',name:'home',component:{template:'<p>权限未通过</p>'}}]});
(async () => { app.use(router); await router.push('/case-admin'); await router.isReady(); app.mount('#app'); })();
</script></html>`)
await build({ root, base: '/', publicDir: false, define: { 'import.meta.env.VITE_AUTH_MODE': '"mock"' }, build: { outDir: output, emptyOutDir: true, rollupOptions: { input: entry } } })
fs.mkdirSync(path.join(output, 'brand'), { recursive: true })
fs.copyFileSync(path.join(root, 'public/brand/mms-symbol.png'), path.join(output, 'brand/mms-symbol.png'))
const server = await preview({ root, base: '/', publicDir: false, build: { outDir: output }, preview: { host: '127.0.0.1', port: 0, strictPort: true, open: false } })
const base = `http://127.0.0.1:${server.httpServer.address().port}`
const rows = Array.from({ length: 10 }, (_, i) => ({
  protoId: `p${i + 1}`, title: `本地案例 ${i + 1}`, status: 'PUBLISHED',
  category: i < 5 ? '国赛' : '美赛ICM', problemType: '优化', problemCode: 'A', year: '2026',
  summary: '仅用于本地验证，不发送到真实后端', pinned: i === 9, visible: true, version: 1,
  hasGuide: false, hasAnimation: false, hasCode: false, hasResult: false, hasReplay: false, hasVideo: false,
}))
const { chromium } = loadPlaywright()
let browser
const requests = [], errors = [], external = []
try {
  browser = await chromium.launch({ executablePath: browserExecutable(), headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(15000)
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== base) { external.push(url.href); return route.abort() }
    if (!url.pathname.startsWith('/api/')) return route.continue()
    requests.push({ path: url.pathname, method: route.request().method() })
    let value = {}
    if (url.pathname === '/api/smyy/admin/cases' || url.pathname === '/api/smyy/cases') value = { items: rows }
    else if (url.pathname === '/api/smyy/case-dicts') value = { categories: ['国赛', '美赛MCM', '美赛ICM'], problemTypes: ['优化'], problemCodes: ['A'], yearMin: 1985, yearMax: 2026, years: ['2026'] }
    else if (url.pathname === '/api/smyy/admin/cover-available') value = { available: false, hint: '本地夹具' }
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify(value) })
  })
  const url = base + '/' + path.relative(root, entry).replaceAll('\\', '/')
  await page.goto(url)
  await page.locator('.case-card').first().waitFor()
  assert.equal(await page.locator('.case-card').count(), 8)
  assert.equal(await page.locator('.case-card h2').first().innerText(), '本地案例 10')
  assert(await page.locator('.case-card').first().evaluate(node => parseFloat(getComputedStyle(node).borderRadius) > 0))
  await page.getByRole('button', { name: '下一页', exact: true }).click()
  await page.locator('.case-pager').getByText('第 2 / 2 页', { exact: false }).waitFor()
  await page.getByPlaceholder('输入案例名称查询').fill('本地案例 3')
  await page.waitForFunction(() => document.querySelectorAll('.case-card').length === 1)
  assert.equal(await page.locator('.case-card h2').innerText(), '本地案例 3')
  await page.getByPlaceholder('输入案例名称查询').fill('')
  await page.waitForFunction(() => document.querySelectorAll('.case-card').length === 8)
  await page.getByRole('button', { name: '提交案例', exact: true }).click()
  const title = page.getByPlaceholder('例如：SEM 广告投放策略优化')
  await title.fill('本地未保存草稿')
  assert.equal(await page.locator('.code-group').count(), 1)
  await page.locator('.code-group input[type=file]').setInputFiles({ name: 'main.py', mimeType: 'text/plain', buffer: Buffer.from('print(1)') })
  await page.getByRole('button', { name: '添加问题章节', exact: false }).click()
  assert.equal(await page.locator('.code-group').count(), 2)
  const select = page.getByRole('combobox', { name: '移动 main.py 到其他分组', exact: true })
  const target = await select.locator('option').last().getAttribute('value')
  await select.selectOption(target)
  assert.equal(await page.locator('.code-group').nth(0).locator('.code-order-item').count(), 0)
  assert.equal(await page.locator('.code-group').nth(1).locator('.code-order-item').count(), 1)
  assert.equal(await title.inputValue(), '本地未保存草稿')
  await page.locator('.code-group').nth(1).locator('.segment-head').getByTitle('上移', { exact: true }).click()
  assert.equal(await page.locator('.code-group').nth(0).locator('.code-order-item').count(), 1)
  await page.getByRole('button', { name: '取消', exact: true }).click()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('.case-card').first().waitFor()
  await page.screenshot({ path: path.join(work, 'case-admin-mobile.png'), fullPage: true })
  assert.deepEqual(errors, [])
  assert.deepEqual(external, [])
  assert(requests.every(request => request.method === 'GET'), '验证不得提交真实或模拟写入')
  fs.writeFileSync(path.join(work, 'result.json'), JSON.stringify({ passed: true, requests, errors, external, checks: ['排序', '分页', '筛选与页码回退', 'scoped 样式', '代码文件上传与跨组移动', '组排序', '草稿保留', '手机视口', '仅本地 GET'] }, null, 2))
  console.log('PASS: compiled case management page, catalog and code groups; no remote requests or writes')
} finally {
  await browser?.close()
  await new Promise(resolve => server.httpServer.close(resolve))
}
