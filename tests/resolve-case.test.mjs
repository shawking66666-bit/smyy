/**
 * resolveCase 题面判定的离线用例（零模型调用、零后端）。
 *
 * 修的是 2026-10-14 用户现场：用题目文件（C题.pdf）开的题，页面一刷新，
 * 附件暂存区（内存态）就空了 —— 题框里只有「C题」两个字，不足 20 字下限，
 * `resolveCase` 返回 null ⇒ 对话区一句话都发不出去，卡上还误导人去查网络。
 *
 * 修复＝把开题那一刻的题目文件名列表持久化进任务仓，刷新后作为第 5 参兜底喂回
 * `resolveCase` —— 同一份文件算出**同一个 caseId**，接得回原会话。
 *
 * 现场铁证：DB `agent_session_extension_entries` 里那条快照
 * `caseId="user-4mbvi2"` ＝ `shortHash('paper:C题.pdf')` —— 本文的回归用例逐字对上。
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import fs from 'node:fs'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const { build } = require(require.resolve('esbuild', { paths: [require.resolve('vite')] }))
const root = path.resolve(import.meta.dirname, '..')

const bundled = await build({
  stdin: {
    contents: `export { resolveCase, resolveCaseIdFor, holdFiles, hasProblemFile } from '@/stores/analysis';
export { beginTask, tasks, currentId } from '@/stores/tasks';`,
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  platform: 'browser',
  format: 'esm',
  write: false,
  /* ⚠ define 的值必须是**字符串字面量**（要带引号）。写成裸 `production`
     会被 esbuild 当标识符展开 ⇒ 运行到读它的模块就 ReferenceError。
     以前没暴露，是因为这条用例的依赖树里没人读 NODE_ENV；拉进任务仓后就有了。 */
  define: { 'process.env.NODE_ENV': JSON.stringify('production'), 'import.meta.env': '{}' },
  plugins: [
    {
      name: 'test-alias',
      setup(api) {
        /* @/config、@/utils/analysis/live 是**目录** —— 不能只拼 .ts，得再试 index.ts */
        api.onResolve({ filter: /^@\// }, (a) => {
          const base = path.join(root, 'src', a.path.slice(2))
          for (const cand of [`${base}.ts`, path.join(base, 'index.ts')]) {
            if (fs.existsSync(cand)) return { path: cand }
          }
          return { path: `${base}.ts` }
        })
      },
    },
  ],
})
const { resolveCase, resolveCaseIdFor, holdFiles, hasProblemFile, beginTask } =
  await import('data:text/javascript;base64,' + Buffer.from(bundled.outputFiles[0].text).toString('base64'))

const TYPED = '某小区建有微网，含光伏与储能，每日需制定 144 个时段的购电计划，请建立优化模型求解。'

test('内置真题：从详情页进 → 用内置题面（2026-C）', () => {
  const c = resolveCase('p3', '随便什么标题', true)
  assert.equal(c?.caseId, '2026-C')
  assert.equal(c?.source, 'builtin')
})

test('用户自己写的题面（≥20 字）→ 用用户文本', () => {
  const c = resolveCase('', TYPED, false)
  assert.equal(c?.source, 'user')
  assert.equal(c?.text, TYPED)
  assert.match(c?.caseId ?? '', /^user-/)
})

test('题面太短又没有题目文件 → null（就该被拦）', () => {
  assert.equal(resolveCase('', 'C题', false), null)
})

/**
 * 「两个来源都空 ⇒ 空 caseId」这一条**必须在任何 holdFiles 之前跑**。
 *
 * 修的是这条用例本身的老问题（2026-10-15 才发现）：它原本在文件末尾，前一条用例
 * 已经往 home 暂存区塞了 `C题.pdf`，而 `resolveCaseIdFor` 内部算的是
 * `!fromDetail && hasProblemFile('home')` —— 只要暂存区里有题目文件，
 * **任何**题名的调用都会从实时那份算出 `user-4mbvi2`，于是那条断言永远不成立。
 * 断言没错，位置错了：它依赖「暂存区是空的」这个前置状态。
 */
test('两个来源都空 → 空 caseId（前置：暂存区与任务仓都还空着）', () => {
  assert.equal(hasProblemFile('home'), false)
  assert.equal(resolveCaseIdFor('', 'C题', false, []), '')
})

test('★回归：只传题目文件（C题.pdf）→ caseId 逐字等于现场快照 user-4mbvi2', () => {
  const f = new File(['x'], 'C题.pdf', { type: 'application/pdf' })
  const r = holdFiles('home', [f], 'problem')
  assert.equal(r.accepted, 1)
  assert.equal(hasProblemFile('home'), true)
  const c = resolveCase('', 'C题', false, true)
  assert.equal(c?.caseId, 'user-4mbvi2')
  assert.equal(c?.text, '')
})

test('★回归：刷新后暂存区丢了 → 文件名兜底算出同一个 caseId（接得回原会话）', () => {
  const c = resolveCase('', 'C题', false, false, ['C题.pdf'])
  assert.equal(c?.caseId, 'user-4mbvi2')
  /* 实时暂存区在场时优先用实时的（两份名单一致 ⇒ caseId 一致） */
  const c2 = resolveCase('', 'C题', false, true, ['C题.pdf'])
  assert.equal(c2?.caseId, 'user-4mbvi2')
})

test('resolveCaseIdFor 透传兜底：开题存证算得准', () => {
  /* ⚠ 这里只断言「传进来的兜底能算出正确 caseId」。别在同一条里断言
     「兜底为空 ⇒ ''」—— 上面那条用例已经往 home 暂存区塞了 C题.pdf，
     实时那份会优先命中，断言必然不成立（原因见上一条用例的注释）。 */
  assert.equal(resolveCaseIdFor('', 'C题', false, ['C题.pdf']), 'user-4mbvi2')
})

/* ── 2026-10-15 现场：删掉这道题 → 重开同一道题 → 点「发送」一个字都发不出去 ──────
 *
 * 根因不在 caseId 算不出来，而在**兜底来源只有一条**：`resolveCase` 拿到的第 5 参
 * 来自 core 的模块态 `analysisPaperNames`，而它只在 `workSessionBegin`（开题那一刻从
 * 附件暂存区收）与 `workSessionResume`（贴回任务时从 `t.paperNames` 还原）两处被赋值；
 * `applyRoute` / `openWorkTask` 又都带「已在工作台上、标题一样就早退」的守卫。
 * 于是重开那一刻暂存区已空、resume 又被守卫跳过 ⇒ 模块态是空的，文件名只活在任务仓里
 * ⇒ `analysisRef` 返回 null ⇒ `intentAsk` 打「这道题还没有可用的题面」，**零 HTTP**。
 *
 * 铁证：那 2 分钟里后端 `Run rejected` / 任何入站 `/agui/run` 全无（只有唤醒调度器自己的
 * 一条 reject），而 DB 快照里 `paperNames=["C题.pdf"]`、`caseId="user-4mbvi2"` 俱在。
 *
 * 修法＝`resolveCase` 加第三来源：任务仓里那条任务记下的文件名（标题须完全一致）。
 */

test('★回归（2026-10-15）：core 模块态为空，但任务仓记着文件名 → 仍解得出题面', () => {
  beginTask({ title: 'C题', protoId: '', fromDetail: false, paperNames: ['C题.pdf'] })
  /* 第 5 参照现场那样给空数组 —— 修复前这里恒为 null，用户就是卡在这一步 */
  const c = resolveCase('', 'C题', false, false, [])
  assert.equal(c?.caseId, 'user-4mbvi2', '应回落到任务仓那份文件名，算出同一个 caseId')
  assert.equal(c?.title, 'C题')
})

test('★防误借：标题对不上就不许拿别人的题目文件当题面', () => {
  beginTask({ title: '另一个题', protoId: '', fromDetail: false, paperNames: ['D.pdf'] })
  /* 当前任务是「另一个题」，问的是「C题」以外的题名 → 两边都对不上 ⇒ 仍应拦下 */
  assert.equal(resolveCase('', '根本不存在的题', false, false, []), null)
  /* 「C题」那条还在任务仓里，标题一致 ⇒ 照旧解得出来 */
  assert.equal(resolveCase('', 'C题', false, false, [])?.caseId, 'user-4mbvi2')
})
