/**
 * 批量提交 E:\数模演易\02.交付物 下的案例到 smyy 案例库。
 *
 * 走与前端页面完全相同的两个接口（经 5181 代理，和手动提交同一套库）：
 *   POST /api/smyy/admin/case-assets   二进制暂存 → token
 *   POST /api/smyy/admin/cases         upsert（五板块闸门在后端）
 *
 * 凭证只从环境变量读，脚本内不含密码：
 *   SMYY_USER=smyy_admin SMYY_PASS=xxx SMYY_DRY=1 node scripts/submit-outsourced-cases.mjs
 * 去掉 SMYY_DRY 才真正写库。
 */
import fs from 'node:fs'
import path from 'node:path'

const BASE = process.env.SMYY_BASE || 'http://127.0.0.1:5181'
const ROOT = process.env.SMYY_CASE_ROOT || ''//输入路径
const USER = process.env.SMYY_USER
const PASS = process.env.SMYY_PASS
const DRY = process.env.SMYY_DRY === '1'

if (!USER || !PASS) {
  console.error('缺少 SMYY_USER / SMYY_PASS')
  process.exit(1)
}

const CASES = [
  {
    dir: '',
    title: '',
    year: '',
    category: '',
    problemCode: '',
    problemType: '',
    summary: '',
  },
  {
    dir: '',
    title: '',
    year: '',
    category: '',
    problemCode: '',
    problemType: '',
    summary: '',
  },
]

const read = (p) => fs.readFileSync(p, 'utf8')
const exists = (p) => fs.existsSync(p)
const walk = (dir, out = []) => {
  if (!exists(dir)) return out
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name)
    if (e.isDirectory()) walk(full, out)
    else out.push(full)
  }
  return out
}
const zh = (n) => '零一二三四五六七八九'[n] || String(n)

let auth = {}
const hdr = () => ({ Authorization: `Bearer ${auth.accessToken}`, 'X-OAuth-Token': auth.oauthAccessToken || '' })

async function login() {
  const r = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: USER, password: PASS }),
  })
  const text = await r.text()
  if (!r.ok) throw new Error(`登录失败 ${r.status} ${text.slice(0, 200)}`)
  const d = JSON.parse(text)
  auth = { accessToken: d.accessToken, oauthAccessToken: d.oauthAccessToken }
  console.log(`登录成功 user=${d.username || d.userId} role=${d.role} oauth=${d.oauthAccessToken ? '有' : '无'}`)
}

async function stage(file, category) {
  const fd = new FormData()
  fd.append('file', new Blob([fs.readFileSync(file)]), path.basename(file))
  fd.append('category', category)
  const r = await fetch(`${BASE}/api/smyy/admin/case-assets`, { method: 'POST', headers: hdr(), body: fd })
  const text = await r.text()
  if (!r.ok) throw new Error(`暂存失败 ${path.basename(file)} ${r.status} ${text.slice(0, 200)}`)
  const d = JSON.parse(text)
  if (!d.token) throw new Error(`暂存无 token: ${path.basename(file)}`)
  return { token: d.token, size: d.size, mime: d.mime }
}

function buildCase(c) {
  const base = path.join(ROOT, c.dir)
  const guidePath = exists(path.join(base, 'guide.html'))
    ? path.join(base, 'guide.html')
    : path.join(base, '实训指导书', '实训指导书.html')
  const guide = read(guidePath)

  const animDir = path.join(base, '动画演示')
  const animFiles = exists(animDir)
    ? fs.readdirSync(animDir).filter((n) => /\.html?$/i.test(n) && !n.includes('总页')).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    : []
  const anims = animFiles.map((name, i) => ({
    key: i === 0 ? 'global' : `problem${i}`,
    label: i === 0 ? '全局问题分析' : `问题${zh(i)}`,
    name,
    html: read(path.join(animDir, name)),
  }))
  if (!anims.length) throw new Error('缺动画演示')

  const codeDir = path.join(base, '代码')
  const codeFiles = walk(codeDir)
    .filter((f) => /\.py$/i.test(f))
    .map((f) => path.basename(f))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    .map((name) => {
      const m = /^q([1-9])\.py$/i.exec(name)
      const step = m ? `problem${m[1]}` : 'global'
      return {
        name,
        text: read(path.join(codeDir, name)),
        size: fs.statSync(path.join(codeDir, name)).size,
        step,
        groupLabel: step === 'global' ? '全局 / 预处理' : `问题${zh(Number(m[1]))}`,
      }
    })
  if (!codeFiles.length) throw new Error('缺代码')

  const replayDir = path.join(base, '复现')
  const replayName = exists(replayDir)
    ? fs.readdirSync(replayDir).find((n) => /^复现页.*\.html?$/i.test(n))
    : null
  if (!replayName) throw new Error('缺复现页')
  const replay = read(path.join(replayDir, replayName))

  const resultPath = path.join(base, '成果', '成果页.html')
  if (!exists(resultPath)) throw new Error('缺成果页')

  const dataFiles = walk(codeDir).filter((f) => /\.(csv|json)$/i.test(f) && !/guide\.json$/i.test(f))

  const attachDir = path.join(base, '题源')
  const attachFiles = walk(attachDir)

  return { c, base, guide, anims, codeFiles, replay, replayName, resultPath, dataFiles, attachFiles }
}

function tagOf(c) {
  const prefix = c.category.startsWith('美赛') ? '美赛' : c.category.startsWith('国赛') ? '国赛' : c.category
  return `${c.year}${prefix}${c.problemCode ? c.problemCode + '题' : ''}`
}

async function submit(c) {
  const b = buildCase(c)
  console.log(
    `\n== ${c.title}  指导书 ${b.guide.length}B / 动画 ${b.anims.length} 段 / 代码 ${b.codeFiles.length} / 复现 ${b.replayName} / 数据 ${b.dataFiles.length} / 附件 ${b.attachFiles.length}`,
  )
  if (DRY) return null

  const resultFiles = [{ name: '成果页.html', category: 'paper', kind: 'text', text: read(b.resultPath), size: fs.statSync(b.resultPath).size }]
  for (const f of b.dataFiles) {
    const s = await stage(f, 'data')
    resultFiles.push({ name: path.basename(f), category: 'data', kind: 'binary', token: s.token, size: s.size, mime: s.mime })
  }
  const attachmentFiles = []
  for (const f of b.attachFiles) {
    const s = await stage(f, 'attachment')
    attachmentFiles.push({ name: path.basename(f), kind: 'binary', token: s.token, size: s.size, mime: s.mime })
  }

  const body = {
    protoId: 'auto',
    title: c.title,
    tag: tagOf(c),
    year: c.year,
    category: c.category,
    problemType: c.problemType,
    problemCode: c.problemCode || null,
    summary: c.summary,
    coverImage: null,
    pinned: false,
    sections: {
      animation: b.anims[0].html,
      animationSegments: JSON.stringify(
        b.anims.map((a) => ({ key: a.key, label: a.label, fileName: `${a.key}.html`, html: a.html })),
      ),
      guideFiles: JSON.stringify([{ name: 'guide.html', text: b.guide, size: b.guide.length, order: 1 }]),
      codeFiles: JSON.stringify(b.codeFiles.map((f, i) => ({ ...f, order: i + 1 }))),
      resultFiles: JSON.stringify(resultFiles),
      attachmentFiles: JSON.stringify(attachmentFiles),
      guide: b.guide,
      code: null,
      result: null,
      replay: b.replay,
      replayFileName: b.replayName,
    },
  }

  const r = await fetch(`${BASE}/api/smyy/admin/cases`, {
    method: 'POST',
    headers: { ...hdr(), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const text = await r.text()
  if (!r.ok) throw new Error(`提交失败 ${r.status} ${text.slice(0, 400)}`)
  const d = JSON.parse(text)
  console.log(`提交成功 → ${d.protoId} ${d.title} status=${d.status}`)
  return d.protoId
}

await login()
const ok = []
for (const c of CASES) {
  try {
    const pid = await submit(c)
    ok.push(`${c.title} → ${pid || 'DRY'}`)
  } catch (e) {
    console.error(`!! ${c.title}: ${e.message}`)
  }
}
console.log('\n=== 汇总\n' + ok.join('\n'))
