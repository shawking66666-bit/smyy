import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import path from 'node:path'
import { effectScope, nextTick, reactive, ref } from 'vue'

const require = createRequire(import.meta.url)
const { buildSync } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const { useCaseCatalog } = load('src/hooks/caseManagement/useCaseCatalog.ts')
const { useCaseCodeGroups } = load('src/hooks/caseManagement/useCaseCodeGroups.ts')

test('案例目录保持置顶排序、筛选分页、删除页码回退及编号预览，实例间互不干扰', async t => {
  const scope = effectScope()
  t.after(() => scope.stop())
  const cases = ref(Array.from({ length: 10 }, (_, i) => ({
    protoId: `p${i + 1}`, title: `案例 ${i + 1}`, pinned: i === 9,
    visible: i !== 1, category: i < 5 ? '国赛' : '美赛ICM',
    problemType: i < 5 ? '优化' : '预测', year: i < 5 ? '2026' : '2025',
  })))
  const dicts = reactive({ categories: ['国赛', '美赛MCM', '美赛ICM'], problemTypes: ['优化', '预测'], problemCodes: [], yearMin: 1985, yearMax: 2026 })
  const catalog = scope.run(() => useCaseCatalog(cases, dicts))
  const other = scope.run(() => useCaseCatalog(cases, dicts))
  assert.equal(catalog.pageItems.value.length, 8)
  assert.equal(catalog.pageItems.value[0].protoId, 'p10')
  assert.equal(catalog.totalPages.value, 2)
  assert.equal(catalog.nextProtoId.value, 'p11')
  catalog.goPage(2)
  assert.deepEqual(catalog.pageItems.value.map(item => item.protoId), ['p8', 'p9'])
  catalog.filterCategory.value = '国赛'
  await nextTick()
  assert.equal(catalog.page.value, 1)
  assert.equal(catalog.filteredCases.value.length, 5)
  assert.equal(other.filteredCases.value.length, 10)
  catalog.filterVisibility.value = 'hidden'
  assert.deepEqual(catalog.filteredCases.value.map(item => item.protoId), ['p2'])
  catalog.resetAdminFilters()
  await nextTick()
  catalog.goPage(2)
  cases.value = cases.value.filter(item => !['p3', 'p4', 'p5'].includes(item.protoId))
  await nextTick()
  assert.equal(catalog.page.value, 1)
  assert.equal(catalog.nextProtoId.value, 'p3')
  assert.deepEqual(catalog.filterYears.value, ['2026', '2025'])
  dicts.problemTypes.push('分类')
  assert(catalog.filterProblemTypes.value.includes('分类'))
})

test('代码分组保持旧记录恢复、组内与跨组移动、重复文件拒绝和提交顺序', async () => {
  const error = ref('')
  const groups = useCaseCodeGroups(error, async files => Promise.all(files.map(async file => ({ name: file.name, text: await file.text(), size: file.size }))))
  const other = useCaseCodeGroups(ref(''), async () => [])
  groups.restoreCodeGroups({ codeFilesJson: JSON.stringify([
    { name: 'q1.py', text: 'print(1)', size: 8, step: 'problem1', order: 2, title: '问题一', note: 'keep metadata' },
    { name: 'prep.py', text: 'print(0)', size: 8, step: 'global', order: 1 },
    { name: 'q2.py', text: 'print(2)', size: 8, step: 'problem1', order: 3 },
  ]) })
  other.restoreCodeGroups({ codeText: 'print("legacy")', codeFileName: 'p3/code/legacy.py' })
  assert.equal(other.codeGroups.value[0].files[0].name, 'legacy.py')
  assert.deepEqual(groups.flattenCodeFiles().map(file => file.name), ['prep.py', 'q1.py', 'q2.py'])
  const [global, question] = groups.codeGroups.value
  groups.moveCodeFile(question.id, 1, -1)
  groups.moveCodeGroup(question.id, -1)
  assert.deepEqual(groups.flattenCodeFiles().map(file => [file.name, file.step, file.order]), [
    ['q2.py', 'problem1', 1], ['q1.py', 'problem1', 2], ['prep.py', 'global', 3],
  ])
  const input = { files: [new File(['print(3)'], 'extra.py')], value: 'selected' }
  await groups.addCodeFiles({ target: input }, global.id)
  assert.equal(input.value, '')
  assert.equal(global.files.at(-1).text, 'print(3)')
  const select = { value: String(question.id) }
  groups.moveCodeFileToGroup(global, 1, { target: select })
  assert.equal(select.value, '')
  assert.equal(question.files.at(-1).name, 'extra.py')
  await groups.dropCodeFiles({ dataTransfer: { files: [new File(['duplicate'], 'extra.py')] } }, global.id)
  groups.moveCodeFileToGroup(global, 1, { target: { value: String(question.id) } })
  assert.equal(error.value, '目标分组已包含同名文件')
  assert.equal(global.files.length, 2)
  assert.equal(groups.flattenCodeFiles().find(file => file.name === 'q1.py').note, 'keep metadata')
  assert.equal(other.codeGroups.value.length, 1)
  groups.removeCodeGroup(question.id)
  groups.removeCodeGroup(global.id)
  assert.equal(groups.codeGroups.value.length, 1)
})

function load(entry) {
  const result = buildSync({ entryPoints: [entry], bundle: true, write: false, format: 'cjs', platform: 'node', external: ['vue'], alias: { '@': path.resolve('src') } })
  const module = { exports: {} }
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, require)
  return module.exports
}
