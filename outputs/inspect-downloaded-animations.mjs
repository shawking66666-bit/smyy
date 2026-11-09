import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
const require = createRequire('C:/Users/ASUS/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/package.json')
const { chromium } = require('playwright')
const names = ['01_全局问题分析', '02_问题一分析', '03_问题二分析', '04_问题三分析', '05_问题四分析']
const output = path.resolve('outputs/downloaded-animation-review')
fs.mkdirSync(output, { recursive: true })
const browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true })
const report = []
for (const name of names) {
  const file = `C:/Users/ASUS/Downloads/可视化演示-${name} (1).html`
  const raw = fs.readFileSync(file, 'utf8')
  const data = JSON.parse(raw.match(/<script[^>]*id="DATA"[^>]*>([\s\S]*?)<\/script>/)[1])
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' })
  const errors = []; page.on('pageerror', e => errors.push(e.message))
  const requests = []; page.on('requestfailed', req => requests.push({ url: req.url(), error: req.failure()?.errorText }))
  await page.goto(pathToFileURL(file).href)
  await page.waitForTimeout(500)
  const scenes = []
  for (let i = 0; i < data.scenes.length; i++) {
    if (i) await page.locator(`#dots [data-i="${i}"]`).click()
    await page.waitForTimeout(120)
    scenes.push(await page.evaluate(() => {
      const scene = document.querySelector('.scene.active')
      return {
        title: document.querySelector('#scTitle')?.textContent,
        textLength: scene?.textContent.length,
        blocks: [...scene.querySelector('.wrap').children].map(el => ({ tag: el.tagName, cls: el.className, text: el.textContent.trim().slice(0, 100), height: el.getBoundingClientRect().height, htmlLength: el.innerHTML.length })),
        canvases: [...scene.querySelectorAll('canvas')].map(cv => ({ id: cv.id, width: cv.width, height: cv.height, ink: [...cv.getContext('2d').getImageData(0,0,cv.width,cv.height).data].filter((v,i) => i % 4 === 3 && v > 0).length })),
        overflow: scene.scrollWidth > scene.clientWidth,
        invalidText: scene.textContent.match(/undefined|NaN|\[object Object\]|__[A-Z_]+__/g),
      }
    }))
    if (i < 2) await page.screenshot({ path: path.join(output, `${name}-${i + 1}.png`) })
  }
  report.push({ name, protocol: data.protocol ?? 'legacy scene_map', errors, requests, dataSummary: data.scenes.map(s => ({ title: s.title, blocks: s.blocks.map(b => ({ type: b.type, keys: Object.keys(b), ...(b.type === 'chart' ? { chart: b.chart, spec: b.spec } : {}) })) })), scenes })
  await page.close()
}
await browser.close()
fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2))
console.log(JSON.stringify(report.map(p => ({ name: p.name, protocol: p.protocol, errors: p.errors, failedRequests: p.requests, scenes: p.scenes.map(s => ({ title: s.title, emptyBlocks: s.blocks.filter(b => !b.text && b.htmlLength < 100), canvases: s.canvases, overflow: s.overflow, invalidText: s.invalidText })), blockTypes: p.dataSummary.map(s => s.blocks.map(b => `${b.type}(${b.keys.join(',')})`)) })), null, 2))
