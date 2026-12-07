import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import path from 'node:path'

const require = createRequire(path.join(homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/package.json'))
const { chromium } = require('playwright')
const base = process.argv[2] || 'http://127.0.0.1:5196'
const requests = []
const errors = []
const cards = Array.from({ length: 100 }, (_, index) => {
  const number = index + 1
  return {
    id: `p${number}`, protoId: `p${number}`, title: `案例 ${number}`,
    category: '国赛', year: number <= 50 ? '2026' : '2025',
    problemType: '优化决策', problemCode: 'C', summary: `第 ${number} 个案例`,
    pinned: true, visible: true, viewCount: number,
    hasGuide: true, hasVideo: false, coverImage: null,
  }
})

const browser = await chromium.launch({
  executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  headless: true,
})
try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url())
    if (!url.pathname.startsWith('/api/')) { await route.continue(); return }
    requests.push(url.pathname + url.search)
    if (url.pathname === '/api/smyy/cases/paged') {
      const pageNumber = Number(url.searchParams.get('page') || 1)
      const size = Number(url.searchParams.get('size') || 20)
      const filtered = cards.filter(card =>
        (!url.searchParams.get('category') || card.category === url.searchParams.get('category'))
        && (!url.searchParams.get('problemType') || card.problemType === url.searchParams.get('problemType'))
        && (!url.searchParams.get('year') || card.year === url.searchParams.get('year')))
      await route.fulfill({ json: { items: filtered.slice((pageNumber - 1) * size, pageNumber * size), total: filtered.length, page: pageNumber, size } })
    } else if (url.pathname === '/api/smyy/cases/featured') {
      const pageNumber = Number(url.searchParams.get('page') || 1)
      const size = Number(url.searchParams.get('size') || 10)
      await route.fulfill({ json: { items: cards.slice((pageNumber - 1) * size, pageNumber * size), total: cards.length, page: pageNumber, size } })
    } else if (url.pathname === '/api/smyy/case-dicts') {
      await route.fulfill({ json: { categories: ['国赛'], problemTypes: ['优化决策'], problemCodes: ['C'], years: ['2026', '2025'], yearMin: 1985, yearMax: 2026 } })
    } else if (url.pathname === '/api/smyy/cases/titles') {
      const ids = url.searchParams.get('ids')?.split(',') || []
      await route.fulfill({ json: Object.fromEntries(cards.filter(card => ids.includes(card.protoId)).map(card => [card.protoId, card.title])) })
    } else if (url.pathname === '/api/smyy/cases') {
      await route.fulfill({ status: 500, json: { message: '旧全量接口不应被访问' } })
    } else {
      await route.fulfill({ json: {} })
    }
  })

  await page.goto(`${base}/#/`)
  try {
    await page.locator('#grid .gcard').first().waitFor()
  } catch (error) {
    console.error('首页未显示案例', { path: await page.evaluate(() => location.href),
      grid: await page.locator('#grid').innerText().catch(() => ''), requests, errors })
    throw error
  }
  await page.locator('#car-track .pcard').first().waitFor()
  assert.equal(await page.locator('#grid .gcard').count(), 20)
  assert.equal(requests.filter(url => url === '/api/smyy/cases').length, 0)
  assert.equal(requests.filter(url => url.startsWith('/api/smyy/cases/paged?')).length, 1)
  assert.ok(requests.some(url => url.startsWith('/api/smyy/cases/featured?page=1&')))
  assert.ok(requests.filter(url => url.startsWith('/api/smyy/cases/featured?')).length < 5)
  await page.locator('#car-prev').click()
  await page.waitForFunction(() => document.querySelector('.car-position')?.textContent?.trim() === '100 / 100')
  await page.locator('#car-next').click()
  await page.waitForFunction(() => document.querySelector('.car-position')?.textContent?.trim() === '1 / 100')

  await page.locator('#grid [data-case-page="2"]').first().click()
  await page.locator('#grid .gcard').first().getByText('案例 21').waitFor()
  assert.match(await page.locator('#grid .case-pagination').innerText(), /第 2 \/ 5 页/)

  await page.locator('#case-layout-select').selectOption('3x4')
  await page.locator('#grid .gcard').first().getByText('案例 13').waitFor()
  assert.match(await page.locator('#grid .case-pagination').innerText(), /第 2 \/ 9 页/)

  const year = page.locator('#filters button').filter({ hasText: '2025' }).first()
  await year.click()
  await page.locator('#grid .gcard').first().getByText('案例 51').waitFor()
  assert.match(await page.locator('#grid .case-pagination').innerText(), /第 1 \/ 5 页/)
  assert.ok(requests.some(url => url.includes('year=2025')))
  assert.ok(!requests.some(url => url === '/api/smyy/cases'))
  for (let turn = 0; turn < 14; turn++) {
    const previous = Number((await page.locator('.car-position').innerText()).split('/')[0])
    await page.locator('#car-next').click()
    await page.waitForFunction(value =>
      Number(document.querySelector('.car-position')?.textContent?.split('/')[0]) > value, previous)
  }
  assert.ok(requests.some(url => url.startsWith('/api/smyy/cases/featured?page=3&')))
  assert.ok(requests.filter(url => url.startsWith('/api/smyy/cases/featured?')).length < 6)

  await page.setViewportSize({ width: 600, height: 900 })
  await page.locator('#case-layout-select').selectOption('5x4')
  await page.locator('#grid .gcard').first().getByText('案例 51').waitFor()
  const horizontal = await page.locator('#grid').evaluate(grid => {
    const viewport = grid.querySelector('.case-grid-viewport')
    const slider = grid.querySelector('.case-grid-scroll-control input')
    const canScroll = viewport.scrollWidth > viewport.clientWidth && !slider.parentElement.hidden
    slider.value = '1000'
    slider.dispatchEvent(new Event('input', { bubbles: true }))
    return { canScroll, scrollLeft: viewport.scrollLeft, count: grid.querySelectorAll('.gcard').length }
  })
  assert.equal(horizontal.canScroll, true)
  assert.equal(horizontal.count, 20)
  assert.ok(horizontal.scrollLeft > 0)

  const homeRequests = requests.filter(url => /^\/api\/smyy\/cases\/(paged|featured)\?/.test(url)).length
  await page.goto(`${base}/#/mine`)
  await page.waitForTimeout(800)
  assert.equal(requests.filter(url => /^\/api\/smyy\/cases\/(paged|featured)\?/.test(url)).length,
    homeRequests, '离开首页后不应启动隐藏的案例网格或轮播请求')
  assert.deepEqual(errors, [])
  console.log(`PASS 首页分页：首屏 20 条，翻页和布局保留页码，筛选归第一页；窄屏固定 5×4 可横向滚动；轮播后续按批取数；其他页面不请求首页案例；无旧全量请求。请求 ${requests.length} 次。`)
} finally {
  await browser.close()
}
