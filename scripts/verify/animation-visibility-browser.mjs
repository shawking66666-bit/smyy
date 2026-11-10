import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
const require = createRequire('C:/Users/ASUS/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/package.json')
const { chromium } = require('playwright')
const root = path.resolve(import.meta.dirname, '../..')
const input = path.resolve(process.argv[2] ?? path.join(root, 'outputs/animation-visibility-fixed'))
const out = path.resolve(process.argv[3] ?? path.join(root, '.artifacts/verify/animation-visibility'))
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
        const visuals = [...scene.querySelectorAll('.canvasbox > svg, .canvasbox canvas, .story-board:not([hidden]), .evidence-plot > svg, [data-viz-panel]:not([hidden]) > svg')].map(el => {
          const { width, height } = el.getBoundingClientRect()
          return { width, height }
        })
        return { title: document.querySelector('#scTitle').textContent, formulae, visuals,
          width: scene.clientWidth, scrollWidth: scene.scrollWidth, reducedMotion: document.body.classList.contains('reduce') }
      })
      for (const m of result.formulae) {
        assert.notEqual(m.foreground, m.background, file + ' ' + result.title)
        assert.ok(m.width > 0 && m.height > 0 && m.text.trim(), 'Formula must have visible geometry and content')
      }
      assert.ok(result.scrollWidth <= result.width + 1, file + ' overflows at ' + width)
      assert.equal(result.reducedMotion, true)
      for (const { width: visualWidth, height } of result.visuals) {
        assert.ok(visualWidth > 0 && height > 0, file + ' has a collapsed visual at ' + width)
      }
      for (const story of await page.locator('.scene.active .explain-story').all()) {
        const caption = story.locator('.story-caption p')
        const first = await caption.textContent()
        await story.getByRole('button', { name: '下一步', exact: true }).click()
        assert.equal(await story.getAttribute('data-beat'), '1')
        assert.notEqual(await caption.textContent(), first)
        await story.getByRole('button', { name: '上一步', exact: true }).click()
        assert.equal(await caption.textContent(), first)
      }
      for (const pill of await page.locator('.scene.active .pills:not(.svg-node-controls) .pill:visible').all()) await pill.click()
      for (const control of await page.locator('.scene.active .svg-node-controls button:visible').all()) {
        const key = await control.getAttribute('data-nodekey')
        await control.click()
        assert.equal(await control.getAttribute('aria-pressed'), 'true')
        assert.ok(await control.evaluate((el, key) => [...el.closest('.canvasbox').querySelectorAll('.nd.active-node')]
          .some(node => node.dataset.k === key), key))
      }
      const slider = page.locator('.scene.active input[type=range]').first()
      if (await slider.count()) await slider.evaluate(el => { el.value = el.max; el.dispatchEvent(new Event('input', { bubbles: true })) })
      scenes.push(result)
      if (file.startsWith('02_') && i === 0 && width === 1440 && result.formulae.length) {
        await page.locator('.scene.active .formula').first().scrollIntoViewIfNeeded()
        await page.screenshot({ path: path.join(out, 'formula-desktop.png') })
      }
      if (width === 390 && ((i === 0 && /^(02|05)_/.test(file)) || (i === 1 && file.startsWith('04_')))) {
        const diagram = page.locator('.scene.active .canvasbox:has(> svg)').first()
        if (await diagram.count()) await diagram.screenshot({ path: path.join(out, '390-' + file.slice(0, 2) + '.png') })
      }
    }
    const links = await page.locator('#splitnav a').evaluateAll(items => items.map(a => a.getAttribute('href')))
    for (const link of links) assert.ok(fs.existsSync(path.join(input, decodeURIComponent(link))), 'Broken local deck link: ' + link)
    assert.deepEqual(errors, [])
    report.push({ file, width, scenes, errors })
    await page.close()
  }
  if (process.argv.includes('--e-phase2')) {
    const { verifyEPhase2 } = await import('./e-animation-phase2-browser.mjs')
    await verifyEPhase2(browser, input, out)
  }
  if (process.argv.includes('--e-evidence')) {
    const { verifyEEvidence } = await import('./e-evidence-browser.mjs')
    await verifyEEvidence(browser, input, out)
  }
  if (process.argv.includes('--d-transfer')) {
    const { verifyDTransfer } = await import('./d-transfer-browser.mjs')
    await verifyDTransfer(browser, input, out)
  }
} finally { await browser.close() }
fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2))
console.log(JSON.stringify({ pages: report.length, scenes: report.reduce((n, p) => n + p.scenes.length, 0), formulaChecks: report.reduce((n, p) => n + p.scenes.reduce((sum, s) => sum + s.formulae.length, 0), 0), passed: true }))
