import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { createServer } from 'vite'
import { updateHomeInvite } from '../port/home-invite.mjs'

const require = createRequire('C:/Users/ASUS/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/package.json')
const { chromium } = require('playwright')
const root = path.resolve(import.meta.dirname, '../..')
const out = path.join(root, '.tmpaudit/home-invite')
fs.mkdirSync(out, { recursive: true })
const shell = fs.readFileSync(path.join(root, 'src/views/PrototypeShell.vue'), 'utf8')
assert.equal(updateHomeInvite(shell), shell, 'partial generator must be idempotent')
assert.match(shell, /<SiteNav @invite="homeInvitePrompt\?\.open\(\)"/)
assert.match(shell, /<HomeInvitePrompt v-if="route.name === 'home' && userStore.isLogged"/)

fs.writeFileSync(path.join(out, 'index.html'), `<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>首页邀请验证</title><body><div id="app"></div><script type="module">
import { createApp, h, ref, onMounted, onUnmounted } from 'vue'
import { createPinia } from 'pinia'
import { createRouter, createWebHashHistory, RouterView } from 'vue-router'
import HomeInvitePrompt from '/src/components/site/HomeInvitePrompt.vue'
import SiteNav from '/src/components/site/SiteNav.vue'
import MemberCenter from '/src/views/MemberCenterView.vue'
import { useMemberStore } from '/src/stores/member.ts'
import { useUserStore } from '/src/stores/user.ts'
import { mountPrototypeCss, unmountPrototypeCss } from '/src/styles/prototypeCss.ts'
import '/src/styles/global.scss'
if (!sessionStorage.getItem('invite-test-initialized')) {
  localStorage.setItem('smyy:user', JSON.stringify({ username:'invite-test', name:'邀请测试用户', userId:'invite-a', permissions:[] }))
  localStorage.setItem('access_token', 'header.' + btoa(JSON.stringify({userId:'invite-a',exp:4000000000})) + '.signature')
  localStorage.setItem('user_id', 'invite-a')
  sessionStorage.setItem('invite-test-initialized', '1')
}
const Home = { setup() {
  const prompt = ref(null), user = useUserStore()
  onMounted(mountPrototypeCss)
  onUnmounted(unmountPrototypeCss)
  return () => h('div',{class:'smyy-proto'},[
    h(SiteNav,{onInvite:()=>prompt.value?.open()}),
    h('section',{class:'hero',style:'margin-top:66px'},[h('div',{class:'hero-inner'},[
      h('h1',{},'把历年真题 变成你的练习场'),
      h('div',{class:'composer big'},[h('textarea',{id:'home-input',placeholder:'输入数学建模题目',style:'width:100%;min-height:100px'})]),
      user.isLogged ? h(HomeInvitePrompt,{ref:prompt,key:user.user?.userId || user.user?.username}) : null,
    ])]),
    h('section',{style:'padding:32px 40px;min-height:650px'},[h('h2',{},'全部赛题')]),
  ])
} }
const routes = [{path:'/',name:'home',component:Home},{path:'/member',name:'member-center',component:MemberCenter},
  ...['mine','member-team','member-admin','case-admin','login'].map(name=>({path:'/'+name,name,component:{render:()=>h('div',{},name)}}))]
const router = createRouter({history:createWebHashHistory(),routes})
const pinia = createPinia()
createApp({render:()=>h(RouterView)}).use(pinia).use(router).mount('#app')
window.inviteTest = { router, member:useMemberStore(pinia), user:useUserStore(pinia) }
</script></body></html>`)

const overview = { balance: 300, earned: 300, spent: 0, frozen: 0, inviteCode: 'SMYY-VZZ4M6', pricePaper: 50, priceNew: 800, ownedPapers: [], chargedWorks: [], pointsGating: true }
const apiCalls = []
const server = await createServer({ root, server: { host: '127.0.0.1', port: 18813, strictPort: true, open: false } })
let browser
try {
  await server.listen()
  browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true })
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, permissions: ['clipboard-read', 'clipboard-write'] })
  const errors = []
  await context.route('**/api/**', async route => {
    const pathname = new URL(route.request().url()).pathname
    if (!pathname.startsWith('/api/')) return route.continue()
    apiCalls.push(pathname)
    let body = { items: [], total: 0, page: 0, size: 20 }
    if (pathname.endsWith('/overview')) body = overview
    if (pathname.endsWith('/rules')) body = { invite_bonus: 100, points_per_cny: 10 }
    if (pathname.endsWith('/recharge/channels') || pathname.includes('/cases')) body = []
    if (pathname.endsWith('/invite')) body = { code: overview.inviteCode, invited: 2, monthInvited: 2, monthCap: 20, monthRemaining: 18, bonusPerPerson: 100, registerUrl: 'http://localhost:5181/#/login?mode=register&invite=WRONG', shareText: '分享专属邀请链接' }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) })
  })
  const page = await context.newPage()
  page.on('pageerror', error => { errors.push(error.message); console.error('Browser error:', error.message) })
  const url = 'http://127.0.0.1:18813/.tmpaudit/home-invite/index.html'
  const prompt = page.locator('.home-invite-prompt')
  const ready = () => page.waitForFunction(() => !!window.inviteTest?.member.inviteCode)
  await page.goto(url)
  await ready()
  await prompt.waitFor({ state: 'visible' })
  assert.equal(await prompt.locator('.invite-code').textContent(), overview.inviteCode)
  assert.equal(await page.evaluate(() => document.activeElement.tagName), 'BODY', 'automatic display must not steal focus')
  assert.equal(await prompt.evaluate(el => getComputedStyle(el).position), 'fixed')
  const geometry = await prompt.boundingBox()
  assert.ok(Math.abs(1440 - geometry.x - geometry.width - 28) < 2)
  await prompt.getByRole('button', { name: '复制邀请链接' }).click()
  await page.getByRole('button', { name: '邀请链接已复制' }).waitFor()
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  assert.equal(copied, url + '#/login?mode=register&invite=SMYY-VZZ4M6')
  await page.waitForTimeout(250)
  await page.screenshot({ path: path.join(out, 'desktop.png') })
  await page.setViewportSize({ width: 390, height: 844 })
  assert.equal(await prompt.evaluate(el => getComputedStyle(el).position), 'relative')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.screenshot({ path: path.join(out, 'mobile.png'), fullPage: true })
  await prompt.getByRole('link', { name: '查看奖励' }).click()
  await page.waitForURL('**#/member?tab=invite')
  await page.getByRole('heading', { name: '邀请用户', exact: true }).waitFor()
  await page.waitForFunction(() => !!document.querySelector('.share-link')?.textContent.includes('SMYY-VZZ4M6'))
  assert.ok(apiCalls.some(path => path.endsWith('/invite/list')))
  assert.deepEqual(errors, [])
  console.log('PASS smoke: invite prompt and updated wording, current-site clipboard link, mobile layout, direct invite tab, generator idempotence')
  console.log('Screenshots:', out)
} finally {
  await browser?.close()
  await server.close()
}
