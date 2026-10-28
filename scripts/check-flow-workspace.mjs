/**
 * 校验「流程图判定」在真实数据上的表现（2026-10-28）
 *
 * 背景：流程图里的 chip 有「已生成 / 附件 / 未生成」三种身份，判定全在 flowGraph 里做。
 * 只看单测不够 —— 真实案例的工作区文件、真实脚本（f-string、函数实参、os.path.join）
 * 会撞到单测覆盖不到的写法。这个脚本把 `.sandbox-workspace/` 里真实落盘的产物
 * 和案例代码一起喂进 buildFlow，逐个断言「工作区有的文件，chip 必须是 ready」。
 *
 * 跑法：
 *   node scripts/check-flow-workspace.mjs            # 默认 p3
 *   node scripts/check-flow-workspace.mjs p3         # 指定案例
 *
 * 前提：本机跑过沙箱（`.sandbox-workspace/<userId>/<protoId>/output/` 有文件），
 * 且 `public/cases/<protoId>/code/global/` 有案例代码。两者缺一就只跑能跑的部分。
 */
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const bundle = await build({
  entryPoints: ['src/utils/sandbox/flowGraph.ts'],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'node',
})
const { buildFlow } = await import(
  `data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString('base64')}`
)

const protoId = process.argv[2] || 'p3'
const WORKSPACE = '.sandbox-workspace'
const CODE_DIR = path.join('public/cases', protoId, 'code/global')

/** `output/` 下的全部文件；多个用户目录时取最新写入的那个 */
function workspaceFiles() {
  if (!fs.existsSync(WORKSPACE)) return []
  const outDir = fs
    .readdirSync(WORKSPACE, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(WORKSPACE, entry.name, protoId, 'output'))
    .filter((dir) => fs.existsSync(dir))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0]
  if (!outDir) return []

  const walk = (dir, base = '') => {
    const list = []
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const rel = base ? `${base}/${entry.name}` : entry.name
      if (entry.isDirectory()) list.push(...walk(path.join(dir, entry.name), rel))
      else list.push({ path: `output/${rel}`, name: entry.name, size: fs.statSync(path.join(dir, entry.name)).size })
    }
    return list
  }
  return walk(outDir)
}

function caseCodes() {
  if (!fs.existsSync(CODE_DIR)) return []
  return fs
    .readdirSync(CODE_DIR)
    .filter((name) => name.endsWith('.py'))
    .map((name) => ({ path: name, name, text: fs.readFileSync(path.join(CODE_DIR, name), 'utf8') }))
}

const files = workspaceFiles()
const codes = caseCodes()
if (!files.length && !codes.length) {
  console.error(`没有可校验的数据：${WORKSPACE}/<userId>/${protoId}/output 与 ${CODE_DIR} 都不存在`)
  process.exit(2)
}

const graph = buildFlow(files, codes, 'artifacts', codes.map((code) => code.name), [])

const chips = [...graph.datasets, ...graph.finals, ...graph.steps.flatMap((step) => [...step.inputs, ...step.outputs])]
const byName = new Map()
for (const chip of chips) if (!byName.has(chip.name)) byName.set(chip.name, chip)

let failed = 0
for (const file of files) {
  const chip = byName.get(file.name)
  const ok = chip?.state === 'ready' && chip.exists
  if (!ok) failed += 1
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${file.path} -> ${chip ? chip.state : '(chip 缺失)'}`)
}
console.log(
  `\n步骤 ${graph.steps.length} · 最终产物 ${graph.finals.length} · 数据 ${graph.datasets.length} · 工作区文件 ${files.length} · 判错 ${failed}`,
)
process.exit(failed ? 1 : 0)
