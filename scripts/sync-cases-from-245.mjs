// 从 245 部署同步案例文件到本地 public/cases
// 用法：node scripts/sync-cases-from-245.mjs [--dry] [--force]
import { existsSync, mkdirSync, readFileSync, writeFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'

const ROOT = 'D:/Desktop/数模演易总文件/smyy/smyy/public/cases'
const BASE = process.env.CASE_SRC || 'http://192.168.1.245:8081'
const REFS = process.argv.includes('--refs')
  ? process.argv[process.argv.indexOf('--refs') + 1]
  : 'C:/Users/Stitch/AppData/Local/Temp/refs.txt'
const FORCE = process.argv.includes('--force')
const DRY = process.argv.includes('--dry')

const refs = readFileSync(REFS, 'utf8').split(/\r?\n/).map(s => s.trim()).filter(Boolean)
console.log(`refs=${refs.length} root=${ROOT} src=${BASE}`)

let ok = 0, skip = 0, fail = 0
const failed = []

for (const rel of refs) {
  const dest = join(ROOT, rel)
  if (!FORCE && existsSync(dest) && statSync(dest).size > 0) { skip++; continue }
  if (DRY) { console.log('would fetch', rel); continue }
  try {
    const res = await fetch(`${BASE}/case-files/${rel}`, { signal: AbortSignal.timeout(30000) })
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
