/**
 * 拿真实案例代码复检产物流程图的分析结果。
 *
 * 用法：node scripts/check-artifact-flow.mjs [案例代码目录]
 * 显式传入案例代码目录，不依赖开发电脑的桌面位置。
 *
 * 两个场景都要看：
 *   A. 刚进沙箱：只有代码 + 案例附件，一个产物都还没跑
 *      —— 附件必须显示成「附件」，不能显示成「未生成」
 *   B. 全部跑完：产物都在工作区里
 *      —— 步骤顺序、输入输出、最终产物都要对得上
 */
import { createRequire } from 'node:module'
import fs from 'node:fs'
import path from 'node:path'

const require = createRequire(import.meta.url)
const dir = process.argv[2]
if (!dir || !fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory()) {
  console.error('用法：node scripts/check-artifact-flow.mjs <存在的案例代码目录>')
  process.exit(1)
}
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const bundle = await build({ entryPoints: [path.resolve(import.meta.dirname, '../src/utils/sandbox/flowGraph.ts')], bundle: true, write: false, format: 'esm', platform: 'node' })
const mod = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'))
const { buildFlow, analyzeCode } = mod

const manifestPath = path.join(dir, 'manifest.json')
const manifest = fs.existsSync(manifestPath)
  ? JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  : fs.readdirSync(dir).filter((f) => f.endsWith('.py')).sort().map((name, i) => ({ name, title: name, order: i }))

const codes = manifest.map((m) => ({
  path: m.name,
  name: m.name,
  text: fs.readFileSync(path.join(dir, m.name), 'utf8'),
  title: m.title,
  note: m.note,
}))
const order = manifest.map((m) => m.name)

/* 案例提交时上传的附件（真实项目里来自 attachmentFilesJson / resultFilesJson 的 data 类）。
   注意后 5 个是选手附带的「参考结果」，和代码写出的产物同名 —— 流程图不能把它们当输入。 */
const datasets = ['附件1.xlsx', '附件2.xlsx', '附件3.xlsx', '附件4.xlsx',
  'result1.xlsx', 'result2.xlsx', 'result3.xlsx', 'result4-2.xlsx', 'result4-3.xlsx']
  .map((name, i) => ({ name, size: 1024 * (i + 1), url: `/case-files/p3/attachments/${name}` }))
const INPUT_NAMES = new Set(['附件1.xlsx', '附件2.xlsx', '附件3.xlsx', '附件4.xlsx'])

const MARK = { attachment: ' [附件]', pending: ' [未生成]', ready: '' }
const mark = (f) => f.name + (MARK[f.state] ?? '')

/* ── 场景 A：只有代码 + 附件，什么都没跑 ───────────────────────── */
const gA = buildFlow([], codes, 'artifacts', order, datasets)
console.log('=== A. 刚进沙箱（无产物）===')
console.log('步骤数', gA.steps.length, '| 数据:', gA.datasets.map(mark).join('、'))
const aInputs = gA.steps.flatMap((s) => s.inputs)
const aPending = aInputs.filter((f) => f.state === 'pending')
console.log('输入共', aInputs.length, '个：附件', aInputs.filter((f) => f.state === 'attachment').length,
  '· 未生成', aPending.length, '· 已就绪', aInputs.filter((f) => f.state === 'ready').length)
if (aPending.length) console.log('  仍标未生成的输入：', aPending.map((f) => f.name).join('、'))

/* ── 场景 B：全跑完 ──────────────────────────────────────────── */
const names = new Set(datasets.map((d) => d.name))
for (const c of codes) {
  const a = analyzeCode(c.text)
  for (const w of a.writes) names.add(w)
  for (const r of a.reads) names.add(r)
}
const files = [...names].map((n) => ({
  path: INPUT_NAMES.has(n) ? 'data/' + n : 'output/x/' + n,
}))
for (const f of files) f.name = f.path.split('/').pop()
const g = buildFlow(files, codes, 'artifacts', order, datasets)

console.log('\n=== B. 全部跑完 ===')
console.log('步骤数', g.steps.length, '| 数据:', g.datasets.map(mark).join('、'))
for (const s of g.steps) {
  console.log('\n[' + s.index + '] ' + s.title + '  (' + s.codes[0].name + ')')
  console.log('   输入: ' + (s.inputs.map(mark).join('、') || '—'))
  console.log('   输出: ' + (s.outputs.map(mark).join('、') || '—'))
}
console.log('\n最终产物', g.finals.length, '个:', g.finals.map((f) => f.name).join('、'))

const bad = g.steps.flatMap((s) => s.inputs).filter((f) => f.state === 'attachment' && f.name.includes('output'))
if (bad.length) {
  console.log('\n⚠ 可疑：产物被当成了附件 ——', bad.map((f) => f.name).join('、'))
  process.exitCode = 1
}
