import fs from 'node:fs'
import path from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
const root = path.resolve(import.meta.dirname, '../..')
let source = fs.readFileSync(path.join(root, 'tests/outsourced-cases.test.mjs'), 'utf8')
source = "import { execFileSync } from 'node:child_process'\n" + source
source = source.replace("const root = path.resolve(import.meta.dirname, '..')", "const root = path.resolve(import.meta.dirname, '../..')")
source = source.replace('      setup(api) {', `      setup(api) {
        api.onLoad({ filter: /\\.ts$/ }, ({ path: file }) => {
          const relative = path.relative(root, file).replace(/\\\\/g, '/')
          if (!relative.startsWith('src/')) return
          try { return { contents: execFileSync('git', ['show', 'HEAD:' + relative], { cwd: root, encoding: 'utf8' }), loader: 'ts' } }
          catch { return }
        })
`)
const target = path.join(import.meta.dirname, 'baseline.test.mjs')
fs.writeFileSync(target, source)
const result = spawnSync(process.execPath, ['--test', target], { cwd: root, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 })
fs.writeFileSync(path.join(import.meta.dirname, 'baseline.log'), result.stdout + result.stderr)
console.log('HEAD source baseline exit:', result.status)
for (const line of (result.stdout + result.stderr).split('\n')) if (line.length < 700 && /TypeError|tests |pass |fail |VITE_AUTH_MODE/.test(line)) console.log(line)
