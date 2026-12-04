import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const root = path.resolve(import.meta.dirname, '..')

const bundled = await build({
  stdin: {
    contents: `
      export {
        isCaseVisible,
        countCaseVisibility,
        filterAdminCases,
        summarizeVisibilityByGroup,
      } from '@/utils/caseVisibility';
    `,
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  platform: 'browser',
  format: 'esm',
  write: false,
  plugins: [
    {
      name: 'alias',
      setup(api) {
        api.onResolve({ filter: /^@\// }, (args) => ({
          path: path.join(root, 'src', args.path.slice(2)) + '.ts',
        }))
      },
    },
  ],
})

const mod = await import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].text).toString('base64'))

const sampleCases = [
  { protoId: 'p1', category: '国赛本科', problemType: '机理建模', visible: true },
  { protoId: 'p2', category: '国赛', problemType: '优化决策', visible: false },
  { protoId: 'p3', category: '美赛MCM', problemType: '机理建模', visible: true },
  { protoId: 'p4', category: '美赛ICM', problemType: '数据分析' },
]

test('isCaseVisible 将未显式设为 false 的案例默认视为可见', () => {
  assert.equal(mod.isCaseVisible({ visible: true }), true)
  assert.equal(mod.isCaseVisible({ visible: undefined }), true)
  assert.equal(mod.isCaseVisible({ visible: null }), true)
  assert.equal(mod.isCaseVisible({ visible: false }), false)
})

test('countCaseVisibility 与 filterAdminCases 支持按展示状态、赛别和题型过滤', () => {
  assert.deepEqual(mod.countCaseVisibility(sampleCases), { total: 4, visible: 3, hidden: 1 })
  assert.deepEqual(
    mod.filterAdminCases(sampleCases, { visibility: 'hidden' }).map((c) => c.protoId),
    ['p2'],
  )
  assert.deepEqual(
    mod.filterAdminCases(sampleCases, { category: '国赛' }).map((c) => c.protoId),
    ['p1', 'p2'],
  )
  assert.deepEqual(
    mod.filterAdminCases(sampleCases, { category: '国赛', visibility: 'visible' }).map((c) => c.protoId),
    ['p1'],
  )
  assert.deepEqual(
    mod.filterAdminCases(sampleCases, { problemType: '机理建模' }).map((c) => c.protoId),
    ['p1', 'p3'],
  )
})

test('filterAdminCases 支持按年份和案例名称模糊查询', () => {
  const rows = [
    { protoId: 'p1', title: '微网与外部电网电力调控策略', year: '2026' },
    { protoId: 'p2', title: '智能手机电池耗电建模', year: '2025' },
    { protoId: 'p3', title: '太空电梯系统建立月球殖民地', year: '2026' },
  ]
  assert.deepEqual(
    mod.filterAdminCases(rows, { year: '2026' }).map((c) => c.protoId),
    ['p1', 'p3'],
  )
  assert.deepEqual(
    mod.filterAdminCases(rows, { title: '电池' }).map((c) => c.protoId),
    ['p2'],
  )
  assert.deepEqual(
    mod.filterAdminCases(rows, { year: '2026', title: '微网' }).map((c) => c.protoId),
    ['p1'],
  )
  assert.deepEqual(
    mod.filterAdminCases(rows, { title: '电池', year: '2026' }).map((c) => c.protoId),
    [],
  )
})

test('summarizeVisibilityByGroup 按赛别与题型统计展示情况', () => {
  assert.deepEqual(mod.summarizeVisibilityByGroup(sampleCases, 'category'), [
    { label: '国赛', total: 2, visibleCount: 1, allVisible: false },
    { label: '美赛MCM', total: 1, visibleCount: 1, allVisible: true },
    { label: '美赛ICM', total: 1, visibleCount: 1, allVisible: true },
  ])
  assert.deepEqual(mod.summarizeVisibilityByGroup(sampleCases, 'problemType'), [
    { label: '机理建模', total: 2, visibleCount: 2, allVisible: true },
    { label: '优化决策', total: 1, visibleCount: 0, allVisible: false },
    { label: '数据分析', total: 1, visibleCount: 1, allVisible: true },
  ])
})

test('案例管理页包含单案例开关、按类型批量开关与筛选控制', () => {
  const view = fs.readFileSync(new URL('../src/views/CaseManagementView.vue', import.meta.url), 'utf8')
  assert.match(view, /toggleVisibility\(item\)/)
  assert.match(view, /toggleGroupVisibility\(group\)/)
  assert.match(view, /batchToggleFiltered\(true\)/)
  assert.match(view, /batchToggleFiltered\(false\)/)
  assert.match(view, /首页对外展示/)
  assert.match(view, /v-model(?:\.trim)?="filterTitle"/)
  assert.match(view, /filterCategory/g)
  assert.match(view, /filterProblemType/g)
  assert.match(view, /filterYear/g)
  assert.match(view, /admin-filter-chip/)
})

test('案例管理卡片展示讲解视频上传状态', () => {
  const view = fs.readFileSync(new URL('../src/views/CaseManagementView.vue', import.meta.url), 'utf8')
  assert.match(view, /\{ key: 'video', label: '讲解视频' \}/)
  assert.match(view, /video: 'hasVideo'/)
  assert.match(view, /if \(section === 'video'\) return state === 'filled' \? '已上传' : '未上传'/)
})
