import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'
import { updateShellStartup } from '../scripts/port/shell-startup.mjs'
import { updateMineLibrary } from '../scripts/port/mine-library.mjs'
import { updateDetailNavigation } from '../scripts/port/detail-navigation.mjs'
import { updateHomeMotion, updateDetailTabMotion } from '../scripts/port/site-motion.mjs'

const source = fs.readFileSync(new URL('../src/views/PrototypeShell.vue', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
function routeEntry({ title = '保留的题目', view = 'work', mounted = 'task-1', task = { id: 'task-1', title: '保留的题目' }, resumed = true } = {}) {
  const events = []
  const code = source.slice(source.indexOf('function applyRoute('), source.indexOf('\nwatch(', source.indexOf('function applyRoute(')))
  const core = {
    state: { view, workTitle: title },
    workMountedId: () => mounted,
    workSessionResume: value => { events.push(['resume', value.id]); return resumed },
    go: value => events.push(['go', value]),
    openDetail: value => events.push(['detail', value]),
  }
  const apply = new Function('core', 'route', 'currentTask', 'selectTask', 'muteSnapshot', 'router', ts.transpile(code, { target: ts.ScriptTarget.ES2022 }) + '; return applyRoute')(
    core, { params: { id: 'p1' } }, () => task,
    id => events.push(['select', id]), fn => fn(), { replace: path => events.push(['replace', path]) },
  )
  return { apply, events }
}
function routeWatcher(syncing = false) {
  const start = source.indexOf('watch(\n  () => route.path,')
  const end = source.indexOf('\n)\n\nfunction openLogin', start)
  if (start < 0 || end < 0) throw new Error('找不到工作台路由监听片段')
  const code = ts.transpile(source.slice(start, end) + '\n)', { target: ts.ScriptTarget.ES2022 })
  const state = { hydrations: 0, applied: [] }
  const sink = {}
  const route = { path: '/' }
  const callback = new Function(
    'watch', 'sink', 'syncing', 'casesBooted', 'workHydrated', 'shellMounted',
    'route', 'hydrateTasks', 'applyRoute', 'window', 'core',
    code + '\nreturn sink.callback',
  )(
    (_source, cb) => { sink.callback = cb }, sink,
    syncing, true, false, true,
    route,
    () => { state.hydrations += 1; return Promise.resolve() },
    path => state.applied.push(path),
    { setTimeout: (fn) => { fn(); return 0 } },
    { startPagedCaseCatalog: () => { state.catalog = true } },
  )
  return { fire: path => { route.path = path; callback(path) }, state }
}

test('离开独立页面再挂载工作台：即使题名和视图状态仍在，也恢复真实任务容器', () => {
  const { apply, events } = routeEntry()
  apply('/work', true)
  assert.deepEqual(events, [['select', 'task-1'], ['resume', 'task-1']])
})

test('同一外壳内重复进入当前工作台不会覆盖已挂载的对话', () => {
  const { apply, events } = routeEntry()
  apply('/work')
  assert.deepEqual(events, [])
})

test('刷新工作台且存在任务时，沿用任务恢复；无任务时回到首页', () => {
  const existing = routeEntry({ title: '', view: 'home' })
  existing.apply('/work', true)
  assert.deepEqual(existing.events, [['select', 'task-1'], ['resume', 'task-1']])
  const empty = routeEntry({ title: '', view: 'home', task: null })
  empty.apply('/work', true)
  assert.deepEqual(empty.events, [['replace', '/']])
})

test('任务快照只在首次进入工作台时对账，首页不发扩展请求', async () => {
  const { fire, state } = routeWatcher()
  fire('/')
  assert.equal(state.hydrations, 0)
  assert.deepEqual(state.applied, ['/'])
  fire('/work')
  assert.equal(state.hydrations, 1)
  assert.deepEqual(state.applied, ['/'])
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(state.applied, ['/', '/work'])
  fire('/work')
  assert.equal(state.hydrations, 1)
  assert.deepEqual(state.applied, ['/', '/work', '/work'])
})

test('离开工作台切换到新选中任务再返回 /work 时，重新挂载目标任务而非沿用旧容器', () => {
  const { apply, events } = routeEntry({
    title: '旧任务',
    view: 'mine',
    mounted: 'task-old',
    task: { id: 'task-new', title: '新任务' },
  })
  apply('/work')
  assert.deepEqual(events, [['select', 'task-new'], ['resume', 'task-new']])
})

test('外壳局部生成幂等，保留恢复修复且成果页立即显示加载反馈', () => {
  assert.equal(updateShellStartup(source), source)
  assert.equal(updateMineLibrary(source), source)
  assert.match(source, /loader: \(\) => import\('@\/components\/MineLibrary.vue'\),\n  delay: 0,/)
  const core = fs.readFileSync(new URL('../src/legacy/prototype/core.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  assert.equal(updateDetailNavigation(core), core)
  for (const [file, transform] of [['home.ts', updateHomeMotion], ['detail/index.ts', updateDetailTabMotion]]) {
    const current = fs.readFileSync(new URL('../src/legacy/prototype/' + file, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
    assert.equal(transform(current), current)
  }
})

test('BUG-010 详情按钮同步返回首页也启动目录，不重复触发视图跳转', () => {
  const { fire, state } = routeWatcher(true)
  fire('/p/p1')
  assert.equal(state.catalog, undefined)
  fire('/')
  assert.equal(state.catalog, true)
  assert.deepEqual(state.applied, [])
})
