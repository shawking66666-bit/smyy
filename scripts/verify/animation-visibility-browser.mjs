import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
const require = createRequire('C:/Users/ASUS/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/package.json')
const { chromium } = require('playwright')
const root = path.resolve(import.meta.dirname, '../..')
const input = path.join(root, 'outputs/animation-visibility-fixed')
const out = path.join(root, '.artifacts/verify/animation-visibility')
fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true })
const report = []
try {
  for (const width of [1440, 768, 390]) for (const file of fs.readdirSync(input).filter(n => n.endsWith('.html'))) {
    const page = await browser.newPage({ viewport: { width, height: 1000 }, reducedMotion: 'reduce' })
    const errors = []; page.on('pageerror', e => errors.push(e.message))
    await page.goto(pathToFileURL(path.join(input, file)).href)
    const count = await page.locator('#dots .dot').count()
    const scenes = []
    for (let i = 0; i < count; i++) {
      await page.locator(`#dots [data-i="${i}"]`).click()
      await page.waitForTimeout(60)
      const result = await page.evaluate(() => {
        const scene = document.querySelector('.scene.active')
        const formulae = [...scene.querySelectorAll('.formula math')].map(m => {
          const rect = m.getBoundingClientRect()
          return { text: m.textContent, foreground: getComputedStyle(m).color, background: getComputedStyle(m.closest('.formula')).backgroundColor, width: rect.width, height: rect.height }
        })
        return { title: document.querySelector('#scTitle').textContent, formulae, overflow: scene.scrollWidth > scene.clientWidth + 1 }
      })
      for (const m of result.formulae) {
        assert.notEqual(m.foreground, m.background, file + ' ' + result.title)
        assert.ok(m.width > 0 && m.height > 0 && m.text.trim(), 'Formula must have visible geometry and content')
      }
      assert.equal(result.overflow, false, file + ' overflows at ' + width)
      for (const pill of await page.locator('.scene.active .pills .pill').all()) await pill.click()
      const slider = page.locator('.scene.active input[type=range]').first()
      if (await slider.count()) await slider.evaluate(el => { el.value = el.max; el.dispatchEvent(new Event('input', { bubbles: true })) })
      scenes.push(result)
      if (file.startsWith('02_') && i === 0 && width === 1440) {
        await page.locator('.scene.active .formula').first().scrollIntoViewIfNeeded()
        await page.screenshot({ path: path.join(out, 'formula-desktop.png') })
      }
    }
    const links = await page.locator('#splitnav a').evaluateAll(items => items.map(a => a.getAttribute('href')))
    for (const link of links) assert.ok(fs.existsSync(path.join(input, decodeURIComponent(link))), 'Broken local deck link: ' + link)
    assert.deepEqual(errors, [])
    report.push({ file, width, scenes, errors })
    await page.close()
  }
} finally { await browser.close() }
fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2))
console.log(JSON.stringify({ pages: report.length, scenes: report.reduce((n, p) => n + p.scenes.length, 0), formulaChecks: report.reduce((n, p) => n + p.scenes.reduce((sum, s) => sum + s.formulae.length, 0), 0), passed: true }))
