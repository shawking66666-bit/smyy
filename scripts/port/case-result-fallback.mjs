import fs from 'node:fs'
import path from 'node:path'

export function updateCaseResultFallback(root) {
  const file = path.join(root, 'src/legacy/prototype/detail/result.ts')
  const source = fs.readFileSync(file, 'utf8')
  const before = "var builtIn=state.detailId==='p1'||state.detailId==='p3'||state.detailId==='p5';"
  const after = "var builtIn=!managed&&(state.detailId==='p1'||state.detailId==='p3'||state.detailId==='p5');"
  if (!source.includes(before) && !source.includes(after)) throw new Error('找不到论文示例回退边界')
  const updated = source.replace(before, after)
  if (updated !== source) fs.writeFileSync(file, updated)
}
