// 正式站(smyy.tipdm.cn) → 本地库/文件 全量同步（2026-12-02 起替代 245 源）
// 用法：node scripts/sync-case-data-from-prod.mjs --check  只读体检，什么都不写
//       node scripts/sync-case-data-from-prod.mjs --sync   下载文件 + 更新本地库
// 口径（用户 2026-12-02 确认）：
//   本地一律按正式站：p3~p30 共 26 个（p31 空白占位跳过），
//   slug/proto_id/文件目录编号全部对齐正式站；
//   本地多余行（旧编号体系，如 battery-soc / herbal-drying / case-p12~p17 旧身份）删除；
//   view_count/status 为本地口径不搬；同步的行 version 递增使 8081 内容缓存失效。
// 安全：--sync 会删除/覆盖本地案例与文件，先确认 _local-backup-20261202/ 备份存在。
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, statSync, mkdirSync, writeFileSync, rmSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'

const CHECK = process.argv.includes('--check')
const SYNC = process.argv.includes('--sync')
if (CHECK === SYNC) {
  console.log('用法: node scripts/sync-case-data-from-prod.mjs --check | --sync')
  process.exit(1)
}

const PROD = 'https://smyy.tipdm.cn'
const SKIP = new Set(['p31']) // 空白占位案例
const CONTAINER = 'agents-backend-demo-postgres'
const DB = ['-U', 'agent_platform', '-d', 'agents_backend_smyy']
const ROOT = 'e:/company_project/gitlab-migration/smyy/public/cases'

// 正式站详情(camelCase) → 本地库列(snake_case)。tag 单独处理，这里一并写表列。
const FIELD_MAP = {
  guideHtml: 'guide_html', animationHtml: 'animation_html', codeText: 'code_text',
  resultHtml: 'result_html', replayHtml: 'replay_html',
  guideFileName: 'guide_file_name', animationFileName: 'animation_file_name',
  codeFileName: 'code_file_name', resultFileName: 'result_file_name', replayFileName: 'replay_file_name',
  guideFilesJson: 'guide_files_json', codeFilesJson: 'code_files_json',
  resultFilesJson: 'result_files_json', animationSegmentsJson: 'animation_segments_json',
  attachmentFilesJson: 'attachment_files_json', originalFilesJson: 'original_files_json',
  coverImage: 'cover_image',
  title: 'title', category: 'category', source: 'source', summary: 'summary',
  problemCode: 'problem_code', problemType: 'problem_type', year: 'published_year',
  pinned: 'pinned', tag: 'tag',
}
// 不搬：id / slug / protoId(单独写) / version(单独策略) / viewCount / status / createdAt / updatedAt

const lit = v => (v === null || v === undefined ? 'NULL' : "'" + String(v).replace(/'/g, "''") + "'")
const slugOf = protoId => `case-${protoId}`

function localQuery(sql) {
  return execFileSync('docker', ['exec', '-e', 'PGPASSWORD=agent_platform', CONTAINER,
    'psql', ...DB, '-At', '-c', sql], { encoding: 'utf8' })
}
function writeSql(sql) {
  const res = spawnSync('docker', ['exec', '-i', '-e', 'PGPASSWORD=agent_platform', CONTAINER,
    'psql', ...DB, '-v', 'ON_ERROR_STOP=1'], { input: sql, encoding: 'utf8' })
  if (res.status !== 0) {
    console.error(res.stdout); console.error(res.stderr)
    throw new Error('本地库写入失败，事务已回滚（ON_ERROR_STOP）')
  }
  return res.stdout
}

async function fetchJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(60000) })
  if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`)
  return res.json()
}
async function remoteSize(rel) {
  try {
    const res = await fetch(`${PROD}/case-files/${rel}`, { method: 'HEAD', signal: AbortSignal.timeout(30000) })
    const len = res.headers.get('content-length')
    return res.ok && len ? Number(len) : null
  } catch { return null }
}
async function fetchFile(rel) {
  const res = await fetch(`${PROD}/case-files/${rel}`, { signal: AbortSignal.timeout(120000) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const buf = Buffer.from(await res.arrayBuffer())
  if (!buf.length) throw new Error('empty body')
  return buf
}

// 从详情提取全部引用文件相对路径（cover_image 在库里带 /case-files/ 前缀，文件层用去掉前缀的相对路径）
function extractPaths(d) {
  const paths = new Set()
  if (d.coverImage) paths.add(String(d.coverImage).replace(/^\/case-files\//, ''))
  for (const k of ['guideFilesJson', 'codeFilesJson', 'resultFilesJson', 'attachmentFilesJson', 'originalFilesJson']) {
    if (!d[k]) continue
    try { JSON.parse(d[k]).forEach(it => it?.path && paths.add(it.path)) }
    catch { console.log(`  ! ${d.protoId}.${k} 不是合法 JSON，跳过文件解析`) }
  }
  if (d.animationSegmentsJson) {
    try { JSON.parse(d.animationSegmentsJson).forEach(it => it?.path && paths.add(it.path)) }
    catch { console.log(`  ! ${d.protoId}.animation_segments_json 不是合法 JSON，跳过文件解析`) }
  }
  return [...paths]
}

// 递归收集目录下相对 ROOT 的全部文件
function listFilesRel(dirAbs) {
  const out = []
  if (!existsSync(dirAbs)) return out
  for (const name of readdirSync(dirAbs, { withFileTypes: true })) {
    const abs = join(dirAbs, name.name)
    if (name.isDirectory()) out.push(...listFilesRel(abs))
    else out.push(abs)
  }
  return out
}

console.log(`拉取正式站案例列表（${PROD}）...`)
const rawList = (await fetchJson(`${PROD}/api/smyy/cases`)).items ?? []
const list = rawList.filter(x => !SKIP.has(x.protoId))
console.log(`正式站案例 ${rawList.length} 个，纳入同步 ${list.length} 个（跳过空白: ${[...SKIP].join(', ') || '无'}）`)

const details = []
for (const it of list) {
  const d = await fetchJson(`${PROD}/api/smyy/cases/${it.protoId}`)
  details.push(d)
}
console.log(`详情拉取完成 ${details.length} 个。`)

console.log('拉取本地案例行...')
const localRows = localQuery(`select slug from smyy_outsourced_cases`).split(/\r?\n/).filter(Boolean)
const localSlugs = new Set(localRows)

const targetSlugs = new Set(details.map(d => slugOf(d.protoId)))
const toUpdate = details.filter(d => localSlugs.has(slugOf(d.protoId)))
const toInsert = details.filter(d => !localSlugs.has(slugOf(d.protoId)))
const toDelete = localRows.filter(s => !targetSlugs.has(s))

// 文件层体检：本地缺失 + 本地残留（目录里有但正式站清单没有 → 将清理）
let fileReport = { total: 0, missing: 0, stale: 0 }
for (const d of details) {
  const paths = extractPaths(d)
  fileReport.total += paths.length
  for (const rel of paths) if (!existsSync(join(ROOT, rel))) fileReport.missing++
  const dirAbs = join(ROOT, d.protoId)
  const keep = new Set(paths)
  for (const abs of listFilesRel(dirAbs)) {
    const rel = abs.slice(ROOT.length + 1).replace(/\\/g, '/')
    if (!keep.has(rel)) fileReport.stale++
  }
}

console.log(`\n===== 体检报告 =====`)
console.log(`正式站 ${details.length} 个 / 本地 ${localRows.length} 行`)
console.log(`更新(编号已存在): ${toUpdate.map(d => d.protoId).join(', ') || '无'}`)
console.log(`新增: ${toInsert.map(d => d.protoId).join(', ') || '无'}`)
console.log(`删除(本地有正式站无): ${toDelete.join(', ') || '无'}`)
console.log(`引用文件 ${fileReport.total} 个：本地缺失 ${fileReport.missing}，本地残留将清理 ${fileReport.stale}`)

if (SYNC) {
  console.log(`\n[1/2] 同步文件（按正式站清单落盘，残留清理，已有相同大小文件跳过）...`)
  let downloaded = 0, skipped = 0, staleRemoved = 0, failed = 0
  for (const d of details) {
    const paths = extractPaths(d)
    const keep = new Set(paths)
    const dirAbs = join(ROOT, d.protoId)
    for (const abs of listFilesRel(dirAbs)) {
      const rel = abs.slice(ROOT.length + 1).replace(/\\/g, '/')
      if (!keep.has(rel)) { rmSync(abs); staleRemoved++ }
    }
    for (const rel of paths) {
      const abs = join(ROOT, rel)
      const rs = await remoteSize(rel)
      if (rs !== null && existsSync(abs) && statSync(abs).size === rs) { skipped++; continue }
      try {
        const buf = await fetchFile(rel)
        mkdirSync(dirname(abs), { recursive: true })
        writeFileSync(abs, buf)
        downloaded++
      } catch (e) { failed++; console.log(`  ERR ${rel} -> ${e.message}`) }
    }
    console.log(`  ${d.protoId} ${d.title} : 清单 ${paths.length} 文件`)
  }
  console.log(`文件完成: 下载 ${downloaded}，跳过(一致) ${skipped}，清理残留 ${staleRemoved}，失败 ${failed}`)
  if (failed > 0) { console.log('存在下载失败，中止数据库写入，请重跑。'); process.exit(1) }

  console.log(`\n[2/2] 写入本地库...`)
  let sql = 'BEGIN;\n'
  for (const slug of toDelete) {
    sql += `DELETE FROM smyy_outsourced_cases_entries WHERE case_id = (SELECT id FROM smyy_outsourced_cases WHERE slug = ${lit(slug)});\n`
    sql += `DELETE FROM smyy_outsourced_cases WHERE slug = ${lit(slug)};\n`
  }
  for (const d of details) {
    const slug = slugOf(d.protoId)
    const sets = Object.entries(FIELD_MAP)
      .map(([camel, col]) => `${col} = ${lit(d[camel])}`)
      .join(', ')
    if (localSlugs.has(slug)) {
      sql += `UPDATE smyy_outsourced_cases SET proto_id = ${lit(d.protoId)}, ${sets}, version = version + 1 WHERE slug = ${lit(slug)};\n`
    } else {
      const cols = ['proto_id', 'slug', 'status', 'view_count', ...Object.values(FIELD_MAP)]
      const vals = [lit(d.protoId), lit(slug), "'PUBLISHED'", '0',
        ...Object.keys(FIELD_MAP).map(k => lit(d[k]))]
      sql += `INSERT INTO smyy_outsourced_cases (id, version, ${cols.join(', ')}) VALUES (gen_random_uuid(), ${lit(d.version)}, ${vals.join(', ')});\n`
    }
    sql += `DELETE FROM smyy_outsourced_cases_entries WHERE case_id = (SELECT id FROM smyy_outsourced_cases WHERE slug = ${lit(slug)}) AND entry_key = 'tag';\n`
    if (d.tag !== null && d.tag !== undefined && String(d.tag) !== '') {
      sql += `INSERT INTO smyy_outsourced_cases_entries (case_id, entry_key, entry_value) SELECT id, 'tag', ${lit(d.tag)} FROM smyy_outsourced_cases WHERE slug = ${lit(slug)};\n`
    }
  }
  sql += 'COMMIT;\n'
  const out = writeSql(sql)
  console.log(out.trim().split(/\r?\n/).filter(l => /UPDATE|INSERT|DELETE|COMMIT/.test(l)).join('\n'))
  console.log('\n同步完成。刷新页面（F5）即可看到正式站内容。')
}
