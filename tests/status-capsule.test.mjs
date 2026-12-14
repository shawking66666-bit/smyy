import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const { parse, compileScript } = createRequire(require.resolve('vue'))('@vue/compiler-sfc')
const root = path.resolve(import.meta.dirname, '..')
const storage = new Map()
globalThis.localStorage = globalThis.sessionStorage = {
  getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: key => storage.delete(key),
}
globalThis.window = { location: { origin: 'http://localhost:5181' }, addEventListener() {}, setTimeout, clearTimeout }
const bundle = await build({
  stdin: { contents: `import Badge from '@/components/workbench/AgentStateBadge.vue';
    import {createSSRApp,h} from 'vue'; import {renderToString} from 'vue/server-renderer';
    export const render = () => renderToString(createSSRApp({render:()=>h(Badge)}));
    export * from '@/stores/workbenchAgent'; export {workbenchProgress} from '@/stores/analysis';
    export {beginTask,taskExecutions,patchTask,selectTask,currentTask} from '@/stores/tasks';
    export {commandedPhase,isPaperArtifactPath,phaseFromArtifacts} from '@/utils/analysis/taskPhase';
    export {fetchSessionClock,fetchSessionClockDetailed,formatSessionElapsed} from '@/api/sessionClock';
    export {refreshTaskScope} from '@/stores/taskScope';`, resolveDir: root, loader: 'ts' },
  bundle: true, platform: 'node', format: 'esm', write: false,
  loader: { '.scss': 'text' },
  banner: { js: "import {createRequire as moduleRequire} from 'node:module';const require=moduleRequire(process.cwd() + '/package.json');" },
  define: { 'import.meta.env': '{}', 'process.env.NODE_ENV': '"production"' },
  plugins: [{ name: 'actual-vue-component', setup(api) {
    api.onResolve({ filter: /^@\// }, ({path: name}) => {
      const base = path.join(root, 'src', name.slice(2))
      return {path: [base, base + '.ts', path.join(base, 'index.ts')].find(p => fs.existsSync(p) && fs.statSync(p).isFile())}
    })
    api.onLoad({filter: /\.vue$/}, ({path: file}) => {
      const {descriptor} = parse(fs.readFileSync(file, 'utf8'), {filename: file})
      return {contents: compileScript(descriptor, {id: 'capsule-test', inlineTemplate: true}).content, loader: 'ts'}
    })
  }}],
})
const M = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'))
const token = 'header.' + Buffer.from(JSON.stringify({userId: 'capsule-test', exp: 4000000000})).toString('base64url') + '.signature'
localStorage.setItem('access_token', token)
localStorage.setItem('agent_access_token', token)
M.refreshTaskScope()

test('真实 Vue 胶囊默认题目分析且后端计时未同步', async () => {
  const html = await M.render()
  assert.match(html, /题目分析/)
  assert.match(html, /--:--/)
  assert.doesNotMatch(html, /100%|全部完成/)
})

test('运行中跟随实时通道标签且后台台账不抢阶段，等待确认停止旋转', async () => {
  const task = M.beginTask({title: '胶囊测试', protoId: '', fromDetail: false})
  Object.assign(M.workbenchProgress, {taskId: task.id, phase: 'S5a'})
  M.agentConnect('analysis')
  M.agentTouch('analysis')
  let html = await M.render()
  assert.match(html, /题目分析/)
  assert.doesNotMatch(html, /论文初稿框架/)
  /* 2026-11-10 改口径：运行中步骤名跟随实时通道 run 的标签 —— 冻结的 commandPhase
     不再顶住显示（智能体自主推进后徽章停在上一个阶段，用户报「没有完全同步步骤」）。
     后台台账（workbenchProgress S5a）依旧不许 leak 成阶段名。 */
  M.patchTask(task.id, {commandPhase:'动画生成'})
  html = await M.render()
  assert.match(html, /题目分析/)
  assert.match(html, /正在处理/)
  assert.match(html, /spinning/)
  M.agentWaiting('analysis', '请选择建模路线')
  html = await M.render()
  assert.match(html, /等待确认/)
  assert.doesNotMatch(html, /spinning/)
  M.agentClearAll(); M.agentClearHistory()
  html = await M.render()
  assert.match(html, /动画生成/)
})

test('其他任务的台账不作为当前阶段，运行失败不会显示完成', async () => {
  Object.assign(M.workbenchProgress, {taskId: 'other-task', phase: 'S5b'})
  M.agentConnect('chat', {label: '对话任务'})
  M.agentFailed('chat', '服务暂不可用')
  const html = await M.render()
  assert.match(html, /运行失败/)
  assert.doesNotMatch(html, /标准化论文|本轮结束/)
  M.agentClearAll(); M.agentClearHistory()
})

test('明确阶段指令才切换，普通问题、否定和继续不改变阶段', () => {
  for (const [text, phase] of [['开始动画生成','动画生成'],['请生成解题代码','代码生成'],['生成论文初稿','论文初稿'],['开始生成最终论文','最终论文'],['重新分析题目','题目分析']]) {
    assert.equal(M.commandedPhase(text),phase)
  }
  for (const text of ['继续任务','动画生成怎么样了','不要开始生成代码','如何生成论文','请问动画如何生成？','请解释动画的原理']) assert.equal(M.commandedPhase(text),null)
})

test('切任务保持各自阶段，新任务从题目分析开始', () => {
  const a=M.beginTask({title:'A',protoId:'',fromDetail:false})
  M.patchTask(a.id,{commandPhase:'论文初稿'})
  const b=M.beginTask({title:'B',protoId:'',fromDetail:false})
  assert.equal(M.currentTask().commandPhase,'题目分析')
  M.selectTask(a.id)
  assert.equal(M.currentTask().commandPhase,'论文初稿')
  M.selectTask(b.id)
})

test('会员概览按登录态加载：未登录不请求，store 侧也有登录硬闸', () => {
  const nav = fs.readFileSync(path.join(root, 'src/components/site/SiteNav.vue'), 'utf8')
  assert.match(nav, /if \(userStore\.isLogged\) void memberStore\.ensureLoaded\(\)/)
  const member = fs.readFileSync(path.join(root, 'src/stores/member.ts'), 'utf8')
  assert.match(member, /if \(!userStore\.isLogged\)[\s\S]*?return Promise\.resolve\(\)/)
})

test('个人总积分按个人+团队展示，消耗明细分列', () => {
  const nav = fs.readFileSync(path.join(root, 'src/components/site/SiteNav.vue'), 'utf8')
  assert.match(nav, /个人总积分 \{\{ memberStore\.totalBalance \}\}/)
  const store = fs.readFileSync(path.join(root, 'src/stores/member.ts'), 'utf8')
  assert.match(store, /overview\.value\?\.totalBalance \?\? balance\.value \+ teamBalance\.value/)
  const center = fs.readFileSync(path.join(root, 'src/views/MemberCenterView.vue'), 'utf8')
  assert.match(center, /<th class="num">个人积分<\/th>/)
  assert.match(center, /<th class="num">团队积分<\/th>/)
  assert.match(center, /累计消耗\s+个人 \{\{ store\.personalSpent \}\} · 团队 \{\{ store\.teamSpent \}\}/)
  const admin = fs.readFileSync(path.join(root, 'src/views/MemberAdminView.vue'), 'utf8')
  assert.match(admin, /<th class="num">个人积分<\/th>/)
  assert.match(admin, /<th class="num">团队积分<\/th>/)
  const confirm = fs.readFileSync(path.join(root, 'src/components/site/MemberPaymentConfirm.vue'), 'utf8')
  assert.match(confirm, /优先扣团队积分，不足部分再扣个人积分/)
})

test('计时来自后端开始事件与服务端 Date，空闲时冻结在最后事件时间', async () => {
  let running=true
  globalThis.fetch=async input=>{
    const url=new URL(String(input),window.location.origin)
    if(url.pathname.endsWith('/run-status')) return Response.json({running,backgroundBusy:false},{headers:{Date:'Tue, 03 Nov 2026 08:02:00 GMT'}})
    if(url.searchParams.has('latest')) return Response.json({latest:true,lastRunStartSequence:10,nextAfterSequence:20})
    const start=url.searchParams.get('afterSequence')==='9'
    return Response.json({events:[{recordedAt:start?'2026-11-03T08:00:00Z':'2026-11-03T08:01:00Z'}]})
  }
  assert.equal(await M.fetchSessionClock('agent','session'),120000)
  running=false
  assert.equal(await M.fetchSessionClock('agent','session'),60000)
  globalThis.fetch=async()=>{throw new Error('offline')}
  await assert.rejects(M.fetchSessionClock('agent','session'))
  assert.equal(M.formatSessionElapsed(120000),'02:00')
  assert.equal(M.formatSessionElapsed(null),'--:--')
})

test('首页计时不读 run-status，工作台仍同步', async () => {
  const paths = []
  globalThis.fetch = async input => {
    const url = new URL(String(input), window.location.origin)
    paths.push(url.pathname)
    if (url.pathname.endsWith('/run-status')) {
      return Response.json({ running: false }, { headers: { Date: 'Tue, 03 Nov 2026 08:02:00 GMT' } })
    }
    if (url.searchParams.has('latest')) return Response.json({ latest: false })
    return Response.json({ events: [] })
  }
  window.location.hash = '#/'
  try {
    assert.equal(await M.fetchSessionClock('agent', 'home-session'), null)
    assert.deepEqual(paths, [])
    window.location.hash = '#/work'
    assert.equal(await M.fetchSessionClock('agent', 'home-session'), null)
    assert.ok(paths.some(path => path.endsWith('/run-status')))
  } finally {
    window.location.hash = ''
  }
})

test('BUG-004：run-status 报 running=true 但 backgroundBusy=false 且尾事件已结束时冻结计时', async () => {
  globalThis.fetch = async input => {
    const url = new URL(String(input), window.location.origin)
    if (url.pathname.endsWith('/run-status')) {
      return Response.json(
        { running: true, backgroundBusy: false, backgroundTasks: [] },
        { headers: { Date: 'Tue, 03 Nov 2026 08:05:00 GMT' } },
      )
    }
    if (url.searchParams.has('latest')) return Response.json({ latest: true, lastRunStartSequence: 10, nextAfterSequence: 20 })
    const start = url.searchParams.get('afterSequence') === '9'
    return Response.json({
      events: [start
        ? { recordedAt: '2026-11-03T08:00:00Z', eventType: 'RUN_STARTED', payload: { type: 'RUN_STARTED' } }
        : { recordedAt: '2026-11-03T08:01:00Z', eventType: 'RUN_FINISHED', payload: { type: 'RUN_FINISHED' } }],
    })
  }
  assert.equal(await M.fetchSessionClock('agent', 'session-frozen'), 60000)
})

test('chat 通道通用标签不覆盖任务阶段，paused 与 failed 显性展示', async () => {
  const task = M.beginTask({ title: '阶段同步测试', protoId: '', fromDetail: false })
  M.patchTask(task.id, { commandPhase: '代码生成' })
  M.agentConnect('chat', { label: '智能体对话', detail: '正在接回对话' })
  M.agentTouch('chat')
  let html = await M.render()
  assert.match(html, /代码生成/)
  assert.doesNotMatch(html, /智能体对话/)

  M.agentPaused('chat', '已打断当前对话')
  html = await M.render()
  assert.match(html, /代码生成/)
  assert.match(html, /state-paused/)
  assert.match(html, /已暂停/)

  M.agentFailed('chat', '服务调用异常')
  html = await M.render()
  assert.match(html, /state-failed/)
  assert.match(html, /运行失败/)
  M.agentDismissTerminal()
  html = await M.render()
  assert.doesNotMatch(html, /运行失败/)
  M.agentClearAll(); M.agentClearHistory()
})

test('放宽代码执行口语指令识别，继续和否定仍保持 null', () => {
  for (const [text, phase] of [['跑代码', '代码生成'], ['运行代码', '代码生成'], ['帮我执行问题一代码', '代码生成'], ['求解并输出代码', '代码生成']]) {
    assert.equal(M.commandedPhase(text), phase)
  }
  for (const text of ['继续任务', '跑一下看看什么结果？', '不要运行代码']) {
    assert.equal(M.commandedPhase(text), null)
  }
})

test('fetchSessionClockDetailed 在 running=true 且无尾结束标记但 transcript.running=false 时冻结计时', async () => {
  globalThis.fetch = async input => {
    const url = new URL(String(input), window.location.origin)
    if (url.pathname.endsWith('/run-status')) {
      return Response.json(
        { running: true, backgroundBusy: false, backgroundTasks: [] },
        { headers: { Date: 'Tue, 03 Nov 2026 08:05:00 GMT' } },
      )
    }
    if (url.pathname.endsWith('/transcript')) {
      return Response.json({ running: false, messages: [] })
    }
    if (url.searchParams.has('latest')) return Response.json({ latest: true, lastRunStartSequence: 10, nextAfterSequence: 20 })
    const start = url.searchParams.get('afterSequence') === '9'
    return Response.json({
      events: [start
        ? { recordedAt: '2026-11-03T08:00:00Z', eventType: 'RUN_STARTED', payload: { type: 'RUN_STARTED' } }
        : { recordedAt: '2026-11-03T08:01:30Z', eventType: 'TEXT_MESSAGE_CONTENT', payload: { type: 'TEXT_MESSAGE_CONTENT' } }],
    })
  }
  const detail = await M.fetchSessionClockDetailed('agent', 'session-transcript-idle')
  assert.equal(detail.busy, false)
  assert.equal(detail.elapsedMs, 90000)
  assert.equal(detail.runStartSeq, 10)
})

test('phaseFromArtifacts 忽略过程/分析/逐问目录中的 paper 关键字，仅认真实论文文件', () => {
  assert.equal(M.isPaperArtifactPath('artifacts/c1/process/paper_plan.json'), false)
  assert.equal(M.isPaperArtifactPath('sub-0db00fd1/artifacts/c1/analysis/paper_notes.md'), false)
  assert.equal(M.isPaperArtifactPath('artifacts/c1/questions/q01/paper_ref.md'), false)
  assert.equal(M.phaseFromArtifacts([
    'artifacts/c1/process/paper_plan.json',
    'sub-0db00fd1/artifacts/c1/analysis/paper_notes.md',
    'artifacts/c1/questions/q01/问题一分析_v1.0.md',
  ]), null)
  assert.equal(M.phaseFromArtifacts(['artifacts/c1/paper/paper_v1.md']), '论文初稿')
  assert.equal(M.phaseFromArtifacts(['sub-abcdef01/artifacts/c1/paper/paper_v1.0.docx']), '最终论文')
})
