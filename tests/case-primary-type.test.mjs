import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'
import { computed, reactive } from 'vue'

const source = fs.readFileSync(new URL('../src/legacy/prototype/home.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const contestSource = fs.readFileSync(new URL('../src/utils/mainContestName.ts', import.meta.url), 'utf8')
const mainContestName = new Function(ts.transpile(contestSource.replace('export ', ''), { target: ts.ScriptTarget.ES2022 }) + '; return mainContestName')()
const layoutSource = fs.readFileSync(new URL('../src/legacy/prototype/caseGridLayout.ts', import.meta.url), 'utf8')
const layout = {}
new Function('exports', ts.transpile(layoutSource, { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }))(layout)

function load(start, end, result, dependencies) {
  dependencies = { mainContestName, ...layout, ...dependencies }
  const code = source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)))
  return new Function(...Object.keys(dependencies), ts.transpile(code.replaceAll('export ', ''), { target: ts.ScriptTarget.ES2022 }) + '; return ' + result)(...Object.values(dependencies))
}

test('主赛事配色跨年份题号与组别一致，新赛事自动分配稳定颜色', () => {
  const style = load('const CASE_TAG_COLORS', 'export function renderGrid', 'caseTagStyle', {})
  const national = style({ cat: '国赛本科', tag: '2026国赛A题' })
  const american = style({ cat: '美赛MCM', tag: '2026美赛A题' })
  const huazhong = style({ cat: '华中杯', tag: '2026华中杯A题' })
  assert.equal(national, style({ cat: '国赛专科', tag: '2025国赛D题' }))
  assert.equal(american, style({ cat: '美赛ICM', tag: '2025美赛F题' }))
  assert.equal(huazhong, style({ cat: '华中杯', tag: '2025华中杯B题' }))
  assert.equal(new Set([national, american, huazhong]).size, 3)
  const next = style({ cat: '新赛事', tag: '2027新赛事A题' })
  assert.equal(next, style({ cat: '新赛事', tag: '2028新赛事B题' }))
  assert.equal(next, style({ cat: ' 新赛事 ', tag: '2029新赛事C题' }))
  assert.ok(![national, american, huazhong].includes(next))
})

test('删除赛别后显示未分配且无赛别配色，重新分配后恢复标签及颜色', () => {
  const tag = load('function caseTagOf(', 'function rebuildTaxonomy(', 'caseTagOf', {})
  const style = load('const CASE_TAG_COLORS', 'export function renderGrid', 'caseTagStyle', {})
  const card = { category: '未分配赛别', year: '2026', problemCode: 'A', tag: '2026旧赛别A题' }
  assert.equal(tag(card), '未分配赛别')
  assert.equal(style({ cat: card.category }), 'background-color:transparent;color:inherit')
  card.category = '华中杯'
  card.tag = null
  assert.equal(tag(card), '2026华中杯A题')
  assert.notEqual(style({ cat: card.category }), 'background-color:transparent;color:inherit')
})

test('新建编号预览优先填补空号且随案例列表变化', () => {
  const source = fs.readFileSync(new URL('../src/hooks/caseManagement/useCaseCatalog.ts', import.meta.url), 'utf8')
  const ast = ts.createSourceFile('useCaseCatalog.ts', source, ts.ScriptTarget.Latest, true)
  const hook = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name.text === 'useCaseCatalog')
  const code = hook.body.statements.find(node => ts.isVariableStatement(node) && node.declarationList.declarations[0].name.getText(ast) === 'nextProtoId').getText(ast)
  const cases = reactive({ value: [{ protoId: 'p1' }, { protoId: 'p3' }, { protoId: 'legacy' }] })
  const next = new Function('computed', 'cases', ts.transpile(code, { target: ts.ScriptTarget.ES2022 }) + '; return nextProtoId')(computed, cases)
  assert.equal(next.value, 'p2')
  cases.value.push({ protoId: 'p2' })
  assert.equal(next.value, 'p4')
  cases.value = []
  assert.equal(next.value, 'p1')
})

test('首页仅显示一个主题型，忽略旧方法标签；缺少题型时不伪造标签', () => {
  const slider = { value: '0', addEventListener() {} }
  const viewport = { scrollWidth: 0, clientWidth: 0, scrollLeft: 0, addEventListener() {} }
  const control = { hidden: true, querySelector: () => slider }
  const grid = { innerHTML: '', querySelector: selector => ({
    '.case-grid-viewport': viewport,
    '.case-grid-scroll-control': control,
    '.case-grid-scroll-control input': slider,
  })[selector] ?? null }
  const problems = [
    { id: 'p1', tag: '2026国赛A题', title: '案例', type: '机理建模', level: '本科', tags: ['偏微分方程', 'Robin 边界'] },
    { id: 'p99', tag: '2027新赛事A题', title: '新案例', type: '反演辨识', tags: ['赛事名', '旧方法'] },
    { id: 'p100', tag: '', title: '未归类案例', type: '', tags: ['不能作为题型'] },
  ]
  const render = load('const CASE_TAG_COLORS', 'export function useSample', 'renderGrid', {
    pagedCatalogEnabled: false,
    filtered: () => problems, $: () => grid, esc: value => String(value), casePaymentLabel: () => '已解锁',
  })
  render()
  assert.deepEqual([...grid.innerHTML.matchAll(/<div class="mtags">(.*?)<\/div>/g)].map(match => match[1]), [
    '<span class="mtag">机理建模</span>', '<span class="mtag">反演辨识</span>', '',
  ])
  assert.equal((grid.innerHTML.match(/class="tag-c" style=/g) || []).length, 3)
  assert.ok(!grid.innerHTML.includes('本科'))
})

test('国赛合并学历分类，美赛保留 MCM/ICM 并分别筛选', () => {
  assert.equal(mainContestName('国赛本科'), '国赛')
  assert.equal(mainContestName('国赛专科'), '国赛')
  assert.equal(mainContestName('美赛MCM'), '美赛MCM')
  assert.equal(mainContestName('美赛ICM'), '美赛ICM')
  assert.equal(mainContestName('华中杯'), '华中杯')
  const state = { cat: '国赛', year: '全部', type: '全部' }
  const problems = ['国赛本科', '国赛专科', '美赛MCM', '美赛ICM'].map(cat => ({ cat }))
  const filtered = load('export function filtered()', 'const CASE_TAG_COLORS', 'filtered', { state, PROBLEMS: problems })
  assert.equal(filtered().length, 2)
  state.cat = '美赛MCM'
  assert.deepEqual(filtered(), [problems[2]])
})

test('管理页赛别直接取字典表，保存时原样提交', () => {
  const admin = fs.readFileSync(new URL('../src/views/CaseManagementView.vue', import.meta.url), 'utf8')
  const code = admin.slice(admin.indexOf('const categoryOptions ='), admin.indexOf('const previewFile ='))
  const form = reactive({ category: '国赛专科' })
  const dicts = reactive({ categories: ['国赛本科', '国赛专科', '美赛MCM', '美赛ICM', '华中杯'] })
  const { categoryOptions, categorySelection } = new Function('computed', 'form', 'dicts', 'mainContestName', ts.transpile(code, { target: ts.ScriptTarget.ES2022 }) + '; return { categoryOptions, categorySelection }')(computed, form, dicts, mainContestName)
  assert.deepEqual(categoryOptions.value, ['国赛本科', '国赛专科', '美赛MCM', '美赛ICM', '华中杯'])
  assert.equal(categorySelection.value, '国赛专科')
  categorySelection.value = '美赛ICM'
  assert.equal(form.category, '美赛ICM')
  categorySelection.value = '新赛事'
  assert.equal(form.category, '新赛事')
})

test('后台题型覆盖内置案例旧标签，新案例保持同一映射规则', () => {
  const problems = []
  const builtin = { type: '机理建模', tags: ['偏微分方程', 'Robin 边界'] }
  const apply = load('function caseCardToProblem', '/**\n * 浏览次数回写', 'applyCaseLibrary', {
    PROBLEMS: problems, BASE_PROBLEMS: [], matchingBuiltinCase: c => c.protoId === 'p1' ? builtin : null,
    caseTagOf: c => c.tag, caseLevelOf: () => '本科', normalIntro: value => value || '', staticCaseCover: () => '',
    rebuildTaxonomy() {}, renderFilters() {}, renderCarousel() {}, renderGrid() {}, startCarousel() {},
  })
  apply([{ protoId: 'p1', problemType: '反演辨识' }, { protoId: 'p99', problemType: '综合评价' }])
  assert.deepEqual(problems.map(p => ({ type: p.type, tags: p.tags })), [
    { type: '反演辨识', tags: ['反演辨识'] }, { type: '综合评价', tags: ['综合评价'] },
  ])
})
