import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const require = createRequire('C:/Users/ASUS/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/package.json')
const { chromium } = require('playwright')
const [report, unpacked] = process.argv.slice(2)
if (!report || !unpacked) throw new Error('Usage: node s2-animation-browser.mjs <quality_report.json> <unpacked directory>')
const names = JSON.parse(readFileSync(report, 'utf8')).html_files
const fileUrl = name => pathToFileURL(path.resolve(unpacked, name)).href
const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true })

try {
  for (const width of [390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: width === 390 ? 'reduce' : 'no-preference' })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    await page.goto(fileUrl(names[0]))
    await page.locator('.pz-act.is-active .pz-title').first().waitFor()
    assert.equal(await page.locator('.pz-partnav a').count(), names.length)
    const directed = await page.locator('.pz-w[data-type="chart.network"] .pz-link[marker-end]').count()
    console.log(`${width} px: ${directed} directed links in opening act`)
    if (width === 390) {
      const more = page.getByRole('button', { name: '更多' })
      await more.press('Space')
      assert.equal(await more.getAttribute('aria-expanded'), 'true')
      await page.getByRole('button', { name: '自动讲解' }).click()
      await page.locator('.pz-narration').waitFor({ state: 'visible' })
      await page.keyboard.press('Escape')
      assert.equal(await more.getAttribute('aria-expanded'), 'false')
    }
    for (const [index, name] of names.entries()) {
      if (index > 0) await page.locator('.pz-partnav a').nth(index).click()
      await page.waitForURL(fileUrl(name))
      const acts = page.getByRole('tab')
      for (let actIndex = 0; actIndex < await acts.count(); actIndex++) {
        if (actIndex) await acts.nth(actIndex).click()
        const active = page.locator('.pz-act.is-active')
        const location = `${name}, act ${actIndex + 1}, ${width}px`
        assert.equal(await active.getByText('画布契约校验未通过').count(), 0, location)
        await active.locator('.pz-title').first().waitFor()
        assert.equal(await active.locator('.pz-slot[data-empty="true"]:visible').count(), 0, location)
        const overflow = await active.evaluate(act => {
          const title = act.querySelector('.pz-title')
          return document.documentElement.scrollWidth > innerWidth || act.scrollWidth > act.clientWidth
            || title.scrollWidth > title.clientWidth
        })
        assert.equal(overflow, false, location)
        const conditions = active.locator('.pz-cond__btn')
        for (const condition of await conditions.all()) {
          await condition.click()
          assert.equal(await condition.evaluate(button => button.classList.contains('is-on')), true, location)
        }
        const captionsOverlap = await active.locator('.pz-chart__cap').evaluateAll(captions =>
          captions.some(caption => {
            const svg = caption.parentElement.querySelector('.pz-chart__svg')
            return svg && svg.getBoundingClientRect().bottom > caption.getBoundingClientRect().top + 1
          })
        )
        assert.equal(captionsOverlap, false, location)
      }
    }
    await page.locator('.pz-partnav a').first().click()
    await page.waitForURL(fileUrl(names[0]))
    assert.deepEqual(errors, [])
    console.log(`${width} px: ${names.length} local pages, layout, navigation and available controls passed`)
    await page.close()
  }
} finally {
  await browser.close()
}
