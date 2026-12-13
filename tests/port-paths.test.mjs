import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'

const root = fileURLToPath(new URL('../', import.meta.url))

test('局部生成从脚本所在检出目录定位输出，重复执行不触碰原仓库', t => {
  const checkout = copyGenerator(t)
  const resultPath = 'src/legacy/prototype/detail/result.ts'
  const target = path.join(checkout, resultPath)
  const original = fs.readFileSync(path.join(root, resultPath))
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.writeFileSync(target, "// isolated checkout\nvar builtIn=state.detailId==='p1'||state.detailId==='p3'||state.detailId==='p5';\n")
  const script = path.join(checkout, 'scripts/port/build-port.mjs')
  execFileSync(process.execPath, [script, '--case-result-fallback-only'], { cwd: root })
  const first = fs.readFileSync(target, 'utf8')
  assert.match(first, /var builtIn=!managed&&/)
  assert.match(first, /isolated checkout/)
  execFileSync(process.execPath, [script, '--case-result-fallback-only'], { cwd: path.dirname(checkout) })
  assert.equal(fs.readFileSync(target, 'utf8'), first)
  assert.deepEqual(fs.readFileSync(path.join(root, resultPath)), original)
})

test('原型分片只需仓库内输入，默认及显式输出可重复且保留无关文件', t => {
  const checkout = copyGenerator(t)
  const script = path.join(checkout, 'scripts/port/split-prototype.mjs')
  const source = path.join(checkout, 'scripts/port/source/数模演易原型v2.html')
  const output = path.join(checkout, '.artifacts/port/split')
  execFileSync(process.execPath, [script], { cwd: root })
  const first = JSON.parse(fs.readFileSync(path.join(output, 'index.json'), 'utf8'))
  assert.equal(first.source, source)
  assert.equal(first.totalChars, fs.readFileSync(source, 'utf8').length)
  assert.equal(first.anim.length, 5)
  assert(first.app.length > 0)
  const generated = [...first.app.map(r => path.join('app', r.file)), ...first.anim.map(r => path.join('anim', r.file)), 'style-0.css', 'region-shell.html', 'index.json']
  const before = generated.map(p => createHash('sha256').update(fs.readFileSync(path.join(output, p))).digest('hex'))
  fs.writeFileSync(path.join(output, 'keep.txt'), 'unrelated')
  execFileSync(process.execPath, [script], { cwd: path.dirname(checkout) })
  assert.deepEqual(generated.map(p => createHash('sha256').update(fs.readFileSync(path.join(output, p))).digest('hex')), before)
  assert.equal(fs.readFileSync(path.join(output, 'keep.txt'), 'utf8'), 'unrelated')
  const explicit = path.join(checkout, '.artifacts/custom-split')
  fs.mkdirSync(explicit, { recursive: true })
  fs.writeFileSync(path.join(explicit, 'keep.txt'), 'unrelated')
  execFileSync(process.execPath, [script, path.relative(checkout, explicit)], { cwd: checkout })
  assert.equal(fs.readFileSync(path.join(explicit, 'keep.txt'), 'utf8'), 'unrelated')
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(explicit, 'index.json'), 'utf8')), first)
})

test('全量入口读取当前检出目录的默认或显式分片，输入断言失败前不写源码', t => {
  const checkout = copyGenerator(t)
  const script = path.join(checkout, 'scripts/port/build-port.mjs')
  for (const [args, relative, cwd] of [
    [[], '.artifacts/port/split', root],
    [['.artifacts/custom-input'], '.artifacts/custom-input', checkout],
  ]) {
    const split = path.join(checkout, relative)
    fs.mkdirSync(split, { recursive: true })
    fs.writeFileSync(path.join(split, 'index.json'), JSON.stringify({ app: [] }))
    const result = spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8' })
    assert.equal(result.status, 1)
    assert(result.stdout.includes(split), result.stdout)
    assert.match(result.stderr, /分片产物里没有 ANIM_SHOT/)
    assert(!fs.existsSync(path.join(checkout, 'src')))
  }
})

function copyGenerator(t) {
  const fixtures = path.join(root, '.artifacts/port-paths-tests')
  fs.mkdirSync(fixtures, { recursive: true })
  const checkout = fs.mkdtempSync(path.join(fixtures, 'checkout-'))
  t.after(() => fs.rmSync(checkout, { recursive: true, force: true }))
  const port = path.join(checkout, 'scripts/port')
  fs.mkdirSync(path.join(port, 'source'), { recursive: true })
  for (const file of fs.readdirSync(path.join(root, 'scripts/port'))) {
    if (file.endsWith('.mjs')) fs.copyFileSync(path.join(root, 'scripts/port', file), path.join(port, file))
  }
  fs.copyFileSync(path.join(root, 'scripts/port/source/数模演易原型v2.html'), path.join(port, 'source/数模演易原型v2.html'))
  return checkout
}
