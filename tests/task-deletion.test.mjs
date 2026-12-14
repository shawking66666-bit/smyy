import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import ts from 'typescript'
import { reactive, shallowRef, watch } from 'vue'
import { updateTaskAnalysis, updateTaskSession, updateTaskDeletion } from '../scripts/port/task-lifecycle.mjs'

const read = name => fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const shell = read('src/views/PrototypeShell.vue')
const analysis = read('src/legacy/prototype/workbench/analysis.ts')
const session = read('src/legacy/prototype/workbench/session.ts')
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no }); return { promise, resolve, reject } }
const flush = () => new Promise(resolve => setImmediate(resolve))

function deletion() {
  const requests = [], events = []
  const tasks = { value: [{ id: 'A', threadId: 'sid-A', caseId: 'case' }, { id: 'B', threadId: 'sid-B' }] }
  const current = { value: 'A' }, busy = { value: '' }, failures = { value: {} }
  let valid = true
  const context = {
    taskScope: { value: { key: 'owner' } }, busyTask: busy, workTasks: tasks, workCurrentId: current, deleteFailures: failures, dropAsk: { value: 'A' },
    captureTask: id => tasks.value.some(t => t.id === id) ? { taskId: id } : null,
    isTaskHandleCurrent: () => valid,
    clearSession: (sid, isCurrent) => { const pending = deferred(); requests.push({ sid, isCurrent, ...pending }); return pending.promise },
    forgetTaskDirectorySession: id => events.push(['directory-forget', id]),
    forgetSessions: ids => events.push(['forget', ids]), forgetAnimCache: id => events.push(['cache', id]),
    removeTask: id => { events.push(['remove', id]); tasks.value = tasks.value.filter(t => t.id !== id); if (current.value === id) current.value = tasks.value[0]?.id || '' },
    openWorkTask: () => events.push(['open', current.value]), toastTip: text => events.push(['toast', text]),
    core: { state: { view: 'work' }, workSessionStop: id => events.push(['stop', id]), workSessionDrop: id => events.push(['drop', id]), go: view => events.push(['go', view]) },
  }
  vm.createContext(context)
  const code = shell.slice(shell.indexOf('async function dropWorkTask('), shell.indexOf('/* ── 脏标驱动'))
  vm.runInContext(ts.transpile(code, { target: ts.ScriptTarget.ES2022 }), context)
  return { drop: context.dropWorkTask, requests, events, tasks, current, busy, failures, view: context.core.state, invalidate: () => { valid = false } }
}

test('平台删除失败保留任务和绑定，重试成功才移除；等待时不提前清理', async () => {
  const s = deletion()
  const first = s.drop('A')
  assert.equal(s.busy.value, 'A')
  assert.equal(s.tasks.value[0].threadId, 'sid-A')
  assert.deepEqual(s.events, [['stop', 'A']])
  assert.equal(s.requests[0].sid, 'sid-A')
  s.requests[0].reject(new Error('请求超时'))
  await first
  assert.equal(s.tasks.value.length, 2)
  assert.equal(s.tasks.value[0].threadId, 'sid-A')
  assert.match(s.failures.value.A, /重试/)
  assert.equal(s.busy.value, '')
  const retry = s.drop('A')
  s.requests[1].resolve()
  await retry
  assert.equal(s.tasks.value.length, 1)
  assert.equal(s.tasks.value[0].id, 'B')
  assert.equal(s.failures.value.A, undefined)
  assert.equal(s.events.filter(e => e[0] === 'remove').length, 1)
})

test('删除请求期间切换 B，A 完成后不切走 B；账号已变化时不清本地', async () => {
  const s = deletion(), pending = s.drop('A')
  s.current.value = 'B'
  s.requests[0].resolve()
  await pending
  assert.equal(s.current.value, 'B')
  assert.equal(s.events.some(e => e[0] === 'open'), false)
  const other = deletion(), old = other.drop('A')
  other.invalidate()
  assert.equal(other.requests[0].isCurrent(), false)
  other.requests[0].resolve()
  await old
  assert.equal(other.tasks.value.length, 2)
})

test('删除无会话任务只清本地，删除非当前任务不重置当前通道', async () => {
  const s = deletion()
  delete s.tasks.value[0].threadId
  await s.drop('A')
  assert.equal(s.requests.length, 0)
  const resets = []
  const context = { runtime: { workHostId: 'B' }, analysisBootStop: key => resets.push(['boot', key]),
    getAnalysisHooks: () => ({ resetRuns: () => resets.push('analysis') }),
    getAnimationHooks: () => ({ reset: () => resets.push('animation') }),
    getCodegenHooks: () => ({ reset: () => resets.push('code') }) }
  vm.createContext(context)
  const code = session.slice(session.indexOf('export function workSessionStop('), session.indexOf('export function workSessionDrop(')).replace('export ', '')
  vm.runInContext(code, context)
  context.workSessionStop('A')
  assert.deepEqual(resets, [['boot', 'A']])
  context.workSessionStop('B')
  assert.deepEqual(resets.slice(1), [['boot', 'B'], 'analysis', 'animation', 'code'])
})

test('从我的成果删除远端任务和本地草稿，留在成果页并保留同名任务', async () => {
  const s = deletion()
  s.view.view = 'mine'
  const pending = s.drop('', 'sid-remote')
  assert.equal(s.requests[0].sid, 'sid-remote')
  s.requests[0].resolve()
  assert.equal(await pending, true)
  assert.deepEqual(s.events.map(event => event[0]), ['forget', 'directory-forget'])
  assert.equal(s.tasks.value.length, 2)

  assert.equal(await s.drop('A', ''), false)
  assert.equal(s.requests.length, 1)
  s.tasks.value[0].threadId = ''
  assert.equal(await s.drop('A', ''), true)
  assert.equal(s.requests.length, 1)
  assert.equal(s.tasks.value[0].id, 'B')
  assert.equal(s.events.some(event => ['open', 'go'].includes(event[0])), false)
})

test('旧产物读取在删除后返回或报错，不能再次启动旧题；旧轮询同步撤销', async () => {
  for (const reject of [false, true]) {
    const old = deferred(), calls = [], timers = new Map()
    let key = 'A', next = 0
    const H = { reuse: ref => ref.caseId === 'A' ? old.promise : Promise.resolve(false), start: ref => calls.push(ref.caseId) }
    const context = { Map, Array, getAnalysisHooks: () => H, runtime: {}, workKey: () => key,
      analysisRef: title => ({ caseId: title }), document: { createElement: () => ({ querySelector: () => ({}) }) },
      workHost: () => ({ appendChild() {} }), scrollBottom() {}, syncHead() {}, analysisHeadHTML: () => '', liveBoxHTML: () => '',
      setInterval: fn => { timers.set(++next, fn); return next }, clearInterval: id => timers.delete(id),
    }
    vm.createContext(context)
    const code = analysis.slice(analysis.indexOf('const analysisBoots'), analysis.indexOf('/** 代码那一步')).replaceAll('export function', 'function')
    vm.runInContext(code, context)
    context.analysisBoot('A', false, () => {})
    context.analysisBootStop('A')
    assert.equal(timers.size, 0)
    key = 'B'
    context.analysisBoot('B', false, () => {})
    if (reject) old.reject(new Error('offline')); else old.resolve(false)
    await flush()
    assert.deepEqual(calls, ['B'])
    assert.equal(timers.size, 1)
    context.analysisBootStop()
    assert.equal(timers.size, 0)
  }
})

test('生命周期维护源重复生成幂等', () => {
  assert.equal(updateTaskAnalysis(analysis), analysis)
  assert.equal(updateTaskSession(session), session)
  assert.equal(updateTaskDeletion(shell), shell)
})

test('删除等待撤销真实输入区队列监听，旧提交事件不清空草稿或发送', () => {
  const composer = read('src/components/workbench/WorkChatComposer.vue')
  const props = reactive({ deleting: false })
  let disposed = 0, created = 0, submitted = 0
  const make = () => ({ dispose: () => { disposed++ }, submit: () => { submitted++ } })
  const outbox = shallowRef(make())
  const input = { value: { value: '保留的输入草稿', style: {} } }
  const context = vm.createContext({ props, outbox, input, files: { value: [] }, error: { value: '' }, draft: { value: '保留的输入草稿' },
    watch, createWorkChatOutbox: () => { created++; return make() } })
  const begin = composer.indexOf('watch(() => props.deleting,')
  const end = composer.indexOf('watch(() => [currentId.value', begin)
  vm.runInContext(composer.slice(begin, end), context)
  const submit = composer.slice(composer.indexOf('function submit()'), composer.indexOf('function addFiles('))
  vm.runInContext(ts.transpile(submit, { target: ts.ScriptTarget.ES2022 }), context)
  props.deleting = true
  assert.equal(disposed, 1)
  context.submit()
  assert.equal(submitted, 0)
  assert.equal(input.value.value, '保留的输入草稿')
  props.deleting = false
  assert.equal(created, 1)
  assert.equal(input.value.value, '保留的输入草稿')
})
