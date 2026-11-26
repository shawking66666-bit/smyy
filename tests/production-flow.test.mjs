import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))

const root = path.resolve(import.meta.dirname, '..')
globalThis.window = globalThis
const mocks = {
  '@/api/http': String.raw`export class ApiError extends Error {}
  export const getAccessToken = () => 'production-flow-test'
  export async function httpStream(_path, body) {
    globalThis.__api.body = body
    return new Response(globalThis.__api.events.map(e => 'data: ' + JSON.stringify(e) + '\n\n').join(''),
      { headers: { 'Content-Type': 'text/event-stream' } })
  }
  export const http = {
    put: async (path, body) => { globalThis.__api.registered.push({path, body}) },
    get: async () => [], delete: async () => {}
  }`,
  '@/api/artifact': `export async function fetchArtifactTree(a, s) {
      globalThis.__api.artifactReads.push({ agentId: a, sessionId: s }); return globalThis.__api.tree
    }
    export async function fetchArtifactContent(a, s, p) {
      globalThis.__api.artifactReads.push({ agentId: a, sessionId: s, path: p })
      return { content: globalThis.__api.content[p] ?? '' }
    }`,
  '@/config': `export const AGENT_ID = 'test-agent'`,
  '@/api/analysisRun': `export function flattenArtifacts(nodes) {
    return nodes.flatMap(n => n.type === 'dir' ? flattenArtifacts(n.children ?? []) : [n])
  }`,
}
const loader = {
  name: 'test-imports',
  setup(api) {
    api.onResolve({ filter: /^@\// }, args => mocks[args.path]
      ? { path: args.path, namespace: 'mock' }
      : { path: path.join(root, 'src', args.path.slice(2)) + '.ts' })
    api.onLoad({ filter: /.*/, namespace: 'mock' }, args => ({ contents: mocks[args.path], loader: 'js' }))
  },
}
async function load(entry) {
  const out = await build({ entryPoints: [path.join(root, entry)], bundle: true, platform: 'node',
    format: 'esm', write: false, plugins: [loader] })
  return import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))
}
const animation = await load('src/api/animRun.ts')
const code = await load('src/api/codeRun.ts')
const agui = await load('src/api/agui.ts')
const wait = await load('src/api/waitForArtifact.ts')
const node = (p, updatedAt) => ({ path: p, name: path.basename(p), type: 'file', updatedAt })
const setup = (tree, content, events = [{ type: 'RUN_FINISHED', outcome: { type: 'success' } }]) => {
  globalThis.__api = { tree, content, events, body: null, registered: [], artifactReads: [] }
}

test('S3 运行包排除检查、结果和备份，保留公共数据模块', () => {
  const paths = ['src/code1_data_prep.py', 'src/run_q01_solve.py', 'README_RUN.md',
    'selftest/audit.json', 'output/results/q01/result.csv', 'backups/src/run_q01_old.py', 'logs/run.json']
  assert.deepEqual(code.collectCodePaths(paths.map(p => node('artifacts/case/code/' + p)), 'case', 0)
    .map(n => n.path).sort(), paths.slice(0, 3).map(p => 'artifacts/case/code/' + p).sort())
})

test('S3 运行选择中断保留代码并交给现有闸门，不发第二次生成请求', async () => {
  const main = 'artifacts/case/code/src/run_q01_solve.py'
  setup([node(main, Date.now())], { [main]: 'print(1)' }, [
    { type: 'RUN_FINISHED', outcome: { type: 'interrupt', interrupts: [{
      id: 'reply:run-choice', value: { tool_call_id: 'run-choice', tool_name: 'ui_gate',
        tool_input: { title: '选择运行方式' } },
    }] } },
  ])
  let shown = 0
  const result = await code.runCodeStage({ case_id: 'case', title: '题', question_id: 1, model: { name: '模型' } },
    { threadId: 'thread', runId: 'choice', onInterrupt: async () => { shown++ } })
  assert.equal(shown, 1)
  assert.equal(globalThis.__api.registered.length, 1)
  assert.equal(result.status, 'PARTIAL')
  assert.equal(result.pkg.mainText, 'print(1)')
})

test('AG-UI v2 消息使用文本块，并识别流内终态失败', () => {
  assert.deepEqual(agui.userMessage('u1', '题目'),
    { id: 'u1', role: 'user', content: [{ type: 'text', text: '题目' }] })
  assert.equal(agui.runEventError({ type: 'RUN_ERROR', message: '拒绝运行' }), '拒绝运行')
  assert.equal(agui.runEventError({ type: 'RUN_FINISHED', outcome: { type: 'error', message: '失败' } }), '失败')
  assert.equal(agui.runEventError({ type: 'RAW', event: { error: '会话忙' } }), '会话忙')
  assert.equal(agui.runEventError({ type: 'RAW', event: { message: '普通进度' } }), '')
})

test('S2 收新动画而不把旧产物当本轮结果', async () => {
  const old = 'old/artifacts/case/animation/01.html'
  const fresh = 'new/artifacts/case/animation/01.html'
  setup([node(old, Date.now() - 60_000), node(fresh, Date.now())],
    { [old]: '旧', [fresh]: '新' })
  const result = await animation.runAnimationStage({ case_id: 'case', title: '题' },
    { threadId: 'thread', runId: 'r1', timeoutMs: 300 })
  assert.equal(result.anims[0].html, '新')
  assert.deepEqual(globalThis.__api.body.messages[0].content[0].type, 'text')
})

test('S2 RUN_ERROR 即失败，不能继续用历史动画', async () => {
  setup([node('old/artifacts/case/animation/01.html', Date.now() - 60_000)], {},
    [{ type: 'RUN_ERROR', message: '当前会话忙' }, { type: 'RUN_FINISHED', outcome: { type: 'error' } }])
  const result = await animation.runAnimationStage({ case_id: 'case', title: '题' },
    { threadId: 'thread', runId: 'r2', timeoutMs: 300 })
  assert.equal(result.status, 'BLOCKED')
  assert.equal(result.failureNote, '当前会话忙')
})

for (const [stage, run, request] of [
  ['S2', animation.runAnimationStage, { case_id: 'case', title: '题' }],
  ['S3', code.runCodeStage, { case_id: 'case', title: '题', question_id: 1, model: { name: '模型A' } }],
]) {
  test(stage + ' 先透传原始事件，再更新进度，并保留首个流内错误', async () => {
    const events = [
      { type: 'TEXT_MESSAGE_CONTENT', delta: '开始' },
      { type: 'TOOL_CALL_START', toolCallName: 'read' },
      { type: 'TOOL_CALL_ARGS', metadata: { toolName: 'read_file' } },
      { type: 'RAW', event: { error: '当前会话忙' } },
      { type: 'RUN_ERROR', message: '后续错误' },
      { type: 'RUN_FINISHED', outcome: { type: 'success' } },
    ]
    setup([], {}, events)
    const callbacks = []
    const result = await run(request, {
      threadId: 'thread', runId: 'progress', timeoutMs: 300,
      onEvent: event => callbacks.push(event),
      onProgress: progress => callbacks.push(progress),
    })

    assert.deepEqual(callbacks.filter((_, index) => index % 2 === 0), events)
    assert.deepEqual(callbacks.filter((_, index) => index % 2 === 1), [
      { textLength: 2, toolCalls: 0, lastTool: '' },
      { textLength: 2, toolCalls: 1, lastTool: 'read' },
      ...Array.from({ length: 4 }, () => ({ textLength: 2, toolCalls: 1, lastTool: 'read_file' })),
    ])
    assert.equal(result.status, 'BLOCKED')
    assert.equal(result.replyText, '开始')
    assert.equal(result.failureNote, '当前会话忙')
    assert.deepEqual(globalThis.__api.artifactReads, [])
  })
}

test('共享工作区从父会话真实产物树接回，不拼子会话路径或把单幕QA改为完整交付', async () => {
  const globalPath = 'artifacts/clinic/animation/global/01_全景示例.html'
  const questionPath = 'artifacts/clinic/animation/question/02_小问示例.html'
  const qaPath = 'artifacts/clinic/qa/qa_animation.json'
  const qa = { protocol: 'explanation-v1', delivery_scope: 'scene-demo', summary: { pass: 32, fail: 0, not_tested: 4 } }
  setup([globalPath, questionPath, qaPath].map(p => node(p, Date.now())), {
    [globalPath]: '<h1>全景</h1>', [questionPath]: '<h1>参数影响</h1>', [qaPath]: JSON.stringify(qa),
  })
  const result = await animation.collectAnimations('main-shared')
  assert.deepEqual(result.anims.map(a => a.path), [globalPath, questionPath])
  assert.deepEqual(result.anims.map(a => a.html), ['<h1>全景</h1>', '<h1>参数影响</h1>'])
  assert.deepEqual(result.qaReport, qa)
  assert.ok(globalThis.__api.artifactReads.every(r => r.sessionId === 'main-shared'))
  assert.deepEqual(globalThis.__api.artifactReads.filter(r => r.path).map(r => r.path), [globalPath, questionPath, qaPath])
  assert.equal(globalThis.__api.body, null)
  assert.deepEqual(globalThis.__api.registered, [])
})

test('S3 按问读取本轮代码，不串其它问题', async () => {
  const q1 = 'artifacts/case/code/q01_m01_a01/main.py'
  const q2 = 'artifacts/case/code/q02_m01_a01/main.py'
  setup([node(q1, Date.now()), node(q2, Date.now())], { [q1]: '问题一', [q2]: '问题二' })
  const result = await code.runCodeStage({ case_id: 'case', title: '题', question_id: 2,
    model: { name: '模型A' } }, { threadId: 'thread', runId: 'r3', timeoutMs: 300 })
  assert.equal(result.pkg?.mainText, '问题二')
  assert.equal(result.pkg?.model, '模型A')
})

test('S3 完整收集超过十二个文件的代码包', async () => {
  const main = 'artifacts/case/code/q01_m01_a01/main.py'
  const paths = Array.from({ length: 15 }, (_, i) => `artifacts/case/code/q01_m01_a01/src/module${i}.py`)
  const all = [main, ...paths]
  setup(all.map(p => node(p, Date.now())), Object.fromEntries(all.map(p => [p, p])))
  const result = await code.collectCodePackage('thread', 'case', 0, '模型A')
  assert.equal(result.pkg.files.length, 15)
  assert.equal(result.paths.length, 16)
})

test('S3 只读取当前案例的逐问入口和公共文件', async () => {
  const root = 'artifacts/case/code'
  const entry = `${root}/src/run_q02_样例计算.py`
  const other = `${root}/src/run_q01.py`
  const files = [entry, other, `${root}/main.py`, `${root}/src/problems/q02_m01_a01.py`,
    `${root}/src/q02_write_results.py`, `${root}/src/common/validate.py`]
  const mixed = [...files, 'sub-test/artifacts/other-case/code/src/run_q02_其他案例.py',
    'sub-test/artifacts/other-case/code/README_RUN.md']
  setup(mixed.map((p, i) => node(p, Date.now() + i)), Object.fromEntries(mixed.map(p => [p, p])))
  const result = await code.collectCodePackage('thread', 'case', 1, '模型A')
  assert.equal(result.pkg?.mainText, entry)
  assert.equal(result.pkg?.mainName, 'run_q02_样例计算.py')
  assert.equal(result.pkg?.mainPath, 'src/run_q02_样例计算.py')
  assert.deepEqual(new Set(result.paths), new Set(files.filter(p => p !== other)))
  assert.deepEqual(await code.collectCodePackage('thread', 'missing-case', 1, '模型A'), { pkg: null, paths: [] })
})

test('S3 未收到终态时直接报告断流，不等待旧产物', async () => {
  setup([node('artifacts/case/code/q01_m01_a01/main.py', Date.now())], {},
    [{ type: 'TEXT_MESSAGE_CONTENT', delta: '开始' }])
  const result = await code.runCodeStage({ case_id: 'case', title: '题', question_id: 1,
    model: { name: '模型A' } }, { threadId: 'thread', runId: 'r4', timeoutMs: 300 })
  assert.match(result.failureNote, /RUN_FINISHED/)
})

test('后台轮询支持晚到产物与取消', async () => {
  let attempt = 0
  const value = await wait.waitForArtifact(async () => ++attempt === 2 ? '产物' : null,
    Date.now() + 1000, undefined, 5)
  assert.equal(value, '产物')
  const ctl = new AbortController()
  setTimeout(() => ctl.abort(), 10)
  const cancelled = await wait.waitForArtifact(async () => null, Date.now() + 1000, ctl.signal, 500)
  assert.equal(cancelled, null)
})
