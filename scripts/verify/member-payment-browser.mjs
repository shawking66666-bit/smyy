import { loadPlaywright, browserExecutable } from '../browser-paths.mjs'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { build, preview } from 'vite'
import vue from '@vitejs/plugin-vue'
import { updateMemberPayment } from '../port/member-payment.mjs'
import { updateHomeInvite } from '../port/home-invite.mjs'
const { chromium } = loadPlaywright()
const root = path.resolve(import.meta.dirname, '../..'), out = path.join(root, '.artifacts/verify/member-payment')
fs.mkdirSync(out, { recursive: true })
const shell = fs.readFileSync(path.join(root, 'src/views/PrototypeShell.vue'), 'utf8')
assert.equal(updateMemberPayment(shell), shell)
assert.equal(updateHomeInvite(shell), shell)
fs.writeFileSync(path.join(out, 'index.html'), `<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>付费确认验证</title><body><div id="app"></div><script type="module">
import {createApp,h,ref,onMounted,onUnmounted} from 'vue'
import {createPinia} from 'pinia'
import {createRouter,createWebHashHistory,RouterView,useRoute} from 'vue-router'
import Confirm from '/src/components/site/MemberPaymentConfirm.vue'
import {useMemberPayment} from '/src/hooks/useMemberPayment.ts'
import {useMemberStore} from '/src/stores/member.ts'
import {renderCarousel,renderGrid,applyCaseLibrary,installCarouselDrag,carMove,stopCarousel} from '/src/legacy/prototype/home.ts'
import {state} from '/src/legacy/prototype/shared/state.ts'
import {mountPrototypeCss,unmountPrototypeCss} from '/src/styles/prototypeCss.ts'
import '/src/styles/global.scss'
localStorage.setItem('smyy:user',JSON.stringify({username:'payment-test',name:'测试',userId:'payment-user',permissions:[]}))
localStorage.setItem('access_token','header.'+btoa(JSON.stringify({userId:'payment-user',exp:4000000000}))+'.signature')
const markup='<div class="hero"><div class="hero-inner"><h1>把历年真题 变成你的练习场</h1><div class="hero-reco"><div class="sec-head"><h2>精选案例</h2><div class="grow"></div><button id="car-prev" onclick="carMove(-1)">上一组</button><button id="car-next" onclick="carMove(1)">下一组</button></div><div class="car-view" id="car-view"><div class="car-track" id="car-track"></div></div><div class="car-dots" id="car-dots"></div></div><div class="composer big"><textarea id="home-input" placeholder="输入题目"></textarea><div class="cbar"><button class="btn-send" id="home-send" onclick="startNew()">开始演易</button></div></div><div id="work-status"></div></div></div><div class="section"><h2>全部赛题</h2><div id="filters"></div><div class="grid" id="grid"></div></div>'
const Host={setup(){
 const confirm=ref(null),member=useMemberStore(),route=useRoute()
 const gates=useMemberPayment(request=>confirm.value.ask(request),message=>{document.querySelector('#notice').textContent=message})
 window.openDetail=async id=>{if(await gates.guardDetail(id))await router.push('/p/'+id)}
 window.startNew=async()=>{if(await gates.guardWork({caseId:'work-test',title:document.querySelector('#home-input').value}))document.querySelector('#work-status').textContent='已开始'}
 window.carMove=carMove
 window.paymentTest={member,gates,router}
 onMounted(async()=>{mountPrototypeCss();state.view='home';await member.ensureLoaded();applyCaseLibrary([1,2,3,4].map(i=>({protoId:'p'+i,title:'测试赛题 '+i,category:'国赛本科',year:'2026',pinned:true})));renderCarousel();renderGrid();installCarouselDrag();window.ready=true})
 onUnmounted(()=>{stopCarousel();unmountPrototypeCss()})
 return()=>h('div',{class:'smyy-proto'},[h(Confirm,{ref:confirm}),h('div',{id:'notice',role:'status'}),h('main',{innerHTML:markup,style:route.name==='home'?'':'display:none'}),h('section',{style:route.name==='home'?'display:none':'padding:40px'},[h('h2','已进入案例'),h('button',{onClick:()=>router.push('/')},'返回首页')])])
}}
const router=createRouter({history:createWebHashHistory(),routes:[{path:'/',name:'home',component:Host},{path:'/p/:id',name:'problem',component:Host},{path:'/login',name:'login',component:Host}]})
createApp({render:()=>h(RouterView)}).use(createPinia()).use(router).mount('#app')
</script></body></html>`)
// 使用隔离构建，避免开发代理或 HMR 干扰付费回归。
const fixture = { root, configFile: false, publicDir: false, logLevel: 'error',
  resolve: { alias: { '@': path.join(root, 'src') } },
  build: { outDir: path.join(out, 'bundle'), emptyOutDir: false, minify: false,
    rollupOptions: { input: path.join(out, 'index.html') } } }
await build({ ...fixture, plugins: [vue()] })
const server = await preview({ ...fixture, preview: { host: '127.0.0.1', port: 18816, strictPort: true, open: false } })
let browser, deductions = 0, titleRequests = 0
const overview = { balance: 2000, earned: 2000, spent: 0, frozen: 0, inviteCode: '', pricePaper: 50, priceNew: 800, ownedPapers: ['p3'], chargedWorks: [], pointsGating: true }
try {
  browser = await chromium.launch({ executablePath: browserExecutable(), headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  const errors = []
  page.on('pageerror', error => { errors.push(error.message); console.error(error.message) })
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url())
    if (!url.pathname.startsWith('/api/')) return route.continue()
    let body = overview
    if (url.pathname === '/api/smyy/cases/titles') {
      titleRequests++
      body = titleRequests === 1 ? {} : {p999: '登录回跳测试赛题'}
    }
    if (url.pathname.endsWith('/unlock')) { deductions++; overview.balance -= 50; body = { unlocked: true, balance: overview.balance, price: 50, alreadyOwned: false } }
    if (url.pathname.endsWith('/work/charge')) { deductions++; overview.balance -= 800; body = { charged: true, balance: overview.balance, price: 800, alreadyCharged: false } }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) })
  })
  await page.goto('http://127.0.0.1:18816/.artifacts/verify/member-payment/index.html')
  await page.waitForFunction(() => window.ready)
  const panel = page.locator('.member-payment-confirm:not(.member-payment-leave-active)')
  const gridCard = id => page.locator('#grid [data-pay-case="' + id + '"]')
  await page.evaluate(() => window.openDetail('p999'))
  assert.equal(await panel.count(), 0)
  assert.match(await page.locator('#notice').textContent(), /请重试/)
  await page.evaluate(() => { void window.openDetail('p999') })
  await panel.waitFor({ state: 'visible' })
  assert.ok((await panel.textContent()).includes('登录回跳测试赛题'))
  await panel.getByRole('button', { name: '取消', exact: true }).click()
  await panel.waitFor({ state: 'detached' })
  assert.equal(titleRequests, 2)
  assert.equal(deductions, 0)
  await gridCard('p1').click()
  await panel.waitFor({ state: 'visible' })
  assert.equal(await panel.evaluate(el => el.tagName), 'SECTION')
  assert.equal(deductions, 0)
  await panel.getByRole('button', { name: '取消', exact: true }).click()
  await panel.waitFor({ state: 'detached' })
  assert.equal(deductions, 0)
  await page.locator('#car-track [data-pay-case="p1"]').filter({ visible: true }).first().click()
  await panel.waitFor({ state: 'visible' })
  await page.screenshot({ path: path.join(out, 'card-popover.png') })
  await panel.getByRole('button', { name: '确认解锁', exact: true }).click()
  await page.waitForURL('**#/p/p1')
  assert.equal(deductions, 1)
  await page.getByRole('button', { name: '返回首页' }).click()
  await page.waitForURL('**#/')
  assert.ok((await gridCard('p1').textContent()).includes('已解锁'))
  assert.ok((await page.locator('#car-track [data-pay-case="p1"]').first().textContent()).includes('已解锁'))
  await gridCard('p1').click()
  await page.waitForURL('**#/p/p1')
  assert.equal(deductions, 1)
  await page.getByRole('button', { name: '返回首页' }).click()
  await page.locator('#home-input').fill('保留这段新题输入内容用于验证取消操作')
  await page.locator('#home-send').click()
  await panel.waitFor({ state: 'visible' })
  assert.equal(await panel.evaluate(el => el.tagName), 'DIALOG')
  assert.ok(await panel.evaluate(el => el.open && el.matches(':modal')))
  assert.equal(deductions, 1)
  await page.screenshot({ path: path.join(out, 'work-modal.png') })
  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'detached' })
  assert.equal(await page.locator('#home-input').inputValue(), '保留这段新题输入内容用于验证取消操作')
  assert.equal(deductions, 1)
  await page.locator('#home-send').click()
  await panel.getByRole('button', { name: '确认扣分并开始', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('#work-status').textContent === '已开始')
  assert.equal(deductions, 2)
  await panel.waitFor({ state: 'detached' })
  await page.locator('#home-send').click()
  assert.equal(await panel.count(), 0)
  assert.equal(deductions, 2)
  await page.setViewportSize({ width: 390, height: 844 })
  await gridCard('p2').click()
  await panel.waitFor({ state: 'visible' })
  const box = await panel.boundingBox()
  assert.ok(box.x >= 0 && box.x + box.width <= 390)
  await page.screenshot({ path: path.join(out, 'mobile-popover.png'), fullPage: true })
  await panel.getByRole('button', { name: '取消', exact: true }).click()
  await panel.waitFor({ state: 'detached' })
  await page.evaluate(() => { window.paymentTest.member.overview.pointsGating = false })
  await gridCard('p2').click()
  await page.waitForURL('**#/p/p2')
  assert.equal(await panel.count(), 0)
  assert.equal(deductions, 2)
  assert.deepEqual(errors, [])
  console.log('PASS simple payment flow: cancel never bills; confirm bills once; grid/carousel labels sync; owned skips confirmation; new work uses a native modal and preserves input on cancel; paid work and free mode skip; mobile popover fits; generators are idempotent')
  console.log('Screenshots:', out)
} finally {
  await browser?.close()
  await new Promise(resolve => server.httpServer.close(resolve))
}
