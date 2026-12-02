import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'
import { computed, reactive } from 'vue'

const source = fs.readFileSync(new URL('../src/legacy/prototype/home.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const contestSource = fs.readFileSync(new URL('../src/utils/mainContestName.ts', import.meta.url), 'utf8')
const mainContestName = new Function(ts.transpile(contestSource.replace('export ', ''), { target: ts.ScriptTarget.ES2022 }) + '; return mainContestName')()

function load(start, end, result, dependencies) {
  dependencies = { mainContestName, ...dependencies }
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

test('首页仅显示一个主题型，忽略旧方法标签；缺少题型时不伪造标签', () => {
  const grid = { innerHTML: '' }
  const problems = [
    { id: 'p1', tag: '2026国赛A题', title: '案例', type: '机理建模', level: '本科', tags: ['偏微分方程', 'Robin 边界'] },
    { id: 'p99', tag: '2027新赛事A题', title: '新案例', type: '反演辨识', tags: ['赛事名', '旧方法'] },
    { id: 'p100', tag: '', title: '未归类案例', type: '', tags: ['不能作为题型'] },
  ]
  const render = load('const CASE_TAG_COLORS', 'export function useSample', 'renderGrid', {
    filtered: () => problems, $: () => grid, esc: value => String(value), casePaymentLabel: () => '已解锁',
  })
  render()
  assert.deepEqual([...grid.innerHTML.matchAll(/<div class="mtags">(.*?)<\/div>/g)].map(match => match[1]), [
    '<span class="mtag">机理建模</span>', '<span class="mtag">反演辨识</span>', '',
  ])
  assert.equal((grid.innerHTML.match(/class="tag-c" style=/g) || []).length, 3)
  assert.ok(!grid.innerHTML.includes('本科'))
})

test('首页案例每页最多四行，随列数变化重新分页', () => {
  let problems = Array.from({ length: 45 }, (_, index) => ({
    id: `p${index + 1}`, tag: '', title: `案例 ${index + 1}`, type: '', cat: '国赛本科',
  }))
  const grid = { innerHTML: '', clientWidth: 1500, closest: () => ({ scrollIntoView() {} }) }
  let onResize
  class ResizeObserver {
    constructor(callback) { onResize = callback }
    observe() {}
    disconnect() {}
  }
  const render = load('const CASE_TAG_COLORS', 'export function useSample', 'renderGrid', {
    filtered: () => problems, $: () => grid, esc: value => String(value), casePaymentLabel: () => '已解锁',
    ResizeObserver,
  })
  const ids = () => [...grid.innerHTML.matchAll(/class="gcard" data-pay-case="(p\d+)"/g)].map(match => match[1])
  const selectPage = page => grid.onclick({ target: { closest: () => ({ disabled: false, dataset: { casePage: String(page) } }) } })
  render()
  assert.deepEqual(ids(), problems.slice(0, 20).map(p => p.id))
  assert.ok(grid.innerHTML.includes('共 45 个案例'))
  selectPage(2)
  assert.deepEqual(ids(), problems.slice(20, 40).map(p => p.id))
  grid.clientWidth = 1200
  onResize()
  assert.deepEqual(ids(), problems.slice(16, 32).map(p => p.id))
  assert.ok(grid.innerHTML.includes('第 2 / 3 页'))
  grid.clientWidth = 600
  onResize()
  assert.deepEqual(ids(), problems.slice(16, 24).map(p => p.id))
  assert.ok(grid.innerHTML.includes('第 3 / 6 页'))
  grid.clientWidth = 320
  onResize()
  assert.deepEqual(ids(), problems.slice(16, 20).map(p => p.id))
  assert.ok(grid.innerHTML.includes('第 5 / 12 页'))
  selectPage(6)
  assert.deepEqual(ids(), problems.slice(20, 24).map(p => p.id))
  problems = problems.slice(0, 22)
  render()
  assert.deepEqual(ids(), problems.slice(20).map(p => p.id))
  problems = problems.slice(0, 3)
  render()
  assert.deepEqual(ids(), problems.map(p => p.id))
  assert.ok(grid.innerHTML.includes('第 1 / 1 页'))
  assert.equal((grid.innerHTML.match(/ disabled/g) || []).length, 2)
  const css = fs.readFileSync(new URL('../src/styles/prototype.scss', import.meta.url), 'utf8')
  assert.match(css, /\.case-grid-cards\s*\{[^}]*grid-template-columns:repeat\(auto-fill,minmax\(min\(100%,272px\),1fr\)\)/)
})

test('首页切换筛选条件后从第一页显示案例', () => {
  const problems = Array.from({ length: 25 }, (_, index) => ({
    id: `p${index + 1}`, tag: '', title: `案例 ${index + 1}`, type: '', cat: '国赛本科', year: '2026',
  }))
  const state = { cat: '全部', year: '全部', type: '全部' }
  const grid = { innerHTML: '', clientWidth: 1500, closest: () => ({ scrollIntoView() {} }) }
  const { renderGrid, setCat } = load('export function setCat', 'export function useSample', '{ renderGrid, setCat }', {
    state, PROBLEMS: problems, $: () => grid, esc: value => String(value),
    casePaymentLabel: () => '已解锁', renderFilters() {},
    transitionSiteContent: (_section, update) => update(),
  })
  renderGrid()
  grid.onclick({ target: { closest: () => ({ disabled: false, dataset: { casePage: '2' } }) } })
  assert.ok(grid.innerHTML.includes('data-pay-case="p21"'))
  setCat('国赛')
  assert.ok(grid.innerHTML.includes('data-pay-case="p1"'))
  assert.ok(grid.innerHTML.includes('第 1 / 2 页'))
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

test('管理页合并国赛选项并保留存量案例原始赛别值', () => {
  const admin = fs.readFileSync(new URL('../src/views/CaseManagementView.vue', import.meta.url), 'utf8')
  const code = admin.slice(admin.indexOf('const categoryOptions ='), admin.indexOf('const previewFile ='))
  const form = reactive({ category: '国赛专科' })
  const dicts = reactive({ categories: ['国赛本科', '国赛专科', '美赛MCM', '美赛ICM', '华中杯'] })
  const { categoryOptions, categorySelection } = new Function('computed', 'form', 'dicts', 'mainContestName', ts.transpile(code, { target: ts.ScriptTarget.ES2022 }) + '; return { categoryOptions, categorySelection }')(computed, form, dicts, mainContestName)
  assert.deepEqual(categoryOptions.value, ['国赛', '美赛MCM', '美赛ICM', '华中杯'])
  assert.equal(categorySelection.value, '国赛')
  categorySelection.value = '国赛'
  assert.equal(form.category, '国赛专科')
  categorySelection.value = '美赛ICM'
  assert.equal(form.category, '美赛ICM')
  categorySelection.value = '新赛事'
  assert.equal(form.category, '新赛事')
})

test('后台题型覆盖内置案例旧标签，新案例保持同一映射规则', () => {
  const problems = []
  const builtin = { type: '机理建模', tags: ['偏微分方程', 'Robin 边界'] }
  const apply = load('export function applyCaseLibrary', '/**\n * 浏览次数回写', 'applyCaseLibrary', {
    PROBLEMS: problems, BASE_PROBLEMS: [], matchingBuiltinCase: c => c.protoId === 'p1' ? builtin : null,
    caseTagOf: c => c.tag, caseLevelOf: () => '本科', normalIntro: value => value || '', staticCaseCover: () => '',
    rebuildTaxonomy() {}, renderFilters() {}, renderCarousel() {}, renderGrid() {}, startCarousel() {},
  })
  apply([{ protoId: 'p1', problemType: '反演辨识' }, { protoId: 'p99', problemType: '综合评价' }])
  assert.deepEqual(problems.map(p => ({ type: p.type, tags: p.tags })), [
    { type: '反演辨识', tags: ['反演辨识'] }, { type: '综合评价', tags: ['综合评价'] },
  ])
})
