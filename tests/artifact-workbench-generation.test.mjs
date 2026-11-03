import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { updateArtifactDrawer, updateArtifactBindings } from '../scripts/port/artifact-workbench.mjs'

test('产物交互生成器对实际模块幂等，保留所属题目与下载状态', () => {
  const drawer = fs.readFileSync(new URL('../src/legacy/prototype/workbench/drawer.ts', import.meta.url), 'utf8')
  const bindings = fs.readFileSync(new URL('../src/legacy/prototype/workbench/analysis.ts', import.meta.url), 'utf8')
  assert.equal(updateArtifactDrawer(drawer), drawer)
  assert.equal(updateArtifactBindings(bindings), bindings)
  assert.match(drawer, /artifactDownload\(p,null,caseId,name\)/)
  assert.match(bindings, /r\.path,r\.title,r\.caseId\|\|caseId,r\.dispose/)
})
