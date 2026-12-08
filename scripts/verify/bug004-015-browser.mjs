import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { createServer } from 'vite'

const require = createRequire(path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/package.json'))
const { chromium } = require('playwright')
const out = path.resolve(import.meta.dirname, '../../.artifacts/verify/bug004-015')
fs.mkdirSync(out, { recursive: true })
process.env.VITE_AUTH_MODE = 'mock'
process.env.VITE_WORKBENCH_PLATFORM_ID = 'browser-qa'

const server = await createServer({ server: { host: '127.0.0.1', port: 5198, strictPort: true, open: false, hmr: false } })
await server.listen()
const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true })
const requests = []
const pageErrors = []
const gateInput = { title: '确认问题一的模型', submitLabel: '确定并生成完整分析', pages: [{ items: [{ key: 'k', label: '口径', kind: 'text', required: false }] }] }
const pendingMessage = { id: 'msg-a1', role: 'assistant', content: [{ type: 'tool_call', id: 'call_gate_1', name: 'ui_form_advanced', input: gateInput }] }
const nextGateInput = { title: '确认问题二的模型', submitLabel: '确定', pages: [{ items: [{ key: 'm', label: '模型', kind: 'text', required: false }] }] }
const nextMessage = { id: 'msg-a2', role: 'assistant', content: [{ type: 'tool_call', id: 'call_gate_2', name: 'ui_form_advanced', input: nextGateInput }] }
let gateMode = 0
let runCount = 0
let page
try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  page = await context.newPage()
  page.on('pageerror', error => pageErrors.push(error.message))
  page.on('request', request => { if (/\/(?:api|agui|agent-auth)\//.test(request.url())) requests.push(request.method() + ' ' + new URL(request.url()).pathname) })
  await page.addInitScript(() => {
    localStorage.setItem('smyy:user', JSON.stringify({ username: 'browser-qa', name: '浏览器验收' }))
  })
  await page.route('**/*', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const name = url.pathname
    if (!name.startsWith('/api/') && !name.startsWith('/agui/') && !name.startsWith('/agent-auth/')) return route.continue()
    if (name.includes('/run-status')) return route.fulfill({ json: { running: true, backgroundBusy: false, backgroundTasks: [], sealed: false, externalState: { state: 'RUNNING' } }, headers: { Date: 'Mon, 01 Dec 2025 00:00:15 GMT' } })
    if (name.includes('/transcript')) return route.fulfill({ json: { messages: gateMode === 2 ? [pendingMessage, nextMessage] : gateMode === 1 ? [pendingMessage] : [], running: false } })
    if (name.includes('/progress')) return route.fulfill({ json: { nextAction: 'CONTINUE' } })
    if (name.includes('/live-interrupts')) return route.fulfill({ json: gateMode === 2 ? ['reply:call_gate_1', 'reply:call_gate_2'] : gateMode === 1 ? ['reply:call_gate_1'] : [] })
    if (name.endsWith('/form-interrupts')) return route.fulfill({ json: gateMode === 2
      ? [{ interruptId: 'reply:call_gate_2', toolCallId: 'call_gate_2', toolName: 'ui_form_advanced', toolInput: JSON.stringify(nextGateInput) }]
      : gateMode === 1
        ? [{ interruptId: 'reply:call_gate_1', toolCallId: 'call_gate_1', toolName: 'ui_form_advanced', toolInput: JSON.stringify(gateInput) }]
        : [] })
    if (name.includes('/form-interrupts/')) return route.fulfill({ status: 204, body: '' })
    if (name === '/api/agui-events') {
      if (url.searchParams.get('latest') === 'true') return route.fulfill({ json: { sessionId: 'browser-session', latest: true, lastRunStartSequence: 1, nextAfterSequence: 2 } })
      const after = Number(url.searchParams.get('afterSequence'))
      const event = after === 0
        ? { eventSequence: 1, eventType: 'RUN_STARTED', recordedAt: '2025-12-01T00:00:00Z', payload: { type: 'RUN_STARTED' } }
        : after === 1
          ? { eventSequence: 2, eventType: 'RUN_FINISHED', recordedAt: '2025-12-01T00:00:10Z', payload: { type: 'RUN_FINISHED' } }
          : null
      return route.fulfill({ json: { sessionId: 'browser-session', count: event ? 1 : 0, nextAfterSequence: event?.eventSequence ?? after, events: event ? [event] : [] } })
    }
    if (name.includes('/artifacts')) return route.fulfill({ json: [] })
    if (name.includes('/extensions')) return route.fulfill({ status: 404, json: { message: 'none' } })
    if (name.startsWith('/agui/run/')) {
      runCount++
      return route.fulfill({ contentType: 'text/event-stream', body: [
        { type: 'RUN_STARTED', runId: 'browser-run' },
        { type: 'TEXT_MESSAGE_CONTENT', messageId: 'reply-browser', delta: '已收到新消息' },
        { type: 'RUN_FINISHED', outcome: { type: 'success' } },
      ].map(event => `data: ${JSON.stringify(event)}\n\n`).join('') })
    }
    if (name.endsWith('/notify/stream')) return route.fulfill({ contentType: 'text/event-stream', body: '' })
    return route.fulfill({ json: {} })
  })
  const base = 'http://127.0.0.1:5198'
  await page.goto(base + '/#/work', { waitUntil: 'domcontentloaded', timeout: 90_000 })
  const scope = await page.evaluate(async () => {
    const { refreshTaskScope, taskScope } = await import('/src/stores/taskScope.ts')
    refreshTaskScope()
    return taskScope.value
  })
  assert.ok(scope?.key, 'mock login did not create task scope')
  const task = { id: 'task-browser-qa', scope, title: '浏览器验收题目', protoId: 'p3', fromDetail: true,
    createdAt: Date.now(), updatedAt: Date.now(), stage: '', commandPhase: '题目分析', step: 0,
    stream: '', rail: '', caseId: '2026-C', threadId: 'browser-session', paused: false, paperNames: [] }
  await page.evaluate(({ key, task }) => localStorage.setItem(`smyy.work.tasks.${key}`, JSON.stringify({ v: 2, currentId: task.id, items: [task] })), { key: scope.key, task })
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 90_000 })
  await page.locator('#work-input').waitFor()
  await page.waitForFunction(() => /本轮结束|等待指令/.test(document.querySelector('.agent-state .as-chip')?.getAttribute('title') || ''), null, { timeout: 12000 })
  const badge = await page.locator('.agent-state .as-chip').getAttribute('title')
  assert.doesNotMatch(badge, /后台运行/, 'BUG-004 false running badge')
  await page.waitForFunction(() => document.querySelector('.agent-state time')?.textContent === '00:10', null, { timeout: 12000 })
  const frozen = await page.locator('.agent-state time').innerText()
  await page.waitForTimeout(1200)
  assert.equal(await page.locator('.agent-state time').innerText(), frozen, 'BUG-004 clock kept ticking')
  await page.locator('#work-input').fill('浏览器模拟追问')
  await page.locator('.work-chat-composer .btn-send').click()
  await page.waitForFunction(() => document.body.textContent?.includes('已收到新消息'), null, { timeout: 12000 })
  assert.equal(runCount, 1, 'BUG-004 new message did not send once')
  assert.equal(requests.filter(item => item.endsWith('/interrupt')).length, 0, 'BUG-004 falsely interrupted the old session')
  await page.screenshot({ path: path.join(out, 'bug004.png') })
  console.log('BUG-004: PASS (badge idle, clock frozen, new message sent once)')

  const rail = await page.evaluate(async () => {
    const M = await import('/src/legacy/prototype/workbench/rail.ts')
    const card = (id, title, value) => {
      const el = document.createElement('div')
      el.dataset.gate = id
      el.innerHTML = `<strong class="gate-t">${title}</strong><div class="gate-field"><span>模型</span><input data-key="model"></div>`
      el.querySelector('input').value = value
      return el
    }
    M.gateHistPush(card('reply:call_same_1', '问题一选模', '方案 A'), '已提交')
    M.gateHistPush(card('call_same_1', '问题一选模', '方案 A'), '已提交')
    const host = document.querySelector('#rail-gate-hist')
    host.setAttribute('data-fold', '0')
    M.gateHistRender()
    for (let i = 0; i < 10; i++) M.gateHistPush(card(`reply:call_${i}`, `问题 ${i} 选模`, '方案 A'), '已提交')
    const list = host.querySelector('.gh-list')
    list.style.height = '60px'
    list.style.overflow = 'auto'
    list.scrollTop = 80
    M.gateHistRender()
    return { count: M.gateHistLoad().filter(item => item.gateKey === 'call_same_1').length,
      sameNode: host.querySelector('.gh-list') === list, scroll: host.querySelector('.gh-list').scrollTop,
      history: M.gateHistLoad().length }
  })
  assert.equal(rail.count, 1, 'BUG-015 duplicate gate history')
  assert.equal(rail.sameNode, true, 'BUG-015 unchanged rail was rebuilt')
  assert.ok(rail.scroll > 0, 'BUG-015 rail scroll bounced to top')
  await page.screenshot({ path: path.join(out, 'bug015-rail.png') })
  console.log(`BUG-015 rail: PASS (${rail.history} records, no duplicate, scroll preserved)`)

  gateMode = 1
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 90_000 })
  const pendingCard = page.locator('#rail-gate-list .gate-card:not(.done)')
  await pendingCard.waitFor({ timeout: 12000 })
  assert.match(await pendingCard.innerText(), /确认问题一的模型/)
  await pendingCard.locator('[data-key="k"]').fill('方案 A')
  await pendingCard.locator('[data-act="submit"]').click()
  await page.waitForFunction(() => {
    const key = Object.keys(sessionStorage).find(item => item.startsWith('smyy.consumed_gates.v1:'))
    if (!key) return false
    const value = JSON.parse(sessionStorage.getItem(key) || '{}')
    return Object.values(value).flat().some(item => item?.id === 'call_gate_1')
  }, null, { timeout: 12000 })
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 90_000 })
  await page.locator('#work-input').waitFor()
  await page.waitForTimeout(1500)
  assert.equal(await page.locator('#rail-gate-list .gate-card:not(.done)').count(), 0, 'BUG-015 submitted gate appeared after F5')
  gateMode = 2
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 90_000 })
  const nextCard = page.locator('#rail-gate-list .gate-card:not(.done)')
  await nextCard.waitFor({ timeout: 12000 })
  assert.match(await nextCard.innerText(), /确认问题二的模型/, 'BUG-015 new gate was hidden by consumed old gate')
  await page.screenshot({ path: path.join(out, 'bug015-refresh.png') })
  console.log('BUG-015 refresh: PASS (submitted gate stayed hidden, new gate appeared)')
  assert.deepEqual(pageErrors, [], `Browser page errors: ${pageErrors.join('; ')}`)
  fs.writeFileSync(path.join(out, 'requests.json'), JSON.stringify(requests, null, 2))
  await context.close()
} catch (error) {
  fs.writeFileSync(path.join(out, 'failure.json'), JSON.stringify({ error: String(error), url: page?.url(),
    badge: await page?.locator('.agent-state').innerText().catch(() => ''),
    tasks: await page?.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('smyy.work.tasks'))).catch(() => []),
    requests, pageErrors }, null, 2))
  if (page) {
    fs.writeFileSync(path.join(out, 'failure.html'), await page.content())
    await page.screenshot({ path: path.join(out, 'failure.png') })
  }
  throw error
} finally {
  await browser.close()
  await server.close()
}
