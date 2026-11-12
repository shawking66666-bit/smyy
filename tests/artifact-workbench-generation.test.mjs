import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { updateArtifactDrawer, updateArtifactBindings } from '../scripts/port/artifact-workbench.mjs'
import { updateWorkbenchStatus } from '../scripts/port/workbench-status.mjs'

test('状态胶囊外壳生成幂等，移除可见步骤但保留状态组件', () => {
  const shell = fs.readFileSync(new URL('../src/views/PrototypeShell.vue', import.meta.url), 'utf8')
  assert.equal(updateWorkbenchStatus(shell), shell)
  assert.ok(!shell.includes('id="w-steps"'))
  assert.ok(shell.includes('<AgentStateBadge />'))
  const legacy = '<div class="steps" id="w-steps"></div>\r\n<AgentStateBadge />'
  assert.equal(updateWorkbenchStatus(legacy), '<AgentStateBadge />')
})

test('产物交互生成器对实际模块幂等，保留所属题目与下载状态', () => {
  const drawer = fs.readFileSync(new URL('../src/legacy/prototype/workbench/drawer.ts', import.meta.url), 'utf8')
  const bindings = fs.readFileSync(new URL('../src/legacy/prototype/workbench/analysis.ts', import.meta.url), 'utf8')
  assert.equal(updateArtifactDrawer(drawer), drawer)
  assert.equal(updateArtifactBindings(bindings), bindings)
  assert.match(drawer, /artifactDownload\(p,null,caseId,name,format\)/)
  assert.match(bindings, /reportDownload\(box,caseId,'pdf'\)/)
  assert.match(bindings, /r\.path,r\.title,r\.caseId\|\|caseId,r\.dispose,r\.pdfPath/)
})
