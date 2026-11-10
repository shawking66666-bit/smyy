import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

async function selectScene(page, index) {
  await page.locator(`#dots [data-i="${index}"]`).click()
}

async function auditOutputGrain(page) {
  await selectScene(page, 0)
  assert.match(await page.locator('.scene.active .takeaway-card').innerText(),
    /方案 × 推广单元 × 关键词 × 日期/, 'E 题问题三与分析 §2.1 / §4.7 要求逐关键词逐日交付')
}

async function auditBudgetEvent(page) {
  await selectScene(page, 2)
  assert.match(await page.locator('.scene.active .lead').innerText(),
    /单元投入不超过情景预算的概率是否达到 95%/, 'E 题问题四分析 §3.4 C2 的概率事件是单元预算约束')
}

export async function verifyEPhase2(browser, input, out) {
  const q3 = path.join(input, '04_问题三分析.html')
  const q4 = path.join(input, '05_问题四分析.html')
  const results = []
  for (const width of [1440, 390]) {
    const page = await browser.newPage({
      viewport: { width, height: 900 }, reducedMotion: width === 390 ? 'reduce' : 'no-preference',
    })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    try {
      await page.goto(pathToFileURL(q3).href)
      await auditOutputGrain(page)
      await selectScene(page, 2)
      const table = page.locator('.scene.active table[aria-label="示例词逐日投入"]')
      const summary = page.locator('.scene.active .schedule-check')
      const chart = page.locator('.scene.active .schedule-chart')
      assert.deepEqual(await table.locator('th').allTextContents(), ['日期', '示例词 A', '示例词 B', '日汇总', '日上限', '日检查'])
      const schedule = []
      let priorChart
      for (const [tab, first, endDate, windowCheck] of [
        ['2 月 · 日超限', ['02-01', '80', '40', '120', '100', '超 20 元'], '02-08', /检查未通过.*800 \/ 800/],
        ['2 月 · 预算缺口', ['02-01', '40', '40', '80', '100', '通过'], '02-08', /780 \/ 800.*缺口 20 元/],
        ['2 月 · 通过', ['02-01', '60', '40', '100', '100', '通过'], '02-08', /两项检查通过.*800 \/ 800/],
        ['8 月 · 通过', ['08-01', '30', '50', '80', '80', '通过'], '08-08', /两项检查通过.*640 \/ 640/],
      ]) {
        await page.getByRole('tab', { name: tab, exact: true }).click()
        const rows = table.locator('tbody tr')
        assert.equal(await rows.count(), 8)
        assert.deepEqual(await rows.first().locator('td').allTextContents(), first)
        assert.equal(await rows.last().locator('td').first().innerText(), endDate)
        const feedback = await summary.innerText()
        assert.match(feedback, windowCheck)
        assert.equal(await chart.locator('rect').count(), 16)
        const graphic = await chart.innerHTML()
        assert.notEqual(graphic, priorChart, '切换排期必须更新八日柱图')
        priorChart = graphic
        schedule.push({ tab, first, endDate, feedback })
      }
      if (width === 390) {
        await page.locator('.scene.active .schedule-example').screenshot({ path: path.join(out, '390-q03-schedule.png') })
      }

      await page.goto(pathToFileURL(q4).href)
      await selectScene(page, 1)
      assert.match(await page.locator('.scene.active .takeaway-card').innerText(), /均值区间与预算约束的情景覆盖比例分别报告/)
      await auditBudgetEvent(page)
      const panel = page.locator('.scene.active .story-comparison')
      const bar = await panel.locator('.comparison-amount').elementHandle()
      const marker = panel.locator('.comparison-limit')
      const excess = panel.locator('.comparison-excess')
      const feedback = panel.locator('.comparison-status')
      const amountWidth = await bar.evaluate(el => el.style.width)
      const scenarios = []
      for (const [date, budget, expected] of [
        ['09-11', 110, '通过 · 余量 10 元'], ['09-12', 120, '通过 · 余量 20 元'],
        ['09-13', 105, '通过 · 余量 5 元'], ['09-14', 95, '超出上限 5 元'],
        ['09-15', 100, '通过 · 恰好达到上限'], ['09-16', 115, '通过 · 余量 15 元'],
        ['09-17', 130, '通过 · 余量 30 元'],
      ]) {
        await page.locator('.scene.active').getByRole('button', { name: date, exact: true }).click()
        assert.equal(await panel.locator('.comparison-amount-value').innerText(), '固定投入 100 元')
        assert.equal(await panel.locator('.comparison-limit-value').innerText(), `情景预算 ${budget} 元`)
        assert.equal(await feedback.innerText(), expected)
        assert.equal(await bar.evaluate((el, original) => el.isConnected && el.style.width === original, amountWidth), true)
        const markerPercent = await marker.evaluate(el => parseFloat(el.style.left))
        assert.ok(Math.abs(markerPercent - 100 * budget / 140) < .001)
        assert.equal(await excess.evaluate(el => parseFloat(el.style.width) > 0), date === '09-14')
        assert.match(await page.locator('.scene.active .story-caption p').innerText(), /6\/7（85\.7%）.*95%/)
        scenarios.push({ date, budget, markerPercent, feedback: expected })
        if (date === '09-14') {
          await page.waitForFunction(() => {
            const marker = document.querySelector('.scene.active .comparison-limit')
            const track = marker.parentElement.getBoundingClientRect()
            const line = marker.getBoundingClientRect()
            return Math.abs(line.left + line.width / 2 - track.left - track.width * 95 / 140) < 1
          })
          await panel.screenshot({ path: path.join(out, `${width}-q04-budget.png`) })
        }
      }
      assert.deepEqual(errors, [])
      results.push({ width, schedule, scenarios, errors })
    } finally {
      await page.close()
    }
  }

  const mutations = []
  const page = await browser.newPage({ reducedMotion: 'reduce' })
  try {
    for (const [file, correct, wrong, audit, issue] of [
      [q3, '方案 × 推广单元 × 关键词 × 日期', '方案 × 推广单元 × 日期', auditOutputGrain, '问题三丢失关键词粒度'],
      [q4, '单元投入不超过情景预算的概率是否达到 95%', '注册量达到目标的概率是否达到 95%', auditBudgetEvent, '问题四偷换预算约束事件'],
    ]) {
      const html = fs.readFileSync(file, 'utf8')
      assert.ok(html.includes(correct))
      await page.setContent(html.replace(correct, wrong))
      await assert.rejects(audit(page), { name: 'AssertionError' }, issue)
      mutations.push({ issue, rejected: true })
    }
  } finally {
    await page.close()
  }
  fs.writeFileSync(path.join(out, 'e-phase2-report.json'), JSON.stringify({ results, mutations }, null, 2))
}
