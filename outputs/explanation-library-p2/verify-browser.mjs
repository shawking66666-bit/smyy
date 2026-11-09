import fs from 'node:fs/promises'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'

const { chromium } = await import(pathToFileURL(process.argv[2]).href)
const output = path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Z]:)/, '$1')
const root = decodeURIComponent(output)
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true })
const observations = []
try {
  for (const scope of ['global', 'question']) {
    const page = await browser.newPage()
    const errors = []; const network = []
    page.on('pageerror', error => errors.push(error.message))
    page.on('request', request => { if (/^https?:/.test(request.url())) network.push(request.url()) })
    const names = await fs.readdir(path.join(root, `allocation-${scope}`, 'animation'))
    const file = names.find(name => name.endsWith('.html'))
    await page.goto(pathToFileURL(path.join(root, `allocation-${scope}`, 'animation', file)).href)
    await page.locator('#app h1').waitFor()
    for (const width of [1440, 768, 390]) {
      await page.setViewportSize({ width, height: 1000 })
      await page.waitForTimeout(500)
      const measurement = await page.evaluate(() => ({ viewport: innerWidth, content: document.documentElement.scrollWidth }))
      assert.ok(measurement.content <= width, JSON.stringify(measurement))
      await page.screenshot({ path: path.join(root, `${scope}-${width}.png`), fullPage: true })
      observations.push({ scope, width, ...measurement })
    }
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const animations = await page.locator('.stage > :not(.scene-layer)').first().evaluate(el => getComputedStyle(el).animationName)
    assert.equal(animations, 'none')
    if (scope === 'question') {
      await page.getByRole('button', { name: '播放或暂停讲解' }).click()
      await page.locator('input[type=range]').fill('4')
      assert.match(await page.locator('.reading').textContent(), /8\.00/)
      assert.match(await page.locator('.feedback').textContent(), /8\.00/)
      assert.equal(await page.getByRole('button', { name: '播放或暂停讲解' }).getAttribute('aria-pressed'), 'false')
      await page.getByRole('button', { name: '播放或暂停讲解' }).click()
      assert.equal(await page.locator('input[type=range]').inputValue(), '4')
      await page.getByRole('button', { name: '播放或暂停讲解' }).click()
      await page.getByRole('button', { name: '跳到下一拍' }).click()
      await page.getByRole('button', { name: '回看上一拍' }).click()
      assert.equal(await page.locator('input[type=range]').inputValue(), '4')
      await page.locator('input[type=range]').fill('0')
      assert.match(await page.locator('.feedback').textContent(), /等于零/)
      await page.getByRole('button', { name: '回到讲解示例并重置参数' }).click()
      assert.equal(await page.locator('input[type=range]').inputValue(), '2')
      const downloadPromise = page.waitForEvent('download')
      await page.getByRole('button', { name: '下载当前播放器状态' }).click()
      const download = await downloadPromise
      const saved = path.join(root, 'browser-export-state.json'); await download.saveAs(saved)
      const state = JSON.parse(await fs.readFile(saved, 'utf8'))
      assert.equal(state.time_index, 0); assert.equal(state.parameters.x, 2)
    } else {
      const node = page.getByRole('button', { name: '查看需求队列' })
      await node.focus(); await page.keyboard.press('Enter')
      assert.equal(await node.getAttribute('aria-pressed'), 'true')
      assert.match(await page.locator('.object-note').textContent(), /需求队列/)
      await page.getByRole('button', { name: '播放或暂停讲解' }).click()
      await page.waitForFunction(() => document.querySelector('.progress').textContent === '2 / 3')
      await page.getByRole('button', { name: '播放或暂停讲解' }).click()
      await page.getByRole('button', { name: '跳到下一拍' }).click()
      assert.equal(await page.getByRole('button', { name: '查看完成服务' }).getAttribute('aria-pressed'), 'true')
    }
    assert.deepEqual(errors, []); assert.deepEqual(network, [])
    observations.push({ scope, errors, network, reducedMotion: true, interaction: 'passed' })
    await page.close()
  }
  for (const scope of ['global', 'question']) {
    const page = await browser.newPage({ viewport: { width: 390, height: 1000 } })
    const names = await fs.readdir(path.join(root, `forecast-${scope}`, 'animation'))
    await page.goto(pathToFileURL(path.join(root, `forecast-${scope}`, 'animation', names.find(n => n.endsWith('.html')))).href)
    await page.locator('#app h1').waitFor()
    if (scope === 'question') {
      await page.locator('input[type=range]').fill('-3')
      assert.match(await page.locator('.reading').textContent(), /9\.00/)
    }
    await page.waitForTimeout(500)
    await page.screenshot({ path: path.join(root, `forecast-${scope}-390.png`), fullPage: true })
    observations.push({ domain: 'forecast', scope, interaction: 'passed' })
    await page.close()
  }
  await fs.writeFile(path.join(root, 'browser-report.json'), JSON.stringify(observations, null, 2))
  console.log(JSON.stringify(observations))
} finally { await browser.close() }
