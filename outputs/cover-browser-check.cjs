const fs = require('node:fs')
const path = require('node:path')
const http = require('node:http')
const assert = require('node:assert/strict')
const { createRequire } = require('node:module')
const root = path.resolve(__dirname, '..')
const projectRequire = createRequire(path.join(root, 'package.json'))
const { build } = projectRequire(projectRequire.resolve('esbuild', { paths: [projectRequire.resolve('vite')] }))
const { chromium } = require('C:/Users/ASUS/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright')
const fixture = fs.readFileSync(path.join(root, 'public/cases/p1/cover/cover.jpg'))

;(async () => {
  const bundle = await build({
    stdin: {
      contents: `export {applyCaseLibrary,carGo,carMove,refreshCarouselSize,stopCarousel} from '@/legacy/prototype/home';
        export {createPinia,setActivePinia} from 'pinia';`,
      resolveDir: root, loader: 'ts',
    },
    bundle: true, platform: 'browser', format: 'iife', globalName: 'covers', write: false,
    define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{"BASE_URL":"/","VITE_AUTH_MODE":"mock"}' },
    plugins: [{ name: 'alias', setup(api) {
      api.onResolve({ filter: /^@\// }, args => ({ path: path.join(root, 'src', args.path.slice(2)) + '.ts' }))
    } }],
  })
  const server = http.createServer((req, res) => {
    if (req.url === '/bundle.js') {
      res.setHeader('Content-Type', 'text/javascript')
      res.end(bundle.outputFiles[0].text)
      return
    }
    res.setHeader('Content-Type', 'text/html')
    res.end(`<!doctype html><style>
      #car-view{width:960px;overflow:hidden}#car-track{display:flex;gap:16px}
      .pcard{flex:0 0 300px}.cover{height:88px}.cover-image{width:100%;height:100%;object-fit:cover}
      </style><div id="filters"></div><div class="hero-reco"><div id="car-view"><div id="car-track"></div></div></div>
      <div id="car-dots"></div><button id="car-prev"></button><button id="car-next"></button><div id="grid"></div>
      <script src="/bundle.js"></script>`)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  let browser
  try {
    browser = await chromium.launch({ executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', headless: true })
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: 1 })
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    const requests = []
    await page.route('**/case-files/**', async route => {
      const url = route.request().url()
      requests.push(url)
      if (url.includes('/p1/') && url.includes('thumbnail.jpg')) {
        await route.fulfill({ status: 404 })
      } else {
        await route.fulfill({ contentType: 'image/jpeg', body: fixture })
      }
    })
    await page.goto(`http://127.0.0.1:${server.address().port}`)
    await page.evaluate(() => {
      covers.setActivePinia(covers.createPinia())
      covers.applyCaseLibrary(Array.from({ length: 30 }, (_, i) => ({
        protoId: `p${i + 1}`, title: `案例 ${i + 1}`, category: '国赛本科', year: '2026', pinned: true,
        coverImage: `/case-files/p${i + 1}/cover/cover-123.png`,
      })))
      covers.stopCarousel()
    })
    await page.waitForFunction(() => [...document.querySelectorAll('.cover-image[src]')].every(img => img.complete && img.naturalWidth))
    const initial = await page.locator('.cover-image[src]').count()
    assert.equal(initial, 5)
    assert.equal(requests.filter(url => url.includes('thumbnail.jpg')).length, 5)
    assert.ok(requests.some(url => url.endsWith('/p1/cover/cover-123.png')))
    assert.ok(requests.every(url => !url.includes('width=960')))
    await page.evaluate(() => { covers.carGo(20); covers.stopCarousel() })
    await page.waitForFunction(() => [...document.querySelectorAll('.cover-image[src]')].every(img => img.complete && img.naturalWidth))
    assert.equal(await page.locator('.cover-image[src]').count(), 10)
    await page.evaluate(() => { covers.carGo(29); covers.carMove(1); covers.stopCarousel() })
    await page.evaluate(() => { document.getElementById('car-view').style.width = '440px'; covers.refreshCarouselSize() })
    await page.waitForFunction(() => [...document.querySelectorAll('.cover-image[src]')].every(img => img.complete && img.naturalWidth))
    assert.equal(await page.locator('.cover-image[src]').count(), 3)
    assert.deepEqual(errors, [])
    const retina = await browser.newPage({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: 2 })
    const retinaRequests = []
    await retina.route('**/case-files/**', async route => {
      retinaRequests.push(route.request().url())
      await route.fulfill({ contentType: 'image/jpeg', body: fixture })
    })
    await retina.goto(`http://127.0.0.1:${server.address().port}`)
    await retina.evaluate(() => {
      covers.setActivePinia(covers.createPinia())
      covers.applyCaseLibrary([{ protoId: 'p2', title: '高分屏封面', coverImage: '/case-files/p2/cover/cover-123.png' }])
      covers.stopCarousel()
    })
    await retina.waitForFunction(() => document.querySelector('.cover-image').naturalWidth > 0)
    assert.equal(retinaRequests.length, 1)
    assert.ok(retinaRequests[0].endsWith('width=960'))
    const result = { initialCoverElements: initial, initialThumbnailRequests: 5, cases: 30, jump: 'pass', wrap: 'pass', resize: 'pass', originalFallback: 'pass', retina: '960px pass', pageErrors: errors }
    fs.writeFileSync(path.join(__dirname, 'cover-browser-result.json'), JSON.stringify(result, null, 2))
    console.log(JSON.stringify(result))
  } finally {
    if (browser) await browser.close()
    await new Promise(resolve => server.close(resolve))
  }
})().catch(error => { console.error(error); process.exitCode = 1 })
