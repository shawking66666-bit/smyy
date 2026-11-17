// 全量体检 + 同步：245 公司库(只读) → 本地库/文件
// 用法：node scripts/sync-case-data-from-245.mjs --check  只读体检，什么都不写
//       node scripts/sync-case-data-from-245.mjs --sync   下载缺失/新版文件 + 更新本地库
// 覆盖范围：
//   ① 案例表内容字段（文件清单/HTML/分镜/封面）
//   ② 清单引用的所有文件（按字节大小比对，缺的或不同的从 245 只读下载）
//   ③ entries 表的 tag 标签（现有本地后端代码就读它）
//   ④ entries 表的富内容条目（guideHtml/codeFilesJson 等）——245 未提交的新后端才读，
//      本地现有代码用不上，本脚本不搬，避免制造"看似同步了"的假象
// 映射规则：按标题精确匹配；对不上的列出来人工确认，绝不自动猜。
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, statSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const CHECK = process.argv.includes('--check')
const SYNC = process.argv.includes('--sync')
if (CHECK === SYNC) {
  console.log('用法: node scripts/sync-case-data-from-245.mjs --check | --sync')
  process.exit(1)
}

const CONTAINER = 'agents-backend-demo-postgres'
const DB = ['-U', 'agent_platform', '-d', 'agents_backend_smyy']
const REMOTE = ['-h', '192.168.1.245', '-p', '5432']
const RO = ['-e', 'PGOPTIONS=-c default_transaction_read_only=on']
const PW = ['-e', 'PGPASSWORD=agent_platform']
const FILES_BASE = 'http://192.168.1.245:8081'
const LOCAL_FILES_ROOT = 'e:/company_project/gitlab-migration/smyy/public/cases'

const CASE_FIELDS = [
  'code_text', 'guide_html', 'animation_html', 'result_html', 'replay_html',
  'guide_file_name', 'animation_file_name', 'code_file_name', 'result_file_name', 'replay_file_name',
  'guide_files_json', 'code_files_json', 'result_files_json', 'animation_segments_json',
  'cover_image',
]
// 门面元数据：标题/分类/摘要等，用户能直接看到的字段
// 注意 slug/view_count/status/version/时间戳不搬：slug 是本地标识，计数是公司真实流量
const META_FIELDS = [
  'title', 'category', 'source', 'summary', 'problem_code', 'problem_type', 'published_year', 'pinned',
]
const ALL_FIELDS = [...CASE_FIELDS, ...META_FIELDS]
const SELECT_SQL =
  `select row_to_json(t) from (select slug, title, ${ALL_FIELDS.join(', ')} from smyy_outsourced_cases) t`

function remoteQuery(sql) {
  return execFileSync('docker', ['exec', ...PW, ...RO, CONTAINER, 'psql', ...REMOTE, ...DB, '-At', '-c', sql], { encoding: 'utf8' })
}
function localQuery(sql) {
  return execFileSync('docker', ['exec', ...PW, CONTAINER, 'psql', ...DB, '-At', '-c', sql], { encoding: 'utf8' })
}
const parseRows = out => out.split(/\r?\n/).filter(Boolean).map(l => JSON.parse(l))
const lit = v => (v === null || v === undefined ? 'NULL' : "'" + String(v).replace(/'/g, "''") + "'")

// 从案例行提取所有引用的文件相对路径
function extractPaths(row) {
  const paths = new Set()
  if (row.cover_image) paths.add(row.cover_image)
  for (const f of ['guide_files_json', 'code_files_json', 'result_files_json']) {
    if (!row[f]) continue
    try { JSON.parse(row[f]).forEach(it => it?.path && paths.add(it.path)) }
    catch { console.log(`  ! ${row.slug}.${f} 不是合法 JSON，跳过文件解析`) }
  }
  if (row.animation_segments_json) {
    try { JSON.parse(row.animation_segments_json).forEach(it => it?.path && paths.add(it.path)) }
    catch { console.log(`  ! ${row.slug}.animation_segments_json 不是合法 JSON，跳过文件解析`) }
  }
  return [...paths]
}

async function fetchSize(rel) {
  const res = await fetch(`${FILES_BASE}/case-files/${rel}`, { signal: AbortSignal.timeout(30000) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const buf = Buffer.from(await res.arrayBuffer())
  return buf.length
}

console.log('拉取 245 案例行（只读会话）...')
const remoteRows = parseRows(remoteQuery(SELECT_SQL))
console.log('拉取本地案例行...')
const localRows = parseRows(localQuery(SELECT_SQL))
console.log('拉取 245 tag 标签...')
const remoteTags = parseRows(remoteQuery(
  `select row_to_json(t) from (select e.case_id, e.entry_value from smyy_outsourced_cases_entries e where e.entry_key='tag') t`))
console.log('拉取本地 tag 标签...')
const localTags = parseRows(localQuery(
  `select row_to_json(t) from (select e.case_id, e.entry_value from smyy_outsourced_cases_entries e where e.entry_key='tag') t`))

// 人工确认过的标题改名映射：245 标题 => 本地标题（2026-11-16 用户确认 DWTS=dance-stars）
const TITLE_ALIASES = { '与星共舞（DWTS）': '舞动明星的数据洞察' }
const matchLocal = remoteTitle => localByTitle.get(remoteTitle) ?? localByTitle.get(TITLE_ALIASES[remoteTitle] ?? '')

const localByTitle = new Map(localRows.map(r => [r.title.trim(), r]))
const updates = [], manualReview = [], unmatchedRemote = []
for (const rr of remoteRows) {
  const lr = matchLocal(rr.title.trim())
  if (!lr) { unmatchedRemote.push(rr); continue }
  const diff = {}
  for (const f of ALL_FIELDS) if ((lr[f] ?? null) !== (rr[f] ?? null)) diff[f] = rr[f] ?? null
  if (Object.keys(diff).length) updates.push({ localSlug: lr.slug, remoteSlug: rr.slug, fields: diff })
}

// 标签差异（只在标题映射成功的案例间比）
const tagUpdates = []
if (unmatchedRemote.length === 0 || true) {
  const remoteTagByTitle = new Map()
  const idToTitle = new Map(remoteRows.map(r => [r.slug, r.title.trim()])) // 占位，真正查标题要 join
  // 245 的 tag 按 case_id 存，需查一次带 slug 的视图
  const rt = parseRows(remoteQuery(
    `select row_to_json(t) from (select c.slug, c.title, e.entry_value from smyy_outsourced_cases_entries e join smyy_outsourced_cases c on c.id=e.case_id where e.entry_key='tag') t`))
  for (const r of rt) remoteTagByTitle.set(r.title.trim(), r.entry_value)
  const lt = parseRows(localQuery(
    `select row_to_json(t) from (select c.slug, c.title, e.entry_value from smyy_outsourced_cases_entries e join smyy_outsourced_cases c on c.id=e.case_id where e.entry_key='tag') t`))
  const localTagBySlug = new Map(lt.map(r => [r.slug, r.entry_value]))
  for (const rr of remoteRows) {
    const lr = matchLocal(rr.title.trim())
    if (!lr) continue
    const rv = remoteTagByTitle.get(rr.title.trim()) ?? null
    const lv = localTagBySlug.get(lr.slug) ?? null
    if (rv !== lv) tagUpdates.push({ slug: lr.slug, value: rv })
  }
}

// 文件层：所有映射成功案例引用的文件，逐一比对本地存在性与字节数
const fileReport = []
let totalPaths = 0
for (const rr of remoteRows) {
  const lr = matchLocal(rr.title.trim())
  if (!lr) continue
  for (const rel of extractPaths(rr)) {
    totalPaths++
    const dest = join(LOCAL_FILES_ROOT, rel)
    const localSize = existsSync(dest) ? statSync(dest).size : -1
    fileReport.push({ rel, localSize, remoteSize: null, error: null })
  }
}
console.log(`\n远端引用文件共 ${totalPaths} 个，比对 245 文件服务...`)
for (const it of fileReport) {
  try { it.remoteSize = await fetchSize(it.rel) }
  catch (e) { it.error = e.message }
}

const missing = fileReport.filter(it => it.localSize < 0)
const sizeDiff = fileReport.filter(it => it.localSize >= 0 && it.remoteSize !== null && it.localSize !== it.remoteSize)
const remoteMissing = fileReport.filter(it => it.error)

console.log(`\n===== 体检报告 =====`)
console.log(`245 案例行: ${remoteRows.length}，本地: ${localRows.length}，标题匹配: ${remoteRows.length - unmatchedRemote.length}`)
console.log(`案例内容字段有差异: ${updates.length} 条`)
console.log(`tag 标签有差异: ${tagUpdates.length} 条${tagUpdates.length ? '' : ''}`)
console.log(`引用文件: ${totalPaths} 个，本地缺失: ${missing.length}，内容不同(字节数不一致): ${sizeDiff.length}，245 上取不到: ${remoteMissing.length}`)

if (unmatchedRemote.length) {
  console.log('\n-- 245 有、本地按标题找不到（人工确认，不同步）--')
  unmatchedRemote.forEach(r => console.log(`  ${r.slug} | ${r.title}`))
}
if (tagUpdates.length) {
  console.log('\n-- tag 标签差异 --')
  tagUpdates.forEach(t => console.log(`  ${t.slug} => ${t.value ?? '(清空)'}`))
}
if (missing.length) {
  console.log('\n-- 本地缺失文件 --')
  missing.forEach(it => console.log(`  ${it.rel} (${it.remoteSize ?? '?'} B)`))
}
if (sizeDiff.length) {
  console.log('\n-- 内容不同(本地 vs 245 字节数) --')
  sizeDiff.forEach(it => console.log(`  ${it.rel} 本地${it.localSize}B / 245 ${it.remoteSize}B`))
}
if (remoteMissing.length) {
  console.log('\n-- 245 文件服务取不到 --')
  remoteMissing.forEach(it => console.log(`  ${it.rel} -> ${it.error}`))
}
const okCount = fileReport.length - missing.length - sizeDiff.length - remoteMissing.length
console.log(`\n文件一致: ${okCount}/${fileReport.length}`)
if (updates.length) {
  console.log('\n-- 案例内容字段差异(每条本地 <= 245) --')
  for (const u of updates) {
    console.log(`  ${u.localSlug} <= ${u.remoteSlug}: ${Object.keys(u.fields).join(', ')}`)
  }
}

if (SYNC) {
  const downloads = [...missing, ...sizeDiff].filter(it => !it.error)
  if (downloads.length) {
    console.log(`\n下载缺失/新版文件 ${downloads.length} 个...`)
    let ok = 0
    for (const it of downloads) {
      try {
        const res = await fetch(`${FILES_BASE}/case-files/${it.rel}`, { signal: AbortSignal.timeout(30000) })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const buf = Buffer.from(await res.arrayBuffer())
        if (!buf.length) throw new Error('empty body')
        mkdirSync(dirname(join(LOCAL_FILES_ROOT, it.rel)), { recursive: true })
        writeFileSync(join(LOCAL_FILES_ROOT, it.rel), buf)
        ok++
        console.log(`  ok ${it.rel} (${buf.length} B)`)
      } catch (e) { console.log(`  ERR ${it.rel} -> ${e.message}`) }
    }
    console.log(`下载完成: ${ok}/${downloads.length}`)
  }
  if (updates.length) {
    let sql = 'BEGIN;\n' +
      updates.map(u => {
        const sets = Object.entries(u.fields).map(([f, v]) => `${f} = ${lit(v)}`).join(', ')
        return `UPDATE smyy_outsourced_cases SET ${sets} WHERE slug = ${lit(u.localSlug)};`
      }).join('\n') + '\n'
    if (tagUpdates.length) {
      for (const t of tagUpdates) {
        sql += `DELETE FROM smyy_outsourced_cases_entries WHERE case_id = (SELECT id FROM smyy_outsourced_cases WHERE slug = ${lit(t.slug)}) AND entry_key = 'tag';\n`
        if (t.value !== null) {
          sql += `INSERT INTO smyy_outsourced_cases_entries (case_id, entry_key, entry_value) SELECT id, 'tag', ${lit(t.value)} FROM smyy_outsourced_cases WHERE slug = ${lit(t.slug)};\n`
        }
      }
    }
    // version+1：后端 SmyyCaseContentResolver 按 version 缓存内容，不改 version 缓存不失效
    const slugs = [...new Set([...updates.map(u => u.localSlug), ...tagUpdates.map(t => t.slug)])]
    if (slugs.length) {
      sql += `UPDATE smyy_outsourced_cases SET version = version + 1 WHERE slug IN (${slugs.map(lit).join(', ')});\n`
    }
    sql += 'COMMIT;\n'
    console.log(`\n写入本地库（案例 ${updates.length} 条 + 标签 ${tagUpdates.length} 条）...`)
    const res = spawnSync('docker', ['exec', '-i', ...PW, CONTAINER, 'psql', ...DB, '-v', 'ON_ERROR_STOP=1'], { input: sql, encoding: 'utf8' })
    if (res.status !== 0) { console.error(res.stdout); console.error(res.stderr); process.exit(1) }
    console.log(res.stdout.trim().split(/\r?\n/).filter(l => /UPDATE|INSERT|DELETE|COMMIT/.test(l)).join('\n'))
    console.log('同步完成。刷新页面即可看到内容。')
  } else if (!downloads.length) {
    console.log('\n一切一致，无需同步。')
  }
}
