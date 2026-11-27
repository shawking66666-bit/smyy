import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'

function load(file, start, end, bindings = {}) {
  const source = fs.readFileSync(new URL(file, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
  const code = source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)))
  const name = /function (\w+)/.exec(code)[1]
  return new Function(...Object.keys(bindings), ts.transpile(code.replace('export ', ''), { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext }) + ';return ' + name)(...Object.values(bindings))
}

test('整题入口优先于旧分档，同名整题读取最新版本', () => {
  const collect = load('../src/api/animRun.ts', 'export function collectAnimationPaths(', '/**\n * 收集并读取', {
    normPath: p => p.replaceAll('\\', '/'), fileNameOf: p => p.split('/').pop(), ANIM_DIR_SEG: '/animation/', MAX_ANIMS: 8,
  })
  const paths = ['artifacts/a/animation/01.html', 'artifacts/a/animation/整题可视化分析.html', 'artifacts/b/animation/整题可视化分析.html']
  assert.deepEqual(collect(paths.map((path, i) => ({ path, updatedAt: i }))), [paths[2]])
  assert.deepEqual(collect([{ path: paths[0] }]), [paths[0]])
})

test('上传保留独立 HTML 并拒绝离线 ZIP', async () => {
  const read = load('../src/views/CaseManagementView.vue', 'async function readAnimationUpload(', 'async function applyAnimationFile(')
  const html = '<html><script>window.demo = true</script></html>'
  assert.deepEqual(await read({ name: 'demo.html', text: async () => html }), { name: 'demo.html', text: html })
  await assert.rejects(read({ name: 'animation-offline.zip' }), /请选择 HTML/)
})
