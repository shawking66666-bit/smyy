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
    export * from '@/stores/demoBackup';
    export { threadIdOf, rotateThread } from '@/stores/analysis';
    export { authApi } from '@/api/auth'; export { clearTokens, http, rawFetch } from '@/api/http';
    export * from '@/data/runHandoff';`,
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
    scope: { userId: 'injected' }, threadId: 'main-injected',
  }) }] })
  await M.hydrateTasks()
  assert.equal(M.getTask(a.id).title, '远端题面')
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

test('独立演示检查点完整保存长对话和草稿，任务淘汰后恢复同一会话，不发网络请求', () => {
  account('demo-full')
  const original = create('演示题面')
  M.setTaskThread(original.id, 'main-demo-full')
  const stream = '<p>' + '完整对话'.repeat(60_000) + '</p>'
  const rail = '<p>' + '完整右栏'.repeat(20_000) + '</p>'
  M.saveDemoBackup({ taskId: original.id, stream, rail, step: 3, draft: '接下来检查约束' })
  for (let i = 0; i < 13; i++) create(`其他任务 ${i}`)
  assert.equal(M.getTask(original.id), null)
  M.loadDemoBackup()
  assert.equal(M.demoBackup.value.task.stream, stream)
  assert.equal(M.demoBackup.value.task.rail, rail)
  assert.equal(M.demoBackup.value.draft, '接下来检查约束')
  let requests = 0
  respond = async () => { requests++; throw Error('此操作不应访问网络') }
  const restored = M.restoreDemoTask(M.demoBackup.value.task)
  assert.equal(restored.id, original.id)
  assert.equal(restored.threadId, 'main-demo-full')
  assert.equal(restored.stream, stream)
  assert.equal(restored.step, 3)
  assert.equal(M.viewedTaskId.value, original.id)
  assert.equal(M.taskExecutions.value[original.id].status, 'unknown')
  assert.equal(requests, 0)
  account('demo-away')
  account('demo-full')
  assert.equal(M.currentTask().id, original.id)
  assert.equal(M.demoBackup.value.task.stream, stream)
})

test('演示备份按平台账号隔离，打开仍存在的任务保留最新内容与运行状态', () => {
  account('demo-a')
  const task = create('演示 A')
  M.saveDemoBackup({ taskId: task.id, stream: '备份内容', rail: '', step: 1, draft: '' })
  const snapshot = M.demoBackup.value.task
  M.saveStream(task.id, '备份之后的新消息')
  M.setTaskExecution(M.captureTask(task.id), 'running')
  M.restoreDemoTask(snapshot)
  assert.equal(M.getTask(task.id).stream, '备份之后的新消息')
  assert.equal(M.taskExecutions.value[task.id].status, 'running')
  account('demo-b')
  assert.equal(M.demoBackup.value, null)
  assert.throws(() => M.restoreDemoTask(snapshot), /账号/)
  account('demo-a')
  assert.equal(M.demoBackup.value.task.id, task.id)
  const key = `smyy.work.demo-backup.${M.taskScope.value.key}`
  const raw = JSON.parse(values.get(key))
  raw.records[0].task.scope.platformId = 'another-platform'
  values.set(key, JSON.stringify(raw))
  M.loadDemoBackup()
  assert.equal(M.demoBackup.value, null)
  assert.match(M.demoBackupError.value, /无法读取/)
})

test('本地空间不足时不冒充保存成功，原备份完整保留', () => {
  account('demo-quota')
  const task = create('配额检查')
  M.saveDemoBackup({ taskId: task.id, stream: '原记录', rail: '', step: 0, draft: '原草稿' })
  const original = M.demoBackup.value
  const write = localStorage.setItem
  try {
    localStorage.setItem = () => { throw new Error('QuotaExceededError') }
    assert.throws(() => M.saveDemoBackup({ taskId: task.id, stream: '新记录', rail: '', step: 1, draft: '' }), /Quota/)
    assert.equal(M.demoBackup.value, original)
  } finally {
    localStorage.setItem = write
  }
  M.loadDemoBackup()
  assert.equal(M.demoBackup.value.task.stream, '原记录')
  assert.equal(M.demoBackup.value.draft, '原草稿')
})

test('多个对话独立存档，同任务更新不增加记录，旧单条备份兼容', () => {
  account('demo-multiple')
  const first = create('第一条对话')
  M.saveDemoBackup({ taskId: first.id, stream: '第一条全文', rail: '', step: 0, draft: '草稿一' })
  const key = `smyy.work.demo-backup.${M.taskScope.value.key}`
  values.set(key, JSON.stringify(M.demoBackup.value))
  M.loadDemoBackup()
  assert.equal(M.demoBackups.value.length, 1)
  const second = create('第二条对话')
  M.saveDemoBackup({ taskId: second.id, stream: '第二条全文', rail: '', step: 1, draft: '草稿二' })
  M.selectTask(first.id)
  M.saveDemoBackup({ taskId: first.id, stream: '第一条更新', rail: '', step: 2, draft: '新草稿一' })
  M.loadDemoBackup()
  assert.equal(M.demoBackups.value.length, 2)
  assert.equal(M.demoBackups.value.find(b => b.task.id === first.id).task.stream, '第一条更新')
  assert.equal(M.demoBackups.value.find(b => b.task.id === second.id).draft, '草稿二')
  account('demo-multiple-away')
  assert.equal(M.demoBackups.value.length, 0)
  account('demo-multiple')
  assert.equal(M.demoBackups.value.length, 2)
})

test('删除所选演示存档持久化且保留当前对话，删空后仍已初始化并允许重新保存', () => {
  account('demo-delete')
  const first = create('保留的对话')
  M.saveDemoBackup({ taskId: first.id, stream: '第一条存档', rail: '', step: 0, draft: '' })
  const second = create('要删除存档的对话')
  M.saveDemoBackup({ taskId: second.id, stream: '第二条存档', rail: '', step: 1, draft: '草稿' })
  let requests = 0
  respond = async () => { requests++; throw Error('删除本地存档不应访问网络') }
  M.removeDemoBackup(second.id)
  M.loadDemoBackup()
  assert.deepEqual(M.demoBackups.value.map(item => item.task.id), [first.id])
  assert.equal(M.demoBackup.value.task.stream, '第一条存档')
  assert.equal(M.currentTask().id, second.id)
  assert.ok(M.getTask(second.id))
  M.removeDemoBackup(first.id)
  M.loadDemoBackup()
  assert.deepEqual(M.demoBackups.value, [])
  assert.equal(M.demoBackupInitialized.value, true)
  assert.equal(M.currentTask().id, second.id)
  assert.equal(requests, 0)
  M.saveDemoBackup({ taskId: second.id, stream: '重新保存', rail: '', step: 1, draft: '' })
  M.loadDemoBackup()
  assert.equal(M.demoBackup.value.task.stream, '重新保存')
})

test('删除演示存档只影响当前账号，其他账号的存档完整保留', () => {
  account('demo-delete-a')
  const a = create('账号 A')
  M.saveDemoBackup({ taskId: a.id, stream: 'A 存档', rail: '', step: 0, draft: '' })
  account('demo-delete-b')
  const b = create('账号 B')
  M.saveDemoBackup({ taskId: b.id, stream: 'B 存档', rail: '', step: 0, draft: '' })
  M.removeDemoBackup(a.id)
  assert.equal(M.demoBackup.value.task.id, b.id)
  M.removeDemoBackup(b.id)
  account('demo-delete-a')
  assert.equal(M.demoBackup.value.task.id, a.id)
  assert.equal(M.demoBackup.value.task.stream, 'A 存档')
  account('demo-delete-b')
  assert.deepEqual(M.demoBackups.value, [])
  assert.equal(M.demoBackupInitialized.value, true)
})

test('删除存档写入失败时保留原内存与持久化内容', () => {
  account('demo-delete-failure')
  const task = create('删除失败检查')
  M.saveDemoBackup({ taskId: task.id, stream: '原存档', rail: '', step: 0, draft: '原草稿' })
  const original = M.demoBackups.value
  const write = localStorage.setItem
  try {
    localStorage.setItem = () => { throw new Error('本地存储不可写') }
    assert.throws(() => M.removeDemoBackup(task.id), /不可写/)
    assert.equal(M.demoBackups.value, original)
  } finally { localStorage.setItem = write }
  M.loadDemoBackup()
  assert.equal(M.demoBackup.value.task.stream, '原存档')
  assert.equal(M.demoBackup.value.draft, '原草稿')
})
