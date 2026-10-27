/**
 * 把 C 题赛题数据灌进 p3（微网）案例的 data 分类。
 *
 * 走的是真实上传链路：POST /admin/case-assets 暂存 → upsert 归位，
 * 所以顺带验证了「上传案例时提交数据文件 + DB 存路径」这条新通路。
 *
 * 只用 sections.resultFiles 提交 —— 后端对 sections 里缺的 key 直接跳过，
 * 所以其它板块（16 个代码文件、指导书…）不会被这次 upsert 碰掉。
 */
import fs from 'node:fs'
import path from 'node:path'

const BASE = 'http://127.0.0.1:8081'
const TOKEN = fs.readFileSync('.tmpaudit/token.txt', 'utf8').trim()
const PROTO = 'p3'
const SRC = 'D:/Desktop/数模演易临时文件/竞赛题目/C题'

/** 展示名 ← 实际文件：附件5 里是官方参考结果，加前缀避免与附件1~4 混淆 */
const PLAN = [
  ['附件/附件1.xlsx', '附件1.xlsx'],
  ['附件/附件2.xlsx', '附件2.xlsx'],
  ['附件/附件3.xlsx', '附件3.xlsx'],
  ['附件/附件4.xlsx', '附件4.xlsx'],
  ['附件/附件5/result1.xlsx', '附件5-result1.xlsx'],
  ['附件/附件5/result2.xlsx', '附件5-result2.xlsx'],
  ['附件/附件5/result3.xlsx', '附件5-result3.xlsx'],
  ['附件/附件5/result4-2.xlsx', '附件5-result4-2.xlsx'],
  ['附件/附件5/result4-3.xlsx', '附件5-result4-3.xlsx'],
]

const auth = { Authorization: `Bearer ${TOKEN}` }

async function getJson(url, init) {
  const res = await fetch(url, init)
  const text = await res.text()
  if (!res.ok) throw new Error(`${url} → ${res.status} ${text.slice(0, 300)}`)
  return text ? JSON.parse(text) : null
}

async function main() {
  const cur = await getJson(`${BASE}/api/smyy/cases/${PROTO}`)
  console.log(`当前案例：${cur.title}（v${cur.version}）`)

  /* 已有成果条目原样回传（含 path/url），否则这次 upsert 会把它们清掉 */
  const existing = cur.resultFilesJson ? JSON.parse(cur.resultFilesJson) : []
  console.log(`已有成果条目 ${existing.length} 个：${existing.map((x) => `${x.name}[${x.category || 'paper'}]`).join(', ') || '（无）'}`)

  const kept = existing
    .filter((x) => (x.category || 'paper') !== 'data')
    .map((x) => ({
      name: x.name,
      category: x.category || 'paper',
      kind: x.kind,
      path: x.path,
      url: x.url,
      size: x.size,
      mime: x.mime,
    }))

  const staged = []
  for (const [rel, display] of PLAN) {
    const abs = path.join(SRC, rel)
    if (!fs.existsSync(abs)) {
      console.warn(`跳过（不存在）：${abs}`)
      continue
    }
    const fd = new FormData()
    fd.append('file', new Blob([fs.readFileSync(abs)]), display)
    fd.append('category', 'data')
    const asset = await getJson(`${BASE}/api/smyy/admin/case-assets`, { method: 'POST', headers: auth, body: fd })
    console.log(`暂存 ${display} → token ${asset.token.slice(0, 8)}…（${asset.size} B）`)
    staged.push({ name: display, category: 'data', kind: 'binary', token: asset.token })
  }

  if (!staged.length) throw new Error('没有任何文件被暂存，终止')

  const body = {
    protoId: PROTO,
    title: cur.title,
    tag: cur.tag,
    year: cur.year,
    category: cur.category,
    problemType: cur.problemType,
    problemCode: cur.problemCode,
    pinned: cur.pinned,
    /* 只提交 resultFiles：其它 key 缺席 = 后端保留原值 */
    sections: { resultFiles: JSON.stringify([...kept, ...staged]) },
  }
  const saved = await getJson(`${BASE}/api/smyy/admin/cases`, {
    method: 'POST',
    headers: { ...auth, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })

  console.log(`\n提交完成，版本 v${saved.version}，resultFiles 共 ${JSON.parse(saved.resultFilesJson || '[]').length} 条`)
  const after = JSON.parse(saved.resultFilesJson || '[]')
  for (const f of after) {
    console.log(`  [${f.category || 'paper'}] ${f.name} → ${f.path || '(无 path)'} ${f.size ? `(${f.size} B)` : ''}`)
  }

  /* 校验：每个 path 都该能通过静态映射取到 */
  console.log('\n静态资源可达性：')
  for (const f of after.filter((x) => (x.category || 'paper') === 'data')) {
    const url = f.url || (f.path ? `/case-files/${f.path}` : '')
    const res = await fetch(`${BASE}${url}`, { method: 'HEAD' })
    console.log(`  ${res.status}  ${url}`)
  }

  /* 代码板块没被这次 upsert 动过？ */
  const again = await getJson(`${BASE}/api/smyy/cases/${PROTO}`)
  const codes = again.codeFilesJson ? JSON.parse(again.codeFilesJson).length : 0
  console.log(`\n回归检查：代码文件仍为 ${codes} 个（应为 16）`)
}

main().catch((e) => {
  console.error('失败：', e.message)
  process.exit(1)
})
