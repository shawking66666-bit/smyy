/**
 * 工作台智能体状态机（stores/workbenchAgent）的窄测试。
 *
 * 只验状态机本身：迁移表、聚合优先级、取消处理器、恢复/自动归零。
 * 三条通道的接线由 build + 手动验收覆盖（它们都依赖真实 SSE / 后端）。
 *
 * 通过 esbuild 把 TS 模块打成 ESM，并把 `vue` 换成一个恒等 reactive，
 * 这样不需要浏览器环境也能断言状态。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const root = path.resolve(import.meta.dirname, '..')

const bundled = await build({
  stdin: {
    contents: `export * from '@/stores/workbenchAgent'`,
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  platform: 'browser',
  format: 'esm',
  write: false,
  define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [
    {
      name: 'agent-state-alias',
      setup(api) {
        api.onResolve({ filter: /^vue$/ }, () => ({ path: 'vue', namespace: 'mock' }))
        api.onResolve({ filter: /^@\// }, (a) => ({
          path: path.join(root, 'src', a.path.slice(2)) + '.ts',
        }))
        api.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({
          contents: `export const reactive = (x) => x`,
          loader: 'js',
        }))
      },
    },
  ],
})

const M = await import(
  'data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].text).toString('base64')
)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function runOf(id) {
  return M.peekAgentRuns().find((r) => r.id === id)
}

function fresh() {
  M.setAgentCancelHandler(null)
  M.agentClearAll()
  M.agentClearHistory?.()
  M.setAgentHoldTimings({ completed: 60_000, failed: 60_000, idle: 60_000, skip: 20 })
}

test('九态主链：连接中 → 思考中 → 等待确认 → 连接中 → 后台运行 → 完成', () => {
  fresh()
  M.agentConnect('analysis', { label: '题目分析', detail: '准备' })
  assert.equal(M.agentMonitor.state, 'connecting')
  assert.equal(M.agentMonitor.label, '连接中')

  M.agentStreamEvent('analysis', { type: 'RUN_STARTED' })
  assert.equal(M.agentMonitor.state, 'thinking')
  assert.equal(M.agentMonitor.label, '思考中')

  M.agentWaiting('analysis', '等待你确认：分析')
  assert.equal(M.agentMonitor.state, 'waiting')
  assert.equal(M.agentMonitor.label, '等待用户确认')

  M.agentResumed('analysis')
  assert.equal(M.agentMonitor.state, 'connecting')

  M.agentBackground('analysis', '后台等产物')
  assert.equal(M.agentMonitor.state, 'background')
  assert.equal(M.agentMonitor.label, '后台运行')

  M.agentDone('analysis', '分析完成')
  assert.equal(M.agentMonitor.state, 'completed')
  assert.equal(M.agentMonitor.label, '完成')
})

test('失败与取消中：取消期间通道再报 failed 一律忽略', () => {
  fresh()
  M.agentConnect('code:1', { qi: 1 })
  M.agentCancelling('code:1', '正在取消')
  assert.equal(M.agentMonitor.state, 'cancelling')
  M.agentFailed('code:1', 'abort')
  assert.equal(runOf('code:1').state, 'cancelling', '取消中不能被 failed 覆盖')
  M.agentCancelled('code:1', '已取消')
  assert.equal(runOf('code:1').state, 'idle')

  M.agentConnect('analysis')
  M.agentFailed('analysis', '模型超时')
  assert.equal(M.agentMonitor.state, 'failed')
  assert.equal(M.agentMonitor.detail, '模型超时')
})

test('聚合优先级：取消中 > 等待确认 > 思考中 > 连接中 > 后台运行 > 恢复中', async () => {
  fresh()
  M.agentConnect('animation')
  M.agentRecover('code:0', { qi: 0 })
  assert.equal(M.agentMonitor.state, 'connecting')

  M.agentStreamEvent('animation', { type: 'RUN_STARTED' })
  assert.equal(M.agentMonitor.state, 'thinking')

  M.agentWaiting('analysis', '确认')
  assert.equal(M.agentMonitor.state, 'waiting')

  M.agentCancelling('code:0', '取消')
  assert.equal(M.agentMonitor.state, 'cancelling')

  M.agentCancelled('code:0')
  M.agentDone('analysis')
  assert.equal(M.agentMonitor.state, 'thinking', '已完成不压过仍在思考的通道')

  M.agentBackground('animation', '后台')
  assert.equal(M.agentMonitor.state, 'background')
})

test('多通道同时活动时说明里带上并行通道', () => {
  fresh()
  M.agentConnect('analysis')
  M.agentConnect('animation')
  M.agentStreamEvent('analysis', { type: 'RUN_STARTED' })
  M.agentStreamEvent('animation', { type: 'RUN_STARTED' })
  assert.equal(M.agentMonitor.state, 'thinking')
  assert.match(M.agentMonitor.detail, /同时进行/)
})

test('取消处理器：置取消中、调处理器、收尾回空闲', async () => {
  fresh()
  let seen = ''
  M.setAgentCancelHandler(async (run) => {
    seen = run.state
    await sleep(5)
  })
  M.agentConnect('animation')
  assert.equal(M.canCancelAgentRun(runOf('animation')), true)

  const p = M.cancelAgentRun('animation')
  assert.equal(M.agentMonitor.state, 'cancelling')
  await p
  assert.equal(seen, 'cancelling')
  assert.equal(runOf('animation').state, 'idle')
  assert.equal(M.agentMonitor.state, 'idle')
})

test('取消处理器抛错 → 取消中落成失败并保留原因', async () => {
  fresh()
  M.setAgentCancelHandler(() => {
    throw new Error('后端中断失败')
  })
  M.agentConnect('chat')
  await M.cancelAgentRun('chat')
  assert.equal(runOf('chat').state, 'failed')
  assert.match(runOf('chat').detail, /后端中断失败/)
})

test('恢复中：命中转完成，未命中静默归零', () => {
  fresh()
  M.agentRecover('animation', { detail: '正在接回动画' })
  assert.equal(M.agentMonitor.state, 'recovering')
  assert.equal(M.agentMonitor.label, '恢复中')
  M.agentDone('animation', '已接回')
  assert.equal(M.agentMonitor.state, 'completed')

  fresh()
  M.agentRecover('analysis')
  M.agentRecoverMiss('analysis')
  assert.equal(runOf('analysis').state, 'idle')
  assert.equal(M.agentMonitor.state, 'idle')
})

test('跳过等待：先取消中，短延时后回空闲', async () => {
  fresh()
  M.setAgentHoldTimings({ skip: 15 })
  M.agentConnect('code:2', { qi: 2 })
  M.agentSkip('code:2', '已跳过等待')
  assert.equal(M.agentMonitor.state, 'cancelling')
  await sleep(35)
  assert.equal(runOf('code:2').state, 'idle')
})

test('结束态自动回到空闲，并保留最近变化', async () => {
  fresh()
  M.setAgentHoldTimings({ completed: 10, idle: 60_000, failed: 60_000, skip: 10 })
  M.agentConnect('analysis')
  M.agentDone('analysis', '完成')
  assert.equal(M.agentMonitor.state, 'completed')
  await sleep(30)
  assert.equal(M.agentMonitor.state, 'idle')
  assert.ok(M.agentHistory.some((h) => h.to === 'completed'))
  M.setAgentHoldTimings({ completed: 60_000 })
})

test('终态不再被普通事件拉回活动态', () => {
  fresh()
  M.agentConnect('analysis')
  M.agentDone('analysis')
  assert.equal(runOf('analysis').state, 'completed')
  M.agentStreamEvent('analysis', { type: 'TOOL_CALL_START' })
  assert.equal(runOf('analysis').state, 'completed')
})

test('活动量：无权威进度时按事件累计，权威进度覆盖并去重', async () => {
  fresh()
  M.agentConnect('chat')
  M.agentStreamEvent('chat', { type: 'RUN_STARTED' })
  M.agentStreamEvent('chat', { type: 'THINKING_BLOCK_START', blockId: 't1' })
  M.agentStreamEvent('chat', { type: 'TEXT_MESSAGE_CONTENT', delta: '你好' })
  M.agentStreamEvent('chat', { type: 'TOOL_CALL_START', toolName: 'read_file' })
  await sleep(220)
  assert.equal(runOf('chat').textLength, 2)
  assert.equal(runOf('chat').tools, 1)
  assert.equal(runOf('chat').think, 1)
  assert.equal(runOf('chat').lastTool, 'read_file')

  M.agentActivity('chat', { textLength: 10, toolCalls: 3, lastTool: 'write_file' })
  await sleep(220)
  assert.equal(runOf('chat').textLength, 10)
  assert.equal(runOf('chat').tools, 3)
  assert.equal(runOf('chat').lastTool, 'write_file')

  /* 有了权威进度之后，事件流不再自行累加 */
  M.agentStreamEvent('chat', { type: 'TOOL_CALL_START', toolName: 'read_file' })
  await sleep(220)
  assert.equal(runOf('chat').tools, 3)
})

test('paused 态迁移、failed 默认不自动归零且 preserveFailed 保护失败态', async () => {
  M.setAgentCancelHandler(null)
  M.agentClearAll()
  M.agentClearHistory?.()
  /* 默认配置（不调 fresh() 覆盖 failed 时长）：failed=0 不自动回落 */
  M.setAgentHoldTimings({ completed: 60_000, failed: 0, idle: 60_000, skip: 20 })
  M.agentConnect('chat', { label: '代码生成' })
  M.agentPaused('chat', '已打断当前对话')
  assert.equal(M.agentMonitor.state, 'paused')
  assert.equal(M.agentMonitor.label, '已暂停')

  M.agentConnect('analysis')
  M.agentFailed('analysis', '模型服务异常')
  await sleep(30)
  assert.equal(M.agentMonitor.state, 'failed')

  /* preserveFailed 模式下重连不覆盖 failed */
  M.agentRecover('analysis', { preserveFailed: true, detail: '正在重连' })
  assert.equal(runOf('analysis').state, 'failed')
  assert.equal(M.agentMonitor.state, 'failed')

  /* 另一通道 completed 不掩盖 failed */
  M.agentConnect('chat')
  M.agentDone('chat', '聊天完成')
  assert.equal(M.agentMonitor.state, 'failed')

  M.agentDismissTerminal()
  assert.equal(M.agentMonitor.state, 'idle')
})

test('agentClearWaiting 清理残留等待确认态，不误伤排除通道', () => {
  fresh()
  M.agentConnect('analysis', { label: '题目分析' })
  M.agentStreamEvent('analysis', { type: 'RUN_STARTED' })
  M.agentWaiting('chat', '对话有待处理的确认')
  assert.equal(M.agentMonitor.state, 'waiting')

  M.agentClearWaiting('analysis')
  assert.equal(runOf('chat').state, 'idle')
  assert.equal(M.agentMonitor.state, 'thinking')

  M.agentWaiting('analysis', '等待确认')
  M.agentClearWaiting()
  assert.equal(runOf('analysis').state, 'idle')
})