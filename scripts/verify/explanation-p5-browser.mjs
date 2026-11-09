import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
const require = createRequire('C:/Users/ASUS/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/package.json')
const { chromium } = require('playwright')
const root = path.resolve(import.meta.dirname, '../..'), out = path.join(root, '.artifacts/verify/explanation-p5')
fs.mkdirSync(out, { recursive: true })
const deliveries = JSON.parse(fs.readFileSync(path.join(root, 'outputs/explanation-library-p5/verification.json'), 'utf8'))
const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true })
const results = []
async function range(page, label, value) {
  const control = page.getByRole('slider', { name: label, exact: true })
  await control.evaluate((el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })) }, value)
}
try {
  for (const width of [1440, 768, 390]) for (const delivery of deliveries) {
    const page = await browser.newPage({ viewport: { width, height: 1000 }, reducedMotion: width === 1440 ? 'no-preference' : 'reduce' })
    const errors = [], external = []
    page.on('pageerror', e => errors.push(e.message)); page.on('request', r => { if (/^https?:/.test(r.url())) external.push(r.url()) })
    await page.goto(pathToFileURL(delivery.html).href)
    const spec = await page.locator('#EXPLANATION_DATA').textContent().then(JSON.parse)
    assert.match(await page.locator('.question-context').textContent(), new RegExp(spec.context.selected_model_id))
    const scenes = []
    for (let i = 0; i < spec.scenes.length; i++) {
      await page.getByRole('button', { name: `切换到第${i + 1}幕`, exact: true }).click()
      await page.waitForTimeout(width === 1440 ? 220 : 30)
      const scene = spec.scenes[i], c = scene.content, kind = scene.template_id
      if (kind === 'question-parameter-effect') {
        const slider = page.getByRole('slider', { name: c.variable.label, exact: true }); await slider.focus(); await slider.press('ArrowRight')
        assert.notEqual(Number(await slider.inputValue()), c.variable.initial)
        assert.match(await page.locator('.reading').textContent(), new RegExp(c.output.unit))
      }
      if (kind === 'question-constraint') {
        await range(page, c.variable.label, c.variable.min)
        assert.match(await page.locator('.constraint-reading').textContent(), /超出/)
        assert.equal(await page.locator('.interval-dot').getAttribute('cx') !== null, true)
        assert.match(await page.locator('.feedback').textContent(), /下界违反量/)
        await range(page, c.variable.label, c.lower)
        assert.match(await page.locator('.constraint-reading').textContent(), /满足/)
        const slider = page.getByRole('slider', { name: c.variable.label, exact: true }); await slider.focus(); await slider.press('ArrowRight')
        assert.notEqual(Number(await slider.inputValue()), c.lower)
      }
      if (kind === 'question-compare') {
        const second = page.getByRole('button', { name: `对照${c.metrics[1].label}`, exact: true }); await second.focus(); await second.press('Enter')
        assert.equal(await second.getAttribute('aria-pressed'), 'true')
        assert.match(await page.locator('.narration h2').textContent(), new RegExp(c.metrics[1].label))
        assert.match(await page.locator('.compare-delta').textContent(), /\+?[23]\.0/)
        await page.getByRole('button', { name: `对照${c.metrics[0].label}`, exact: true }).click()
        assert.equal(await page.locator('.difference-part').count(), 2)
        assert.match(await page.locator('.compare-delta').textContent(), /-2\.0/)
        await page.locator('.difference-part').first().evaluate(el => { el.dataset.retained = 'same-part' })
        await page.getByRole('button', { name: '播放或暂停讲解', exact: true }).click()
        await page.getByRole('button', { name: '播放或暂停讲解', exact: true }).click()
        assert.equal(await page.locator('.difference-part').first().getAttribute('data-retained'), 'same-part')
      }
      if (kind === 'question-process') {
        const entity = page.locator('.stable-entity').first(), before = await entity.getAttribute('style')
        await entity.evaluate(el => { el.dataset.retained = 'same-node' })
        await range(page, '过程阶段', 1)
        assert.notEqual(await entity.getAttribute('style'), before)
        assert.equal(await entity.getAttribute('data-retained'), 'same-node')
        assert.match(await page.locator('.narration h2').textContent(), /对象分流/)
        assert.equal(await page.locator('.stable-entity').count(), c.entities.length)
        const slider = page.getByRole('slider', { name: '过程阶段', exact: true }); await slider.focus(); await slider.press('ArrowRight')
        assert.match(await page.locator('.process-state').textContent(), /汇总交付/)
      }
      if (kind === 'question-timeline') {
        const firstWindowWidth = await page.locator('.decision-bar').first().evaluate(el => parseFloat(el.style.width))
        assert.ok(Math.abs(firstWindowWidth - (delivery.domain === 'allocation' ? 100 / 3 : 25)) < .001)
        assert.equal(await page.locator('.information-row.revealed').count(), 1)
        assert.equal((await page.locator('.information-board').textContent()).includes(c.events[1].label), false)
        await range(page, '数据时刻', 2)
        assert.equal(await page.locator('.information-row.revealed').count(), 2)
        assert.equal(await page.locator('.decision-row[data-status=executed]').count(), 1)
        assert.match(await page.locator('.narration h2').textContent(), /16:00/)
        const slider = page.getByRole('slider', { name: '数据时刻', exact: true }); await slider.focus(); await slider.press('ArrowLeft')
        assert.equal(await page.locator('.information-row.revealed').count(), 1)
        await range(page, '数据时刻', 2)
      }
      if (kind === 'question-evidence') {
        assert.equal(await page.locator('.claim-value').first().textContent(), '结果待运行')
        assert.equal(await page.locator('.claim-status.supported').count(), 0)
        const last = page.locator('.claim-card').last(); await last.focus(); await last.press('Enter')
        assert.equal(await last.getAttribute('aria-pressed'), 'true')
        assert.match(await page.locator('.narration h2').textContent(), /条件/)
      }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, `${delivery.domain}/${delivery.kind}/${width}/${i}`)
      if (delivery.domain === 'allocation' && !delivery.kind.startsWith('question-') && [1440, 390].includes(width)) {
        await page.waitForTimeout(width === 1440 ? 750 : 20)
        await page.screenshot({ path: path.join(out, `${delivery.kind}-${width}.png`), fullPage: true })
      }
      scenes.push(kind)
    }
    const download = page.waitForEvent('download')
    await page.getByRole('button', { name: '下载当前播放器状态', exact: true }).click()
    const stateFile = await download, stream = await stateFile.createReadStream(), chunks = []
    for await (const chunk of stream) chunks.push(chunk)
    const state = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    assert.equal(state.scene_id, spec.scenes.at(-1).id); assert.equal(state.playing, false)
    await page.getByRole('button', { name: '回到讲解示例并重置参数', exact: true }).click()
    assert.equal(await page.locator('.scenes button[aria-current=true]').count(), 1)
    assert.equal(await page.locator('.scenes button').first().getAttribute('aria-current'), 'true')
    assert.equal(await page.locator('.progress').textContent(), `1 / ${spec.scenes[0].steps.length}`)
    if (width === 1440 && delivery.domain === 'allocation' && delivery.kind === 'question-bounded-full') {
      for (let n = 1; n < spec.scenes[0].steps.length; n++) await page.getByRole('button', { name: '跳到下一拍', exact: true }).click()
      await page.getByRole('button', { name: '播放或暂停讲解', exact: true }).click()
      await page.waitForTimeout(3800)
      assert.match(await page.locator('.scenes button[aria-current=true]').textContent(), /证据与检验/)
      await page.getByRole('button', { name: '播放或暂停讲解', exact: true }).click()
    }
    assert.deepEqual(errors, []); assert.deepEqual(external, [])
    results.push({ domain: delivery.domain, kind: delivery.kind, width, scenes, exportedTimeIndex: state.time_index, errors, external })
    await page.close()
  }
} finally { await browser.close() }
fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(results, null, 2))
console.log(JSON.stringify({ passed: true, cases: results.length, sceneChecks: results.reduce((n, r) => n + r.scenes.length, 0) }))
