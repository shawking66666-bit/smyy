import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const root = path.resolve(import.meta.dirname, '..')
const values = new Map()
globalThis.localStorage = {
  getItem: key => values.get(key) ?? null,
  setItem: (key, value) => values.set(key, String(value)),
  removeItem: key => values.delete(key),
}
globalThis.window = { location: { origin: 'http://localhost:5181' }, setTimeout, clearTimeout, addEventListener() {} }
let requests = []
let respond = async () => Response.json([])
globalThis.fetch = (url, options) => {
  requests.push({ url: new URL(url, 'http://localhost:5181'), options })
  return respond(url, options)
}
const bundle = await build({
  stdin: { contents: `export * from '@/stores/achievementLibrary'; export * from '@/utils/achievementCompletion'; export * from '@/stores/taskScope';
    export { fetchSessionTranscript } from '@/api/session';`, resolveDir: root, loader: 'ts' },
  bundle: true, platform: 'browser', format: 'esm', write: false,
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' },
  plugins: [{ name: 'alias', setup(api) {
    api.onResolve({ filter: /^@\// }, ({ path: name }) => {
      const base = path.join(root, 'src', name.slice(2))
      return { path: [`${base}.ts`, path.join(base, 'index.ts')].find(fs.existsSync) }
    })
  } }],
})
const M = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'))
const jwt = sub => `header.${Buffer.from(JSON.stringify({ sub, exp: 4_000_000_000 })).toString('base64url')}.signature`
function account(id) {
  localStorage.setItem('access_token', jwt('biz-' + id))
  localStorage.setItem('agent_access_token', jwt(id))
  M.refreshTaskScope()
}
const session = id => ({ sessionId: id, title: id, summary: '', updatedAt: '2026-10-30', archivedAt: null })
const file = (name, dir = '', caseId = 'case-a') => ({ name, path: `artifacts/${caseId}/${dir}${name}`, type: 'file', size: 100, updatedAt: 100 })
function completeFiles(caseId = 'case-a') {
  return [file('state.json', '', caseId), file('analysis_v1.0.md', 'analysis/', caseId), file('demo.html', 'animation/', caseId),
    file('main.py', 'code/src/', caseId), file('paper_v1.0.md', 'paper/', caseId), file('qa_paper.json', 'qa/', caseId)]
}
let deleted, listing, trees, state, qa, overrides
function backend() {
  deleted = new Set(); listing = [session('main-a')]; trees = {}; overrides = {}
  state = { case_id: 'case-a', status: 'DELIVERED', stage: 'S5' }
  qa = { case_id: 'case-a', status: 'PASS', blocking: [] }
  requests = []
  respond = async (raw, options) => {
    const url = new URL(raw, 'http://localhost:5181')
    if (overrides[url.pathname]) return overrides[url.pathname](url, options)
    if (url.pathname.endsWith('/achievements/deleted')) return Response.json([...deleted])
    if (url.pathname.endsWith('/achievements') && options.method === 'DELETE') { deleted.add(url.searchParams.get('sessionId')); return new Response(null, {status:204}) }
    if (url.pathname.endsWith('/sessions')) return Response.json(listing)
    if (url.pathname.endsWith('/artifacts')) return Response.json(trees[url.pathname] ?? completeFiles())
    if (url.pathname.endsWith('/content')) return Response.json({path:url.searchParams.get('path'),content:JSON.stringify(url.searchParams.get('path').endsWith('/state.json') ? state : qa)})
    if (url.pathname.endsWith('/extensions')) return Response.json({ entries: [{ key: 'smyy.workbench', value: JSON.stringify({v:1,updatedAt:100,title:'题目：城市交通规划\n正文'}) }] })
    throw Error('Unexpected request: '+url)
  }
}
function readerFor(t) {
  account('library-a'); backend()
  const reader = M.createAchievementLibrary(); t.after(reader.dispose)
  return reader
}

test('题面标题提取与回退', () => {
  assert.equal(M.extractAchievementTitle('请分析以下赛题\n2026年全国大学生数学建模竞赛\nC题 微网调控\n正文', '会话标题'), 'C题 微网调控')
  assert.equal(M.extractAchievementTitle('## 题目名称：城市交通规划\n正文', '会话标题'), '城市交通规划')
  assert.equal(M.extractAchievementTitle('', '原始题目'), '原始题目')
})
test('递归分类、路径保留、重复路径去重', () => {
  const files = M.collectAchievementFiles([{type:'dir',name:'root',path:'root',children:completeFiles()}, file('main.py','code/src/')])
  assert.equal(files.length, 6)
  assert.equal(files.find(f=>f.name==='paper_v1.0.md').kind, 'paper')
  assert.equal(files.find(f=>f.name==='demo.html').kind, 'animation')
  assert.equal(files.find(f=>f.name==='main.py').path, 'artifacts/case-a/code/src/main.py')
})
test('完整交付才入库，远端题面恢复标题，刷新可恢复', async t => {
  const reader = readerFor(t)
  await reader.refresh()
  assert.equal(reader.sessions.value.length, 1)
  assert.equal(reader.sessions.value[0].title, '城市交通规划')
  assert.equal(reader.sessions.value[0].files.length, 6)
  const reopened = M.createAchievementLibrary(); t.after(reopened.dispose)
  await reopened.refresh()
  assert.deepEqual(reopened.sessions.value, reader.sessions.value)
})
for (const status of ['PARTIAL','BLOCKED','FAILED','COMPLETED']) {
  test(`${status} 不因有论文文件而收录`, async t => {
    const reader = readerFor(t); state.status = status
    await reader.refresh(); assert.deepEqual(reader.sessions.value, [])
  })
}
for (const name of ['analysis_v1.0.md','demo.html','main.py','paper_v1.0.md','qa_paper.json']) {
  test(`缺少 ${name} 不收录`, async t => {
    const reader = readerFor(t)
    trees['/api/agents/'+M.taskScope.value.agentId+'/sessions/main-a/artifacts'] = completeFiles().filter(f=>f.name!==name)
    await reader.refresh(); assert.deepEqual(reader.sessions.value, [])
  })
}
test('论文空文件、失败质检与阻断质检均不收录', async t => {
  const reader = readerFor(t)
  const key = '/api/agents/'+M.taskScope.value.agentId+'/sessions/main-a/artifacts'
  trees[key] = completeFiles().map(f=>f.name==='paper_v1.0.md'?{...f,size:0}:f)
  await reader.refresh(); assert.equal(reader.sessions.value.length, 0)
  trees[key] = completeFiles(); qa.status = 'FAIL'
  await reader.refresh(); assert.equal(reader.sessions.value.length, 0)
  qa.status = 'PASS'; qa.blocking = ['缺少实算结果']
  await reader.refresh(); assert.equal(reader.sessions.value.length, 0)
})
test('交付阶段必须已经结束，不能把等待运行状态算作完整交付', async t => {
  const reader = readerFor(t); state.stage = 'DELIVERED'; state.status = 'WAIT_USER_RUN'
  await reader.refresh(); assert.equal(reader.sessions.value.length, 0)
  state.status = 'DONE'
  await reader.refresh(); assert.equal(reader.sessions.value.length, 1)
})
test('同赛题较新状态未完成时，不回退到旧 DELIVERED 状态', async t => {
  const reader = readerFor(t)
  const old = {...file('state.json'),path:'old/artifacts/case-a/state.json',updatedAt:1}
  trees['/api/agents/'+M.taskScope.value.agentId+'/sessions/main-a/artifacts'] = [...completeFiles(),old]
  state.status = 'PARTIAL'
  await reader.refresh(); assert.equal(reader.sessions.value.length, 0)
  assert.ok(!requests.some(r=>r.url.searchParams.get('path')===old.path))
})
test('不同赛题文件不可拼出完整成果', async t => {
  const reader = readerFor(t)
  trees['/api/agents/'+M.taskScope.value.agentId+'/sessions/main-a/artifacts'] = completeFiles().filter(f=>f.name!=='paper_v1.0.md').concat(file('paper_v1.0.md','paper/','case-b'))
  await reader.refresh(); assert.equal(reader.sessions.value.length, 0)
})
test('非法完成 JSON 不收录；读取异常显示失败而不是冒充完成', async t => {
  const reader = readerFor(t)
  const key='/api/agents/'+M.taskScope.value.agentId+'/sessions/main-a/artifacts/content'
  overrides[key] = () => Response.json({content:'invalid'})
  await reader.refresh(); assert.equal(reader.sessions.value.length, 0)
  overrides[key] = () => Response.json({message:'unavailable'},{status:503})
  await reader.refresh(); assert.equal(reader.sessions.value.length, 0); assert.ok(reader.error.value)
})
test('删除保存到业务后端，刷新和新页面均不复活；智能体接口全部只读', async t => {
  const reader = readerFor(t); await reader.refresh()
  assert.equal(await reader.remove('main-a'), true)
  assert.equal(reader.sessions.value.length, 0)
  await reader.refresh(); assert.equal(reader.sessions.value.length, 0)
  const reopened = M.createAchievementLibrary(); t.after(reopened.dispose)
  await reopened.refresh(); assert.equal(reopened.sessions.value.length, 0)
  const deletion = requests.find(r=>r.options.method==='DELETE')
  assert.equal(deletion.url.pathname,'/api/smyy/achievements')
  assert.equal(deletion.url.searchParams.get('sessionId'),'main-a')
  assert.equal(deletion.options.headers.Authorization,'Bearer '+jwt('biz-library-a'))
  assert.ok(requests.filter(r=>r.url.pathname.startsWith('/api/agents')).every(r=>r.options.method==='GET'))
})
test('删除失败保留卡片并允许重试', async t => {
  const reader = readerFor(t); await reader.refresh()
  overrides['/api/smyy/achievements'] = () => Response.json({message:'save failed'}, {status:503})
  assert.equal(await reader.remove('main-a'), false)
  assert.equal(reader.sessions.value.length, 1); assert.ok(reader.error.value)
  delete overrides['/api/smyy/achievements']
  assert.equal(await reader.remove('main-a'), true)
})
test('业务删除列表不可读时不显示可能已删除的成果', async t => {
  const reader = readerFor(t)
  overrides['/api/smyy/achievements/deleted'] = () => Response.json({message:'unavailable'}, {status:503})
  await reader.refresh(); assert.equal(reader.sessions.value.length, 0); assert.ok(reader.error.value)
})
test('换账号取消旧查询并清空删除状态', async t => {
  const reader = readerFor(t)
  let resolve
  respond = raw => String(raw).includes('/achievements/deleted') ? Promise.resolve(Response.json([])) : new Promise(done => { resolve = done })
  const pending = reader.refresh()
  account('library-b'); resolve(Response.json([])); await pending
  assert.deepEqual(reader.sessions.value, [])
})
test('成果外壳生成保持幂等', async () => {
  const {updateMineLibrary} = await import('../scripts/port/mine-library.mjs')
  const source = fs.readFileSync(path.join(root,'src/views/PrototypeShell.vue'),'utf8')
  assert.equal(updateMineLibrary(source),source)
})
