import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const root = path.resolve(import.meta.dirname, '..')
const values = new Map()
globalThis.localStorage = globalThis.sessionStorage = {
  getItem: (key) => values.get(key) ?? null,
  setItem: (key, value) => values.set(key, String(value)),
  removeItem: (key) => values.delete(key),
}
globalThis.window = {
  location: { origin: 'http://localhost:5181' }, setTimeout, clearTimeout,
  addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
}
const bundled = await build({
  stdin: { contents: `
    export { buildAnalysisPrompt } from '@/api/analysisRun';
    export { buildAnimationPrompt } from '@/api/animRun';
    export { buildCodePrompt } from '@/api/codeRun';
    export { agentOpening, buildSessionReadyPrompt } from '@/utils/agentOpening';
    export { resolveCase, buildRequest, buildAskPrompt, prepareAttachments, holdFiles, resetHeld, syncProblemTitle, start, resetRuns, failureText, heldList, analysisOpeningStatus, attachFailureText } from '@/stores/analysis';
    export { beginTask, captureTask, getTask, patchTask, selectTask, setTaskCase, setTaskThread } from '@/stores/tasks';
    export { workTaskTitle } from '@/utils/workTaskTitle';
    export { refreshTaskScope } from '@/stores/taskScope';
    export { normalizeContract } from '@/utils/analysis/normalize';
    export { cleanProblemTitle, problemTitleFromText, problemTitleFromInput, problemFileTitle } from '@/utils/problemFileTitle';
  `, resolveDir: root, loader: 'ts' },
  bundle: true, platform: 'browser', format: 'esm', write: false,
  define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env': '{}' },
  plugins: [{ name: 'test-alias', setup(api) {
    api.onResolve({ filter: /^@\// }, ({ path: name }) => {
      const base = path.join(root, 'src', name.slice(2))
      return { path: [`${base}.ts`, path.join(base, 'index.ts')].find(fs.existsSync) }
    })
    api.onLoad({ filter: /[\\/]stores[\\/]analysis\.ts$/ }, ({ path: file }) => ({
      contents: fs.readFileSync(file, 'utf8') + '\nexport { buildRequest, buildAskPrompt, prepareAttachments, syncProblemTitle };', loader: 'ts',
    }))
  } }],
})
const M = await import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].text).toString('base64'))
const typed = '请分析某小区微网的光伏与储能调度，比较不同购电方案的成本，并解释模型假设和约束，同时讨论用电高峰对结果的影响。'

test('自动题名去掉年份赛事与题号，保留题名内容和英文间隔', () => {
  for (const title of ['2026 国赛 C 题 · 微网与外部电网电力调控策略',
    '2026年全国大学生数学建模竞赛 C题 微网与外部电网电力调控策略',
    '2026 年高教社杯全国大学生数学建模竞赛 C 题 · 微网与外部电网电力调控策略',
    '题目名称：C题：微网与外部电网电力调控策略']) {
    assert.equal(M.cleanProblemTitle(title), '微网与外部电网电力调控策略')
    assert.equal(M.problemTitleFromText(title + '\n正文'), '微网与外部电网电力调控策略')
  }
  assert.equal(M.cleanProblemTitle('E题 · SEM 广告投放策略'), 'SEM 广告投放策略')
  assert.equal(M.cleanProblemTitle('2026 年市场预测'), '2026 年市场预测')
})

test('题名未识别前显示题目文件名，不把解题指令当标题；手动名称不清洗', () => {
  assert.equal(M.workTaskTitle({ title: typed, protoId: '', paperNames: ['C题.pdf'] }), 'C题')
  assert.equal(M.workTaskTitle({ title: typed, protoId: '', displayTitle: '2026 国赛 C 题 · 微网调控策略' }), '微网调控策略')
  assert.equal(M.workTaskTitle({ title: typed, protoId: '', displayTitle: '2026 国赛 C 题 · 我的实验', displayTitleSource: 'manual' }), '2026 国赛 C 题 · 我的实验')
})

test('截图中的解题指令可直接识别纯题名，旧任务的 C题 兜底不会遮住题名', () => {
  const input = '请开始解答 2026 国赛 C 题 · 微网与外部电网电力调控策略，题目与数据见附件。'
  assert.equal(M.problemTitleFromInput(input), '微网与外部电网电力调控策略')
  for (const displayTitle of [undefined, 'C题']) {
    assert.equal(M.workTaskTitle({title:input,displayTitle,protoId:'',paperNames:['C题.pdf']}), '微网与外部电网电力调控策略')
  }
  assert.equal(M.problemTitleFromInput(typed), '')
})

test('题名识别使用明确题号或题名标签，保留英文间隔，缺题名时不猜测', () => {
  assert.equal(M.problemTitleFromText('2026 年数学建模竞赛题目\n（请先阅读论文规范）\nC 题 微网与外部电网电力调控策略\n微网是为解决光伏发电'), '微网与外部电网电力调控策略')
  assert.equal(M.problemTitleFromText('C题\n微网与外部电网电力调控策略\n正文'), '微网与外部电网电力调控策略')
  assert.equal(M.problemTitleFromText('E题 SEM 广告投放策略\n正文'), 'SEM 广告投放策略')
  assert.equal(M.problemTitleFromText('## 题目名称：城市交通规划\n正文'), '城市交通规划')
  for (const text of ['', 'C题', 'C题\n问题1 求解', '日期,电价,负载', '这是一段没有题名的正文']) assert.equal(M.problemTitleFromText(text), '')
})

test('附件准备在预热前提取题名并更新显示，保留任务身份；不提取数据附件', async () => {
  const { task, ref, handle } = titleTask()
  const messages = []
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('/agui/run/')) {
      messages.push(JSON.parse(init.body).messages[0].content[0].text)
      return new Response('data: {"type":"RUN_FINISHED"}\n\n', { headers: { 'Content-Type': 'text/event-stream' } })
    }
    return Response.json({ fileName: 'C题.txt', ref: '@uploads/C.txt', size: 30 })
  }
  M.resetHeld()
  M.holdFiles('home', [new File(['C题 微网与外部电网电力调控策略'], 'C题.txt')], 'problem')
  await M.prepareAttachments(ref.caseId, task.threadId, 'C题', true, handle)
  assert.ok(messages[0].startsWith('微网与外部电网电力调控策略\n\n'))
  const updated = M.getTask(task.id)
  assert.equal(updated.displayTitle, '微网与外部电网电力调控策略')
  for (const key of ['title', 'caseId', 'threadId']) assert.equal(updated[key], task[key])
  M.resetHeld()
  M.holdFiles('home', [new File(['C题 不该使用的附件标题'], 'C题.txt')], 'data')
  await M.prepareAttachments(ref.caseId, 'data-only-title', 'C题', true)
  assert.ok(messages[1].startsWith('C题\n\n'))
  M.resetHeld()
})

test('带完整解题指令上传题目仍预读纯题名，数据文件不参与，原文和任务身份不变', async () => {
  const input = '请开始解答 2026 国赛 C 题 · 微网与外部电网电力调控策略，题目与数据见附件。'
  const { task, ref, handle } = titleTask(input)
  const messages = []
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('/agui/run/')) {
      messages.push(JSON.parse(init.body).messages[0].content[0].text)
      return new Response('data: {"type":"RUN_FINISHED"}\n\n', { headers: { 'Content-Type': 'text/event-stream' } })
    }
    return Response.json({ fileName: 'C题.txt', ref: '@uploads/C.txt', size: 30 })
  }
  M.resetHeld()
  M.holdFiles('home', [new File(['题目名称：数据附件不应该作为题名'], '附件1.txt')], 'data')
  M.holdFiles('home', [new File(['C题 微网与外部电网电力调控策略'], 'C题.txt')], 'problem')
  await M.prepareAttachments(ref.caseId, task.threadId, input, true, handle)
  assert.ok(messages[0].startsWith('微网与外部电网电力调控策略\n\n'))
  const updated = M.getTask(task.id)
  assert.equal(M.workTaskTitle(updated), '微网与外部电网电力调控策略')
  assert.equal(updated.displayTitleSource, 'auto')
  assert.equal(M.buildRequest(ref).problem.text, input)
  assert.ok(M.buildAnalysisPrompt(M.buildRequest(ref)).startsWith(input + '\n\n'))
  for (const key of ['id', 'title', 'caseId', 'threadId']) assert.equal(updated[key], task[key])
  M.resetHeld()
})

test('题目内容没有明确题名时使用文件名，不使用解题指令', async () => {
  const { task, ref, handle } = titleTask(typed)
  const messages = []
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('/agui/run/')) {
      messages.push(JSON.parse(init.body).messages[0].content[0].text)
      return new Response('data: {"type":"RUN_FINISHED"}\n\n', { headers: { 'Content-Type': 'text/event-stream' } })
    }
    return Response.json({ fileName: 'C题.txt', ref: '@uploads/C.txt', size: 4 })
  }
  M.resetHeld()
  M.holdFiles('home', [new File(['没有明确的题名'], 'C题.txt')], 'problem')
  await M.prepareAttachments(ref.caseId, task.threadId, typed, true, handle)
  assert.equal(M.workTaskTitle(M.getTask(task.id)), 'C题')
  assert.ok(messages[0].startsWith('C题\n\n'))
  M.resetHeld()
})

test('内置赛题直接以题名开场，保留原题面及结构化请求', () => {
  const ref = M.resolveCase('p3', '', true)
  const request = M.buildRequest(ref)
  const prompt = M.buildAnalysisPrompt(request)
  assert.ok(prompt.startsWith(ref.title + '\n\n'))
  assert.ok(prompt.includes(ref.text))
  assert.ok(prompt.includes(JSON.stringify(request, null, 2)))
  assert.match(prompt, /只做.*题意分析与建模路线/)
  assert.match(prompt, /S1a 同任务盘点与全局分析/)
  assert.match(prompt, /合并闸门1'A\/1'B.*批量选模/)
  assert.match(prompt, /真实批量选择提交后.*S1b完整分析/)
  assert.doesNotMatch(prompt, /按选定模型完整分析 → ④ 满意度|不要.*自行推进 S1b/)
  assert.match(prompt, /可见交接统一推荐进入整题动画/)
  assert.match(prompt, /不要主动提出代码/)
  assert.doesNotMatch(prompt, /成稿润色/)
})

test('开题提示沿用批量表字段并限制依赖、并发及真实提交', () => {
  const prompt = M.buildAnalysisPrompt(M.buildRequest(M.resolveCase('', typed, false)))
  for (const key of ['pairing', 'question_count', 'gaps', 'visual_focus', 'notes',
    'q<NN>_model_pick', 'q<NN>_model_other', 'radio-group', 'other-text']) {
    assert.ok(prompt.includes(key), key)
  }
  assert.match(prompt, /not_selected\/notes各一份/)
  assert.match(prompt, /等待真实提交/)
  assert.match(prompt, /依赖层内最多4问/)
  assert.match(prompt, /关键缺件即停/)
  assert.match(prompt, /未经用户确认，不进入S2\/S3/)
  assert.match(prompt, /单 run 累计 ≤ 6 张/)
})

test('追问提示允许完成已选范围，保留单问及运行授权边界', () => {
  const prompt = M.buildAskPrompt({ caseId: 'test-case' }, '继续')
  assert.match(prompt, /已批量选定则按依赖层完成本次范围，不逐问等新指令/)
  assert.match(prompt, /只做某问不扩大范围/)
  assert.match(prompt, /S2→S3严格串行/)
  assert.match(prompt, /S5b首步内嵌框架/)
  assert.match(prompt, /润色仅点名执行/)
  assert.match(prompt, /代码运行仍须本轮明确授权/)
  assert.match(prompt, /最多4个在途/)
})

test('用户题面以完整原文开场，超过短标题长度仍保留', () => {
  const ref = M.resolveCase('', typed, false)
  assert.ok(typed.length > ref.title.length)
  assert.ok(M.buildAnalysisPrompt(M.buildRequest(ref)).startsWith(typed + '\n\n'))
})

test('仅上传文件时以题目文件名开场', () => {
  const ref = M.resolveCase('', '', false, false, ['干扰源定位.pdf'])
  assert.ok(M.buildAnalysisPrompt(M.buildRequest(ref)).startsWith('干扰源定位.pdf\n\n'))
})

test('对话追问先发送用户原话，保留后续指令边界', () => {
  const prompt = M.buildAskPrompt({ caseId: 'test-case' }, '请重新分析第二问')
  assert.ok(prompt.startsWith('请重新分析第二问\n\n'))
  assert.match(prompt, /artifacts\/test-case\//)
  assert.match(prompt, /ui_gate/)
  assert.match(prompt, /默认下一步是整题动画/)
  assert.match(prompt, /不要主动提出代码/)
  const polishRequest = '只润色论文摘要，保留原来的数据'
  const polishPrompt = M.buildAskPrompt({ caseId: 'test-case' }, polishRequest)
  assert.ok(polishPrompt.startsWith(polishRequest + '\n\n'))
  assert.match(polishPrompt, /成稿润色流程处理指定论文章节/)
})

test('S2 S3 以题名开场，阶段说明和结构化请求仍保留', () => {
  const req = { title: '干扰源定位', case_id: 'case', question_id: 1, model: { name: '优化模型' } }
  for (const [buildPrompt, stage] of [[M.buildAnimationPrompt, 'S2'], [M.buildCodePrompt, 'S3']]) {
    const prompt = buildPrompt(req, ['truth/problem_contract.json'])
    assert.ok(prompt.startsWith(req.title + '\n\n'))
    assert.ok(prompt.includes(stage))
    assert.ok(prompt.includes(JSON.stringify(req, null, 2)))
    if (stage === 'S2') {
      assert.match(prompt, /whole-problem-v1/)
      assert.match(prompt, /整题可视化分析\.html/)
      assert.doesNotMatch(prompt, /之后每问一档|逐档封存/)
    }
    if (stage === 'S3') {
      assert.match(prompt, /src\/run_qNN_具体任务\.py/)
      assert.doesNotMatch(prompt, /计划购电|储能充放电/)
    }
  }
})

test('真实附件准备请求先以题名或原文预热，再上传，预热不启动分析', async () => {
  const requests = []
  globalThis.fetch = async (url, init) => {
    requests.push({ url: String(url), init })
    if (String(url).includes('/agui/run/')) {
      return new Response('data: {"type":"RUN_FINISHED"}\n\n', { headers: { 'Content-Type': 'text/event-stream' } })
    }
    assert.ok(String(url).endsWith('/attachments'))
    return Response.json({ fileName: 'data.csv', ref: '@uploads/data.csv', size: 4 })
  }
  for (const ref of [M.resolveCase('p3', '', true), M.resolveCase('', typed, false)]) {
    M.resetHeld()
    M.holdFiles('home', [new File(['a,b'], 'data.csv')], 'data')
    const opening = M.agentOpening(ref.title, ref.source === 'user' ? ref.text : '')
    const result = await M.prepareAttachments(ref.caseId, `opening-${requests.length}`, opening, true)
    assert.deepEqual(result.failed, [])
    const [ready, upload] = requests.slice(-2)
    const message = JSON.parse(ready.init.body).messages[0].content[0].text
    assert.ok(message.startsWith(opening + '\n\n'))
    assert.match(message, /只回复「就绪」两个字，不要做任何分析/)
    assert.ok(upload.init.body instanceof FormData)
    assert.ok(M.buildAnalysisPrompt(M.buildRequest(ref)).startsWith(opening + '\n\n'))
  }
  M.resetHeld()
})

test('开题初始化流超时后等原会话空闲，再上传并只发一次正式解题', async (t) => {
  const { task, ref } = titleTask(typed)
  const requests = []
  let probes = 0
  const realSetTimeout = window.setTimeout
  t.mock.method(window, 'setTimeout', (callback, ms) =>
    realSetTimeout(callback, ms === 60_000 ? 10 : ms === 4_000 ? 0 : ms))
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const pathname = new URL(url).pathname
    if (pathname.includes('/agui/run/')) {
      const input = JSON.parse(init.body)
      const isReady = input.messages[0].id.startsWith('u-ready-')
      requests.push([isReady ? 'ready' : 'analysis', input.threadId])
      if (isReady) {
        return new Response(new ReadableStream(), { headers: { 'Content-Type': 'text/event-stream' } })
      }
      assert.match(input.messages[0].content[0].text, /@uploads\/data\.csv/)
      return new Response('data: {"type":"RUN_ERROR","message":"模拟分析收尾"}\n\n')
    }
    if (pathname.endsWith('/run-status')) {
      if (requests.some(([kind]) => kind === 'analysis')) return Response.json({ running: false })
      const running = probes++ === 0
      requests.push([running ? 'busy' : 'idle', pathname.split('/').at(-2)])
      return Response.json({ running })
    }
    if (pathname.endsWith('/sessions')) return Response.json([{ sessionId: task.threadId, title: task.displayTitle }])
    if (pathname.endsWith('/attachments')) {
      requests.push(['upload', pathname.split('/').at(-2)])
      return Response.json({ fileName: 'data.csv', ref: '@uploads/data.csv', size: 4 })
    }
    return Response.json({})
  })
  M.resetHeld()
  M.holdFiles('home', [new File(['a,b'], 'data.csv')], 'data')
  try {
    await M.start(ref)
    assert.deepEqual(requests, ['ready', 'busy', 'idle', 'upload', 'analysis'].map(kind => [kind, task.threadId]))
    assert.equal(M.failureText(), '模拟分析收尾')
  } finally {
    M.resetRuns()
    M.resetHeld()
  }
})

for (const { reason, state, sealed, missingSession } of [
  { reason: '已暂停', state: 'STOPPED' },
  { reason: '等待人工确认', state: 'WAITING_HITL' },
  { reason: '审批已超时并封存', state: 'NEEDS_ATTENTION', sealed: true },
  { reason: '虽报空闲但不在本人列表中', state: 'COMPLETED', missingSession: true },
]) test(`初始化流断开且会话${reason}时保留待传文件，不提交正式解题`, async (t) => {
  const { task, ref } = titleTask(typed + '第二组数据')
  const requests = []
  let sessionReads = 0
  const recovery = new AbortController()
  const realTimeout = AbortSignal.timeout
  if (missingSession) {
    t.mock.method(AbortSignal, 'timeout', (ms) => ms === 600_000 ? recovery.signal : realTimeout(ms))
    const realSetTimeout = window.setTimeout
    t.mock.method(window, 'setTimeout', (callback, ms) => realSetTimeout(callback, ms === 4000 ? 0 : ms))
  }
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const pathname = new URL(url).pathname
    if (pathname.includes('/agui/run/')) {
      requests.push(JSON.parse(init.body).messages[0].id.startsWith('u-ready-') ? 'ready' : 'analysis')
      return new Response('data: {"type":"RUN_STARTED"}\n\n')
    }
    if (pathname.endsWith('/run-status')) {
      if (missingSession && sessionReads > 0) recovery.abort()
      return Response.json({ running: false, sealed, externalState: { state } })
    }
    if (pathname.endsWith('/sessions')) {
      if (missingSession && requests.length > 0) {
        sessionReads += 1
        return Response.json([])
      }
      return Response.json([{ sessionId: task.threadId }])
    }
    if (pathname.endsWith('/attachments')) requests.push('upload')
    return Response.json({})
  })
  M.resetHeld()
  M.holdFiles('home', [new File(['a,b'], 'data.csv')], 'data')
  try {
    await M.start(ref)
    assert.deepEqual(requests, ['ready'])
    if (missingSession) assert.equal(sessionReads, 1)
    assert.match(M.failureText(), /附件仍待上传，正式解题尚未发送/)
    assert.equal(M.heldList('home').length, 1)
  } finally {
    M.resetRuns()
    M.resetHeld()
  }
})

function titleTask(title = 'C题', existing = true) {
  const jwt = `header.${Buffer.from(JSON.stringify({ userId: 'opening-user', exp: 4_000_000_000 })).toString('base64url')}.signature`
  for (const key of ['access_token', 'agent_access_token']) localStorage.setItem(key, jwt)
  for (const key of ['user_id', 'agent_user_id']) localStorage.setItem(key, 'opening-user')
  M.refreshTaskScope()
  const task = M.beginTask({ title, protoId: '', fromDetail: false, paperNames: ['C题.pdf'] })
  const ref = M.resolveCase('', title === 'C题' ? '' : title, false, false, ['C题.pdf'])
  M.setTaskCase(task.id, ref.caseId)
  if (existing) M.setTaskThread(task.id, `session-${task.id}`)
  return { task: M.getTask(task.id), ref, handle: M.captureTask(task.id) }
}

test('契约提取完整题名后，本地与平台同步；重复恢复无需重复改名', async () => {
  const patches = []
  let remoteTitle = 'C题'
  globalThis.fetch = async (url, init) => {
    if (String(url).endsWith('/title')) {
      patches.push(JSON.parse(init.body))
      remoteTitle = patches.at(-1).title
      return new Response(null, { status: 204 })
    }
    if (String(url).includes('/sessions?')) return Response.json([{ sessionId: task.threadId, title: remoteTitle }])
    return Response.json({})
  }
  const { task, ref, handle } = titleTask()
  const contract = M.normalizeContract({ case_id: ref.caseId, problem_title: '微网与外部电网的电力调控策略' })
  await M.syncProblemTitle(ref, handle, task.threadId, contract.title)
  assert.equal(M.getTask(task.id).displayTitle, contract.title)
  assert.deepEqual(patches, [{ title: contract.title }])
  assert.equal(M.buildRequest(ref).problem.title, contract.title)
  assert.ok(M.buildAnalysisPrompt(M.buildRequest(ref)).startsWith(contract.title + '\n\n'))
  await M.syncProblemTitle(ref, handle, task.threadId, contract.title)
  assert.equal(patches.length, 1)
})

test('旧的站点预热和阶段自动标题可修正，用户自定义名称保留', async () => {
  let remoteTitle
  const patches = []
  globalThis.fetch = async (url, init) => {
    if (String(url).endsWith('/title')) {
      patches.push(JSON.parse(init.body))
      return new Response(null, { status: 204 })
    }
    if (String(url).includes('/sessions?')) return Response.json([{ sessionId: task.threadId, title: remoteTitle }])
    return Response.json({})
  }
  const { task, ref, handle } = titleTask()
  for (const title of [M.buildSessionReadyPrompt('C题').replace(/\s+/g, ' ').slice(0, 40) + '…',
    M.buildSessionReadyPrompt('完整题名').replace(/\s+/g, ' ').slice(0, 40) + '…',
    '（站点自动消息）我接下来要给你一道数学建模题…', '这是同一道数学建模赛题的下一阶段：**S2 分析动画**…',
    '这是站点「数模演易」的会话预热说明…', '这是站点【数模演易】的会话预热说明…']) {
    remoteTitle = title
    await M.syncProblemTitle(ref, handle, task.threadId, '完整题名')
  }
  assert.equal(patches.length, 6)
  remoteTitle = '我的电网调度实验'
  await M.syncProblemTitle(ref, handle, task.threadId, '完整题名')
  assert.equal(patches.length, 6)
  assert.equal(M.getTask(task.id).displayTitle, remoteTitle)
  assert.equal(M.getTask(task.id).displayTitleSource, 'manual')
})

test('原始指令截断名及前次自动题名可更新成纯题名', async () => {
  const input = '请开始解答 2026 国赛 C 题 · 微网与外部电网电力调控策略，题目与数据见附件。'
  const { task, ref, handle } = titleTask(input)
  let remoteTitle = input.replace(/\s+/g, ' ').slice(0, 40) + '…'
  const patches = []
  globalThis.fetch = async (url, init) => {
    if (String(url).endsWith('/title')) {
      remoteTitle = JSON.parse(init.body).title
      patches.push(remoteTitle)
      return new Response(null, { status: 204 })
    }
    if (String(url).includes('/sessions?')) return Response.json([{ sessionId: task.threadId, title: remoteTitle }])
    return Response.json({})
  }
  await M.syncProblemTitle(ref, handle, task.threadId, '2026 国赛 C 题 · 微网与外部电网电力调控策略')
  assert.equal(remoteTitle, '微网与外部电网电力调控策略')
  await M.syncProblemTitle(ref, handle, task.threadId, '微网与外部电网的电力调控策略')
  assert.equal(remoteTitle, '微网与外部电网的电力调控策略')
  assert.equal(M.workTaskTitle(M.getTask(task.id)), remoteTitle)
  assert.equal(patches.length, 2)
})

test('已有 C题 文件名兜底可从原始指令修正两处名称', async () => {
  const input = '请开始解答 2026 国赛 C 题 · 微网与外部电网电力调控策略，题目与数据见附件。'
  const {task,ref,handle}=titleTask(input)
  M.patchTask(task.id,{displayTitle:'C题',displayTitleSource:'auto'})
  let remoteTitle='C题'
  globalThis.fetch=async (url,init)=>{
    if(String(url).includes('/sessions?'))return Response.json([{sessionId:task.threadId,title:remoteTitle}])
    if(String(url).endsWith('/title'))remoteTitle=JSON.parse(init.body).title
    return Response.json({})
  }
  await M.syncProblemTitle(ref,handle,task.threadId,'C题')
  assert.equal(remoteTitle,'微网与外部电网电力调控策略')
  assert.equal(M.getTask(task.id).displayTitle,remoteTitle)
})

test('手动命名任务不会被文件预读或读题契约覆盖', async () => {
  const { task, ref, handle } = titleTask()
  M.patchTask(task.id, { displayTitle: '我的电网实验', displayTitleSource: 'manual' })
  let titleRequests = 0
  globalThis.fetch = async (url) => {
    if (String(url).includes('/sessions?') || String(url).endsWith('/title')) titleRequests++
    if (String(url).includes('/agui/run/')) return new Response('data: {"type":"RUN_FINISHED"}\n\n', { headers: { 'Content-Type': 'text/event-stream' } })
    return Response.json({ fileName: 'C题.txt', ref: '@uploads/C.txt', size: 4 })
  }
  M.resetHeld()
  M.holdFiles('home', [new File(['C题 微网调控策略'], 'C题.txt')], 'problem')
  await M.prepareAttachments(ref.caseId, task.threadId, '我的电网实验', true, handle)
  await M.syncProblemTitle(ref, handle, task.threadId, '2026 国赛 C 题 · 微网调控策略')
  assert.equal(M.workTaskTitle(M.getTask(task.id)), '我的电网实验')
  assert.equal(titleRequests, 0)
  M.resetHeld()
})

test('题名同步失败保留本地提取结果；缺题名时不请求、不编造', async () => {
  globalThis.fetch = async (url) => {
    if (String(url).includes('/sessions?')) throw new Error('offline')
    return Response.json({})
  }
  const { task, ref, handle } = titleTask()
  await M.syncProblemTitle(ref, handle, task.threadId, '从文件提取的完整题名')
  assert.equal(M.getTask(task.id).displayTitle, '从文件提取的完整题名')
  let requests = 0
  globalThis.fetch = async () => { requests++; return Response.json({}) }
  await M.syncProblemTitle(ref, handle, task.threadId, '')
  assert.equal(requests, 0)
  assert.equal(M.getTask(task.id).displayTitle, '从文件提取的完整题名')
})

test('第二轮 BUG-021 编辑后的标题优先于示例文件，保留原始请求', async () => {
  const input = '请开始解答 2026 国赛 C 题 · 修改后的城市交通调度研究，题目与数据见附件。'
  const { task, ref, handle } = titleTask(input)
  M.resetHeld()
  try {
    globalThis.fetch = async url => String(url).includes('/agui/run/')
      ? new Response('data: {"type":"RUN_FINISHED"}\n\n', {headers:{'Content-Type':'text/event-stream'}})
      : Response.json({fileName:'C题.txt',ref:'@uploads/C.txt',size:30})
    M.holdFiles('home', [new File(['C题 旧的电网调控标题'], 'C题.txt')], 'problem')
    await M.prepareAttachments(ref.caseId,task.threadId,task.displayTitle,true,handle)
    assert.equal(M.workTaskTitle(M.getTask(task.id)), '修改后的城市交通调度研究')
    assert.equal(M.buildRequest(ref).problem.text,input)
  } finally { M.resetHeld() }
})


const sample = 'public/samples/2026-national-c/'
const openingSse = (...events) => new Response(
  events.map(event => 'data: ' + JSON.stringify(event) + '\n\n').join(''),
  { headers: { 'Content-Type': 'text/event-stream' } },
)



test('新主会话并行首传四份文件，部分失败可重试，正式分析只引用成功项', async t => {
  M.resetRuns()
  M.resetHeld()
  t.after(() => { M.resetRuns(); M.resetHeld() })
  const { task, ref } = titleTask('请分析某城市公交排班的候车时间和行驶里程，根据输入表计算客流统计。', false)
  const files = ['附件1.xlsx', '附件2.xlsx', 'C题.pdf', '附件3.xlsx'].map(name =>
    new File([fs.readFileSync(path.join(root, sample, name))], name))
  M.holdFiles('home', files.slice(0, 2), 'data')
  M.holdFiles('home', files.slice(2, 3), 'problem')
  M.holdFiles('home', files.slice(3), 'data')

  const calls = []
  const uploads = new Map()
  const seen = new Set()
  const request = () => new Promise(resolve => { wake = resolve })
  let wake = () => {}
  let first = request()
  t.mock.method(globalThis, 'fetch', (url, init) => {
    const pathname = new URL(url).pathname
    if (pathname.endsWith('/attachments')) {
      const name = init.body.get('file').name
      calls.push(name)
      return new Promise(resolve => {
        uploads.set(name, success => {
          uploads.delete(name)
          if (success) seen.add(name)
          resolve(success
            ? Response.json({ fileName: name, ref: '@uploads/' + name }, { status: 201 })
            : Response.json({ message: '文件暂时不可用' }, { status: 422 }))
        })
        wake()
      })
    }
    if (pathname.includes('/agui/run/')) {
      const input = JSON.parse(init.body)
      calls.push(input)
      return openingSse({type:'RUN_STARTED'}, {type:'TEXT_MESSAGE_CONTENT', delta:'读取附件'},
        {type:'RUN_ERROR', message:'测试结束'})
    }
    if (pathname.endsWith('/sessions')) return Promise.resolve(Response.json([
      {sessionId:M.getTask(task.id).threadId, title:M.getTask(task.id).displayTitle},
    ]))
    return Promise.resolve(Response.json({}))
  })
  const run = M.start(ref)
  assert.equal(M.analysisOpeningStatus(), '正在准备会话')
  await first
  assert.deepEqual(calls, ['C题.pdf', '附件1.xlsx'])
  assert.equal(M.analysisOpeningStatus(), '正在上传附件')
  let next = request()
  uploads.get('附件1.xlsx')(true)
  await next
  assert.deepEqual([...uploads.keys()], ['C题.pdf', '附件2.xlsx'])
  next = request()
  uploads.get('附件2.xlsx')(false)
  await next
  assert.equal(M.analysisOpeningStatus(), '正在上传附件（已完成 1/4）')
  assert.equal(calls.length, 4)
  uploads.get('附件3.xlsx')(true)
  uploads.get('C题.pdf')(true)
  await run

  const firstRun = calls[4]
  assert.equal(calls.length, 5)
  assert.match(firstRun.threadId, /^main-/)
  assert.ok(!firstRun.messages[0].id.startsWith('u-ready-'))
  for (const name of seen) assert.ok(firstRun.messages[0].content[0].text.includes('@uploads/' + name))
  assert.doesNotMatch(firstRun.messages[0].content[0].text, /附件2.xlsx/)
  assert.match(M.attachFailureText(), /附件2.xlsx/)
  assert.equal(M.heldList('home').find(file => file.name === '附件2.xlsx').uploaded, false)

  first = request()
  const retry = M.start(ref)
  await first
  assert.deepEqual([...uploads.keys()], ['附件2.xlsx'])
  uploads.get('附件2.xlsx')(true)
  await retry
  assert.equal(calls.length, 7)
  assert.equal(calls[6].threadId, firstRun.threadId)
  const prompt = calls[6].messages[0].content[0].text
  let last = -1
  for (const file of files) {
    const index = prompt.indexOf('@uploads/' + file.name)
    assert.ok(index > last, file.name)
    last = index
  }
})

test('旧平台首传返回会话不存在时初始化一次，再上传并正式分析', async t => {
  M.resetRuns()
  M.resetHeld()
  t.after(() => { M.resetRuns(); M.resetHeld() })
  const { ref } = titleTask('请分析某城市公交发车间隔，参考输入的站点表和各时段客流。', false)
  M.holdFiles('home', [new File(['测试'], '题面.txt')], 'problem')
  const calls = []
  t.mock.method(globalThis,'fetch',async (url,init) => {
    const pathname = new URL(url).pathname
    if (pathname.endsWith('/attachments')) {
      calls.push('upload')
      if (calls.length === 1) return Response.json({ message:'会话不存在' }, { status:404 })
      return Response.json({ ref:'@uploads/problem.txt', fileName:'题面.txt' }, { status:201 })
    }
    if (pathname.includes('/agui/run/')) {
      const message = JSON.parse(init.body).messages[0]
      if (message.id.startsWith('u-ready-')) {
        calls.push('ready')
        return openingSse({type:'RUN_FINISHED'})
      }
      calls.push('analysis')
      assert.match(message.content[0].text, /@uploads\/problem.txt/)
      return openingSse({type:'RUN_ERROR',message:'测试结束'})
    }
    return Response.json([])
  })
  await M.start(ref)
  assert.deepEqual(calls, ['upload','ready','upload','analysis'])
  assert.equal(M.attachFailureText(), '')
})

test('切换任务取消首传，旧附件不混入新题，切回可重试', async t => {
  M.resetRuns()
  M.resetHeld()
  t.after(() => { M.resetRuns(); M.resetHeld() })
  const first = titleTask('请分析第一组城市公交运行数据及其提供的线路表。', false)
  M.holdFiles('home',[new File(['old'], 'old.xlsx')])
  let release
  let notify
  const started = new Promise(resolve => { notify = resolve })
  const requests = []
  t.mock.method(globalThis,'fetch', (url,init) => {
    const pathname = new URL(url).pathname
    if (pathname.endsWith('/attachments')) {
      const name = init.body.get('file').name
      requests.push(name)
      if (requests.length === 1) return new Promise(resolve => {
        release = () => resolve(Response.json({ref:'@uploads/old.xlsx',fileName:name}))
        notify(init.signal)
      })
      return Promise.resolve(Response.json({ref:'@uploads/'+name,fileName:name}))
    }
    if (pathname.includes('/agui/run/')) {
      requests.push(JSON.parse(init.body).messages[0].content[0].text)
      return Promise.resolve(openingSse({type:'RUN_ERROR',message:'测试结束'}))
    }
    return Promise.resolve(Response.json([]))
  })
  const running = M.start(first.ref)
  const signal = await started
  M.resetRuns()
  assert.equal(signal.aborted, true)
  assert.deepEqual(M.heldList('home'), [])
  release()
  await running

  const second = titleTask('请分析另一组公交运行数据，根据附件计算各线路客流。', false)
  M.holdFiles('home',[new File(['new'], 'new.xlsx')])
  await M.start(second.ref)
  assert.equal(requests[1], 'new.xlsx')
  assert.match(requests[2], /@uploads\/new.xlsx/)
  assert.doesNotMatch(requests[2], /old.xlsx/)
  M.resetRuns()
  M.selectTask(first.task.id)
  await M.start(first.ref)
  assert.equal(requests[3], 'old.xlsx')
  assert.match(requests[4], /@uploads\/old.xlsx/)
  assert.doesNotMatch(requests[4], /new.xlsx/)
})
