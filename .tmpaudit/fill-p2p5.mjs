/**
 * p2 / p5 代码文件补齐（2026-10-23）。
 *
 * 背景：主表这两条只剩 1 个代码文件，entries 子表里有 5 个（245 后端写的内联 text）。
 * 合并规则：按「去掉版本号的主干名」对齐同一个文件，**取版本号高的那一份**；
 * 只有一边有的条目直接保留。这样既补齐，也不会拿旧版覆盖新版。
 *
 * p2  主表 01_v2  vs entries 01_v5  → 取 v5（entries 是 245 上最后上传的完整一套）
 * p5  主表 01_v3  vs entries 01_v1  → 取 v3（主表更新），02-05 从 entries 补
 */
import fs from 'node:fs'

const BASE = 'http://127.0.0.1:8081'
const TOKEN = fs.readFileSync('.tmpaudit/token.txt', 'utf8').trim()
const auth = { Authorization: `Bearer ${TOKEN}` }
const entries = JSON.parse(fs.readFileSync('.tmpaudit/entries-codes.json', 'utf8'))

async function getJson(url, init) {
  const res = await fetch(url, init)
  const text = await res.text()
  if (!res.ok) throw new Error(`${url} → ${res.status} ${text.slice(0, 300)}`)
  return text ? JSON.parse(text) : null
}

/** p2_case_code_02_v5.py → { stem: 'p2_case_code_02', version: 5, ext: '.py' } */
function parse(name) {
  const m = /^(.*)_v(\d+)(\.[a-z0-9]+)$/i.exec(String(name || ''))
  if (!m) return { stem: String(name || ''), version: 0, ext: '' }
  return { stem: m[1], version: Number(m[2]), ext: m[3] }
}

for (const proto of ['p2', 'p5']) {
  const cur = await getJson(`${BASE}/api/smyy/cases/${proto}`)
  const mine = JSON.parse(cur.codeFilesJson || '[]')
  const theirs = JSON.parse(entries[proto] || '[]')

  /** stem → 选中的条目（主表条目保持 {name,path,...} 形态，entries 条目带 text） */
  const chosen = new Map()

  for (const f of theirs) {
    const p = parse(f.name)
    chosen.set(p.stem, { file: f, version: p.version, from: 'entries' })
  }
  for (const f of mine) {
    const p = parse(f.name)
    const prev = chosen.get(p.stem)
    if (!prev || p.version >= prev.version) {
      chosen.set(p.stem, { file: f, version: p.version, from: 'main' })
    }
  }

  const out = [...chosen.values()]
    .sort((a, b) => a.file.name.localeCompare(b.file.name, 'en', { numeric: true }))
    .map(({ file, from }) => {
      if (from === 'main') {
        /* 主表条目原样回传（含 path/url/size/order…），后端对无 text 的条目不做落盘 */
        return { ...file }
      }
      /* entries 条目：只带 name + text，交给后端落盘成文件并补 path */
      return { name: file.name, text: file.text }
    })

  console.log(`\n[${proto}] 主表 ${mine.length} → 合并后 ${out.length} 个`)
  for (const { file, version, from } of [...chosen.values()]) {
    console.log(`  ${file.name.padEnd(26)} v${version}  ← ${from}`)
  }

  if (out.length <= mine.length) {
    console.log('  已无缺失，跳过提交')
    continue
  }

  const saved = await getJson(`${BASE}/api/smyy/admin/cases`, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      protoId: proto,
      title: cur.title,
      tag: cur.tag,
      year: cur.year,
      category: cur.category,
      problemType: cur.problemType,
      problemCode: cur.problemCode,
      pinned: cur.pinned,
      sections: { codeFiles: JSON.stringify(out) },
    }),
  })
  const after = JSON.parse(saved.codeFilesJson || '[]')
  console.log(`  提交完成 v${saved.version}，现有 ${after.length} 个：${after.map((f) => f.name).join(', ')}`)
  console.log(`  path 检查：${after.filter((f) => f.path).length}/${after.length} 有条目路径`)
}

/* 最终回归：10 个案例的文件数量 */
console.log('\n=== 全部案例回归 ===')
const all = await getJson(`${BASE}/api/smyy/cases`)
for (const x of all.items) {
  const c = x.codeFilesJson ? JSON.parse(x.codeFilesJson) : []
  const d = x.resultFilesJson ? JSON.parse(x.resultFilesJson).filter((f) => f.category === 'data') : []
  console.log(`  ${x.protoId.padEnd(4)} 代码 ${String(c.length).padStart(2)} 个 · 数据 ${d.length} 个 · 缺失 ${c.filter((f) => f.missing).length}`)
}
