import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import { updateAnimationSession, updateAnimationChannels } from '../scripts/port/animation-isolation.mjs'

const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const ts = require('typescript')
const root = path.resolve(import.meta.dirname, '..')
const values = new Map()
globalThis.localStorage = globalThis.sessionStorage = {
  getItem: key => values.get(key) ?? null,
  setItem: (key, value) => values.set(key, String(value)),
  removeItem: key => values.delete(key),
}
const timers = new Map()
let timerId = 0
globalThis.window = { location: { origin: 'http://localhost:5181' },
  setTimeout: cb => { timers.set(++timerId, cb); return timerId },
  clearTimeout: id => timers.delete(id), addEventListener() {}, removeEventListener() {},
}
let respond
const requests = []
globalThis.fetch = (url, options) => {
  requests.push(String(url))
  return respond(new URL(url, window.location.origin), options)
}
const out = await build({
  stdin: { contents: `export * from '@/stores/tasks'; export * from '@/stores/taskScope';
    export * as animation from '@/stores/animation';`, resolveDir: root, loader: 'ts' },
  bundle: true, platform: 'browser', format: 'esm', write: false,
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' },
  plugins: [{ name: 'alias', setup(api) {
    api.onResolve({ filter: /^@\// }, ({ path: name }) => {
      const base = path.join(root, 'src', name.slice(2))
      return { path: [`${base}.ts`, path.join(base, 'index.ts')].find(fs.existsSync) }
    })
  } }],
})
const M = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))
const A = M.animation
const ref = { caseId: 'same-case', title: '同一道赛题' }
const animPath = 'artifacts/same-case/animation/01.html'
const qaPath = 'artifacts/same-case/qa/qa_animation.json'
const files = [animPath, qaPath].map(p => ({ name: p.split('/').pop(), path: p, type: 'file', updatedAt: Date.now() }))
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r }); return { promise, resolve } }
const flush = () => new Promise(resolve => setImmediate(resolve))
let serial = 0
function setup() {
  A.reset(); timers.clear(); requests.length = 0
  const jwt = id => `header.${Buffer.from(JSON.stringify({ userId: id, exp: 4_000_000_000 })).toString('base64url')}.signature`
  localStorage.setItem('access_token', jwt('biz'))
  localStorage.setItem('agent_access_token', jwt(`animation-${++serial}`))
  M.refreshTaskScope()
  const create = name => {
    const t = M.beginTask({ title: ref.title, protoId: '', fromDetail: false })
    M.setTaskCase(t.id, ref.caseId); M.setTaskThread(t.id, name)
    return t
  }
  const a = create('session-A'), b = create('session-B')
  M.selectTask(a.id)
  respond = async url => {
    if (url.pathname.endsWith('/artifacts')) return Response.json(files)
    return Response.json({ path: url.searchParams.get('path'), content:
      url.searchParams.get('path') === qaPath ? '{}' : url.pathname.includes('/session-A/') ? '<h1>A</h1>' : '<h1>B</h1>' })
  }
  return { a, b }
}

test('同题任务按会话读取；切换立即隐藏旧档，切回命中自己的缓存', async () => {
  const { a, b } = setup()
  assert.equal(await A.reuse(ref), true)
  assert.equal(A.knownAnims()[0].html, '<h1>A</h1>')
  M.selectTask(b.id)
  assert.equal(A.currentCase(), null)
  assert.deepEqual(A.knownAnims(), [])
  assert.equal(await A.reuse(ref), true)
  assert.equal(A.knownAnims()[0].html, '<h1>B</h1>')
  M.selectTask(a.id)
  const pending = deferred()
  respond = () => pending.promise
  assert.equal(await A.reuse(ref), true)
  assert.equal(A.knownAnims()[0].html, '<h1>A</h1>')
  pending.resolve(Response.json([])); await flush()
})

test('新任务没有动画时保持空态，不采用同题旧缓存', async () => {
  const { b } = setup(); await A.reuse(ref)
  M.selectTask(b.id)
  respond = async () => Response.json([])
  assert.equal(await A.reuse(ref), false)
  assert.equal(A.status(), 'idle')
  assert.deepEqual(A.knownAnims(), [])
})

test('旧恢复请求在重置和同题切换后返回，不覆盖新任务', async () => {
  const { b } = setup()
  const normal = respond, pending = deferred()
  respond = url => url.pathname.endsWith('/artifacts') ? pending.promise : normal(url)
  const old = A.reuse(ref)
  A.reset(); M.selectTask(b.id); respond = normal
  await A.reuse(ref)
  pending.resolve(Response.json(files))
  assert.equal(await old, false)
  assert.equal(A.knownAnims()[0].html, '<h1>B</h1>')
})

test('旧缓存后台对账返回空树，不清除新任务动画', async () => {
  const { b } = setup(); await A.reuse(ref)
  const normal = respond, pending = deferred()
  respond = () => pending.promise
  await A.reuse(ref)
  M.selectTask(b.id); respond = normal; await A.reuse(ref)
  pending.resolve(Response.json([])); await flush()
  assert.equal(A.knownAnims()[0].html, '<h1>B</h1>')
})

test('被动探针固定发起会话；旧探针晚返回不读取新任务正文', async () => {
  const { b } = setup()
  const normal = respond, pending = deferred()
  respond = () => pending.promise
  A.watch(ref)
  M.selectTask(b.id); respond = normal; await A.reuse(ref)
  const count = requests.length
  pending.resolve(Response.json(files)); await flush()
  assert.equal(requests.length, count)
  assert.equal(A.knownAnims()[0].html, '<h1>B</h1>')
})

test('当前任务被动跟随能收回动画，空 QA 保持待复核', async () => {
  setup(); A.watch(ref); await flush(); await flush()
  assert.equal(A.status(), 'review')
  assert.equal(A.knownAnims()[0].html, '<h1>A</h1>')
  assert.ok(requests.every(url => !url.includes('/agui/run/')))
})

for (const sourcePath of ['analysis/scene_map.json', 'animation_source/demo.json']) test(`${sourcePath} 已落盘但还没有 HTML 时，显示正在生成`, async () => {
  setup()
  const sceneMap = `artifacts/same-case/${sourcePath}`
  respond = async url => url.pathname.endsWith('/artifacts')
    ? Response.json([{ ...files[0], path: sceneMap }])
    : Response.json({ path: sceneMap, content: '{"parts":[]}' })
  A.watch(ref); await flush(); await flush()
  assert.equal(A.status(), 'running')
  assert.deepEqual(A.knownAnims(), [])
})

test('同批动画按检查项展示预览、待复核、失败和通过；旧报告不能为新版放行', async () => {
  setup()
  const time = Date.now()
  let htmlUpdatedAt = time, qaUpdatedAt = time
  let report = null
  respond = async url => {
    if (url.pathname.endsWith('/artifacts')) return Response.json([
      { ...files[0], updatedAt: htmlUpdatedAt },
      ...(report ? [{ ...files[1], updatedAt: qaUpdatedAt }] : []),
    ])
    const content = url.searchParams.get('path') === qaPath ? JSON.stringify(report) : '<h1>当前动画</h1>'
    return Response.json({ path: url.searchParams.get('path'), content })
  }
  const tick = async () => {
    const next = [...timers.values()].at(-1)
    timers.clear()
    next()
    await flush(); await flush()
  }
  A.watch(ref); await flush(); await flush()
  assert.equal(A.status(), 'preview')
  assert.equal(A.takeAnims(), null)
  report = {
    checked_at: new Date(time).toISOString(),
    animation_files: ['01.html'],
    items: [
      { item_id: 'F1-分档文件', status: 'PASS' },
      { item_id: 'F7-视觉与交互', status: 'PASS' },
      { item_id: 'F15-独立语义质检', status: 'NOT_TESTED' },
    ],
  }
  await tick()
  assert.equal(A.status(), 'review')
  report.items[2] = { ...report.items[2], status: 'FAIL', detail: '约束对象偏差' }
  qaUpdatedAt++
  await tick()
  assert.equal(A.status(), 'failed')
  assert.equal(A.failureText(), '约束对象偏差')
  assert.equal(A.knownAnims().length, 1)
  report.items[2].status = 'PASS'
  htmlUpdatedAt++
  qaUpdatedAt++
  await tick()
  assert.equal(A.status(), 'review')
  report.checked_at = new Date(htmlUpdatedAt).toISOString()
  qaUpdatedAt++
  await tick()
  assert.equal(A.status(), 'done')
  assert.equal(A.takeAnims().length, 1)
})

test('分镜预检失败时没有 HTML 也显示失败原因', async () => {
  setup()
  respond = async url => url.pathname.endsWith('/artifacts')
    ? Response.json([files[1]])
    : Response.json({ path: qaPath, content: JSON.stringify({
      checked_at: new Date().toISOString(),
      animation_files: [],
      items: [{ item_id: 'F0-分镜预检', status: 'FAIL', detail: 'q01 缺分镜' }],
    }) })
  assert.equal(await A.reuse(ref), true)
  assert.equal(A.status(), 'failed')
  assert.equal(A.failureText(), 'q01 缺分镜')
  assert.deepEqual(A.knownAnims(), [])
})

test('任务会话轮换后不复用旧会话缓存', async () => {
  const { a } = setup(); await A.reuse(ref)
  M.setTaskThread(a.id, 'session-replaced')
  respond = async () => Response.json([])
  assert.equal(await A.reuse(ref), false)
  assert.deepEqual(A.knownAnims(), [])
  assert.ok(requests.at(-1).includes('/session-replaced/'))
})

test('手动生成的旧轮询晚返回时，不合并旧档、不派发旧任务生成', async () => {
  const { b } = setup()
  const normal = respond, pending = deferred()
  respond = url => url.pathname.endsWith('/artifacts') ? pending.promise : normal(url)
  const running = A.start(ref)
  const tick = [...timers.values()].at(-1)
  timers.clear(); tick(); await flush()
  M.selectTask(b.id); respond = normal; await A.reuse(ref)
  pending.resolve(Response.json(files)); await running
  assert.equal(A.knownAnims()[0].html, '<h1>B</h1>')
  assert.ok(requests.every(url => !url.includes('/agui/run/')))
})

test('实际任务恢复模块同题切换撤销旧 URL；晚回调不重画前台', async () => {
  const { a, b } = setup(); await A.reuse(ref)
  M.selectTask(b.id)
  const pending = deferred(); respond = () => pending.promise
  const runtime = { workHostId: b.id }
  let revoked = 0, registered = 0
  const dependencies = {
    '../animation': { animRealRevoke: () => revoked++ },
    '../hooks': { getAnalysisHooks: () => null, getAnimationHooks: () => A },
    '../shared/state': { runtime, state: { workTitle: ref.title, view: 'work' } },
    './analysis': { analysisRef: () => ref },
    './channels': { animRailReset() {}, animRailStart() {}, animRailRender() {}, animRealRegister: () => registered++ },
    './rail': { railSync() {} },
  }
  const exports = {}
  const file = path.join(root, 'src/legacy/prototype/workbench/session.ts')
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, require: id => dependencies[id] || {}, requestAnimationFrame: cb => cb() })
  exports.resumeAssetsSoon({ id: b.id, title: ref.title, fromDetail: false })
  assert.equal(revoked, 1)
  runtime.workHostId = a.id; M.selectTask(a.id)
  pending.resolve(Response.json([])); await flush()
  assert.equal(registered, 0)
})

test('动画恢复生成步骤对实际模块幂等', () => {
  for (const [file, update] of [['session.ts', updateAnimationSession], ['channels.ts', updateAnimationChannels]]) {
    const source = fs.readFileSync(path.join(root, 'src/legacy/prototype/workbench', file), 'utf8').replace(/\r\n/g, '\n')
    assert.equal(update(source), source)
  }
})
