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
  getItem: (key) => values.get(key) ?? null,
  setItem: (key, value) => values.set(key, String(value)),
  removeItem: (key) => values.delete(key),
}
const handoffs = new Map()
globalThis.sessionStorage = {
  getItem: (key) => handoffs.get(key) ?? null,
  setItem: (key, value) => handoffs.set(key, String(value)),
  removeItem: (key) => handoffs.delete(key),
}
const events = new EventTarget()
globalThis.window = {
  location: { origin: 'http://localhost:5181' },
  setTimeout, clearTimeout, setInterval, clearInterval,
  addEventListener: events.addEventListener.bind(events),
  removeEventListener: events.removeEventListener.bind(events),
  dispatchEvent: events.dispatchEvent.bind(events),
}
let respond = async () => Response.json({})
globalThis.fetch = (...args) => respond(...args)
const out = await build({
  stdin: { contents: `export * from '@/stores/tasks'; export * from '@/stores/taskScope';
    export { threadIdOf, rotateThread } from '@/stores/analysis';
    export { authApi } from '@/api/auth'; export { clearTokens, http, rawFetch } from '@/api/http';
    export { fetchSessionProgress, fetchSessionRunStatus, fetchSessionWorkState, sessionHasWork } from '@/api/session';
    export * from '@/data/runHandoff'; export {normalizeContract} from '@/utils/analysis/normalize';`,
    resolveDir: root, loader: 'ts' },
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
const jwt = (userId, exp = 4_000_000_000) => `header.${Buffer.from(JSON.stringify({ userId, exp })).toString('base64url')}.signature`
function account(id) {
  localStorage.setItem('access_token', jwt(`biz-${id}`))
  localStorage.setItem('refresh_token', `biz-refresh-${id}`)
  localStorage.setItem('agent_access_token', jwt(id))
  localStorage.setItem('agent_refresh_token', `agent-refresh-${id}`)
  localStorage.setItem('user_id', `biz-${id}`)
  localStorage.setItem('agent_user_id', id)
  M.refreshTaskScope()
}
const create = (title = '同一道题') => {
  const t = M.beginTask({ title, protoId: '', fromDetail: false })
  M.setTaskCase(t.id, 'case-shared')
  return t
}
const deferred = () => {
  let resolve
  const promise = new Promise((r) => { resolve = r })
  return { promise, resolve }
}

test('任务与选择按智能体账号分区，切回保留原绑定；业务 ID 不替代智能体 ID', () => {
  account('partition-a')
  const a = create()
  M.setTaskThread(a.id, 'main-partition-a')
  const first = M.taskScope.value.key
  assert.equal(a.scope.userId, 'partition-a')
  account('partition-b')
  assert.equal(M.tasks.value.length, 0)
  assert.equal(M.viewedTaskId.value, '')
  const b = create('B 的题目')
  assert.notEqual(M.taskScope.value.key, first)
  account('partition-a')
  assert.deepEqual(M.tasks.value.map((t) => t.id), [a.id])
  assert.equal(M.viewedTaskId.value, a.id)
  assert.equal(M.getTask(a.id).threadId, 'main-partition-a')
  assert.equal(M.getTask(b.id), null)
})

test('读题题名只用于显示，本地恢复不改变原始题面、会话键和绑定', () => {
  account('title-reader')
  const task = create('C题')
  M.setTaskThread(task.id, 'main-title-reader')
  const original = { title: task.title, caseId: task.caseId, threadId: task.threadId }
  const contract = M.normalizeContract({ case_id: task.caseId, problem_title: ' 微网与外部电网的电力调控策略 ', questions: [] })
  assert.equal(contract.title, '微网与外部电网的电力调控策略')
  M.patchTask(task.id, { displayTitle: contract.title, displayTitleSource: 'manual' })
  account('title-other')
  account('title-reader')
  const restored = M.getTask(task.id)
  assert.equal(restored.displayTitle, contract.title)
  assert.equal(restored.displayTitleSource, 'manual')
  assert.deepEqual({ title: restored.title, caseId: restored.caseId, threadId: restored.threadId }, original)
  assert.equal(M.normalizeContract({ case_id: 'missing-title', questions: [] }).title, '')
})

test('同题的两条任务分配独立会话，切回取原会话，不能批量回写或重复绑定', () => {
  account('same-case')
  const a = create()
  const sidA = M.threadIdOf(a.caseId)
  const aHandle = M.captureTask(a.id)
  const b = create()
  const sidB = M.threadIdOf(b.caseId)
  assert.notEqual(sidA, sidB)
  assert.equal(M.getTask(a.id).threadId, sidA)
  assert.equal(M.setTaskThread(b.id, sidA), false)
  assert.equal(M.setTaskThread(b.id, 'main-wrong-owner', aHandle), false)
  M.selectTask(a.id)
  assert.equal(M.threadIdOf(a.caseId), sidA)
  assert.equal(M.getTask(b.id).threadId, sidB)
})

test('查看 B 不改变运行任务 A；编辑快照与最近时间不代表运行中', () => {
  account('view-run')
  const a = create('A')
  const handle = M.captureTask(a.id)
  M.setTaskExecution(handle, 'running')
  const b = create('B')
  M.saveStream(b.id, '<p>刚更新的消息</p>')
  assert.equal(M.viewedTaskId.value, b.id)
  assert.equal(M.runningTaskId.value, a.id)
  assert.equal(M.isLive(a), true)
  assert.equal(M.isLive(b), false)
})

test('未登录不回落共享缓存，旧记录原样保留且不自动归给新账号', () => {
  const legacy = JSON.stringify({ currentId: 'legacy', items: [{ id: 'legacy', title: '旧资料' }] })
  localStorage.setItem('smyy.work.tasks', legacy)
  M.clearTokens()
  assert.equal(M.tasks.value.length, 0)
  assert.throws(() => create(), /登录/)
  account('legacy-owner-unknown')
  assert.equal(M.tasks.value.length, 0)
  assert.equal(localStorage.getItem('smyy.work.tasks'), legacy)
})

test('磁盘中伪造其他归属的任务不会进入当前任务仓；绑定任务刷新后为未知', () => {
  account('disk-a')
  const a = create('磁盘 A')
  M.setTaskThread(a.id, 'main-disk')
  const key = `smyy.work.tasks.${M.taskScope.value.key}`
  const disk = JSON.parse(localStorage.getItem(key))
  disk.items.push({ ...disk.items[0], id: 'foreign', scope: { ...a.scope, userId: 'else' } })
  localStorage.setItem(key, JSON.stringify(disk))
  M.setTaskExecution(M.captureTask(a.id), 'running')
  account('disk-b')
  account('disk-a')
  assert.deepEqual(M.tasks.value.map((t) => t.id), [a.id])
  assert.equal(M.taskExecutions.value[a.id].status, 'unknown')
  assert.equal(M.runningTaskId.value, '')
})

test('后端父会话空闲但 pendingWork=true 仍属运行；请求失败为未知', async () => {
  account('status')
  const a = create()
  M.setTaskThread(a.id, 'main-status')
  respond = async () => Response.json({ running: false, pendingWork: true })
  await M.refreshTaskExecution(a.id)
  assert.equal(M.runningTaskId.value, a.id)
  respond = async () => Response.json({ running: false, pendingWork: false })
  await M.refreshTaskExecution(a.id)
  assert.equal(M.taskExecutions.value[a.id].status, 'idle')
  respond = async () => Response.json({ message: '不可用' }, { status: 403 })
  await M.refreshTaskExecution(a.id)
  assert.equal(M.taskExecutions.value[a.id].status, 'unknown')
})

test('P04：旧后端缺 pendingWork 保留未知，父会话在跑仍可确定有工作', async () => {
  account('legacy-status')
  const task = create()
  M.setTaskThread(task.id, 'legacy-status-session')
  for (const [payload, expected, busy] of [
    [{ running: false }, 'unknown', null],
    [{ running: true }, 'running', true],
    [{ running: false, pendingWork: true }, 'running', true],
    [{ running: false, pendingWork: false }, 'idle', false],
    [{ running: false, backgroundBusy: true }, 'running', true],
    [{ running: false, backgroundBusy: false }, 'idle', false],
  ]) {
    respond = async () => Response.json(payload)
    const status = await M.fetchSessionRunStatus('agent', task.threadId)
    assert.equal(M.sessionHasWork(status), busy)
    await M.refreshTaskExecution(task.id)
    assert.equal(M.taskExecutions.value[task.id].status, expected)
  }
  for (const payload of [
    null, {}, { running: 'false' },
    { running: false, pendingWork: null }, { running: false, pendingWork: 'false' },
    { running: false, backgroundBusy: null }, { running: false, backgroundBusy: 'false' },
  ]) {
    respond = async () => Response.json(payload)
    await assert.rejects(M.fetchSessionRunStatus('agent', task.threadId), /响应格式/)
    await M.refreshTaskExecution(task.id)
    assert.equal(M.taskExecutions.value[task.id].status, 'unknown')
  }
  M.removeTask(task.id)
})

test('首页不拉运行状态，工作台仍照常查询 run-status', async () => {
  account('home-status')
  const task = create()
  M.setTaskThread(task.id, 'main-home-status')
  let calls = 0
  respond = async (url) => {
    calls++
    assert.match(String(url), /\/run-status(?:\?|$)/)
    return Response.json({ running: false, pendingWork: false })
  }
  window.location.hash = '#/'
  try {
    assert.deepEqual(await M.fetchSessionRunStatus('agent', task.threadId), { running: false, pendingWork: false })
    await M.refreshTaskExecution(task.id)
    assert.equal(calls, 0)
    window.location.hash = '#/work'
    assert.deepEqual(await M.fetchSessionRunStatus('agent', task.threadId), { running: false, pendingWork: false })
    assert.equal(calls, 1)
  } finally {
    window.location.hash = ''
  }
})

test('首页不拉进度台账，工作台仍照常查询 progress', async () => {
  let calls = 0
  respond = async (url) => {
    calls++
    assert.match(String(url), /\/progress(?:\?|$)/)
    return Response.json({ phase: 'S3', nextAction: 'DONE' })
  }
  window.location.hash = '#/'
  try {
    assert.deepEqual(await M.fetchSessionProgress('agent', 'home-session'), {})
    assert.equal(calls, 0)
    window.location.hash = '#/work'
    assert.deepEqual(await M.fetchSessionProgress('agent', 'home-session'), { phase: 'S3', nextAction: 'DONE' })
    assert.equal(calls, 1)
  } finally {
    window.location.hash = ''
  }
})

test('A→B→A 后，旧代次的运行状态和会话回写仍被拒绝', async () => {
  account('late-status-a')
  const a = create()
  M.setTaskThread(a.id, 'main-late-status')
  const oldHandle = M.captureTask(a.id)
  const wait = deferred()
  respond = () => wait.promise
  const request = M.refreshTaskExecution(a.id)
  account('late-status-b')
  create('B')
  account('late-status-a')
  assert.equal(M.isTaskHandleCurrent(oldHandle), false)
  assert.equal(M.setTaskThread(a.id, 'main-stale', oldHandle), false)
  wait.resolve(Response.json({ running: true }))
  await request
  assert.equal(M.taskExecutions.value[a.id].status, 'unknown')
  assert.equal(M.getTask(a.id).threadId, 'main-late-status')
})

test('旧账号 hydrate 晚到不覆盖新账号，也不会改写账号或会话元数据', async () => {
  account('hydrate-a')
  const a = create('原题面')
  M.setTaskThread(a.id, 'main-hydrate-a')
  const wait = deferred()
  respond = () => wait.promise
  const request = M.hydrateTasks()
  account('hydrate-b')
  const b = create('B 的题面')
  wait.resolve(Response.json({ entries: [{ key: 'smyy.workbench', value: JSON.stringify({
    updatedAt: Date.now() + 1000, title: '旧请求远端题面', threadId: 'main-injected', scope: a.scope,
  }) }] }))
  await request
  assert.equal(M.currentTask().id, b.id)
  assert.equal(M.currentTask().title, 'B 的题面')
  account('hydrate-a')
  assert.equal(M.currentTask().title, '原题面')
  assert.equal(M.currentTask().threadId, 'main-hydrate-a')
})

test('同步失败保留待同步任务，下一次重试；账号切换后不继续发送旧队列', async () => {
  account('flush-a')
  const a = create()
  M.setTaskThread(a.id, 'main-flush-a')
  let writes = 0
  respond = async () => { writes++; return Response.json({ message: '拒绝' }, { status: 403 }) }
  await M.flushRemote()
  respond = async () => { writes++; return new Response(null, { status: 204 }) }
  await M.flushRemote()
  assert.equal(writes, 2)
  M.saveStream(a.id, '<p>待同步</p>')
  const wait = deferred()
  respond = () => wait.promise
  const pending = M.flushRemote()
  account('flush-b')
  const b = create('B')
  wait.resolve(Response.json({ message: '旧账号失败' }, { status: 403 }))
  await pending
  assert.equal(M.currentTask().id, b.id)
  writes = 0
  respond = async () => { writes++; return new Response(null, { status: 204 }) }
  await M.flushRemote()
  assert.equal(writes, 0)
})

test('认证刷新期间换账号，旧工作台请求不能带新 token 发送', async () => {
  account('guard-a')
  const a = create()
  const handle = M.captureTask(a.id)
  localStorage.setItem('agent_access_token', jwt('guard-a', 1))
  const wait = deferred()
  let sends = 0
  respond = (url) => {
    if (String(url).includes('/refresh')) return wait.promise
    sends++
    return Response.json({})
  }
  const request = M.http.put('/api/agents/a/sessions/main-a/extensions', {},
    { isCurrent: () => M.isTaskHandleCurrent(handle) })
  account('guard-b')
  wait.resolve(Response.json({ accessToken: jwt('guard-a'), refreshToken: 'new-old-account', userId: 'guard-a' }))
  await assert.rejects(request)
  assert.equal(sends, 0)
  assert.equal(localStorage.getItem('agent_access_token'), jwt('guard-b'))
})

test('智能体登录回退时不会沿用上一账号的 agent_user_id', async (t) => {
  t.mock.method(console, 'warn', () => {})
  account('login-old')
  respond = async (url) => String(url).includes('/agent-auth/login')
    ? Response.json({ message: '无独立认证' }, { status: 404 })
    : Response.json({ accessToken: jwt('login-new'), refreshToken: 'refresh-new', userId: 'login-new', role: 'user' })
  await M.authApi.login('new-user', 'test-only')
  assert.equal(M.taskScope.value.userId, 'login-new')
  assert.equal(localStorage.getItem('agent_user_id'), 'login-new')
  assert.equal(M.tasks.value.length, 0)
})

test('较早的空闲探针不能覆盖随后新发起的运行状态', async () => {
  account('status-order')
  const a = create()
  M.setTaskThread(a.id, 'main-order')
  const wait = deferred()
  respond = () => wait.promise
  const pending = M.refreshTaskExecution(a.id)
  M.setTaskExecution(M.captureTask(a.id), 'running', 'main-order')
  wait.resolve(Response.json({ running: false }))
  await pending
  assert.equal(M.taskExecutions.value[a.id].status, 'running')
})

test('远端正文可合并，任务身份与会话绑定不可被 v1 快照改写', async () => {
  account('metadata')
  const a = create()
  M.setTaskThread(a.id, 'main-metadata')
  respond = async () => Response.json({ entries: [{ key: 'smyy.workbench', value: JSON.stringify({
    updatedAt: Date.now() + 1000, title: '远端题面', caseId: a.caseId,
    displayTitle: '用户手动题名', displayTitleSource: 'manual',
    scope: { userId: 'injected' }, threadId: 'main-injected',
  }) }] })
  await M.hydrateTasks()
  assert.equal(M.getTask(a.id).title, '远端题面')
  assert.equal(M.getTask(a.id).displayTitle, '用户手动题名')
  assert.equal(M.getTask(a.id).displayTitleSource, 'manual')
  assert.equal(M.getTask(a.id).threadId, 'main-metadata')
  assert.equal(M.getTask(a.id).scope.userId, 'metadata')
})

test('沙箱往返的记录与内存快照不能跨账号或贴到同账号另一任务', () => {
  account('handoff-a')
  M.putRequest({ sandboxId: 'same-case', instruction: 'A 的代码', at: 1 })
  M.putReceipt({ sandboxId: 'same-case', files: [], at: 1 })
  M.saveStreamSnapshot('A 的对话', 'task-a')
  account('handoff-b')
  assert.equal(M.readRequest(), null)
  assert.equal(M.takeReceipt(), null)
  assert.equal(M.takeStreamSnapshot('task-a'), null)
  account('handoff-a')
  assert.equal(M.readRequest().instruction, 'A 的代码')
  assert.equal(M.takeStreamSnapshot('task-b'), null)
  assert.equal(M.takeStreamSnapshot('task-a'), 'A 的对话')
  assert.equal(M.takeReceipt().sandboxId, 'same-case')
})

test('BUG-016：adoptRemoteSession 认领远端会话时不拿空壳覆盖服务端，且能继续同步更新快照', async () => {
  account('adopt-remote')
  const remoteSnap = {
    v: 1,
    updatedAt: 1_000,
    title: '远端历史题面',
    displayTitle: '远端展示题名',
    displayTitleSource: 'manual',
    protoId: '',
    fromDetail: false,
    createdAt: 500,
    step: 3,
    stream: '<div class="msg ai">历史回复</div>',
    rail: '<div class="gate-card">历史闸门</div>',
    caseId: 'user-remote-1',
    paused: false,
    paperNames: ['题面.pdf'],
  }
  let puts = 0
  respond = async (_url, options) => {
    if (options?.method === 'PUT') {
      puts++
      return Response.json({ entries: [] })
    }
    return Response.json({ entries: [{ key: 'smyy.workbench', value: JSON.stringify(remoteSnap) }] })
  }
  const adopted = await M.adoptRemoteSession('main-adopt-1', '回退标题')
  assert.ok(adopted)
  assert.equal(adopted.stream, remoteSnap.stream)
  assert.equal(adopted.rail, remoteSnap.rail)
  assert.equal(adopted.caseId, 'user-remote-1')
  assert.equal(adopted.updatedAt, 1_000)
  await M.flushRemote()
  assert.equal(puts, 0, '认领远端会话不得触发 PUT 覆盖')

  // 远端暂无快照（404）时 updatedAt 为 0，不覆盖远端，且后续有更新快照时可正常水合
  respond = async (_url, options) => {
    if (options?.method === 'PUT') {
      puts++
      return Response.json({ entries: [] })
    }
    return Response.json({ message: 'not found' }, { status: 404 })
  }
  const placeholder = await M.adoptRemoteSession('main-adopt-2', '短题')
  assert.ok(placeholder)
  assert.equal(placeholder.caseId, 'session-main-adopt-2')
  assert.equal(placeholder.updatedAt, 0)
  await M.flushRemote()
  assert.equal(puts, 0, '空占位不得推到远端覆盖真实历史')

  respond = async () => Response.json({
    entries: [{ key: 'smyy.workbench', value: JSON.stringify({ ...remoteSnap, updatedAt: 2_000 }) }],
  })
  const changed = await M.hydrateTasks()
  assert.equal(changed, true)
  assert.equal(M.getTask(placeholder.id).stream, remoteSnap.stream)
  M.removeTask(adopted.id)
  M.removeTask(placeholder.id)
})

test('BUG-004：run-status 返回 running=true 但 backgroundBusy=false 且无后台任务时结合 transcript.running 判真假运行态', async () => {
  account('bug004-workstate')
  const task = create()
  M.setTaskThread(task.id, 'main-bug004-ws')

  // 1. 伪 running=true + transcript.running=false → 权威空闲
  respond = async (url) => {
    const pathname = new URL(String(url), window.location.origin).pathname
    if (pathname.endsWith('/run-status')) {
      return Response.json({
        running: true,
        backgroundBusy: false,
        backgroundTasks: [],
        externalState: { state: 'RUNNING' },
        sealed: false,
      })
    }
    assert.match(String(url), /\/transcript\?limit=1$/)
    return Response.json({ messages: [], running: false })
  }
  const idleWork = await M.fetchSessionWorkState('agent', task.threadId)
  assert.equal(idleWork.busy, false)
  assert.equal(idleWork.authoritativeIdle, true)
  assert.equal(idleWork.foregroundRunning, false)
  await M.refreshTaskExecution(task.id)
  assert.equal(M.taskExecutions.value[task.id].status, 'idle')

  // 2. running=true + backgroundBusy=false 但 transcript.running=true → 真实前台在跑
  respond = async (url) => {
    const pathname = new URL(String(url), window.location.origin).pathname
    if (pathname.endsWith('/run-status')) {
      return Response.json({
        running: true,
        backgroundBusy: false,
        backgroundTasks: [],
        externalState: { state: 'RUNNING' },
        sealed: false,
      })
    }
    return Response.json({ messages: [], running: true })
  }
  const busyWork = await M.fetchSessionWorkState('agent', task.threadId)
  assert.equal(busyWork.busy, true)
  assert.equal(busyWork.authoritativeIdle, false)
  assert.equal(busyWork.foregroundRunning, true)
  await M.refreshTaskExecution(task.id)
  assert.equal(M.taskExecutions.value[task.id].status, 'running')

  // 3. sealed=true 时即使 running=true 也判为空闲（无需再拉 transcript）
  let transcriptReads = 0
  respond = async (url) => {
    const pathname = new URL(String(url), window.location.origin).pathname
    if (pathname.endsWith('/run-status')) {
      return Response.json({ running: true, backgroundBusy: false, sealed: true })
    }
    transcriptReads++
    return Response.json({ messages: [], running: false })
  }
  const sealedWork = await M.fetchSessionWorkState('agent', task.threadId)
  assert.equal(transcriptReads, 0)
  assert.equal(sealedWork.busy, false)
  assert.equal(sealedWork.authoritativeIdle, true)
  assert.equal(sealedWork.foregroundRunning, false)

  M.removeTask(task.id)
})
