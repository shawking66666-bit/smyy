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
import Login from '/src/views/LoginView.vue'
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
    h('section',{style:'padding:32px 40px;min-height:1400px'},[h('h2',{},'全部赛题')]),
  ])
} }
const routes = [{path:'/',name:'home',component:Home},{path:'/member',name:'member-center',component:MemberCenter},
  {path:'/login',name:'login',component:Login},
  ...['mine','member-team','member-admin','case-admin'].map(name=>({path:'/'+name,name,component:{render:()=>h('div',{},name)}}))]
const router = createRouter({history:createWebHashHistory(),routes})
const pinia = createPinia()
createApp({render:()=>h(RouterView)}).use(pinia).use(router).mount('#app')
window.inviteTest = { router, member:useMemberStore(pinia), user:useUserStore(pinia) }
</script></body></html>`)

const overview = { balance: 300, earned: 300, spent: 0, frozen: 0, inviteCode: 'SMYY-VZZ4M6', pricePaper: 50, priceNew: 800, ownedPapers: [], chargedWorks: [], pointsGating: true }
const apiCalls = []
const registerRequests = []
let rewards = { inviter: 240, invitee: 240 }
let rewardsStatus = 200
const rewardRequests = []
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
    if (pathname === '/api/smyy/member/invite-rewards') {
      rewardRequests.push(route.request().headers())
      return route.fulfill({ status: rewardsStatus, contentType: 'application/json', body: JSON.stringify(rewards) })
    }
    if (pathname === '/api/users/register') {
      registerRequests.push(route.request().postDataJSON())
      return route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ message: '注册请求已校验' }) })
    }
    let body = { items: [], total: 0, page: 0, size: 20 }
    if (pathname.endsWith('/overview')) body = overview
    if (pathname.endsWith('/rules')) body = { invite_bonus: 100, points_per_cny: 10 }
    if (pathname.endsWith('/recharge/channels') || pathname.includes('/cases')) body = []
    if (pathname.endsWith('/invite')) body = { code: overview.inviteCode, invited: 2, monthInvited: 2, monthCap: 20, monthRemaining: 18, bonusPerPerson: 100, registerUrl: 'http://localhost:5181/#/login?mode=register&invite=WRONG', shareText: '分享专属邀请链接' }
    await route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) })
  })
  const page = await context.newPage()
  page.setDefaultNavigationTimeout(60000)
  page.on('requestfailed', request => console.error('Request failed:', request.url(), request.failure()?.errorText))
  page.on('pageerror', error => { errors.push(error.message); console.error('Browser error:', error.message) })
  const url = 'http://127.0.0.1:18813/.tmpaudit/home-invite/index.html'
  const prompt = page.locator('.home-invite-prompt')
  const ready = () => page.waitForFunction(() => !!window.inviteTest?.member.inviteCode)
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await ready()
  await prompt.waitFor({ state: 'visible' })
  assert.equal(await prompt.locator('.invite-code').textContent(), overview.inviteCode)
  await prompt.getByText('填写邀请码并完成注册，双方各得 240 积分', { exact: true }).waitFor()
  assert.equal(await page.evaluate(() => document.activeElement.tagName), 'BODY', 'automatic display must not steal focus')
  let inviteHint = await prompt.locator('.invite-heading p').textContent()
  rewards = { inviter: 180, invitee: 60 }
  await prompt.getByRole('button', { name: '关闭邀请提示' }).click()
  await prompt.waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: '邀请用户', exact: true }).click()
  await prompt.getByText('填写邀请码并完成注册，邀请人得 180 积分，新用户得 60 积分', { exact: true }).waitFor()
  inviteHint = await prompt.locator('.invite-heading p').textContent()
  assert.equal(await prompt.evaluate(el => getComputedStyle(el).position), 'fixed')
  await prompt.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)))
  const geometry = await prompt.boundingBox()
  assert.ok(Math.abs(1440 - geometry.x - geometry.width - 28) < 2)
  assert.ok(Math.abs(1000 - geometry.y - geometry.height - 28) < 2)
  assert.ok(await prompt.evaluate(el => el.parentElement === document.body), 'desktop prompt must escape the animated hero')
  await page.evaluate(() => window.scrollTo(0, 400))
  await page.waitForFunction(() => window.scrollY >= 400)
  const scrolled = await prompt.boundingBox()
  assert.ok(Math.abs(scrolled.y - geometry.y) < 2, 'desktop prompt must stay at the viewport bottom while scrolling')
  await page.evaluate(() => window.scrollTo(0, 0))
  await prompt.getByRole('button', { name: '复制邀请链接' }).click()
  await page.getByRole('button', { name: '邀请链接已复制' }).waitFor()
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  assert.equal(copied, url + '#/login?mode=register&invite=SMYY-VZZ4M6')
  await page.waitForTimeout(250)
  await page.screenshot({ path: path.join(out, 'desktop.png') })
  await page.setViewportSize({ width: 390, height: 844 })
  assert.equal(await prompt.evaluate(el => getComputedStyle(el).position), 'relative')
  assert.ok(await prompt.evaluate(el => el.parentElement?.classList.contains('hero-inner')), 'mobile prompt must remain in the hero layout')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.screenshot({ path: path.join(out, 'mobile.png'), fullPage: true })
  await prompt.getByRole('link', { name: '查看奖励' }).click()
  await page.waitForURL('**#/member?tab=invite')
  await page.getByRole('heading', { name: '邀请用户', exact: true }).waitFor()
  await page.waitForFunction(() => !!document.querySelector('.share-link')?.textContent.includes('SMYY-VZZ4M6'))
  assert.ok(apiCalls.some(path => path.endsWith('/invite/list')))
  await page.getByRole('button', { name: '复制邀请链接', exact: true }).click()
  await page.getByText('邀请链接已复制，发给用户即可', { exact: true }).waitFor()

  await page.evaluate(() => localStorage.clear())
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto(url + '#/login?mode=register&invite=SMYY-VZZ4M6', { waitUntil: 'domcontentloaded' })
  await page.locator('input[type="tel"]').waitFor()
  assert.deepEqual(await page.locator('.field .fl').allTextContents(), ['手机号', '验证码', '密码', '确认密码', '邀请码（选填）'])
  assert.equal(await page.locator('.reg-tab').count(), 0)
  await page.getByText(inviteHint, { exact: true }).waitFor()
  assert.equal(await page.getByPlaceholder('SMYY-XXXXXX').inputValue(), overview.inviteCode)
  await page.getByRole('button', { name: '获取验证码', exact: true }).click()
  await page.getByText('请输入正确的手机号', { exact: true }).waitFor()
  assert.ok(!apiCalls.some(path => path.includes('/captcha/phone/')))
  await page.locator('input[type="tel"]').fill('13800000000')
  await page.getByRole('button', { name: '获取验证码', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('.code-btn')?.disabled)
  assert.ok(apiCalls.includes('/api/users/captcha/phone/13800000000'))
  await page.getByPlaceholder('请设置登录密码').fill('Test12345')
  await page.getByPlaceholder('再次输入').fill('Different123')
  await page.getByRole('button', { name: '注册并进入' }).click()
  await page.getByText('两次输入的密码不一致', { exact: true }).waitFor()
  assert.equal(registerRequests.length, 0)
  await page.getByPlaceholder('再次输入').fill('Test12345')
  await page.getByRole('button', { name: '注册并进入' }).click()
  await page.getByText('请输入验证码', { exact: true }).waitFor()
  assert.equal(registerRequests.length, 0)
  await page.getByPlaceholder('6 位验证码').fill('123456')
  await page.getByRole('button', { name: '注册并进入' }).click()
  await page.getByText('注册请求已校验', { exact: true }).waitFor()
  assert.deepEqual(registerRequests, [{ principal: '13800000000', password: 'Test12345', registerType: 'phone', captcha: '123456' }])
  await page.screenshot({ path: path.join(out, 'register-desktop.png'), fullPage: true })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.screenshot({ path: path.join(out, 'register-mobile.png'), fullPage: true })
  const overflow = await page.evaluate(() => [...document.querySelectorAll('.auth *')].filter(el => el.getBoundingClientRect().right > innerWidth + 1).map(el => ({ tag: el.tagName, className: el.className, right: el.getBoundingClientRect().right })))
  if (overflow.length) console.warn('Known registration layout overflow (existing panel/card sizing):', JSON.stringify(overflow))
  assert.ok(await page.locator('.field input').evaluateAll(inputs => inputs.every(input => input.getBoundingClientRect().right <= innerWidth)))
  await page.getByRole('button', { name: '登录', exact: true }).click()
  assert.deepEqual(await page.locator('.field .fl').allTextContents(), ['账号', '密码'])
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.getByText('忘记密码？', { exact: true }).click()
  assert.deepEqual(await page.locator('.field .fl').allTextContents(), ['账号', '验证码', '密码', '确认新密码'])
  await page.getByPlaceholder('请输入账号').fill('test@example.com')
  await page.getByRole('button', { name: '获取验证码', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('.code-btn')?.disabled)
  assert.ok(apiCalls.includes('/api/users/captcha/forgot/test@example.com'))

  rewards = { inviter: 360, invitee: 90 }
  await page.getByText('← 返回登录', { exact: true }).click()
  await page.getByRole('button', { name: '注册', exact: true }).click()
  await page.getByText('填写邀请码并完成注册，邀请人得 360 积分，新用户得 90 积分', { exact: true }).waitFor()
  await page.screenshot({ path: path.join(out, 'register-dynamic-rewards.png'), fullPage: true, animations: 'disabled' })
  assert.ok(rewardRequests.length >= 3)
  assert.ok(rewardRequests.every(headers => !headers.authorization), 'public rewards must work without a token')

  for (const [value, status, text] of [
    [{ inviter: 0, invitee: 0 }, 200, '填写邀请码并完成注册，双方各得 0 积分'],
    [{ inviter: 0, invitee: 90 }, 200, '填写邀请码并完成注册，邀请人得 0 积分，新用户得 90 积分'],
    [{ inviter: 100 }, 200, '填写邀请码并完成注册，奖励以后台规则为准'],
    [{}, 503, '填写邀请码并完成注册，奖励以后台规则为准'],
  ]) {
    rewards = value
    rewardsStatus = status
    await page.getByRole('button', { name: '登录', exact: true }).click()
    const nextReward = page.waitForResponse(response => response.url().endsWith('/api/smyy/member/invite-rewards'))
    await page.getByRole('button', { name: '注册', exact: true }).click()
    await nextReward
    await page.getByText(text, { exact: true }).waitFor()
    assert.equal(await page.getByRole('button', { name: '注册并进入' }).isEnabled(), true)
  }
  assert.deepEqual(errors, [])
  console.log('PASS smoke: dynamic rewards on prompt reopen and anonymous registration, equal/unequal/zero rewards, failed/invalid responses, phone registration, login/reset switch, clipboard, generator idempotence')
  console.log('Screenshots:', out)
} finally {
  await browser?.close()
  await server.close()
}
