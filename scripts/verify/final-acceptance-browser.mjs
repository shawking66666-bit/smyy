import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { homedir } from 'node:os'
import { createRequire } from 'node:module'

const require = createRequire(path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/package.json'))
const { chromium } = require('playwright')

const base = process.argv[2] || 'http://127.0.0.1:5196'
const out = path.resolve('.artifacts/verify/final-acceptance')
fs.mkdirSync(out, { recursive: true })

const caseCard = {
  id: 'p3',
  protoId: 'p3',
  slug: 'microgrid-power-control',
  title: '微网与外部电网的电力调控策略',
  tag: '2026 · 国赛 C 题',
  category: '国赛',
  year: '2026',
  problemType: '优化',
  problemCode: 'C',
  summary: '用于全站视觉验收的示例案例',
  coverImage: null,
  pinned: true,
  viewCount: 12,
  source: 'OUTSOURCED',
  status: 'PUBLISHED',
  hasVideo: false,
  hasGuide: true,
  hasAnimation: false,
  hasCode: false,
  hasResult: false,
  hasReplay: false,
  version: 1,
  createdAt: '2026-11-27T00:00:00Z',
  updatedAt: '2026-11-27T00:00:00Z',
}
const caseDetail = {
  ...caseCard,
  guideHtml: '<h2>问题背景</h2><p>微网需要在新能源波动与外部电网约束之间保持稳定。本页使用示例正文检查标题、段落、表格和长内容的阅读体验。</p><h3>任务</h3><table><thead><tr><th>指标</th><th>目标</th></tr></thead><tbody><tr><td>运行成本</td><td>最小化</td></tr><tr><td>供电可靠性</td><td>保持稳定</td></tr></tbody></table><p>验收正文不包含实验结论，只检查页面排版与交互。</p>',
  animationHtml: '',
  animationSegmentsJson: null,
  codeText: '',
  resultHtml: '',
  replayHtml: '',
  guideFileName: 'guide.html',
  guideFilesJson: null,
  animationFileName: null,
  codeFileName: null,
  codeFilesJson: '[]',
  resultFileName: null,
  resultFilesJson: '[]',
  replayFileName: null,
  attachmentFilesJson: '[]',
}

const user = {
  userId: 'final-acceptance-probe',
  username: 'acceptance',
  name: '验收用户',
  role: 'admin',
  permissions: [
    'admin:access',
    'case:menu', 'case:create', 'case:update', 'case:delete', 'case:pin',
    'case:cover:upload', 'case:cover:generate', 'case:dict:update',
    'member:menu', 'member:paper:unlock', 'member:work:charge',
    'member:recharge:apply', 'member:invite:bind', 'member:commission:withdraw',
    'team:menu', 'team:join', 'team:allocate', 'team:allocate:average',
    'team:member:remove', 'team:quota:apply',
    'member:ledger:view', 'member:ledger:grant', 'member:rule:view', 'member:rule:update',
    'member:invite:view', 'member:commission:view', 'member:recharge:view',
    'member:recharge:review', 'member:team:view', 'member:team:create',
    'member:team:review', 'member:log:view',
    'achievement:menu', 'achievement:delete', 'achievement:deleted:view',
    'sandbox:menu', 'sandbox:run', 'sandbox:interrupt', 'sandbox:reset', 'sandbox:workspace',
  ],
}

const token = `header.${Buffer.from(JSON.stringify({ sub: user.userId, exp: 4_000_000_000 })).toString('base64url')}.signature`
const member = {
  id: 'member-1',
  userId: user.userId,
  name: '验收用户',
  studentNo: '20260001',
  role: 'team_admin',
  quota: 1000,
  used: 100,
  remaining: 900,
}
const emptyPage = { items: [], total: 0, page: 0, size: 20 }
const rules = {
  points_per_cny: 10,
  price_paper: 50,
  price_new: 800,
  recharge_min: 1,
  first_charge_commission: 20,
  repeat_commission_rate: 6,
  commission_unfreeze_days: 7,
}
const adminMember = '/api/smyy/admin/member'
const team = {
  id: 'team-1',
  name: '数学建模团队',
  inviteCode: 'TEAM-ACCEPT',
  adminUserId: user.userId,
  mode: 'leader',
  term: '2026 秋季',
  me: member,
  members: [member, { ...member, id: 'member-2', userId: 'member-2', name: '示例成员', role: 'member', quota: 500, used: 50, remaining: 450 }],
  pool: 1000,
  quotaTotal: 2000,
  quotaUsed: 100,
  allocated: 900,
}
const sessions = [{
  sessionId: 'main-acceptance-probe',
  summary: '用于全站验收的会话',
  updatedAt: '2026-11-27T00:00:00Z',
  archivedAt: null,
  title: '微网与外部电网的电力调控策略',
}]

function fixtureFor(pathname) {
  if (/\/(?:me|login|refresh)$/.test(pathname)) {
    return { ...user, accessToken: token, refreshToken: 'acceptance', oauthAccessToken: 'oauth-acceptance' }
  }
  if (pathname.endsWith('/overview')) {
    return {
      balance: 1000,
      earned: 1000,
      spent: 0,
      frozen: 0,
      inviteCode: 'ACCEPT',
      pricePaper: 50,
      priceNew: 800,
      ownedPapers: ['p3'],
      chargedWorks: [],
      pointsGating: true,
    }
  }
  if (pathname === '/api/smyy/cases' || pathname === '/api/smyy/admin/cases') {
    return { items: [caseCard], total: 1 }
  }
  if (pathname === '/api/smyy/cases/paged' || pathname === '/api/smyy/cases/featured') {
    return { items: [caseCard], total: 1, page: 1, size: 20 }
  }
  if (pathname === '/api/smyy/cases/titles') return { p3: caseCard.title }
  if (/^\/api\/smyy\/cases\/p\d+$/.test(pathname)) return caseDetail
  if (pathname === '/api/smyy/case-dicts') {
    return {
      categories: ['国赛', '美赛'],
      problemTypes: ['优化', '统计'],
      problemCodes: ['A', 'B', 'C'],
      yearMin: 1985,
      yearMax: 2026,
    }
  }
  if (pathname.endsWith('/cover-available')) return { available: false, hint: '验收 fixture 未启用生图' }
  if (pathname === `${adminMember}/summary`) {
    return {
      totalGranted: 1000,
      totalSpent: 0,
      pending: 1000,
      manualOps: 0,
      monthInvited: 0,
      inviteGranted: 0,
      blockedInvites: 0,
      pendingInvites: 0,
      pendingApplications: 0,
      commissionCount: 0,
    }
  }
  if (pathname === `${adminMember}/rules`) {
    return Object.entries(rules).map(([key, value]) => ({
      key,
      label: key,
      value,
      min: 0,
      max: 100000,
      remark: null,
      updatedBy: null,
      updatedAt: null,
    }))
  }
  if (pathname === '/api/smyy/member/rules') return rules
  if (pathname === '/api/smyy/member/team') return team
  if (pathname === '/api/smyy/member/team/applications') return []
  if (pathname === '/api/smyy/member/invite') {
    return {
      code: 'ACCEPT',
      invited: 0,
      monthInvited: 0,
      monthCap: 10,
      monthRemaining: 10,
      bonusPerPerson: 100,
      registerUrl: `${base}/#/login?mode=register&invite=ACCEPT`,
      shareText: '',
    }
  }
  if (pathname === '/api/smyy/member/commission') {
    return {
      able: 0,
      frozen: 0,
      paid: 0,
      withdrawTimesThisMonth: 0,
      withdrawMonthLimit: 2,
      withdrawMin: 10,
      records: [],
    }
  }
  if (pathname === '/api/smyy/member/invite-rewards') return { inviter: 100, invitee: 100 }
  if (pathname === '/api/smyy/member/recharge/channels') return []
  if (pathname === `${adminMember}/teams`) return [{
    id: team.id,
    name: team.name,
    inviteCode: team.inviteCode,
    quotaTotal: team.quotaTotal,
    pool: team.pool,
    quotaUsed: team.quotaUsed,
    adminUserId: user.userId,
    adminName: user.username,
  }]
  if (pathname === `${adminMember}/team-applications`) return []
  if (pathname === `${adminMember}/rules/logs`) return emptyPage
  if ([
    `${adminMember}/ledger`,
    `${adminMember}/invites`,
    `${adminMember}/commissions`,
    `${adminMember}/logs`,
    `${adminMember}/recharge-orders`,
    '/api/smyy/member/ledger',
    '/api/smyy/member/invite/list',
    '/api/smyy/member/recharge/orders',
  ].includes(pathname)) return emptyPage
  if (pathname === '/api/smyy/achievements/saved') return []
  if (/^\/api\/agents\/[^/]+\/sessions$/.test(pathname)) return sessions
  if (pathname.endsWith('/transcript')) return { messages: [], total: 0, stale: false, running: false }
  if (pathname.endsWith('/progress')) return { phase: 'IDLE', nextAction: 'IDLE', progressLine: '等待你的指令' }
  if (pathname.endsWith('/form-interrupts') || pathname.endsWith('/live-interrupts')) return []
  if (pathname.endsWith('/attachments')) return { items: [], total: 0 }
  if (pathname.endsWith('/artifacts')) return []
  if (pathname.endsWith('/extensions')) return { entries: [] }
  if (pathname.endsWith('/run-status')) return { running: false, pendingWork: false }
  if (pathname === '/api/smyy/sandbox/config') {
    return {
      engine: 'pyodide',
      kernelSpec: '',
      gatewayUrl: '',
      jupyterReachable: false,
      restoresSavedOutputs: true,
      reason: 'fixture',
    }
  }
  if (/^\/api\/smyy\/sandbox\/[^/]+\/workspace$/.test(pathname)) {
    return { protoId: 'acceptance-probe', files: [], count: 0, totalBytes: 0 }
  }
  if (pathname.endsWith('/notifications') || pathname.endsWith('/notify/stream')) return { items: [] }
  return {}
}

const checks = [
  { path: '/', label: '首页', ready: '#view-home.on #grid .gcard' },
  { path: '/p/p3', label: '案例详情', ready: '#view-detail.on #d-title' },
  { path: '/work', label: '演易工作台', ready: '#view-work.on' },
  { path: '/mine', label: '我的成果', ready: '#view-mine.on .mine.achievement-library' },
  { path: '/member', label: '积分中心', ready: '.member-page h1' },
  { path: '/member/team', label: '团队额度', ready: '.team-page h1' },
  { path: '/member/admin', label: '会员管理', ready: '.admin-page h1' },
  { path: '/case-admin', label: '案例管理', ready: '.case-admin h1' },
  { path: '/sandbox/artifacts/acceptance-probe', label: '沙箱产物', ready: '.art-view' },
  { path: '/sandbox/editor/acceptance-probe', label: '沙箱编辑器', ready: '.editor-view' },
  { path: '/sandbox/work/acceptance-probe', label: '沙箱工作台', ready: '.workbench' },
]

const titleSelectors = {
  '/': '#view-home.on h1',
  '/p/p3': '#view-detail.on #d-title',
  '/work': '#view-work.on #w-title',
  '/mine': '#view-mine.on h1',
  '/member': '.member-page h1',
  '/member/team': '.team-page h1',
  '/member/admin': '.admin-page h1',
  '/case-admin': '.case-admin h1',
  '/sandbox/artifacts/acceptance-probe': '.art-view h1',
}

const results = []
const writes = []
const caseGets = []
const pageErrors = []
let browser
let page

function record(name, ok, detail) {
  results.push({ name, ok: !!ok, ...(detail === undefined ? {} : { detail }) })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}`)
}

async function waitForReady(selector) {
  await page.locator(selector).first().waitFor({ state: 'visible' })
  await page.waitForFunction(() => document.readyState === 'complete')
  await page.waitForTimeout(100)
}

async function screenshot(name) {
  await page.screenshot({ path: path.join(out, `${name}.png`), fullPage: false })
}

async function focusStyle(locator) {
  await locator.focus()
  return locator.evaluate((el) => {
    const style = getComputedStyle(el)
    return {
      focused: document.activeElement === el,
      focusVisible: el.matches(':focus-visible'),
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth,
      boxShadow: style.boxShadow,
    }
  })
}

async function assertTitleFocus(selector, name) {
  try {
    await page.waitForFunction(
      target => document.activeElement?.matches(target),
      selector,
      { timeout: 2000 },
    )
    const focus = await page.locator(selector).evaluate((el) => {
      const style = getComputedStyle(el)
      return {
        focused: document.activeElement === el,
        focusVisible: el.matches(':focus-visible'),
        outlineStyle: style.outlineStyle,
        outlineWidth: style.outlineWidth,
        boxShadow: style.boxShadow,
      }
    })
    record(name, focus.focused && focus.outlineStyle === 'none', focus)
  } catch (error) {
    const actual = await page.evaluate(() => {
      const active = document.activeElement
      return {
        tag: active?.tagName || '',
        id: active?.id || '',
        className: active?.className || '',
      }
    })
    record(name, false, { ...actual, waitError: error.message })
  }
}

async function keyboardFocusStyle() {
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  })
  await page.keyboard.press('Tab')
  return page.evaluate(() => {
    const el = document.activeElement
    if (!(el instanceof HTMLElement)) return { focused: false }
    const style = getComputedStyle(el)
    return {
      focused: true,
      focusVisible: el.matches(':focus-visible'),
      tag: el.tagName,
      className: el.className,
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth,
      boxShadow: style.boxShadow,
    }
  })
}

try {
  browser = await chromium.launch({
    executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    headless: true,
  })
  const context = await browser.newContext()
  context.setDefaultTimeout(60000)
  await context.addInitScript(({ user, token }) => {
    localStorage.setItem('smyy:user', JSON.stringify(user))
    localStorage.setItem('access_token', token)
    localStorage.setItem('refresh_token', 'acceptance')
    localStorage.setItem('agent_access_token', token)
    localStorage.setItem('agent_refresh_token', 'acceptance')
    localStorage.setItem('user_id', user.userId)
    localStorage.setItem('agent_user_id', user.userId)
    localStorage.setItem('user_info', JSON.stringify(user))
    localStorage.setItem('oauth_access_token', 'oauth-acceptance')
    localStorage.setItem('smyy.problem_run_map', JSON.stringify({ 'acceptance-probe': 'run-acceptance-probe' }))
    localStorage.setItem('smyy.current_problem', 'acceptance-probe')
  }, { user, token })

  await context.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const pathname = url.pathname
    if (!pathname.startsWith('/api/') && !pathname.startsWith('/agent-auth/') && !pathname.startsWith('/agui/')) {
      await route.continue()
      return
    }
    const method = request.method().toUpperCase()
    if (method === 'GET' && pathname.startsWith('/api/smyy/cases')) caseGets.push(url.pathname + url.search)
    if (method !== 'GET') {
      writes.push(`${method} ${pathname}`)
      if (method === 'POST' && /^\/api\/smyy\/cases\/[^/]+\/view$/.test(pathname)) {
        await route.fulfill({ json: { protoId: 'p3', views: 13 } })
      } else {
        await route.fulfill({ json: { ok: true } })
      }
      return
    }
    await route.fulfill({ json: fixtureFor(pathname) })
  })

  page = await context.newPage()
  page.on('pageerror', error => {
    pageErrors.push(error.message)
    console.error(error.message)
  })

  await page.goto(`${base}/#/`)
  await waitForReady('#view-home.on #grid .gcard')
  const taskScope = await page.evaluate(async () => {
    const scopeModule = await import('/src/stores/taskScope.ts')
    return scopeModule.readTaskScope()
  })
  assert.ok(taskScope, '验收账号必须能建立工作台任务分区')
  const now = Date.now()
  const task = {
    id: 't-final-acceptance',
    scope: taskScope,
    title: caseCard.title,
    displayTitle: caseCard.title,
    displayTitleSource: 'manual',
    protoId: caseCard.protoId,
    fromDetail: true,
    createdAt: now,
    updatedAt: now,
    stage: '',
    commandPhase: '题目分析',
    step: 0,
    stream: '',
    rail: '',
    caseId: '',
    threadId: '',
    paused: false,
    paperNames: [],
  }
  await page.evaluate(({ scope, value }) => {
    localStorage.setItem(
      `smyy.work.tasks.${scope.key}`,
      JSON.stringify({ v: 2, currentId: value.id, items: [value] }),
    )
  }, { scope: taskScope, value: task })
  await page.reload()
  await waitForReady('#view-home.on #grid .gcard')

  for (const viewport of [
    { name: 'desktop', width: 1440, height: 1000, reduced: false },
    { name: 'tablet', width: 768, height: 1024, reduced: false },
    { name: 'mobile', width: 390, height: 844, reduced: false },
    { name: 'reduced', width: 768, height: 1024, reduced: true },
  ]) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height })
    await page.emulateMedia({ reducedMotion: viewport.reduced ? 'reduce' : 'no-preference' })
    await page.goto(`${base}/#/login?mode=forgot`)
    await waitForReady('.auth .card')
    await page.goto(`${base}/#/`)
    await waitForReady('#view-home.on #grid .gcard')

    for (const item of checks) {
      const beforeErrors = pageErrors.length
      try {
        if (page.url().endsWith(`/#${item.path}`)) {
          await page.goto(`${base}/#/login?mode=forgot`)
          await waitForReady('.auth .card')
        }
        await page.goto(`${base}/#${item.path}`)
        await waitForReady(item.ready)
        const metrics = await page.evaluate(() => {
          const visibleViews = [...document.querySelectorAll('.view.on')].filter(el => el.getClientRects().length)
          const isSandbox = location.hash.startsWith('#/sandbox/')
          const overflow = document.documentElement.scrollWidth - innerWidth
          return {
            overflow,
            overflowing: overflow > 1
              ? [...document.querySelectorAll('body *')].flatMap(el => {
                  const rect = el.getBoundingClientRect()
                  if (!rect.width || !rect.height || rect.right <= innerWidth + 1) return []
                  return [{
                    tag: el.tagName,
                    id: el.id,
                    className: typeof el.className === 'string' ? el.className : '',
                    right: Math.round(rect.right * 10) / 10,
                    width: Math.round(rect.width * 10) / 10,
                  }]
                }).slice(0, 20)
              : [],
            bodyText: document.body.innerText.trim().length,
            visibleViews: visibleViews.length,
            prototypeStyles: document.querySelectorAll('[data-smyy="prototype-css"]').length,
            sandboxShell: !!document.querySelector('.app-shell'),
            isSandbox,
          }
        })
        const layoutOk = metrics.overflow <= 1
          && metrics.bodyText > 20
          && pageErrors.length === beforeErrors
          && metrics.sandboxShell === metrics.isSandbox
        record(`${viewport.name} ${item.label} 布局与运行`, layoutOk, {
          ...metrics,
          newPageErrors: pageErrors.slice(beforeErrors),
        })

        const visibleErrors = await page.evaluate(() =>
          [...document.querySelectorAll('.notice.error, .err, [role="alert"], .panel-empty.error')]
            .flatMap((el) => {
              const style = getComputedStyle(el)
              const rect = el.getBoundingClientRect()
              const text = (el.textContent || '').trim()
              if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0
                || !rect.width || !rect.height || !text) return []
              return [{ tag: el.tagName, className: String(el.className || ''), text: text.slice(0, 160) }]
            }),
        )
        record(`${viewport.name} ${item.label} 无可见错误`, visibleErrors.length === 0, visibleErrors)

        if (item.path === '/' || item.path === '/p/p3' || item.path === '/work' || item.path === '/mine') {
          record(`${viewport.name} ${item.label} 唯一视图与样式`, metrics.visibleViews === 1
            && metrics.prototypeStyles === 1, {
            visibleViews: metrics.visibleViews,
            prototypeStyles: metrics.prototypeStyles,
          })
        }

        const headingSelector = titleSelectors[item.path]
        if (headingSelector) {
          await assertTitleFocus(headingSelector, `${viewport.name} ${item.label} 标题定位无整块焦点框`)
        }

        if (viewport.reduced && (item.path === '/' || item.path === '/p/p3' || item.path === '/work')) {
          const finalOpacity = await page.locator(item.path === '/p/p3' ? '#view-detail.on' : item.path === '/work' ? '#view-work.on' : '#view-home.on').evaluate(el => getComputedStyle(el).opacity)
          record('reduced 活动视图最终可见', finalOpacity === '1', { opacity: finalOpacity })
        }

        await screenshot(`${viewport.name}-${item.path.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'home'}`)
      } catch (error) {
        record(`${viewport.name} ${item.label} 可加载`, false, error.stack)
        await screenshot(`${viewport.name}-${item.path.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'home'}-failure`).catch(() => {})
      }
    }
  }

  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.emulateMedia({ reducedMotion: 'no-preference' })

  await page.goto(`${base}/#/login?mode=forgot`)
  await waitForReady('.auth .card')
  const loginInput = page.locator('.auth input').first()
  const loginFocus = await focusStyle(loginInput)
  const loginOverflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  record('登录页布局与输入焦点', loginOverflow <= 1 && loginFocus.focused
    && loginFocus.focusVisible && (loginFocus.outlineStyle !== 'none' || loginFocus.boxShadow !== 'none'), {
    overflow: loginOverflow,
    ...loginFocus,
  })
  await screenshot('desktop-login')

  await page.goto(`${base}/#/`)
  await waitForReady('#view-home.on #grid .gcard')
  await page.locator('#grid .gcard').first().click()
  await waitForReady('#view-detail.on #d-title')
  await page.waitForFunction(() => document.activeElement?.id === 'd-title')
  const detailFocus = await page.locator('#d-title').evaluate(el => ({
    active: document.activeElement === el,
    outlineStyle: getComputedStyle(el).outlineStyle,
    title: el.textContent.trim(),
    path: location.hash,
  }))
  record('首页卡片进入详情并保留标题定位', detailFocus.active
    && detailFocus.outlineStyle === 'none' && detailFocus.path === '#/p/p3', detailFocus)

  await page.goto(`${base}/#/`)
  await waitForReady('#view-home.on #grid .gcard')
  const navFocus = await keyboardFocusStyle()
  record('键盘操作控件显示焦点', navFocus.focused && navFocus.focusVisible
    && (navFocus.outlineStyle !== 'none' || navFocus.boxShadow !== 'none'), navFocus)

  record('验收期间无页面脚本异常', pageErrors.length === 0, pageErrors)
  record('首页按页取案例且不再请求旧全量列表',
    caseGets.some(path => path.startsWith('/api/smyy/cases/paged?'))
      && caseGets.some(path => path.startsWith('/api/smyy/cases/featured?'))
      && !caseGets.some(path => path === '/api/smyy/cases'), caseGets)
  const unexpectedWrites = writes.filter(item => !/^POST \/api\/smyy\/cases\/p\d+\/view$/.test(item))
  record('验收仅产生预期浏览计数写入', unexpectedWrites.length === 0, { writes, unexpectedWrites })
} catch (error) {
  record('验收流程执行完成', false, error.stack)
  if (page) await page.screenshot({ path: path.join(out, 'failure.png'), fullPage: true }).catch(() => {})
} finally {
  fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(results, null, 2))
  await browser?.close()
}

const failures = results.filter(result => !result.ok)
assert.deepEqual(failures, [], `Final acceptance failures: ${failures.map(item => item.name).join(', ')}`)
