import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

export async function verifyDTransfer(browser, input, out) {
  const results = []
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 940 }, reducedMotion: 'reduce' })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    const scene = page.locator('.scene.active')
    const open = async (file, index = 0) => {
      await page.goto(pathToFileURL(path.join(input, file)).href)
      await page.locator(`#dots [data-i="${index}"]`).click()
    }
    const read = () => scene.locator('[data-viz-readout]').innerText()
    const switchTo = async name => {
      await scene.getByRole('button', { name, exact: true }).click()
      assert.equal(await scene.locator('[data-viz-panel]:visible').count(), 1)
      return read()
    }
    try {
      await open('01_全局问题分析.html')
      assert.match(await read(), /16,680 格/)
      assert.match(await switchTo('按格点去重'), /14,698 格/)

      await open('02_问题一分析.html')
      assert.match(await read(), /首轮未同时占用/)
      const first = scene.locator('[data-viz-panel]:visible rect')
      assert.equal(await first.count(), 2)
      const reference = await first.evaluateAll(rects => rects.map(rect => rect.getAttribute('x')))
      const collision = await switchTo('定位后续交叠')
      assert.match(collision, /共同占用时间.*频段/)
      const marks = scene.locator('[data-viz-panel]:visible rect')
      assert.equal(await marks.count(), 5)
      assert.deepEqual(await marks.evaluateAll(rects => rects.slice(0, 2).map(rect => rect.getAttribute('x'))), reference)
      assert.equal(await marks.last().getAttribute('fill'), '#bd4051')
      const [a, b, overlap] = await marks.evaluateAll(rects => rects.slice(2).map(rect => {
        const { x, y, width, height } = rect.getBBox()
        return { x, y, right: x + width, bottom: y + height, width, height }
      }))
      assert.ok(overlap.width > 0 && overlap.height > 0)
      assert.ok(Math.abs(overlap.x - Math.max(a.x, b.x)) < 0.03)
      assert.ok(Math.abs(overlap.y - Math.max(a.y, b.y)) < 0.03)
      assert.ok(Math.abs(overlap.right - Math.min(a.right, b.right)) < 0.03)
      assert.ok(Math.abs(overlap.bottom - Math.min(a.bottom, b.bottom)) < 0.03)
      await scene.locator('.evidence-board').screenshot({ path: path.join(out, `${width}-intersection.png`) })

      await open('02_问题一分析.html', 1)
      assert.match(await read(), /^10 对/)
      assert.match(await switchTo('展开全部轮次'), /^297 对/)
      await open('03_问题二分析.html')
      const shift = await switchTo('只平移一次')
      assert.match(shift, /A001 平移 -4Δt.*全体剩 296 对/)

      await open('04_问题三分析.html')
      assert.match(await read(), /有 [1-9]\d* 格碰到原占用/)
      const placement = await switchTo('试放在空闲位置')
      assert.match(placement, /全部 12 轮中有 0 格/)

      await open('05_问题四分析.html')
      assert.match(await read(), /最后一轮起点 150Δt/)
      assert.equal(await scene.locator('[data-viz-panel]:visible rect').count(), 12)
      const gap = await switchTo('间隔 9Δt')
      assert.match(gap, /首轮不动.*161Δt/)
      assert.equal(await scene.locator('[data-viz-panel]:visible rect').count(), 12)
      assert.deepEqual(errors, [])
      results.push({ width, collision, shift, placement, gap })
    } finally {
      await page.close()
    }
  }
  fs.writeFileSync(path.join(out, 'd-transfer-browser.json'), JSON.stringify(results, null, 2))
}
