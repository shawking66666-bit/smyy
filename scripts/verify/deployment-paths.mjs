import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const dist = fileURLToPath(new URL('../../dist/', import.meta.url))
const manifest = JSON.parse(fs.readFileSync(path.join(dist, 'samples/2026-national-c/manifest.json'), 'utf8'))
const required = [
  'index.html', 'brand/mms-symbol.png', 'python-worker.js', 'python/pyodide.js',
  'python/pyodide.asm.wasm', 'python/python_stdlib.zip', 'python/runtime.json', 'python/pulp.py',
  'samples/2026-national-c/manifest.json',
  ...manifest.files.map(file => 'samples/2026-national-c/' + file.path),
  'pdfjs/cmaps/' + fs.readdirSync(path.join(dist, 'pdfjs/cmaps'))[0],
  'pdfjs/standard_fonts/' + fs.readdirSync(path.join(dist, 'pdfjs/standard_fonts'))[0],
]
for (const relative of required) assert(fs.statSync(path.join(dist, relative)).isFile(), relative)
const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8')
for (const match of html.matchAll(/(?:src|href)="([^"?#]+)(?:[?#][^"]*)?"/g)) {
  if (/^(https?:|data:)/.test(match[1])) continue
  assert(fs.existsSync(path.join(dist, match[1].replace(/^\//, ''))), match[1])
}
console.log(`本地 dist 路径检查通过：${required.length} 项资源与 index 引用`)

const base = process.argv[2]
if (base) {
  const origin = new URL(base.endsWith('/') ? base : base + '/')
  const casesUrl = new URL('/api/smyy/cases', origin)
  const cases = await fetch(casesUrl, { signal: AbortSignal.timeout(10000) })
  assert(cases.ok && /json/i.test(cases.headers.get('content-type') || ''), `案例接口：HTTP ${cases.status} ${casesUrl}`)
  const listing = await cases.json()
  assert(Array.isArray(listing.items), '案例接口未返回预期的 items 列表')
  const cover = listing.items.find(item => typeof item.coverImage === 'string' && item.coverImage.startsWith('/case-files/'))
  if (cover) {
    const url = new URL(cover.coverImage, origin)
    const response = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(10000) })
    assert(response.ok && /^image\//i.test(response.headers.get('content-type') || ''), `案例内容根资源不可读：${url}`)
    console.log(`持久案例资源正常：${url}`)
  } else {
    console.log('当前列表没有 /case-files 封面，持久案例资源需另行核对')
  }
  for (const [relative, type] of [
    ['brand/mms-symbol.png', /^image\//i],
    ['python-worker.js', /javascript|ecmascript/i],
    ['python/pyodide.asm.wasm', /wasm|octet-stream/i],
    ['samples/2026-national-c/manifest.json', /json/i],
    ['pdfjs/cmaps/' + fs.readdirSync(path.join(dist, 'pdfjs/cmaps'))[0], /^(?!text\/html)/i],
  ]) {
    const url = new URL(relative.split('/').map(encodeURIComponent).join('/'), origin)
    const response = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(10000) })
    const contentType = response.headers.get('content-type') || ''
    assert(response.ok && type.test(contentType), `资源：HTTP ${response.status} ${contentType} ${url}`)
    console.log(`远程资源正常：${url}`)
  }
  console.log(`远程只读路径检查通过：${origin.href}（不含登录、智能体运行和后台上传验收）`)
}
