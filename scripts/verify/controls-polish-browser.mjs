import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { createServer } from 'vite'

const require = createRequire('C:/Users/ASUS/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/package.json')
const { chromium } = require('playwright')
const out = path.resolve('.artifacts/verify/controls-polish')
fs.mkdirSync(out, { recursive: true })
fs.writeFileSync(path.join(out, 'index.html'), String.raw`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>公共控件验证</title><div id="app"></div>
<script type="module">
import {createApp,h,ref} from 'vue';import {createPinia} from 'pinia';import {createRouter,createMemoryHistory} from 'vue-router';
import SiteSelect from '/src/components/common/SiteSelect.vue';import SimplePager from '/src/components/common/SimplePager.vue';import MemberTeam from '/src/views/MemberTeamView.vue';import '/src/styles/global.scss';
const selected=ref('优化建模'),page=ref(0),custom=ref(0);
const router=createRouter({history:createMemoryHistory(),routes:['home','mine','member-team','member-center','member-admin','case-admin','login'].map((name,i)=>({path:i?'/'+name:'/',name,component:{render:()=>null}}))});
const app=createApp({setup(){return()=>location.search.includes('team')?h(MemberTeam):h('main',{class:'member-page',style:'padding:36px 24px;max-width:740px'},[
 h('h1','控件与操作反馈'),h('p',{class:'hint'},'本地界面预览 使用示例数据'),h('button',{id:'outside',class:'ghost'},'独立操作'),h('section',{class:'panel',style:'padding:24px;margin-top:24px'},[
 h('h2','选择建模方法'),h('label',{for:'after'},'方法'),h(SiteSelect,{modelValue:selected.value,options:['机理建模','优化建模','统计分析'],allowEmpty:true,allowCustom:true,'onUpdate:modelValue':v=>selected.value=v,onCustom:()=>custom.value++}),
 h('p',{id:'selection',class:'hint'},selected.value||'不选择'),h('button',{id:'after',class:'ghost'},'下一项操作'),
 h('h2','禁用状态'),h(SiteSelect,{modelValue:'禁用选项',options:['禁用选项'],disabled:true}),
 h('h2','空选项'),h(SiteSelect,{modelValue:'',options:[]}),h('p',{id:'custom-count'},'自定义次数 '+custom.value),
 h(SimplePager,{page:page.value,pageCount:3,total:25,onChange:value=>page.value=value})]),
 h('p',{class:'notice error',role:'alert',style:'margin-top:20px'},'示例提示 请检查填写内容后重试'),h('section',{class:'panel empty-panel',style:'padding:24px'},[h('h2','暂时没有记录'),h('p',{class:'hint'},'完成操作后 记录会显示在这里')])])}});
app.use(createPinia()).use(router);await router.isReady();app.mount('#app');
</script>`)

const server = await createServer({ server: { host: '127.0.0.1', port: 5198, strictPort: true, open: false, hmr: false, watch: { ignored: ['**/.artifacts/**'] } } })
let browser, page
const results = []
try {
  await server.listen()
  browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true })
  const context = await browser.newContext()
  await context.addInitScript(() => {
    const user = { userId: 'controls-probe', username: '界面验证', permissions: ['team:menu', 'member:menu'] }
    localStorage.setItem('smyy:user', JSON.stringify(user))
    localStorage.setItem('access_token', 'header.' + btoa(JSON.stringify({ exp: 4000000000 })) + '.signature')
  })
  const writes = []
  await context.route('**/api/**', async route => {
    const pathname = new URL(route.request().url()).pathname
    if (!pathname.startsWith('/api/')) return route.continue()
    if (route.request().method() !== 'GET') writes.push(pathname)
    const me = { id: 'member-1', userId: 'controls-probe', name: '示例成员', role: 'team_admin', quota: 1000, used: 100, remaining: 900 }
    const data = pathname.endsWith('/team') ? { id: 'team-1', name: '数学建模团队', inviteCode: 'TEAM-EXAMPLE', mode: 'leader', term: '2026 秋季', me, members: [me], pool: 1000, quotaTotal: 2000, quotaUsed: 100, allocated: 900 }
      : pathname.endsWith('/overview') ? { balance: 1000, ownedPapers: [], chargedWorks: [] }
      : pathname.endsWith('/rules') ? {} : []
    await route.fulfill({ json: data })
  })
  page = await context.newPage()
  page.setDefaultTimeout(60000)
  const errors = []
  page.on('pageerror', error => { errors.push(error.message); console.error(error.message) })
  for (const [name, width, reduced] of [['desktop', 1440, false], ['mobile', 390, false], ['reduced', 768, true]]) {
    await page.setViewportSize({ width, height: 1000 })
    await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' })
    await page.goto('http://127.0.0.1:5198/.artifacts/verify/controls-polish/index.html')
    const trigger = page.locator('.ss-trigger').first()
    await trigger.waitFor()
    await trigger.focus()
    await page.keyboard.press('ArrowDown')
    await page.waitForFunction(() => document.activeElement?.textContent?.trim() === '优化建模')
    assert.equal(await page.locator('[role=option][aria-selected=true]').count(), 1)
    await page.keyboard.press('Home')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => document.querySelector('#selection').textContent === '机理建模')
    assert.equal(await trigger.evaluate(el => el === document.activeElement), true)
    await trigger.press('ArrowUp')
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => document.querySelector('#custom-count').textContent.endsWith('1'))
    await trigger.press('ArrowDown')
    await page.keyboard.press('Escape')
    await page.locator('.ss-panel').waitFor({ state: 'detached' })
    assert.equal(await trigger.evaluate(el => el === document.activeElement), true)
    await trigger.press('ArrowDown')
    await page.keyboard.press('Tab')
    assert.equal(await page.locator('#after').evaluate(el => el === document.activeElement), true)
    await trigger.click()
    await page.locator('.ss-opt').filter({ hasText: '统计分析' }).click()
    await page.waitForFunction(() => document.querySelector('#selection').textContent === '统计分析')
    await trigger.click()
    await page.locator('#outside').click()
    await page.locator('.ss-panel').waitFor({ state: 'detached' })
    assert.equal(await page.locator('#outside').evaluate(el => el === document.activeElement), true)
    assert.equal(await page.locator('.ss-trigger').nth(1).isDisabled(), true)
    await page.locator('.ss-trigger').nth(2).click()
    await page.locator('.ss-empty').waitFor()
    await page.locator('#after').click()
    await page.locator('.ss-panel').waitFor({ state: 'detached' })
    assert.equal(await page.getByRole('button', { name: '上一页' }).isDisabled(), true)
    await page.getByRole('button', { name: '下一页' }).click()
    await page.getByRole('button', { name: '下一页' }).click()
    assert.equal(await page.getByRole('button', { name: '下一页' }).isDisabled(), true)
    assert.match(await page.locator('.pg-info').innerText(), /第 3 \/ 3 页/)
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await page.screenshot({ path: path.join(out, name + '-controls.png'), fullPage: true })
    await trigger.click()
    await page.waitForFunction(() => !document.querySelector('.select-picker-enter-active'))
    if (reduced) assert.equal(await page.locator('.ss-panel').evaluate(el => getComputedStyle(el).transform), 'none')
    assert.equal(await page.locator('.ss-panel').evaluate(el => getComputedStyle(el).opacity), '1')
    await page.screenshot({ path: path.join(out, name + '-picker.png'), fullPage: true })
    await page.goto('http://127.0.0.1:5198/.artifacts/verify/controls-polish/index.html?team')
    await page.getByRole('button', { name: '申请追加额度', exact: true }).click()
    await page.getByRole('dialog', { name: '申请追加团队额度' }).waitFor()
    await page.waitForFunction(() => !document.querySelector('.module-modal-enter-active'))
    await page.screenshot({ path: path.join(out, name + '-dialog.png'), fullPage: true })
    await page.getByRole('button', { name: '取消', exact: true }).click()
    await page.locator('.modal-mask').waitFor({ state: 'detached' })
    await page.getByRole('button', { name: '批量导入成员', exact: true }).click()
    await page.getByRole('dialog', { name: '批量导入成员' }).waitFor()
    await page.getByRole('button', { name: '关闭', exact: true }).click()
    await page.locator('.modal-mask').waitFor({ state: 'detached' })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    results.push({ name, passed: true })
    console.log(name + ': PASS')
  }
  assert.deepEqual(errors, [])
  assert.deepEqual(writes, [])
} catch (error) {
  if (page) {
    console.error(await page.locator('body').innerText())
    await page.screenshot({ path: path.join(out, 'failure.png'), fullPage: true }).catch(() => {})
  }
  throw error
} finally {
  fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(results, null, 2))
  await browser?.close()
  await server.close()
}
