import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const require = createRequire('C:/Users/ASUS/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/package.json')
const { chromium } = require('playwright')
const [report, unpacked, evidenceFile] = process.argv.slice(2)
if (!report || !unpacked) throw new Error('Usage: node s2-animation-browser.mjs <quality_report.json> <unpacked directory> [browser-evidence.json]')
const reportBytes = readFileSync(report)
const { html_files: names, parts } = JSON.parse(reportBytes)
const fileUrl = name => pathToFileURL(path.resolve(unpacked, name)).href
const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true })
const sha256 = value => createHash('sha256').update(value).digest('hex')
const evidence = { quality_report_sha256: sha256(reportBytes), html_sha256: {}, scenes: [] }

async function geometry(active, slot) {
  return active.locator('.pz-slot').evaluateAll(async (slots, slot) => {
    const svg = slots.find(node => node.dataset.slot === slot)?.querySelector('svg')
    if (!svg?.clientWidth || !svg.clientHeight) return []
    const transitions = svg.getAnimations({ subtree: true })
      .filter(animation => Number.isFinite(animation.effect?.getComputedTiming().endTime))
    await Promise.allSettled(transitions.map(animation => animation.finished))
    const shapes = svg.querySelectorAll('circle,ellipse,line,path,polygon,polyline,rect,use')
    return [...shapes].filter(shape => {
      if (shape.closest('defs')) return false
      for (let node = shape; node && node !== svg; node = node.parentElement) {
        if (node.style.display === 'none' || node.style.visibility === 'hidden'
            || node.getAttribute('display') === 'none' || node.getAttribute('visibility') === 'hidden') return false
      }
      return shape.getAttribute('stroke') !== 'transparent'
        || ![null, 'none', 'transparent'].includes(shape.getAttribute('fill'))
    }).map(shape => {
      const attrs = ['x', 'y', 'x1', 'x2', 'y1', 'y2', 'cx', 'cy', 'r', 'rx', 'ry', 'width', 'height',
        'd', 'points', 'transform', 'fill', 'stroke', 'stroke-width', 'opacity', 'href']
      const groups = []
      for (let node = shape; node !== svg; node = node.parentElement) {
        groups.push([node.style.transform, node.getAttribute('transform'), node.getAttribute('class'),
          node.style.opacity, node.getAttribute('opacity'), node.getAttribute('data-active')])
      }
      return [shape.tagName, ...attrs.map(key => shape.getAttribute(key)), shape.style.fill,
        shape.style.stroke, shape.style.opacity, groups]
    })
  }, slot)
}

async function checkMechanism(active, act, quality, sceneEvidence) {
  const figures = quality?.condition_figures
  if (!figures || figures.compared_conditions.length < 2) return
  const { main_slot: slot, changed_slots: changed, compared_conditions: conditions, main_state_groups: groups } = figures
  const sliders = active.locator('input[type=range]')
  const buttons = active.locator('.pz-cond__btn')
  const buttonValues = await buttons.evaluateAll(nodes => nodes.map(node => node.dataset.value))
  const sliderSpecs = Object.values(act.spec.slots).flatMap(slot => Array.isArray(slot) ? slot : slot.items ?? [slot])
    .filter(item => item.type === 'text.slider' && (!item.from || item.from === (act.spec.link.id || 'cond')))
  const slide = sliderSpecs.length === 1 && await sliders.count() === 1 ? sliderSpecs[0] : undefined
  const result = { slot, expected_feedback: quality.expected_feedback, configured_change: changed.includes(slot),
    states: [], status: 'NOT_TESTED' }
  sceneEvidence.mechanism = result
  if (!slide && !conditions.every(condition => buttonValues.includes(condition))) {
    result.reason = '未找到可逐档驱动的滑杆或条件按钮'
    return
  }
  for (const condition of conditions) {
    let sliderValue
    if (slide) {
      const index = slide.items?.findIndex(item => String(typeof item === 'object' ? item.value : item) === condition)
      const value = slide.items ? index : Number(condition)
      if (!Number.isFinite(value) || index === -1) {
        result.reason = '滑杆无法表达讲解条件'
        break
      }
      sliderValue = String(value)
      await sliders.fill(sliderValue)
    } else {
      await buttons.nth(buttonValues.indexOf(condition)).click()
    }
    await active.page().waitForFunction(({ actId, condition }) =>
      [...document.querySelectorAll('.pz-act.is-active')].some(node =>
        node.dataset.id === actId && node.querySelector('.pz-act__inner > div')?.dataset.condition === condition),
    { actId: act.id, condition }, { timeout: 4000 })
    if (slide) assert.equal(await sliders.inputValue(), sliderValue, 'Slider position differs from the applied condition')
    const shapes = await geometry(active, slot)
    result.states.push({ value: condition, shape_count: shapes.length, geometry_sha256: sha256(JSON.stringify(shapes)) })
  }
  if (result.states.length !== conditions.length) return
  if (result.states.some(state => state.shape_count === 0)) {
    result.reason = '主图没有可观测的 SVG 图形'
    if (result.configured_change) result.status = 'FAIL'
    return
  }
  const different = new Set(result.states.map(state => state.geometry_sha256)).size > 1
  const observed = new Map()
  const missingChange = groups && result.states.some(({ geometry_sha256: signature }, index) => {
    if (!observed.has(signature)) observed.set(signature, groups[index])
    return observed.get(signature) !== groups[index]
  })
  if (missingChange) {
    result.status = 'FAIL'
    result.reason = '部分应有区别的条件呈现了相同的主图'
    return
  }
  result.status = different && (!groups || new Set(groups).size > 1)
    ? 'PASS' : result.configured_change ? 'FAIL' : 'NOT_TESTED'
  if (!different) result.reason = '条件切换后，主图几何和图形样式一致'
}

try {
  for (const [width, reducedMotion] of [[390, 'no-preference'], [1440, 'no-preference'], [390, 'reduce']]) {
    const page = await browser.newPage({ viewport: { width, height: 900 }, offline: true,
      reducedMotion })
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
      assert.equal(await page.locator('[data-act="fx"]').getAttribute('aria-pressed'), String(reducedMotion === 'no-preference'))
      const nav = await page.locator('.pz-partnav').boundingBox()
      assert.ok((await page.locator('.pz-tools').boundingBox()).y >= nav.y + nav.height, 'Playback tools must not cover chapter navigation')
      await page.getByRole('button', { name: '自动讲解' }).click()
      await page.locator('.pz-narration').waitFor({ state: 'visible' })
      const pause = page.locator('[data-act="pause"]')
      await pause.click()
      assert.equal(await pause.textContent(), '继续')
      await pause.click()
      assert.equal(await pause.textContent(), '暂停')
      assert.ok(await page.locator('.pz-narration').evaluate(caption =>
        caption.getBoundingClientRect().top >= document.querySelector('.pz-viewport').getBoundingClientRect().bottom
      ), 'Narration needs space outside the slide viewport')
      await page.getByRole('button', { name: '重播本幕' }).click()
      const firstCaption = await page.locator('#puzzle-data').evaluate(node =>
        JSON.parse(node.textContent).acts[0].script[0].caption
      )
      if (!firstCaption.includes('$') && !firstCaption.includes('\\')) {
        await page.locator('.pz-narration').filter({ hasText: firstCaption }).waitFor({ state: 'visible' })
      }
      assert.equal(await page.locator('[data-act="auto"]').getAttribute('aria-pressed'), 'true')
      const slider = page.locator('.pz-act.is-active input[type=range]').first()
      if (await slider.isVisible() && await slider.isEnabled()) {
        const atEnd = await slider.evaluate(input => input.value === input.max)
        await slider.press(atEnd ? 'Home' : 'End')
        await page.waitForFunction(() => document.querySelector('[data-act="auto"]').getAttribute('aria-pressed') === 'false')
      } else {
        await page.locator('[data-act="auto"]').click()
      }
      await page.keyboard.press('Escape')
      assert.equal(await more.getAttribute('aria-expanded'), 'false')
    }
    for (const [index, name] of names.entries()) {
      if (index > 0) await page.locator('.pz-partnav a').nth(index).click()
      await page.waitForURL(fileUrl(name))
      evidence.html_sha256[name] ??= sha256(readFileSync(path.resolve(unpacked, name)))
      const payload = await page.locator('#puzzle-data').evaluate(node => JSON.parse(node.textContent))
      const part = index === 0 ? 'global' : `q${String(index).padStart(2, '0')}`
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
        const sceneEvidence = { width, reduced_motion: reducedMotion, file: name, act: payload.acts[actIndex].id }
        evidence.scenes.push(sceneEvidence)
        if (reducedMotion === 'reduce') continue
        try {
          await checkMechanism(active, payload.acts[actIndex], parts?.[part]?.[actIndex], sceneEvidence)
        } catch (error) {
          sceneEvidence.mechanism = { ...sceneEvidence.mechanism, status: 'FAIL', reason: error.message }
        }
        if (sceneEvidence.mechanism?.status === 'FAIL') {
          console.error(`${location}: ${sceneEvidence.mechanism.reason}`)
        }
      }
    }
    await page.locator('.pz-partnav a').first().click()
    await page.waitForURL(fileUrl(names[0]))
    assert.deepEqual(errors, [])
    const checked = evidence.scenes.filter(scene => scene.width === width && scene.reduced_motion === reducedMotion && scene.mechanism)
    const count = status => checked.filter(scene => scene.mechanism.status === status).length
    console.log(`${width} px, ${reducedMotion}: ${names.length} local pages passed layout/navigation, mechanism PASS=${count('PASS')} FAIL=${count('FAIL')} NOT_TESTED=${count('NOT_TESTED')}`)
    await page.close()
  }
  if (evidence.scenes.some(scene => scene.mechanism?.status === 'FAIL')) process.exitCode = 1
} finally {
  await browser.close()
  if (evidenceFile) writeFileSync(evidenceFile, JSON.stringify(evidence, null, 2) + '\n')
}
