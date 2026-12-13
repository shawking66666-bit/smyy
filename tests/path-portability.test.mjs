import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createServer } from 'node:http'
import { promisify } from 'node:util'
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { browserExecutable } from '../scripts/browser-paths.mjs'

const run = promisify(execFile)
const root = fileURLToPath(new URL('../', import.meta.url))

test('案例同步在独立检出目录下载中文路径，保留既有文件，dry-run 不写入，错误返回非零', async t => {
  const fixtures = path.join(root, '.artifacts/path-portability-tests')
  fs.mkdirSync(fixtures, { recursive: true })
  const checkout = fs.mkdtempSync(path.join(fixtures, 'checkout-'))
  t.after(() => fs.rmSync(checkout, { recursive: true, force: true }))
  fs.mkdirSync(path.join(checkout, 'scripts'))
  const script = path.join(checkout, 'scripts/sync-cases-from-245.mjs')
  fs.copyFileSync(path.join(root, 'scripts/sync-cases-from-245.mjs'), script)
  const received = []
  const server = createServer((req, res) => {
    received.push(req.url)
    if (decodeURIComponent(req.url) !== '/case-files/p3/guide/指南.html') { res.writeHead(404).end(); return }
    res.writeHead(200, { 'Content-Type': 'text/html' }).end('<!doctype html><title>fixture</title>')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => server.close(resolve)))
  const source = `http://127.0.0.1:${server.address().port}`
  const refs = path.join(checkout, 'refs.txt')
  fs.writeFileSync(refs, 'p3/guide/指南.html\n')
  const options = { cwd: root, env: { ...process.env, SMYY_CASE_CONTENT_ROOT: '' } }
  const args = [script, '--refs', refs, '--source', source]
  await run(process.execPath, args, options)
  const downloaded = path.join(checkout, 'public/cases/p3/guide/指南.html')
  assert.match(fs.readFileSync(downloaded, 'utf8'), /<title>fixture<\/title>/)
  assert.deepEqual(received, ['/case-files/p3/guide/%E6%8C%87%E5%8D%97.html'])
  fs.writeFileSync(downloaded, 'keep')
  await run(process.execPath, args, options)
  assert.equal(fs.readFileSync(downloaded, 'utf8'), 'keep')
  assert.equal(received.length, 1)
  await run(process.execPath, [...args, '--force'], options)
  assert.match(fs.readFileSync(downloaded, 'utf8'), /fixture/)
  const explicit = path.join(checkout, 'explicit-content')
  await run(process.execPath, [...args, '--root', explicit, '--dry'], options)
  assert(!fs.existsSync(explicit))
  assert.equal(received.length, 2)
  await run(process.execPath, [...args, '--root', explicit], options)
  assert(fs.existsSync(path.join(explicit, 'p3/guide/指南.html')))
  await assert.rejects(run(process.execPath, [script], options), e => e.code === 1 && e.stderr.includes('--refs'))
  fs.writeFileSync(refs, '../outside.html')
  await assert.rejects(run(process.execPath, args, options), e => e.code === 1 && e.stderr.includes('相对文件路径'))
  fs.writeFileSync(refs, 'p3/missing.html')
  await assert.rejects(run(process.execPath, args, options), e => e.code === 1 && e.stdout.includes('HTTP 404'))
})

test('浏览器显式路径可覆盖，产物检查从其他 cwd 运行也读取当前仓库源码', async t => {
  const before = process.env.SMYY_BROWSER_PATH
  t.after(() => before === undefined ? delete process.env.SMYY_BROWSER_PATH : process.env.SMYY_BROWSER_PATH = before)
  process.env.SMYY_BROWSER_PATH = process.execPath
  assert.equal(browserExecutable(), process.execPath)
  const script = path.join(root, 'scripts/check-artifact-flow.mjs')
  await assert.rejects(run(process.execPath, [script], { cwd: path.dirname(root) }), e => e.code === 1 && e.stderr.includes('案例代码目录'))
  const result = await run(process.execPath, [script, path.join(root, 'public/cases/p3/code')], { cwd: path.dirname(root), maxBuffer: 8 * 1024 * 1024 })
  assert.match(result.stdout, /最终产物/)
  await assert.rejects(run(process.execPath, [path.join(root, 'scripts/verify/animation-visibility-browser.mjs'), '--e-phase2']), e => e.code === 1 && e.stderr.includes('旧 puzzle-v1 校验已退役'))
})
