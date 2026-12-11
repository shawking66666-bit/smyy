// 从 245 部署同步案例文件到本地 public/cases
// 用法：node scripts/sync-cases-from-245.mjs --refs <相对路径清单> [--source <后端地址>] [--root <内容根>] [--dry] [--force]
import { existsSync, mkdirSync, readFileSync, writeFileSync, statSync } from 'node:fs'
import { dirname, resolve, sep, isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const { values } = parseArgs({ options: {
  refs: { type: 'string' }, source: { type: 'string' }, root: { type: 'string' },
  dry: { type: 'boolean' }, force: { type: 'boolean' },
} })
if (!values.refs) {
  console.error('用法：node scripts/sync-cases-from-245.mjs --refs <清单文件> [--source <后端地址>] [--root <内容根>] [--dry] [--force]')
  process.exit(1)
}
const ROOT = resolve(values.root || process.env.SMYY_CASE_CONTENT_ROOT || fileURLToPath(new URL('../public/cases/', import.meta.url)))
const BASE = (values.source || process.env.CASE_SRC || 'http://192.168.1.245:18083').replace(/\/+$/, '')
const REFS = resolve(values.refs)
const FORCE = values.force
const DRY = values.dry

const refs = readFileSync(REFS, 'utf8').split(/\r?\n/).map(s => s.trim().replace(/\\/g, '/')).filter(Boolean)
for (const rel of refs) {
  if (isAbsolute(rel) || /^[A-Za-z]:/.test(rel) || !resolve(ROOT, rel).startsWith(ROOT + sep)) {
    throw new Error(`清单必须使用内容根内的相对文件路径：${rel}`)
  }
}
console.log(`refs=${refs.length} root=${ROOT} src=${BASE}`)

let ok = 0, skip = 0, fail = 0
const failed = []

for (const rel of refs) {
  const dest = resolve(ROOT, rel)
  if (!FORCE && existsSync(dest) && statSync(dest).size > 0) { skip++; continue }
  if (DRY) { console.log('would fetch', rel); continue }
  try {
    const res = await fetch(`${BASE}/case-files/${rel.split('/').map(encodeURIComponent).join('/')}`, { signal: AbortSignal.timeout(30000) })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const buf = Buffer.from(await res.arrayBuffer())
    if (!buf.length) throw new Error('empty body')
    mkdirSync(dirname(dest), { recursive: true })
    writeFileSync(dest, buf)
    ok++
    console.log(`ok  ${rel} (${buf.length} B)`)
  } catch (e) {
    fail++
    failed.push(`${rel} -> ${e.message}`)
    console.log(`ERR ${rel} -> ${e.message}`)
  }
}

console.log(`\nresult: downloaded=${ok} skipped=${skip} failed=${fail}`)
if (failed.length) { console.log('failed list:'); failed.forEach(f => console.log('  ' + f)) }
if (fail) process.exitCode = 1
