import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
const require = createRequire('C:/Users/ASUS/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/package.json')
const { chromium } = require('playwright')
const root = path.resolve(import.meta.dirname, '../..')
const input = path.resolve(process.argv[2] || path.join(root, 'outputs/explanation-library-p4'))
const out = path.resolve(process.argv[3] || path.join(root, '.artifacts/verify/explanation-p4'))
fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true })
const results = []
try {
  for (const width of [1440, 768, 390]) for (const domain of ['allocation', 'forecast']) {
    const page = await browser.newPage({ viewport: { width, height: 1000 }, reducedMotion: width === 1440 ? 'no-preference' : 'reduce' })
    const errors = [], external = []
    page.on('pageerror', e => errors.push(e.message))
    page.on('request', r => { if (/^https?:/.test(r.url())) external.push(r.url()) })
    const html = path.join(input, `${domain}-global-full/animation/01_全局问题分析.html`)
    await page.goto(pathToFileURL(html).href)
    assert.equal(await page.locator('.scenes button').count(), 3)
    const scenes = []
    for (let i = 0; i < 3; i++) {
      await page.getByRole('button', { name: `切换到第${i + 1}幕`, exact: true }).click()
      await page.waitForTimeout(250)
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
      assert.equal(overflow, false, `${domain}/${width}/${i}`)
      if (i === 1) {
        const expected = domain === 'allocation' ? 3 : 2
        assert.equal(await page.locator('.question-map .object-node').count(), expected)
        const focus = page.getByRole('button', { name: '查看q01', exact: true })
        await focus.focus(); await focus.press('Enter')
        assert.equal(await focus.getAttribute('aria-pressed'), 'true')
        assert.match(await page.locator('.question-detail h3').textContent(), /q01/)
        if (domain === 'allocation') {
          await page.getByRole('button', { name: '查看q03', exact: true }).click()
          assert.match(await page.locator('.question-detail h3').textContent(), /合并两条/)
          assert.equal(await page.locator('.question-entry').isVisible(), false)
          assert.match(await page.locator('.narration h2').textContent(), /合并两条/)
        }
      }
      if (i === 2) {
        assert.equal(await page.locator('.route-node').count(), 3)
        assert.equal(await page.locator('.evidence.verified').count(), 0)
        const before = await page.locator('.route-carrier').evaluate(el => el.style.left)
        await page.getByRole('button', { name: '查看验证与交付', exact: true }).click()
        const after = await page.locator('.route-carrier').evaluate(el => el.style.left)
        assert.notEqual(before, after)
        assert.match(await page.locator('.narration h2').textContent(), /验证与交付/)
        assert.equal(await page.locator('.route-node.active').getAttribute('data-stage-id'), 'verification')
        await page.waitForTimeout(750)
      }
      await page.waitForTimeout(300)
      if (width === 1440 || width === 390) await page.screenshot({ path: path.join(out, `${domain}-${width}-${i}.png`), fullPage: true })
      scenes.push({ index: i, overflow })
    }
    await page.getByRole('button', { name: '回到讲解示例并重置参数', exact: true }).click()
    assert.equal(await page.locator('.scenes button[aria-current=true]').textContent(), '1 对象与关系')
    if (domain === 'allocation' && width === 1440) {
      const steps = await page.evaluate(() => JSON.parse(document.querySelector('#EXPLANATION_DATA').textContent).scenes[0].steps.length)
      for (let i = 1; i < steps; i++) await page.getByRole('button', { name: '跳到下一拍', exact: true }).click()
      await page.getByRole('button', { name: '播放或暂停讲解', exact: true }).click()
      await page.waitForTimeout(3800)
      assert.equal(await page.locator('.scenes button[aria-current=true]').textContent(), '2 问题地图')
      await page.getByRole('button', { name: '播放或暂停讲解', exact: true }).click()
    }
    if (domain === 'allocation') {
      await page.getByRole('button', { name: '切换到第2幕', exact: true }).click()
      await page.getByRole('button', { name: '查看q01', exact: true }).click()
      await page.getByRole('link', { name: '进入小问讲解', exact: true }).click()
      await page.waitForURL('**/q01/02_*.html')
      assert.match(await page.locator('.reading').textContent(), /4\.00/)
    }
    assert.deepEqual(errors, []); assert.deepEqual(external, [])
    results.push({ domain, width, scenes, errors, external, navigation: domain === 'allocation' ? 'opened actual question HTML' : 'unprovided entry remains disabled' })
    await page.close()
  }
} finally { await browser.close() }
fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(results, null, 2))
console.log(JSON.stringify({ passed: true, cases: results.length, sceneChecks: results.reduce((n, r) => n + r.scenes.length, 0) }))
