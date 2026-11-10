import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

export async function verifyEEvidence(browser, input, out) {
  const results = []
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 940 }, reducedMotion: 'reduce' })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    const scene = page.locator('.scene.active')
    const open = async (file, index) => {
      await page.goto(pathToFileURL(path.join(input, file)).href)
      await page.locator(`#dots [data-i="${index}"]`).click()
    }
    try {
      await open('02_问题一分析.html', 1)
      assert.equal(await scene.locator('.story-board').count(), 0)
      assert.match(await scene.locator('[data-viz-readout]').innerText(), /X 排在前面/)
      await scene.getByRole('button', { name: '只用 CRITIC' }).click()
      assert.match(await scene.locator('[data-viz-readout]').innerText(), /Y 排在前面/)
      assert.equal(await scene.locator('[data-viz-panel]:visible').count(), 1)
      await scene.locator('.evidence-board').screenshot({ path: path.join(out, `${width}-weights.png`) })

      await open('03_问题二分析.html', 0)
      assert.equal(await scene.locator('.story-board').count(), 0)
      await scene.getByRole('button', { name: '确认分类分母' }).click()
      assert.match(await scene.locator('[data-viz-readout]').innerText(), /701 个双零词.*1,183 个有效词/)

      await open('03_问题二分析.html', 1)
      assert.equal(await scene.locator('circle[data-viz-group]').count(), 1183)
      await scene.getByRole('button', { name: '问题词 62' }).click()
      assert.equal(await scene.locator('circle.evidence-muted').count(), 1121)
      assert.match(await scene.locator('[data-viz-readout]').innerText(), /问题词 62 个/)
      await scene.locator('circle[data-viz-group="3"]').first().dispatchEvent('pointerover')
      assert.match(await scene.locator('[data-viz-readout]').innerText(), /关键词 .+消费.+点击.+浏览.+分摊注册/)
      await scene.locator('.evidence-board').screenshot({ path: path.join(out, `${width}-scatter.png`) })

      await open('03_问题二分析.html', 2)
      const before = await scene.locator('[data-viz-readout]').innerText()
      await scene.getByRole('tab', { name: '按均值试算' }).click()
      const after = await scene.locator('[data-viz-readout]').innerText()
      assert.notEqual(after, before)
      assert.match(after, /[1-9][\d,]* 个词相对中位数改类/)

      await open('02_问题一分析.html', 2)
      assert.equal(await scene.locator('.evidence-day').count(), 365)
      await scene.getByRole('button', { name: '假日 28 天' }).click()
      const holiday = await scene.locator('[data-viz-readout]').innerText()
      assert.match(holiday, /假日 28 天.*中位数/)
      assert.equal(await scene.locator('.evidence-day.evidence-muted').count(), 337)
      await scene.getByText('展开 365 天日历').click()
      const makeup = scene.getByRole('button', { name: /^2025-02-08 · 工作日/ })
      await makeup.click()
      assert.match(await scene.locator('[data-viz-readout]').innerText(), /2025-02-08 · 工作日/)
      assert.equal(await scene.getByRole('button', { name: '工作日 248 天' }).getAttribute('aria-pressed'), 'true')
      await scene.getByText('展开 365 天日历').click()
      await scene.getByRole('button', { name: '全年', exact: true }).click()
      await scene.locator('.evidence-board').screenshot({ path: path.join(out, `${width}-calendar.png`) })

      await open('04_问题三分析.html', 2)
      assert.equal(await scene.locator('.story-board').count(), 0)
      assert.match(await scene.locator('[data-viz-readout]').innerText(), /11,828\.57/)
      await scene.getByRole('button', { name: '8 月 · 历史观测' }).click()
      assert.match(await scene.locator('[data-viz-readout]').innerText(), /23,968\.78/)
      await scene.getByRole('button', { name: '教学 · 日超限' }).click()
      assert.match(await scene.locator('[data-viz-readout]').innerText(), /11,828\.57 \/ 预算 ¥11,828\.57.*首日超上限/)
      await scene.locator('[data-viz-panel]:visible [data-viz-detail]').first().dispatchEvent('pointerover')
      assert.match(await scene.locator('[data-viz-readout]').innerText(), /词 A.*词 B.*日汇总.*日上限/)
      await scene.locator('.evidence-board').screenshot({ path: path.join(out, `${width}-schedule.png`) })

      await open('05_问题四分析.html', 2)
      const slider = scene.getByRole('slider', { name: '试算投入' })
      const verdict = scene.locator('.coverage-verdict')
      assert.match(await verdict.innerText(), /6\/7.*85\.7%.*低于 95%/)
      assert.equal(await scene.locator('.coverage-row[data-result="exceeded"]').count(), 1)
      await slider.evaluate(input => { input.value = '95'; input.dispatchEvent(new Event('input', { bubbles: true })) })
      assert.match(await verdict.innerText(), /7\/7.*100\.0%.*达到 95%/)
      await scene.getByRole('button', { name: '09-14', exact: true }).click()
      assert.match(await scene.locator('.comparison-status').innerText(), /恰好达到上限/)
      assert.equal(await scene.locator('.story-board').isVisible(), false)
      await scene.locator('.coverage-pane').screenshot({ path: path.join(out, `${width}-coverage.png`) })
      assert.deepEqual(errors, [])
      results.push({ width, scatter: 1183, calendar: 365, holiday, threshold: after, coverageAt95: await verdict.innerText() })
    } finally {
      await page.close()
    }
  }
  fs.writeFileSync(path.join(out, 'e-evidence-browser.json'), JSON.stringify(results, null, 2))
}
