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
  stdin: { contents: `export * from '@/stores/achievementLibrary'; export * from '@/stores/taskScope'; export * from '@/stores/taskDirectory'; export * from '@/stores/sessionHistory';
    export * from '@/stores/tasks'; export * from '@/api/savedAchievements'; export { observeArtifactTrees, fetchArtifactTree } from '@/api/artifact'; export { workTaskTitle } from '@/utils/workTaskTitle'; export { pickMainFiles, flattenFiles, categoryOf } from '@/utils/analysis/artifact/render'; export { fetchSessionTranscript } from '@/api/session';`, resolveDir: root, loader: 'ts' },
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
let deleted, listing, trees, state, qa, overrides, savedRows
function backend() {
  deleted = new Set(); listing = [session('main-a')]; trees = {}; overrides = {}; savedRows = []
  state = { case_id: 'case-a', status: 'DELIVERED', stage: 'S5' }
  qa = { case_id: 'case-a', status: 'PASS', blocking: [] }
  requests = []
  respond = async (raw, options) => {
    const url = new URL(raw, 'http://localhost:5181')
    if (overrides[url.pathname]) return overrides[url.pathname](url, options)
    if (url.pathname === '/api/smyy/achievements/saved') return Response.json(savedRows.filter(item => Boolean(item.deletedAt) === (url.searchParams.get('trash') === 'true')))
    if (url.pathname.endsWith('/saved/trash')) {
      const body=JSON.parse(options.body)
      for (const item of savedRows) if(item.sessionId===body.sessionId) item.deletedAt=body.deleted?'2026-11-27':null
      return new Response(null,{status:204})
    }
    if (url.pathname.endsWith('/clear') && options.method === 'POST') {
      deleted.add(decodeURIComponent(url.pathname.split('/').at(-2)))
      return new Response(null, {status:204})
    }
    if (url.pathname.endsWith('/sessions')) return Response.json(listing.filter(item => !deleted.has(item.sessionId)))
    if (url.pathname.endsWith('/artifacts')) return Response.json(trees[url.pathname] ?? completeFiles())
    if (url.pathname.endsWith('/content')) return Response.json({path:url.searchParams.get('path'),content:JSON.stringify(url.searchParams.get('path').endsWith('/state.json') ? state : qa)})
    if (url.pathname.endsWith('/run-status')) return Response.json({running:false,backgroundBusy:false});
    if (url.pathname.endsWith('/progress')) return Response.json({phase:'S3',nextAction:'CONTINUE'})
    if (url.pathname.endsWith('/extensions') && options.method === 'PUT') return Response.json({entries:JSON.parse(options.body).entries})
    if (url.pathname.endsWith('/title')) return new Response(null,{status:204})
    if (url.pathname.endsWith('/extensions')) return Response.json({ entries: [{ key: 'smyy.workbench', value: JSON.stringify({v:1,updatedAt:100,title:'题目：城市交通规划\n正文',displayTitle:'城市交通规划'}) }] })
    throw Error('Unexpected request: '+url)
  }
}
let readerAccount = 0
function readerFor(t) {
  account('library-' + ++readerAccount); backend()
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
  assert.equal(task.displayTitleSource,'manual')
  const puts=requests.filter(r=>r.options.method==='PUT'&&r.url.pathname.endsWith('/extensions'))
  assert.ok(puts.some(r=>{
    const saved=JSON.parse(JSON.parse(r.options.body).entries[0].value)
    return saved.displayTitle==='手工重命名' && saved.displayTitleSource==='manual'
  }))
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

test('移入回收站不清理原会话，刷新不复活且可以恢复', async t => {
  const reader = readerFor(t)
  savedRows=[{id:'saved-a',agentId:M.taskScope.value.agentId,sessionId:'main-a',title:'已保存赛题',category:'code',savedAt:'2026-11-27',deletedAt:null}]
  await reader.refresh()
  assert.equal(await reader.remove('main-a'), true)
  assert.equal(reader.sessions.value.length, 0)
  await reader.refresh(); assert.equal(reader.sessions.value.length, 0)
  const reopened = M.createAchievementLibrary(); t.after(reopened.dispose)
  await reopened.refresh(); assert.equal(reopened.sessions.value.length, 0)
  assert.equal(requests.filter(r=>r.url.pathname.endsWith('/clear')).length,0)
  assert.equal(listing.length,1)
  reader.trash.value=true;await reader.refresh();assert.equal(reader.sessions.value.length,1)
  await reader.remove('main-a');reader.trash.value=false;await reader.refresh()
  assert.equal(reader.sessions.value.length,1)
})
test('删除失败保留卡片并允许重试', async t => {
  const reader = readerFor(t); await reader.refresh()
  const clearPath='/api/smyy/achievements/saved/trash'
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

test('原会话消失或读取失败时独立成果继续显示', async t => {
  const reader=readerFor(t)
  savedRows=[{id:'saved-a',agentId:M.taskScope.value.agentId,sessionId:'main-gone',title:'保留成果',category:'paper',savedAt:'2026-11-27',deletedAt:null}]
  listing=[]
  await reader.refresh()
  assert.equal(reader.sessions.value[0].title,'保留成果')
  assert.equal(reader.sessions.value[0].sourceAvailable,false)
  assert.equal(reader.sessions.value[0].savedFiles[0].id,'saved-a')
  overrides['/api/agents/'+M.taskScope.value.agentId+'/sessions']=()=>Response.json({message:'unavailable'},{status:503})
  await reader.refresh()
  assert.equal(reader.sessions.value[0].savedFiles.length,1)
  assert.equal(reader.sessions.value[0].sourceAvailable,null)
  assert.ok(reader.error.value)
})

test('成果库按更新时间倒序：更早的已保存成果排在较新会话之后', async t => {
  const reader=readerFor(t)
  savedRows=[{id:'saved-old',agentId:M.taskScope.value.agentId,sessionId:'main-old',title:'旧成果',category:'code',savedAt:'2026-11-27T08:22:15Z',deletedAt:null}]
  listing=[{...session('main-new'),updatedAt:'2026-11-30T06:21:49Z'},{...session('main-mid'),updatedAt:'2026-11-30T06:14:38Z'}]
  await reader.refresh()
  assert.deepEqual(reader.sessions.value.map(item=>item.sessionId),['main-new','main-mid','main-old'])
})

test('成果包只含四类最新主文件和引用资源，不累积旧版本或日志', async () => {
  account('archive-writer');backend()
  const files=[file('analysis_v1.0.md','analysis/'),file('analysis_v2.0.md','analysis/'),
    file('main.py','code/src/'),file('demo.html','animation/'),file('plot.png','animation/assets/'),
    file('paper_v1.0.pdf','paper/'),file('paper_v2.0.pdf','paper/'),file('qa_report.json','qa/')]
  const payloads=new Map(files.map(f=>[f.path,'content:'+f.name]))
  payloads.set('artifacts/case-a/animation/demo.html','<img src="assets/plot.png">')
  const uploaded=[]
  const JSZip=(await import('jszip')).default
  respond=async(raw,options)=>{
    const url=new URL(raw)
    if(url.pathname.endsWith('/download')) return new Response(payloads.get(url.searchParams.get('path')))
    if(url.pathname.endsWith('/saved')&&options.method==='POST') {
      const metadata=JSON.parse(await options.body.get('metadata').text())
      const zip=await JSZip.loadAsync(await options.body.get('file').arrayBuffer())
      uploaded.push({metadata,names:Object.keys(zip.files).filter(name=>!zip.files[name].dir)})
      return Response.json({...metadata,id:metadata.category,savedAt:'2026-11-27',deletedAt:null})
    }
    throw Error('Unexpected request '+url)
  }
  const result=await M.saveLatestAchievements(M.taskScope.value.agentId,'main-archive','赛题',files)
  assert.equal(result.length,4)
  const all=uploaded.flatMap(item=>item.names)
  assert.ok(all.includes('artifacts/case-a/analysis/analysis_v2.0.md'))
  assert.ok(all.includes('artifacts/case-a/animation/assets/plot.png'))
  assert.ok(!all.some(name=>name.includes('v1.0')||name.includes('/qa/')))
  assert.deepEqual(new Set(uploaded.map(item=>item.metadata.category)),new Set(['analysis','code','animation','paper']))
})

test('读取产物后空闲任务自动保存，忙碌任务不保存且成功快照不重复上传', async t => {
  account('auto-archive');backend()
  const agent=M.taskScope.value.agentId,session='main-auto-archive',prefix='/api/agents/'+agent+'/sessions/'+session
  const uploaded=[]
  let busy=true
  overrides[prefix+'/run-status']=()=>Response.json({running:busy,pendingWork:busy})
  overrides[prefix+'/artifacts/download']=()=>new Response('saved content')
  overrides['/api/smyy/achievements/saved']=async(url,options)=>{
    if(options.method!=='POST')return Response.json([])
    const metadata=JSON.parse(await options.body.get('metadata').text())
    uploaded.push(metadata)
    return Response.json({...metadata,id:metadata.category,savedAt:'2026-11-27',deletedAt:null})
  }
  M.observeArtifactTrees(M.autoSaveAchievements)
  t.after(()=>M.observeArtifactTrees(()=>{}))
  await M.fetchArtifactTree(agent,session)
  await new Promise(resolve=>setTimeout(resolve,25))
  assert.equal(uploaded.length,0)
  busy=false
  await M.fetchArtifactTree(agent,session)
  for(let i=0;i<100&&uploaded.length<4;i++)await new Promise(resolve=>setTimeout(resolve,20))
  assert.equal(uploaded.length,4)
  await new Promise(resolve=>setTimeout(resolve,25))
  await M.fetchArtifactTree(agent,session)
  await new Promise(resolve=>setTimeout(resolve,25))
  assert.equal(uploaded.length,4)
})

test('BUG-019：后端仅返回 backgroundBusy（无 pendingWork）时空闲即触发自动保存', async t => {
  account('auto-archive-bg');backend()
  const agent=M.taskScope.value.agentId,session='main-auto-bg',prefix='/api/agents/'+agent+'/sessions/'+session
  const uploaded=[]
  let backgroundBusy=true
  overrides[prefix+'/run-status']=()=>Response.json({running:false,backgroundBusy})
  overrides[prefix+'/artifacts/download']=()=>new Response('saved content')
  overrides['/api/smyy/achievements/saved']=async(url,options)=>{
    if(options.method!=='POST')return Response.json([])
    const metadata=JSON.parse(await options.body.get('metadata').text())
    uploaded.push(metadata)
    return Response.json({...metadata,id:metadata.category,savedAt:'2026-11-27',deletedAt:null})
  }
  M.observeArtifactTrees(M.autoSaveAchievements)
  t.after(()=>M.observeArtifactTrees(()=>{}))
  await M.fetchArtifactTree(agent,session)
  await new Promise(resolve=>setTimeout(resolve,25))
  assert.equal(uploaded.length,0)
  backgroundBusy=false
  await M.fetchArtifactTree(agent,session)
  for(let i=0;i<100&&uploaded.length<4;i++)await new Promise(resolve=>setTimeout(resolve,20))
  assert.equal(uploaded.length,4)
})
test('换账号取消旧查询并清空删除状态', async t => {
  const reader = readerFor(t)
  const resolvers=[]
  respond = () => new Promise(done => { resolvers.push(done) })
  const pending = reader.refresh()
  account('library-b'); resolvers.forEach(resolve=>resolve(Response.json([]))); await pending
  assert.deepEqual(reader.sessions.value, [])
})
test('成果外壳生成保持幂等', async () => {
  const {updateMineLibrary} = await import('../scripts/port/mine-library.mjs')
  const source = fs.readFileSync(path.join(root,'src/views/PrototypeShell.vue'),'utf8')
  assert.equal(updateMineLibrary(source).replaceAll('\r\n','\n'),source.replaceAll('\r\n','\n'))
})

test('进度按里程碑计：未交付最高 86%，每格对应具体产物', () => {
  const f = p => ({ path: `artifacts/case-a/${p}` })
  const at = (files, extra = {}) => M.achievementPercent({ done:false, phase:'', progressLine:'', files, ...extra })
  assert.equal(at([]), 0)
  assert.equal(at([f('input/problem.pdf'), f('input_manifest.json')]), 0, '开题原件不算成果')
  assert.equal(at([f('analysis/analysis_v1.0.md')]), 14)
  assert.equal(at([f('analysis/analysis_v1.0.md'), f('questions/q01/state.json')]), 18)
  assert.equal(at([f('analysis/analysis_v1.0.md'), ...['01','02','03','04'].map(q=>f(`questions/q${q}/state.json`))]), 29)
  assert.equal(at([f('animation/demo.html')]), 43)
  assert.equal(at([f('code/src/main.py')]), 57)
  assert.equal(at([f('paper/paper_outline_v1.0.md')]), 71)
  assert.equal(at([f('paper/paper_v1.0.docx')]), 86)
  assert.equal(at([f('paper/paper_v1.0.docx')], { done:true }), 100)
  for (const files of [[f('paper/paper_v1.0.docx')], [f('code/src/main.py')], [f('paper/paper_v1.0.docx'), f('paper/paper_outline_v1.0.md')]]) {
    assert.ok(at(files) < 99, '未交付不得出现 99%')
  }
})

test('台账阶段只折算到该阶段之前：S5 进行中不等于交付完成', () => {
  const at = (extra) => M.achievementPercent({ done:false, files:[], phase:'', progressLine:'', ...extra })
  assert.equal(at({ phase:'S0' }), 0)
  assert.equal(at({ phase:'S1b' }), 29)
  assert.equal(at({ phase:'S2' }), 43)
  assert.equal(at({ progressLine:'[进度] 阶段=S3 完成=[动画] 剩余=[论文] 状态=执行中' }), 57)
  assert.equal(at({ phase:'S5' }), 57, 'S5 只是进行中，论文两格还没落产物')
  assert.equal(at({ phase:'S5', files:[{ path:'artifacts/case-a/paper/paper_v1.0.docx' }] }), 86)
})

test('第二轮 BUG-013：同名独立任务保留，同一会话的保存包和远端记录只出现一次', async t => {
  const reader = readerFor(t)
  listing = ['main-first', 'main-second'].map((id, i) => ({ ...session(id), title: '同一道赛题', updatedAt: `2026-12-0${i + 1}` }))
  savedRows = ['analysis', 'code'].map(category => ({ id: category, agentId: M.taskScope.value.agentId,
    sessionId: 'main-first', title: '同一道赛题', category, savedAt: '2026-12-01', deletedAt: null }))
  await reader.refresh()
  assert.deepEqual(reader.sessions.value.map(item => item.sessionId), ['main-second', 'main-first'])
  assert.equal(reader.sessions.value[1].savedFiles.length, 2)
  assert.equal(M.dedupeAchievementSessions([...reader.sessions.value, reader.sessions.value[1]]).length, 2)
  const task = M.beginTask({ title: '同一道赛题', protoId: '', fromDetail: false })
  M.setTaskThread(task.id, 'main-first')
  await reader.refresh()
  assert.equal(reader.sessions.value.length, 2)
  assert.equal(reader.sessions.value.find(item => item.sessionId === 'main-first').localTaskId, task.id)
  M.removeTask(task.id)
})

test('三处共用任务目录：超过12条、同名独立、草稿、归档及回收站使用相同身份，认领不启动运行', async t => {
  const reader = readerFor(t)
  listing = Array.from({length:15}, (_, index) => ({...session(`main-${index}`), title:'相同题名', updatedAt:`2026-12-${String(index + 1).padStart(2,'0')}`}))
  listing.push(session('sub-child'))
  const draft = M.beginTask({title:'尚未运行的任务', protoId:'', fromDetail:false})
  const saved = (id, deletedAt=null) => ({id, sessionId:id, title:'独立归档', category:'paper', savedAt:'2026-12-01', deletedAt})
  savedRows = [saved('main-gone'), saved('main-trash', '2026-12-01')]
  await reader.refresh()
  const history = M.createSessionHistoryReader(); t.after(history.dispose)
  await history.loadSessions()
  assert.equal(M.taskDirectory.value.length,18)
  assert.equal(reader.sessions.value.length,17, '正常成果列表只排除回收站，不排除独立任务和草稿')
  assert.equal(history.sessions.value.length,18, '回收站不删除对话目录')
  assert.deepEqual(reader.sessions.value.map(item=>[item.sessionId,item.fullTitle]),
    M.taskDirectory.value.filter(item=>!item.inTrash).map(item=>[item.sessionId,item.fullTitle]))
  assert.deepEqual(history.sessions.value.map(item=>[item.sessionId,item.title]),
    M.taskDirectory.value.map(item=>[item.sessionId,item.fullTitle]))
  await history.readSession(`draft:${draft.id}`)
  assert.match(history.notice.value,/尚未开始/)
  await history.readSession('main-gone')
  assert.match(history.notice.value,/原对话已清理/)
  const previousSelection = M.currentId.value
  await history.readSession('main-trash')
  assert.equal(M.currentId.value,previousSelection,'只读历史不能切换工作台任务')
  const adopted = await M.adoptRemoteSession('main-14','相同题名')
  assert.equal(M.currentId.value,adopted.id)
  assert.equal(M.taskDirectory.value.filter(item=>item.sessionId==='main-14').length,1)
  assert.ok(requests.every(item=>item.options.method==='GET'),'读取和认领不得发送运行、删除或计费请求')
  M.forgetTaskDirectorySession('main-14')
  M.removeTask(adopted.id)
  assert.equal(M.taskDirectory.value.some(item=>item.sessionId==='main-14'),false,'删除确认后目录同步撤下')
  M.removeTask(draft.id)
})

test('产物或进度失败只降级附属信息，不丢任务和已保存成果', async t => {
  const reader = readerFor(t)
  const prefix = '/api/agents/' + M.taskScope.value.agentId + '/sessions/main-a'
  savedRows = [{id:'saved', sessionId:'main-a', title:'保留任务', category:'paper', savedAt:'2026-12-01', deletedAt:null}]
  overrides[prefix + '/artifacts'] = () => Response.json({message:'artifacts unavailable'}, {status:503})
  await reader.refresh()
  assert.equal(reader.sessions.value.length, 1)
  assert.equal(reader.sessions.value[0].sourceAvailable, true)
  assert.equal(reader.sessions.value[0].savedFiles.length, 1)
  assert.match(reader.sessions.value[0].error, /无法读取/)
  delete overrides[prefix + '/artifacts']
  overrides[prefix + '/progress'] = () => Response.json({message:'progress unavailable'}, {status:503})
  await reader.refresh()
  assert.equal(reader.sessions.value[0].files.length, 6)
  assert.match(reader.sessions.value[0].error, /无法读取/)
})

test('BUG-013：省略号截断标题优先从快照题面还原完整名称，并按需兜底转录消息', async t => {
  const full = '某市需要依据近三年早高峰地铁刷卡数据预测客流，并给出发车调度方案 这是一道数学建模题目请详细求解'
  const short = '某市需要依据近三年早高峰地铁刷卡数据预测客流，并给出发车调度方案 这是一道数学建...'
  assert.equal(M.resolveFullAchievementTitle(short, `${full}\n第二行说明`), full)
  assert.equal(M.resolveFullAchievementTitle('正常短标题', full), '正常短标题')

  // 支持空白/换行差异与引导句前缀
  const full2 = '2026 国赛 A 题：中药材热风烘干。圆柱形药材长 25 cm、半径 2 cm、初始含水率 60%，请建立传热传质模型求解'
  const short2 = '2026 国赛 A 题：中药材热风烘干。圆柱形药材长 25 cm、半径 2 cm...'
  assert.equal(
    M.resolveFullAchievementTitle(short2, `请开始解答以下题目：\n2026国赛A题：中药材热风烘干。\n圆柱形药材长25cm、半径2cm、初始含水率60%，请建立传热传质模型求解`),
    '2026国赛A题：中药材热风烘干。 圆柱形药材长25cm、半径2cm、初始含水率60%，请建立传热传质模型求解',
  )
  assert.equal(M.resolveFullAchievementTitle(short2, `请开始解答以下题目：${full2}`), full2)

  // refresh 流程下：快照缺失且标题带省略号时按需请求 /transcript 还原完整标题；正常标题不发 /transcript 请求
  const reader = readerFor(t)
  const agent = M.taskScope.value.agentId
  const truncPrefix = '/api/agents/' + agent + '/sessions/main-trunc'
  const cleanPrefix = '/api/agents/' + agent + '/sessions/main-clean'
  listing = [
    { sessionId: 'main-trunc', title: short2, summary: '', updatedAt: '2026-12-01T12:00:00Z', archivedAt: null },
    { sessionId: 'main-clean', title: '正常短标题', summary: '', updatedAt: '2026-12-01T11:00:00Z', archivedAt: null },
  ]
  overrides[truncPrefix + '/extensions'] = () => Response.json({ entries: [] })
  overrides[truncPrefix + '/transcript'] = () => Response.json({
    messages: [{ id: 'm1', role: 'user', content: [{ type: 'text', text: `请分析并求解：\n${full2}` }] }],
  })
  overrides[cleanPrefix + '/extensions'] = () => Response.json({ entries: [] })
  overrides[cleanPrefix + '/transcript'] = () => {
    throw new Error('正常非截断标题不应请求 transcript')
  }
  await reader.refresh()
  const truncCard = reader.sessions.value.find(item => item.sessionId === 'main-trunc')
  const cleanCard = reader.sessions.value.find(item => item.sessionId === 'main-clean')
  assert.equal(truncCard?.fullTitle, full2)
  assert.equal(cleanCard?.fullTitle, '正常短标题')
  assert.equal(requests.filter(r => r.url.pathname.endsWith('/transcript')).length, 1)
})

test('带入新对话从成果 zip 解压出白名单文件，优先主入口、过滤不支持类型并规避同名冲突', async () => {
  const JSZip = (await import('jszip')).default
  const zipAnalysis = new JSZip()
  zipAnalysis.file('artifacts/case-a/analysis/helper.txt', 'helper')
  zipAnalysis.file('artifacts/case-a/analysis/summary.md', 'analysis summary')
  zipAnalysis.file('artifacts/case-a/analysis/analysis_v1.0.md', '# 主分析')
  zipAnalysis.file('artifacts/case-a/analysis/nested.zip', 'zip-bytes')
  zipAnalysis.file('artifacts/case-a/analysis/huge.txt', 'x'.repeat(200))
  const blobAnalysis = await zipAnalysis.generateAsync({ type: 'blob' })

  const zipAnim = new JSZip()
  zipAnim.file('artifacts/case-a/animation/summary.md', 'anim summary')
  zipAnim.file('artifacts/case-a/animation/demo.html', '<html></html>')
  zipAnim.file('artifacts/case-a/animation/clip.mp4', 'video-bytes')
  const blobAnim = await zipAnim.generateAsync({ type: 'blob' })

  const items = [
    {
      id: 'a1', agentId: 'a', sessionId: 's1', category: 'analysis',
      title: '测试', sourcePath: 'artifacts/case-a/analysis/analysis_v1.0.md',
      sourceUpdatedAt: '2026-12-01T00:00:00Z', fileName: 'analysis_v1.0.md',
      mainEntry: 'artifacts/case-a/analysis/analysis_v1.0.md', size: 100, savedAt: '2026-12-01T00:00:00Z', deletedAt: null,
    },
    {
      id: 'a2', agentId: 'a', sessionId: 's1', category: 'animation',
      title: '测试', sourcePath: 'artifacts/case-a/animation/demo.html',
      sourceUpdatedAt: '2026-12-01T00:00:00Z', fileName: 'demo.html',
      mainEntry: 'artifacts/case-a/animation/demo.html', size: 100, savedAt: '2026-12-01T00:00:00Z', deletedAt: null,
    },
  ]

  const files = await M.extractCarryOverFiles(
    items,
    async item => (item.id === 'a1' ? blobAnalysis : blobAnim),
    { maxBytes: 100 },
  )
  const names = files.map(f => f.name)
  assert.equal(names[0], 'analysis_v1.0.md', '每类应优先带出 mainEntry 主入口文件')
  assert.ok(names.includes('summary.md'))
  assert.ok(names.includes('animation_summary.md'), '不同分类同名文件应自动加分类前缀去重')
  assert.ok(names.includes('demo.html'))
  assert.ok(!names.some(n => n.endsWith('.zip') || n.endsWith('.mp4') || n === 'huge.txt'))
})
test('成果只认已空闲的最终交付，阶段可带说明，停机与待确认不冒充完成', async t => {
  const reader = readerFor(t)
  const root = '/api/agents/' + M.taskScope.value.agentId + '/sessions/'
  const main = root + 'main-a'
  const child = root + 'sub-paper'
  const paper = file('paper_v1.0.docx','paper/')
  trees[main+'/artifacts'] = [{...paper,path:'sub-paper/'+paper.path}]
  let action = 'IDLE', phase = 'S5（论文交付）', busy = false
  overrides[main+'/progress'] = () => Response.json({phase:'阶段=S1a（建模）',nextAction:action})
  overrides[child+'/progress'] = () => Response.json({phase,nextAction:'DONE'})
  overrides[child+'/run-status'] = () => Response.json({running:false,backgroundBusy:false})
  overrides[main+'/run-status'] = () => Response.json({running:busy,backgroundBusy:busy})
  const read = async () => { await reader.refresh(); return reader.sessions.value[0] }
  assert.equal((await read()).phase,'S1A')
  assert.equal((await read()).percent,100)
  phase='S3'
  assert.equal((await read()).done,false)
  action='WAIT_HITL'
  assert.equal((await read()).statusLabel,'等待确认')
  action='DONE'; busy=true
  assert.equal((await read()).done,false)
  busy=false
  assert.equal((await read()).done,true)
  overrides[main+'/run-status'] = () => Response.json({running:false,backgroundBusy:false,externalState:{state:'STOPPED'}})
  assert.equal((await read()).statusLabel,'已停止')
})

test('第二轮 BUG-017/020 兼容缺阶段及旧版 pendingWork，不放过冲突状态', async t => {
  const reader = readerFor(t)
  const base = '/api/agents/' + M.taskScope.value.agentId + '/sessions/'
  const main = base + 'main-a', child = base + 'sub-final'
  const legacy = { running: false, pendingWork: false }
  let parent = legacy, sub = legacy, action = 'UNKNOWN'
  let final = { nextAction: 'DONE', phase: null }
  overrides[main+'/progress'] = () => Response.json({nextAction:action})
  overrides[main+'/run-status'] = () => Response.json(parent)
  overrides[child+'/progress'] = () => Response.json(final)
  overrides[child+'/run-status'] = () => Response.json(sub)
  const check = async (expected, name='paper_v1.0.docx', size=100) => {
    const paper = file(name,'paper/')
    trees[main+'/artifacts'] = [{...paper,path:'sub-final/'+paper.path,size}]
    await reader.refresh()
    assert.equal(reader.sessions.value[0].percent === 100, expected, JSON.stringify({parent,sub,action,final,name,size}))
  }
  await check(true)
  await check(false,'paper_draft.docx')
  await check(false,'paper_v1.0.pdf',0)
  final = {nextAction:'DONE',progressLine:'阶段=S3'}
  await check(false)
  final = {nextAction:'DONE'}
  for (const conflict of [{running:false},{...legacy,pendingWork:true},{...legacy,backgroundBusy:true},
    {...legacy,backgroundTasks:[{}]},{...legacy,running:true},{...legacy,externalState:{state:'RUNNING'}}]) {
    sub = conflict
    await check(false)
  }
  sub = {running:false,backgroundBusy:false}
  await check(true,'paper_v1.0.pdf')
  action = 'CONTINUE'
  await check(false)
  parent = {...legacy,externalState:{state:'COMPLETED'}}
  await check(true)
  action = 'DONE'
  parent = legacy
  await check(true)
  parent = {running:false}
  await check(false)
})


test('删除完成前发出的成果目录刷新不会恢复已删除的原会话', async t => {
  const reader = readerFor(t)
  await reader.refresh()
  assert.equal(reader.sessions.value[0].sessionId, 'main-a')

  let release
  const awaited = new Promise(resolve => { release = resolve })
  const original = respond
  respond = async (url, init) => {
    if (new URL(url).pathname.endsWith('/sessions')) {
      await awaited
      return Response.json(listing)
    }
    return original(url, init)
  }
  const refresh = M.refreshTaskDirectory()
  M.forgetTaskDirectorySession('main-a')
  release()
  await refresh
  assert.equal(M.taskDirectory.value.some(item => item.sessionId === 'main-a'), false)
})

test('历史任务单与成果库标题清洗：剥离尾部系统引导语并优先保留干净赛题名', async t => {
  const reader = readerFor(t)
  const agent = M.taskScope.value.agentId
  listing = [
    { sessionId: 'main-prompt-suffix', title: '烟幕干扰弹的投放策略 这是一道数学建模...', summary: '', updatedAt: '2026-12-10T10:00:00Z', archivedAt: null },
    { sessionId: 'main-trunc-snapshot', title: '某市需要依据近三年早高峰地铁刷卡数据预测客流，并给出方案...', summary: '', updatedAt: '2026-12-10T09:00:00Z', archivedAt: null },
    { sessionId: 'main-manual-short', title: 'main-a', summary: '', updatedAt: '2026-12-10T08:00:00Z', archivedAt: null },
  ]
  overrides[`/api/agents/${agent}/sessions/main-prompt-suffix/extensions`] = () => Response.json({ entries: [] })
  overrides[`/api/agents/${agent}/sessions/main-trunc-snapshot/extensions`] = () => Response.json({
    entries: [{ key: 'smyy.workbench', value: JSON.stringify({ v: 1, updatedAt: 100, title: '题目：城市交通规划\n正文', displayTitle: '城市交通规划' }) }],
  })
  await reader.refresh()
  const dirSuffix = M.taskDirectory.value.find(item => item.sessionId === 'main-prompt-suffix')
  const dirSnapshot = M.taskDirectory.value.find(item => item.sessionId === 'main-trunc-snapshot')
  const dirManual = M.taskDirectory.value.find(item => item.sessionId === 'main-manual-short')
  assert.equal(dirSuffix?.title, '烟幕干扰弹的投放策略')
  assert.equal(dirSuffix?.fullTitle, '烟幕干扰弹的投放策略')
  assert.equal(dirSnapshot?.title, '城市交通规划')
  assert.equal(dirSnapshot?.fullTitle, '城市交通规划')
  assert.equal(dirManual?.title, 'main-a')
  assert.deepEqual(
    reader.sessions.value.map(item => [item.sessionId, item.title, item.fullTitle]),
    M.taskDirectory.value.map(item => [item.sessionId, item.title, item.fullTitle]),
  )
})
