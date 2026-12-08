/**
 * 「把没人答的中断消费掉」的离线用例（零模型调用、零后端）。
 *
 * 覆盖 `api/interruptRelease.ts` —— 它修的是 2026-10-13 用户报的那个错：
 * 对话区弹出
 *   `Thread has unresolved interrupts; RunAgentInput.resume must address all of them`
 * 然后「这次没有拿到分析结果」，而右栏「闸门」里什么都没有。
 *
 * 根因与判据（框架 `AguiResumeCoordinator.validate` 反编译核实）：
 *   ① 线程上还挂着未决中断时，**不带 resume 的 run 一律被拒** → 就是上面那句文案；
 *   ② 带 resume 时，`resume[]` 的 interruptId 集合必须与未决集合**精确相等**
 *      （少一条报同一句，多一条报 `does not match`）；
 *   ③ 中断只登记在框架**进程内存**里 → 不主动消费，这条会话之后每次 run 都被拒。
 * 所以取消 / 认不出表单 / 连问太多次都必须发 `status:'cancelled'`；转录重建出来的
 * 闸门只对应一张卡，提交时也要把线程上其余未决一并交掉。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const root = path.resolve(import.meta.dirname, '..')
globalThis.window = globalThis

/** 记下发出去的每一次 run；`fail` 为真时抛错，用来看「失败也不炸」 */
globalThis.__ir = { calls: [], forms: [], formsError: false, fail: false }

const mocks = {
  '@/api/agui': `
    export async function runAgui(agentId, input, signal){
      const g = globalThis.__ir
      g.calls.push({ agentId, input })
      if (g.httpErrors && g.httpErrors[g.calls.length - 1]) {
        throw new Error(g.httpErrors[g.calls.length - 1])
      }
      if (g.fail) throw new Error('网络断了')
      if (g.runTransport) return g.runTransport(signal)
      return { ok: true }
    }
    /* 按「这是第几次 run」消费 __ir.streamRounds 里对应的一轮事件（默认一轮都不造） */
    export async function parseAguiStream(res, onEvent, signal){
      const g = globalThis.__ir
      if (g.parseTransport) return g.parseTransport(onEvent, signal)
      const rounds = g.streamRounds || []
      const round = g.calls.length - 1
      for (const ev of (rounds[round] || [])) onEvent(ev)
    }
    /* 与真实实现同判据：RUN_ERROR / RUN_FINISHED(outcome.type=error) 才算错 */
    export function runEventError(event){
      const type = String((event && event.type) || '').toUpperCase()
      const outcome = event && event.outcome
      const finishError = type === 'RUN_FINISHED' && !!outcome
        && typeof outcome === 'object' && outcome.type === 'error'
      if (type !== 'RUN_ERROR' && !finishError) return ''
      const msg = (event && (event.message || event.error))
        || (outcome && typeof outcome === 'object' ? outcome.message : '')
      return msg || '智能体运行失败'
    }`,
  '@/api/aguiEvents': `
    export async function fetchAguiEventWatermark(sessionId, signal){
      return globalThis.__ir.watermark ?? { latest: false }
    }
    export async function fetchAguiEvents(sessionId, afterSequence, limit, signal){
      const g = globalThis.__ir
      g.eventReads = (g.eventReads || 0) + 1
      if (g.eventPage) return g.eventPage(afterSequence, signal)
      return { events: [], nextAfterSequence: afterSequence }
    }`,
  '@/api/formInterrupt': `
    export async function listPendingInterrupts(agentId, sessionId){
      const g = globalThis.__ir
      if (g.formsError) throw new Error('registry unavailable')
      return g.forms
    }
    export async function listLiveInterruptIds(agentId, sessionId){
      const g = globalThis.__ir
      if (g.liveError) throw new Error('live snapshot unavailable (老后端 404)')
      return g.live || []
    }`,
}

const bundled = await build({
  stdin: {
    contents: `export {
      isUnresolvedInterruptsError, humanizeFailure, UNRESOLVED_HINT, STALE_ID_HINT,
      pendingInterruptIds, releaseInterrupts, releasePendingInterrupts, resumeCoveringAll,
      parseMissingInterruptIds, parseUnknownInterruptIds, parseExpectedInterruptIds, probePendingInterruptIds, submitResumeCoveringAll,
    } from '@/api/interruptRelease';
    export { isTransportErrorText, transportRetryHintHTML } from '@/utils/analysis/transportError';`,
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  platform: 'browser',
  format: 'esm',
  write: false,
  define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [{
    name: 'test-alias',
    setup(api) {
      api.onResolve({ filter: /^@\// }, (a) => (mocks[a.path]
        ? { path: a.path, namespace: 'mock' }
        : { path: path.join(root, 'src', a.path.slice(2)) + '.ts' }))
      api.onLoad({ filter: /.*/, namespace: 'mock' }, (a) => ({ contents: mocks[a.path], loader: 'js' }))
    },
  }],
})
const mod = await import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].text).toString('base64'))

test('reasoning_content 400 不被当作临时断流，不承诺继续任务即可恢复', () => {
  const error = 'HTTP transport error during streaming: HTTP request failed with status 400 | The `reasoning_content` in the thinking mode must be passed back to the API.'
  assert.equal(mod.isTransportErrorText(error), false)
  const shown = mod.humanizeFailure(error)
  assert.match(shown, /缺少必须回传的思考内容/)
  assert.match(shown, /平台维护者/)
  assert.match(shown, /status 400/)
  assert.doesNotMatch(mod.transportRetryHintHTML(error), /就会从断点/)
  assert.equal(mod.isTransportErrorText('HTTP transport error during streaming: HTTP 503'), true)
})

const env = (over = {}) => {
  globalThis.__ir = {
    calls: [], forms: [], formsError: false, live: [], liveError: false, fail: false, ...over,
  }
  return globalThis.__ir
}
const registered = (toolCallId, runId = 'run-1') => ({
  id: 'reply:' + toolCallId,
  toolCallId,
  metadata: { toolName: 'ui_form_advanced', runId },
})

/* ── 判据 ───────────────────────────────────────────────────────────────── */

test('认得出「未决中断」的三种报错形状（第三种曾是漏网的）', () => {
  assert.equal(mod.isUnresolvedInterruptsError(
    'Thread has unresolved interrupts; RunAgentInput.resume must address all of them'), true)
  assert.equal(mod.isUnresolvedInterruptsError(
    'RunAgentInput.resume does not match any open interrupt'), true)
  assert.equal(mod.isUnresolvedInterruptsError(
    'RunAgentInput.resume must cover all open interrupts. missing=[reply:a], unknown=[]'), true,
  '2026-10-14 用户报的就是这一种：必须认出来，否则兜底清理永不触发')
  assert.equal(mod.isUnresolvedInterruptsError(
    'Invalid tool result IDs: [call_91624b56]. Expected: [call_c6dfbff1]'), true,
  '2026-10-22 实测第四种：ReActAgent 的 tool_result 配对校验，旧正则全认不出')
  assert.equal(mod.isUnresolvedInterruptsError('该会话有正在执行的任务'), false)
  assert.equal(mod.isUnresolvedInterruptsError(''), false)
})

test('从 `Invalid tool result IDs` 里捞出线程在等的 id', () => {
  assert.deepEqual(
    mod.parseExpectedInterruptIds('Invalid tool result IDs: [call_91624b56]. Expected: [call_c6dfbff1]'),
    ['call_c6dfbff1'],
  )
  assert.deepEqual(
    mod.parseExpectedInterruptIds("Invalid tool result IDs: [a]. Expected: ['call_x', \"call_y\"]"),
    ['call_x', 'call_y'],
    '引号要剥掉',
  )
  assert.deepEqual(mod.parseExpectedInterruptIds('模型崩了'), [])
})

test('英文原文换成有出路的中文说法，别的错误原样带出', () => {
  const zh = mod.humanizeFailure('Thread has unresolved interrupts; RunAgentInput.resume must address all of them')
  assert.equal(zh, mod.UNRESOLVED_HINT)
  assert.ok(/右栏/.test(zh), '要告诉用户去哪儿处理')
  assert.equal(mod.humanizeFailure('等待超过 8 分钟仍没有完整结果，已放弃等待'), '等待超过 8 分钟仍没有完整结果，已放弃等待')
  assert.equal(mod.humanizeFailure(''), '')
  const transport = mod.humanizeFailure(
    'HTTP transport error during streaming: SSE/NDJSON stream failed: java.io.IOException: RST_STREAM received')
  assert.match(transport, /继续任务/, '模型流中断要告诉用户输入「继续任务」接着做')
  assert.match(transport, /确认卡/, '有 HITL 闸门时要先让用户提交或取消，不能直接发「继续任务」')
  assert.match(transport, /RST_STREAM/, '原始错误保留，便于排查')
})

test('提交时带上线程上全部未决：答的那条 resolved，其余 cancelled', () => {
  const got = mod.resumeCoveringAll('reply:a', ['reply:a', 'reply:b'], { output: '{"decision":"通过"}' })
  assert.equal(got.length, 2)
  const a = got.find((r) => r.interruptId === 'reply:a')
  const b = got.find((r) => r.interruptId === 'reply:b')
  assert.equal(a.status, 'resolved')
  assert.deepEqual(a.payload, { output: '{"decision":"通过"}' })
  assert.equal(b.status, 'cancelled', '没有卡片可填的那条不能假装答了')
})

test('线程上只有自己那一条时，resume 只发一条（不多发）', () => {
  const got = mod.resumeCoveringAll('reply:a', ['reply:a'], { output: '{}' })
  assert.equal(got.length, 1)
  assert.equal(got[0].status, 'resolved')
})

test('要答的那条不在登记表里也照样发；重复 id 去重', () => {
  const got = mod.resumeCoveringAll('reply:x', ['reply:a', 'reply:a', 'reply:x'], { output: '{}' })
  assert.deepEqual(got.map((r) => r.interruptId).sort(), ['reply:a', 'reply:x'])
  assert.equal(got.find((r) => r.interruptId === 'reply:x').status, 'resolved')
})

test('取消一条中断：发出去的是 cancelled + approved:false', async () => {
  const g = env()
  const ok = await mod.releaseInterrupts('agent', 'main-1', 'run-9', ['reply:a', 'reply:b'])
  assert.equal(ok, true)
  assert.equal(g.calls.length, 1)
  const input = g.calls[0].input
  assert.equal(input.threadId, 'main-1')
  assert.equal(input.runId, 'run-9', 'runId 要原样透传（后端认这一对）')
  assert.deepEqual(input.resume.map((r) => r.interruptId), ['reply:a', 'reply:b'])
  for (const r of input.resume) {
    assert.equal(r.status, 'cancelled')
    assert.deepEqual(r.payload, { approved: false })
  }
})

test('没有中断 / 没有会话 时不发请求', async () => {
  const g = env()
  assert.equal(await mod.releaseInterrupts('agent', 'main-1', 'run-1', []), false)
  assert.equal(await mod.releaseInterrupts('agent', '', 'run-1', ['reply:a']), false)
  assert.equal(g.calls.length, 0)
})

test('清理失败不抛错（自愈路径不能把正常流程拖下水）', async () => {
  env({ fail: true })
  assert.equal(await mod.releaseInterrupts('agent', 'main-1', 'run-1', ['reply:a']), false)
})

test('登记表拿不到 → 空数组（不炸）', async () => {
  env({ formsError: true })
  assert.deepEqual(await mod.pendingInterruptIds('agent', 'main-1'), [])
  assert.equal(await mod.releasePendingInterrupts('agent', 'main-1'), 0)
})

test('登记表没有条目 → 一条请求都不发', async () => {
  const g = env({ forms: [] })
  assert.equal(await mod.releasePendingInterrupts('agent', 'main-1'), 0)
  assert.equal(g.calls.length, 0)
})

test('登记表还有未决 → 查回来一并取消（这是「会话中毒」的自救）', async () => {
  const g = env({ forms: [registered('t1'), registered('t2')] })
  const n = await mod.releasePendingInterrupts('agent', 'main-1', 'run-1')
  assert.equal(n, 2)
  assert.equal(g.calls.length, 1)
  assert.deepEqual(g.calls[0].input.resume.map((r) => `${r.interruptId}:${r.status}`),
    ['reply:t1:cancelled', 'reply:t2:cancelled'])
})

/* ── 枚举源：框架权威快照（/interrupts）与登记表取并集 ───────────────────── */

test('只有框架快照有（登记表为空）→ 仍能解锁（这正是 2026-10-12 那条漏网的）', async () => {
  const g = env({ forms: [], live: ['reply:perm-1'] })
  assert.deepEqual(await mod.pendingInterruptIds('agent', 'main-1'), ['reply:perm-1'])
  assert.equal(await mod.releasePendingInterrupts('agent', 'main-1', 'run-1'), 1)
  assert.deepEqual(g.calls[0].input.resume.map((r) => `${r.interruptId}:${r.status}`),
    ['reply:perm-1:cancelled'])
})

test('两个源取并集且去重（同一条两处都有）', async () => {
  env({ forms: [registered('t1')], live: ['reply:t1', 'reply:t9'] })
  assert.deepEqual(await mod.pendingInterruptIds('agent', 'main-1'), ['reply:t1', 'reply:t9'])
})

test('老后端没有 /interrupts（404）→ 回落登记表，不炸', async () => {
  const g = env({ forms: [registered('t1')], liveError: true })
  assert.deepEqual(await mod.pendingInterruptIds('agent', 'main-1'), ['reply:t1'])
  assert.equal(await mod.releasePendingInterrupts('agent', 'main-1', 'run-1'), 1)
  assert.equal(g.calls.length, 1)
})

test('登记表坏了但快照好 → 只靠快照解锁', async () => {
  env({ formsError: true, live: ['reply:t7'] })
  assert.deepEqual(await mod.pendingInterruptIds('agent', 'main-1'), ['reply:t7'])
})

test('两个源都拿不到 → 空数组（自愈路径不做事）', async () => {
  env({ formsError: true, liveError: true })
  assert.deepEqual(await mod.pendingInterruptIds('agent', 'main-1'), [])
  assert.equal(await mod.releasePendingInterrupts('agent', 'main-1'), 0)
})

/* ── 2026-10-14：提交 resume 的「全量覆盖 + 从报错里补 missing」────────────────
   现场：会话 owner 是 A 账号，却用 B 账号操作 —— `/interrupts` 被归属校验挡成 404、
   `/form-interrupts` 静默返回空数组 ⇒ 前端只凑出 1 条 resume ⇒ 框架
   `must cover all open interrupts` 整体拒绝，且三条未决一条都消费不掉（死锁）。
   ────────────────────────────────────────────────────────────────────────── */

test('从框架报错里捞出 missing 列表（跨账号时唯一的解药）', () => {
  const err = 'RunAgentInput.resume must cover all open interrupts. missing=[reply:a, reply:b], unknown=[]'
  assert.deepEqual(mod.parseMissingInterruptIds(err), ['reply:a', 'reply:b'])
  assert.deepEqual(mod.parseMissingInterruptIds('missing=[id1], unknown=[id2]'), ['id1'])
  assert.deepEqual(mod.parseMissingInterruptIds('missing=[], unknown=[]'), [])
  assert.deepEqual(mod.parseMissingInterruptIds('Thread has unresolved interrupts'), [])
  assert.deepEqual(mod.parseMissingInterruptIds(''), [])
})

test('探测结果带「来源失联」标记 —— 两个源都坏就是 degraded', async () => {
  env({ formsError: true, liveError: true })
  const probe = await mod.probePendingInterruptIds('agent', 'main-1')
  assert.deepEqual(probe.ids, [])
  assert.equal(probe.degraded, true)
})

test('来源正常 → degraded=false（别把「真的没有」误报成查不到）', async () => {
  env({ forms: [registered('t1')] })
  const probe = await mod.probePendingInterruptIds('agent', 'main-1')
  assert.deepEqual(probe.ids, ['reply:t1'])
  assert.equal(probe.degraded, false)
})

test('查得到全量 → 一轮发到位，不补发', async () => {
  const g = env({ forms: [registered('other')], live: ['reply:other'] })
  const attempt = await mod.submitResumeCoveringAll({
    agentId: 'agent', threadId: 'main-1', runId: 'run-1',
    answerId: 'reply:mine', payload: { output: '{}' }, onEvent: () => {},
  })
  assert.equal(attempt.error, '')
  assert.equal(attempt.repaired, false)
  assert.equal(attempt.degraded, false)
  assert.equal(g.calls.length, 1)
  assert.deepEqual(g.calls[0].input.resume.map((r) => `${r.interruptId}:${r.status}`),
    ['reply:other:cancelled', 'reply:mine:resolved'])
})

test('查不到全量被拒 → 从报错补齐 missing 重发，一次即通过', async () => {
  const g = env({
    formsError: true, liveError: true,
    streamRounds: [
      [{ type: 'RUN_ERROR', message: 'RunAgentInput.resume must cover all open interrupts. missing=[reply:o1, reply:o2], unknown=[]' }],
      [{ type: 'TEXT_MESSAGE_CONTENT', delta: '好了' }],
    ],
  })
  const seen = []
  const attempt = await mod.submitResumeCoveringAll({
    agentId: 'agent', threadId: 'main-1', runId: 'run-1',
    answerId: 'reply:mine', payload: { output: '{}' },
    onEvent: (ev) => seen.push(ev),
  })
  assert.equal(attempt.error, '')
  assert.equal(attempt.repaired, true, '是靠补 missing 才过的')
  assert.equal(attempt.degraded, true, '两个来源都失联要如实标出来')
  assert.equal(g.calls.length, 2)
  assert.deepEqual(g.calls[0].input.resume.map((r) => r.interruptId), ['reply:mine'])
  assert.deepEqual(
    g.calls[1].input.resume.map((r) => `${r.interruptId}:${r.status}`),
    ['reply:o1:cancelled', 'reply:o2:cancelled', 'reply:mine:resolved'],
    '补进来的那些没有卡片可填，一律 cancelled',
  )
  assert.deepEqual(seen.map((e) => e.type), ['TEXT_MESSAGE_CONTENT'], '被拒那一轮的错误事件不能外抛')
})

test('补过仍失败 → 错误事件照旧交给调用方（语义等同「一次就失败」）', async () => {
  const g = env({
    formsError: true, liveError: true,
    streamRounds: [
      [{ type: 'RUN_ERROR', message: 'RunAgentInput.resume must cover all open interrupts. missing=[reply:a], unknown=[]' }],
      [{ type: 'RUN_ERROR', message: '模型崩了' }],
    ],
  })
  const seen = []
  const attempt = await mod.submitResumeCoveringAll({
    agentId: 'agent', threadId: 'main-1', runId: 'run-1',
    answerId: 'reply:mine', payload: { output: '{}' },
    onEvent: (ev) => seen.push(ev),
  })
  assert.equal(attempt.error, '模型崩了')
  assert.equal(g.calls.length, 2)
  assert.equal(seen.length, 1, '只有最终失败那次的事件才交出去')
})

test('非「集合不匹配」的错误不浪费重试', async () => {
  const g = env({
    forms: [registered('other')],
    streamRounds: [[{ type: 'RUN_ERROR', message: '模型崩了' }]],
  })
  const attempt = await mod.submitResumeCoveringAll({
    agentId: 'agent', threadId: 'main-1', runId: 'run-1',
    answerId: 'reply:mine', payload: { output: '{}' }, onEvent: () => {},
  })
  assert.equal(attempt.error, '模型崩了')
  assert.equal(g.calls.length, 1, '补了也没用，不该再发')
})

/* ── 第四种形状：卡片上的 id 陈旧（2026-10-22 用户截图） ─────────────────── */

test('答了陈旧 id → 自动换成线程在等的 id 重发，用户答案不丢', async () => {
  const g = env({
    formsError: true, liveError: true,
    streamRounds: [
      [{ type: 'RUN_ERROR', message: 'Invalid tool result IDs: [call_91624b56]. Expected: [call_c6dfbff1]' }],
      [{ type: 'TEXT_MESSAGE_CONTENT', delta: '好了' }],
    ],
  })
  const attempt = await mod.submitResumeCoveringAll({
    agentId: 'agent', threadId: 'main-1', runId: 'run-1',
    answerId: 'reply:call_91624b56', payload: { output: '{"decision":"通过"}' }, onEvent: () => {},
  })
  assert.equal(attempt.error, '')
  assert.equal(attempt.repaired, true, '是靠换 id 才过的')
  assert.equal(attempt.degraded, true, '两个来源失联要如实标出来')
  assert.equal(g.calls.length, 2)
  assert.deepEqual(g.calls[0].input.resume.map((r) => r.interruptId), ['reply:call_91624b56'])
  assert.deepEqual(
    g.calls[1].input.resume.map((r) => `${r.interruptId}:${r.status}`),
    ['reply:call_c6dfbff1:resolved'],
    'Expected 给的是裸 toolCallId，必须补回 replyId 前缀；状态仍为 resolved',
  )
  assert.equal(g.calls[1].input.resume[0].payload.output, '{"decision":"通过"}', '用户填写不能丢')
})

test('换过 id 仍被拒 → 不再无限重试，最终错误换成「卡片过期」的中文说法', async () => {
  const g = env({
    formsError: true, liveError: true,
    streamRounds: [
      [{ type: 'RUN_ERROR', message: 'Invalid tool result IDs: [call_a]. Expected: [call_b]' }],
      [{ type: 'RUN_ERROR', message: 'Invalid tool result IDs: [call_b]. Expected: [call_c]' }],
      [{ type: 'RUN_ERROR', message: 'Invalid tool result IDs: [call_c]. Expected: [call_d]' }],
    ],
  })
  const attempt = await mod.submitResumeCoveringAll({
    agentId: 'agent', threadId: 'main-1', runId: 'run-1',
    answerId: 'reply:call_a', payload: { output: '{}' }, onEvent: () => {},
  })
  assert.equal(g.calls.length, 3, '最多三轮，不能打爆后端')
  assert.equal(attempt.error, 'Invalid tool result IDs: [call_c]. Expected: [call_d]')
  assert.equal(mod.humanizeFailure(attempt.error), mod.STALE_ID_HINT)
  assert.ok(/刷新/.test(mod.STALE_ID_HINT), '要给出可操作的下一条')
})

test('Expected 有多条又对不上 → 不硬换（宁可失败也不答到别的确认上）', async () => {
  const g = env({
    formsError: true, liveError: true,
    streamRounds: [[{ type: 'RUN_ERROR', message: 'Invalid tool result IDs: [call_a]. Expected: [call_b, call_c]' }]],
  })
  const attempt = await mod.submitResumeCoveringAll({
    agentId: 'agent', threadId: 'main-1', runId: 'run-1',
    answerId: 'reply:call_a', payload: { output: '{}' }, onEvent: () => {},
  })
  assert.equal(g.calls.length, 1, '判不出该答哪条就不发')
  assert.match(attempt.error, /Invalid tool result IDs/)
})

/* ── 2026-10-30：闸门提交撞「会话正忙（409）」要排队，不能把失败甩给用户 ───── */

test('会话忙 → 等空闲后自动补发，最终成功（用户不用再点一次）', async () => {
  const g = env({
    streamRounds: [
      [{ type: 'RUN_ERROR', message: '该会话有正在执行的任务，请等待其完成后再试' }],
      [{ type: 'RUN_STARTED', threadId: 'main-1', runId: 'run-1' },
        { type: 'TEXT_MESSAGE_CONTENT', delta: '好' }],
    ],
  })
  const waits = []
  const seen = []
  const attempt = await mod.submitResumeCoveringAll({
    agentId: 'agent', threadId: 'main-1', runId: 'run-1',
    answerId: 'reply:mine', payload: { output: '{}' },
    onEvent: (ev) => seen.push(ev),
    waitForIdle: async (deadline) => {
      waits.push(deadline)
      return true
    },
  })
  assert.equal(attempt.error, '')
  assert.equal(waits.length, 1, '撞一次忙就排一次队')
  assert.ok(waits[0] > Date.now() - 60_000, '排队必须有截止时刻，不能无限等')
  assert.equal(g.calls.length, 2, '排队结束后必须真的补发')
  assert.deepEqual(
    g.calls[1].input.resume.map((r) => `${r.interruptId}:${r.status}`),
    ['reply:mine:resolved'],
  )
  assert.deepEqual(
    seen.map((e) => e.type), ['RUN_STARTED', 'TEXT_MESSAGE_CONTENT'],
    '被拒那一轮的错误事件不能外抛（否则调用方当场判失败）',
  )
})

test('排队等到上限仍忙 → 如实报错，错误事件只交一次', async () => {
  const g = env({
    streamRounds: [[{ type: 'RUN_ERROR', message: '该会话有正在执行的任务，请等待其完成后再试' }]],
  })
  const seen = []
  const attempt = await mod.submitResumeCoveringAll({
    agentId: 'agent', threadId: 'main-1', runId: 'run-1',
    answerId: 'reply:mine', payload: { output: '{}' },
    onEvent: (ev) => seen.push(ev),
    waitForIdle: async () => false,
  })
  assert.match(attempt.error, /该会话有正在执行的任务/)
  assert.equal(g.calls.length, 1)
  assert.equal(seen.length, 1, '最终失败那次的事件要交给调用方')
})

test('调用方没给排队能力时保持旧行为：一次被拒即返回', async () => {
  const g = env({
    streamRounds: [[{ type: 'RUN_ERROR', message: '该会话有正在执行的任务，请等待其完成后再试' }]],
  })
  const attempt = await mod.submitResumeCoveringAll({
    agentId: 'agent', threadId: 'main-1', runId: 'run-1',
    answerId: 'reply:mine', payload: { output: '{}' }, onEvent: () => {},
  })
  assert.match(attempt.error, /该会话有正在执行的任务/)
  assert.equal(g.calls.length, 1)
})

test('BUG-015：普通表单闸门撞 HTTP 409 异常时排队等待空闲后自动补发', async () => {
  const g = env({
    httpErrors: ['该会话有正在执行的任务，请等待其完成后再试'],
    streamRounds: [
      [],
      [{ type: 'RUN_STARTED', threadId: 'main-1', runId: 'run-1' }, { type: 'TEXT_MESSAGE_CONTENT', delta: '续跑成功' }],
    ],
  })
  const waits = []
  const attempt = await mod.submitResumeCoveringAll({
    agentId: 'agent', threadId: 'main-1', runId: 'run-1',
    answerId: 'reply:mine', payload: { output: '{}' },
    onEvent: () => {},
    waitForIdle: async (deadline) => { waits.push(deadline); return true },
  })
  assert.equal(attempt.error, '')
  assert.equal(waits.length, 1)
  assert.equal(g.calls.length, 2)
})

test('BUG-015：补齐 missing 时保留第 0 轮已知活中断，不丢失已探测项', async () => {
  const g = env({
    forms: [registered('o1')],
    streamRounds: [
      [{ type: 'RUN_ERROR', message: 'RunAgentInput.resume must cover all open interrupts. missing=[reply:o2], unknown=[]' }],
      [{ type: 'TEXT_MESSAGE_CONTENT', delta: '好了' }],
    ],
  })
  const attempt = await mod.submitResumeCoveringAll({
    agentId: 'agent', threadId: 'main-1', runId: 'run-1',
    answerId: 'reply:mine', payload: { output: '{}' },
    onEvent: () => {},
  })
  assert.equal(attempt.error, '')
  assert.equal(g.calls.length, 2)
  assert.deepEqual(
    g.calls[1].input.resume.map((r) => `${r.interruptId}:${r.status}`).sort(),
    ['reply:mine:resolved', 'reply:o1:cancelled', 'reply:o2:cancelled'],
  )
})

test('BUG-015：报错带 unknown=[...] 时自动剔除陈旧中断并重发', async () => {
  const g = env({
    forms: [registered('stale'), registered('alive')],
    streamRounds: [
      [{ type: 'RUN_ERROR', message: 'RunAgentInput.resume must cover all open interrupts. missing=[], unknown=[reply:stale]' }],
      [{ type: 'TEXT_MESSAGE_CONTENT', delta: '好了' }],
    ],
  })
  const attempt = await mod.submitResumeCoveringAll({
    agentId: 'agent', threadId: 'main-1', runId: 'run-1',
    answerId: 'reply:mine', payload: { output: '{}' },
    onEvent: () => {},
  })
  assert.equal(attempt.error, '')
  assert.equal(g.calls.length, 2)
  assert.deepEqual(
    g.calls[1].input.resume.map((r) => `${r.interruptId}:${r.status}`).sort(),
    ['reply:alive:cancelled', 'reply:mine:resolved'],
  )
})

test('BUG-015：answerId 在 unknown 中且 missing 给出新 id 时自动换绑重发', async () => {
  const g = env({
    formsError: true, liveError: true,
    streamRounds: [
      [{ type: 'RUN_ERROR', message: 'RunAgentInput.resume must cover all open interrupts. missing=[reply:new_call], unknown=[reply:old_call]' }],
      [{ type: 'TEXT_MESSAGE_CONTENT', delta: '好了' }],
    ],
  })
  const attempt = await mod.submitResumeCoveringAll({
    agentId: 'agent', threadId: 'main-1', runId: 'run-1',
    answerId: 'reply:old_call', payload: { output: '{"k":"v"}' },
    onEvent: () => {},
  })
  assert.equal(attempt.error, '')
  assert.equal(g.calls.length, 2)
  assert.deepEqual(g.calls[1].input.resume, [
    { interruptId: 'reply:new_call', status: 'resolved', payload: { output: '{"k":"v"}' } },
  ])
})

const approvalStart = (runId = 'approval-run', interruptId = 'reply:plan-call', approved = true) => ({
  type: 'RUN_STARTED', runId,
  input: { resume: [{ interruptId, status: 'resolved', payload: { approved } }] },
})
const approvalResult = (toolCallId = 'plan-call', content = 'Plan approved. You are now in BUILD mode.') => ({
  type: 'TOOL_CALL_RESULT', toolCallId, content,
})
const approvalPage = events => ({ nextAfterSequence: 100 + events.length,
  events: events.map((payload, i) => ({ eventSequence: 101 + i, runId: payload.runId, payload })) })
const approvalOptions = (onAccepted = () => {}) => ({
  agentId: 'agent', threadId: 'main-approval', runId: 'approval-run',
  answerId: 'reply:plan-call', payload: { approved: true }, onEvent: () => {}, onAccepted,
})
const shortReceiptTimers = async work => {
  const original = globalThis.setTimeout
  globalThis.setTimeout = (callback, delay, ...args) => original(callback,
    delay === 20_000 ? 50 : delay === 2000 ? 1 : delay, ...args)
  try { await work() } finally { globalThis.setTimeout = original }
}

test('计划审批 RUN_STARTED 后紧接契约拒绝不能误报受理', async () => {
  env({ streamRounds: [[approvalStart(), { type: 'RUN_ERROR', message: 'resume does not match any open interrupt' }]] })
  let accepted = 0
  const result = await mod.submitResumeCoveringAll(approvalOptions(() => accepted++))
  assert.match(result.error, /does not match/)
  assert.equal(accepted, 0)
})

test('计划审批只接受对应工具的真实批准或拒绝结果', async () => {
  for (const approved of [true, false]) {
    const content = approved ? 'Plan approved. You are now in BUILD mode.' : 'Permission denied by user'
    env({ streamRounds: [[approvalStart('approval-run', 'reply:plan-call', approved), approvalResult('plan-call', content)]] })
    let accepted = 0
    const result = await mod.submitResumeCoveringAll({ ...approvalOptions(() => accepted++), payload: { approved } })
    assert.equal(result.error, '')
    assert.equal(accepted, 1)
  }
})

test('审批 SSE 响应延迟超过回执期限时用持久结果受理，保留原流且不重复输出', async () => {
  await shortReceiptTimers(async () => {
    let release
    let aborted = false
    let accepted = 0
    const seen = []
    const g = env({ watermark: { latest: true, nextAfterSequence: 100 },
      runTransport: signal => new Promise((resolve, reject) => {
        release = () => resolve({ ok: true })
        signal.addEventListener('abort', () => { aborted = true; reject(new DOMException('aborted', 'AbortError')) }, { once: true })
      }),
      eventPage: after => g.calls.length && after === 100
        ? approvalPage([approvalStart(), approvalResult()])
        : { events: [], nextAfterSequence: after },
      streamRounds: [[approvalStart(), approvalResult(), { type: 'TEXT_MESSAGE_CONTENT', delta: '真实流输出' }]],
    })
    const work = mod.submitResumeCoveringAll({ ...approvalOptions(() => accepted++), onEvent: event => seen.push(event) })
    await new Promise(resolve => setTimeout(resolve, 80))
    assert.equal(accepted, 1)
    assert.equal(aborted, false)
    assert.deepEqual(seen, [], '落库核对只确认受理，正文仍由原流消费')
    const reads = g.eventReads
    await new Promise(resolve => setTimeout(resolve, 5))
    assert.equal(g.eventReads, reads, '受理后停止核对轮询')
    release()
    assert.equal((await work).error, '')
    assert.equal(accepted, 1)
    assert.deepEqual(seen.map(event => event.type), ['RUN_STARTED', 'TOOL_CALL_RESULT', 'TEXT_MESSAGE_CONTENT'])
    assert.equal(g.calls.length, 1)
  })
})

test('审批持久核对排除历史、其他轮次、其他中断、不同决定和未执行的先导事件', async () => {
  await shortReceiptTimers(async () => {
    const cases = [
      approvalPage([approvalStart('old-run'), approvalResult()]),
      approvalPage([approvalStart('approval-run', 'reply:other-call'), approvalResult()]),
      approvalPage([approvalStart('approval-run', 'reply:plan-call', false), approvalResult()]),
      approvalPage([approvalStart(), approvalResult('other-call')]),
      approvalPage([approvalStart(), { type: 'RUN_ERROR', message: 'invalid resume' }, approvalResult()]),
      approvalPage([approvalStart()]),
      { nextAfterSequence: 100, events: [
        { eventSequence: 99, payload: approvalStart() }, { eventSequence: 100, payload: approvalResult() },
      ] },
    ]
    for (const page of cases) {
      let accepted = 0
      env({ watermark: { latest: true, nextAfterSequence: 100 },
        runTransport: signal => new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true })
        }), eventPage: () => page,
      })
      const result = await mod.submitResumeCoveringAll(approvalOptions(() => accepted++))
      assert.match(result.error, /没有收到审批受理回执/)
      assert.equal(accepted, 0)
    }
  })
})

test('审批取消时中止持久读取，延迟结果不能在取消后受理', async () => {
  const controller = new AbortController()
  let accepted = 0
  let readSignal
  let finishRead
  const g = env({ watermark: { latest: true, nextAfterSequence: 100 },
    eventPage: (_after, signal) => new Promise(resolve => { readSignal = signal; finishRead = resolve }),
    runTransport: signal => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true })
    }),
  })
  const work = mod.submitResumeCoveringAll({ ...approvalOptions(() => accepted++), signal: controller.signal })
  await new Promise(resolve => setTimeout(resolve, 5))
  controller.abort()
  await work
  assert.equal(readSignal.aborted, true)
  finishRead(approvalPage([approvalStart(), approvalResult()]))
  await new Promise(resolve => setTimeout(resolve, 5))
  assert.equal(accepted, 0)
  assert.equal(g.calls.length, 1)
})

test('已确认审批后网络断连交回会话跟随，运行错误仍如实保留', async () => {
  let accepted = 0
  env({ parseTransport(onEvent) {
    onEvent(approvalStart())
    onEvent(approvalResult())
    throw new TypeError('Failed to fetch')
  } })
  const disconnected = await mod.submitResumeCoveringAll(approvalOptions(() => accepted++))
  assert.equal(accepted, 1)
  assert.equal(disconnected.error, '')
  env({ streamRounds: [[approvalStart(), approvalResult(), { type: 'RUN_ERROR', message: '模型执行失败' }]] })
  const failed = await mod.submitResumeCoveringAll(approvalOptions())
  assert.equal(failed.error, '模型执行失败')
})
