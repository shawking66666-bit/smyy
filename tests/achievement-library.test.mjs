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
    export * from '@/stores/tasks'; export { workTaskTitle } from '@/utils/workTaskTitle'; export { pickMainFiles, flattenFiles, categoryOf } from '@/utils/analysis/artifact/render'; export { fetchSessionTranscript } from '@/api/session';`, resolveDir: root, loader: 'ts' },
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
    if (url.pathname.endsWith('/clear') && options.method === 'POST') {
      deleted.add(decodeURIComponent(url.pathname.split('/').at(-2)))
      return new Response(null, {status:204})
    }
    if (url.pathname.endsWith('/sessions')) return Response.json(listing.filter(item => !deleted.has(item.sessionId)))
    if (url.pathname.endsWith('/artifacts')) return Response.json(trees[url.pathname] ?? completeFiles())
    if (url.pathname.endsWith('/content')) return Response.json({path:url.searchParams.get('path'),content:JSON.stringify(url.searchParams.get('path').endsWith('/state.json') ? state : qa)})
    if (url.pathname.endsWith('/progress')) return Response.json({phase:'S3',nextAction:'CONTINUE'})
    if (url.pathname.endsWith('/extensions') && options.method === 'PUT') return Response.json({entries:JSON.parse(options.body).entries})
    if (url.pathname.endsWith('/title')) return new Response(null,{status:204})
    if (url.pathname.endsWith('/extensions')) return Response.json({ entries: [{ key: 'smyy.workbench', value: JSON.stringify({v:1,updatedAt:100,title:'题目：城市交通规划\n正文',displayTitle:'城市交通规划'}) }] })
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
test('递归分类、路径保留、重复路径去重', async () => {
  const files = M.collectAchievementFiles([{type:'dir',name:'root',path:'root',children:[...completeFiles(), file('main.py','code/src/')]}])
  assert.equal(files.length, 6)
  assert.equal(files.find(f=>f.name==='paper_v1.0.md').kind, 'paper')
  assert.equal(files.find(f=>f.name==='demo.html').kind, 'animation')
  assert.equal(files.find(f=>f.name==='main.py').path, 'artifacts/case-a/code/src/main.py')
})
test('主会话入库，手工会话标题优先于自动标题', async t => {
  const reader = readerFor(t)
  await reader.refresh()
  assert.equal(reader.sessions.value.length, 1)
  assert.equal(reader.sessions.value[0].title, 'main-a')
  assert.equal(reader.sessions.value[0].files.length, 6)
  const reopened = M.createAchievementLibrary(); t.after(reopened.dispose)
  await reopened.refresh()
  assert.deepEqual(reopened.sessions.value, reader.sessions.value)
})
test('成果页保留会话文件，子会话不重复成卡，未交付进度不满100', async t => {
  const reader = readerFor(t)
  const input = [...completeFiles(), file('result.xlsx','results/q01/'), file('main.py','code/selftest/'), file('analysis_v2.0.md','analysis/')]
  trees['/api/agents/'+M.taskScope.value.agentId+'/sessions/main-a/artifacts'] = input
  listing.push(session('sub-a'))
  await reader.refresh()
  assert.equal(reader.sessions.value.length, 1)
  const shown = reader.sessions.value[0].files
  assert.equal(shown.length, input.length)
  assert.ok(shown.some(f=>f.name==='state.json'))
  assert.ok(shown.some(f=>f.name==='result.xlsx' && f.kind==='analysis'))
  assert.equal(reader.sessions.value[0].done, false)
  assert.ok(reader.sessions.value[0].percent > 0 && reader.sessions.value[0].percent < 100)
})

test('空会话和进行中的会话均显示，不凭文件或旧状态冒充完整交付', async t => {
  const reader=readerFor(t)
  trees['/api/agents/'+M.taskScope.value.agentId+'/sessions/main-a/artifacts']=[]
  await reader.refresh();assert.equal(reader.sessions.value.length,1)
  assert.equal(reader.sessions.value[0].files.length,0)
  assert.equal(reader.sessions.value[0].done,false)
  trees['/api/agents/'+M.taskScope.value.agentId+'/sessions/main-a/artifacts']=[file('main.py','code/')]
  await reader.refresh();assert.equal(reader.sessions.value.length,1);assert.equal(reader.sessions.value[0].done,false)
})

test('成果重命名同步回工作台和远端快照', async t => {
  const reader=readerFor(t)
  const task=M.beginTask({title:'（站点自动消息）请只回复就绪',protoId:'',fromDetail:false})
  M.setTaskThread(task.id,'main-a');M.patchTask(task.id,{displayTitle:'实际赛题'})
  await reader.refresh();assert.equal(reader.sessions.value[0].title,'main-a')
  assert.equal(await reader.rename('main-a','手工重命名'),true)
  assert.equal(M.workTaskTitle(task),'手工重命名');assert.match(task.title,/站点自动消息/)
  const puts=requests.filter(r=>r.options.method==='PUT'&&r.url.pathname.endsWith('/extensions'))
  assert.ok(puts.some(r=>JSON.parse(JSON.parse(r.options.body).entries[0].value).displayTitle==='手工重命名'))
  M.removeTask(task.id)
})

test('分享保存失败保留状态，成功可切回私有并清除错误', async t => {
  const reader=readerFor(t);await reader.refresh()
  const key=requests.find(r=>r.url.pathname.endsWith('/extensions')).url.pathname
  overrides[key]=()=>Response.json({message:'save failed'},{status:503})
  assert.equal(await reader.setShare('main-a',true),false)
  assert.equal(reader.sessions.value[0].share,false);assert.ok(reader.error.value)
  delete overrides[key]
  assert.equal(await reader.setShare('main-a',true),true);assert.equal(reader.sessions.value[0].share,true)
  assert.equal(reader.error.value,'')
  assert.equal(await reader.setShare('main-a',false),true);assert.equal(reader.sessions.value[0].share,false)
  const writes=requests.filter(r=>r.options.method==='PUT').map(r=>JSON.parse(r.options.body).entries)
  assert.ok(writes.some(entries=>entries.some(e=>e.key==='isPublic'&&e.value==='false')))
})

test('删除走已有会话clear，成功才移除；刷新和新页面均不复活', async t => {
  const reader = readerFor(t); await reader.refresh()
  assert.equal(await reader.remove('main-a'), true)
  assert.equal(reader.sessions.value.length, 0)
  await reader.refresh(); assert.equal(reader.sessions.value.length, 0)
  const reopened = M.createAchievementLibrary(); t.after(reopened.dispose)
  await reopened.refresh(); assert.equal(reopened.sessions.value.length, 0)
  const deletion = requests.find(r=>r.url.pathname.endsWith('/clear'))
  assert.equal(deletion.options.method,'POST')
  assert.equal(deletion.url.pathname,'/api/agents/'+M.taskScope.value.agentId+'/sessions/main-a/clear')
  assert.equal(deletion.options.headers.Authorization,'Bearer '+jwt('library-a'))
  assert.equal(requests.filter(r=>r.url.pathname.endsWith('/clear')).length,1)
  assert.ok(!requests.some(r=>r.url.pathname.includes('/api/smyy/achievements')))
})
test('删除失败保留卡片并允许重试', async t => {
  const reader = readerFor(t); await reader.refresh()
  const clearPath='/api/agents/'+M.taskScope.value.agentId+'/sessions/main-a/clear'
  overrides[clearPath] = () => Response.json({message:'save failed'}, {status:503})
  assert.equal(await reader.remove('main-a'), false)
  assert.equal(reader.sessions.value.length, 1); assert.ok(reader.error.value)
  delete overrides[clearPath]
  assert.equal(await reader.remove('main-a'), true)
})
test('会话列表不可读时显示读取错误，不冒充空列表加载成功', async t => {
  const reader = readerFor(t)
  overrides['/api/agents/'+M.taskScope.value.agentId+'/sessions'] = () => Response.json({message:'unavailable'}, {status:503})
  await reader.refresh(); assert.equal(reader.sessions.value.length, 0); assert.ok(reader.error.value)
})
test('换账号取消旧查询并清空删除状态', async t => {
  const reader = readerFor(t)
  let resolve
  respond = () => new Promise(done => { resolve = done })
  const pending = reader.refresh()
  account('library-b'); resolve(Response.json([])); await pending
  assert.deepEqual(reader.sessions.value, [])
})
test('成果外壳生成保持幂等', async () => {
  const {updateMineLibrary} = await import('../scripts/port/mine-library.mjs')
  const source = fs.readFileSync(path.join(root,'src/views/PrototypeShell.vue'),'utf8')
  assert.equal(updateMineLibrary(source).replaceAll('\r\n','\n'),source.replaceAll('\r\n','\n'))
})
