/**
 * 运行期配置（沙箱模块）
 *
 * ⚠️ agentId 的坑（2026-09-28 实际踩过）：
 *   后端 FileSystemAgentLoader.java:105 用
 *     UUID.nameUUIDFromBytes(dirName.getBytes(UTF_8))
 *   推导 agentId。前端若也去推导，就必须完整实现 MD5 + v3 位运算，
 *   而浏览器里没有同步 crypto —— 手写一份 MD5 是 200 行，极易出错。
 *   （本轮就写错了一版，算出的 UUID 与后端不一致，症状是产物面板恒空且极难排查。）
 *
 *   因此这里**不再运行时推导**，改为写常量 + 提供校验脚本：
 *     - AGENT_ID 是从后端换算好的固定值
 *     - 换目录名时用 `node scripts/sandbox/check-agent-id.mjs` 重新生成并贴进来
 *   这样「算错」这件事被移到了有测试的脚本里，而不是藏在运行时。
 *
 * ⚠️ 对接的是**哪个** agent-platform（2026-09-29 定）：
 *   本仓库自带的 agent-platform/，本机跑在 :8080。
 *   它的 workspace/agents/ 下只有两个智能体（`.env.local` 里 VITE_BACKEND_TARGET 指它）：
 *     数学建模解答助手  14ef7e16-06c8-34ff-8845-c19866cb2689
 *     数模动画生成助手  bfd1e86e-1cff-3219-b78b-be072dab8845
 *   分析（题目契约 / 模型路线）走前者；换后端会找不到这个 id。
 */

/** 对接模式：mock = 本地假会话（后端未登录/未就绪时可演示）；real = 走真后端 */
export type SandboxMode = 'mock' | 'real'

const rawMode = import.meta.env.VITE_SANDBOX_MODE as string | undefined
export const SANDBOX_MODE: SandboxMode = rawMode === 'mock' ? 'mock' : 'real'

/** 是否为 mock 模式（UI 上要显式打标，避免把假数据当真结果） */
export const IS_MOCK = SANDBOX_MODE === 'mock'

/** 智能体中文目录名 —— 对应后端 workspace/agents/<此名>/ */
export const AGENT_NAME = (import.meta.env.VITE_SMYY_AGENT_NAME as string) || '数学建模解答助手'

/**
 * agentId（后端 workspace/agents/数学建模解答助手/ 的 UUID）
 *
 * 来源：`UUID.nameUUIDFromBytes("数学建模解答助手".getBytes(UTF_8))`
 * 校验：`node scripts/sandbox/check-agent-id.mjs 数学建模解答助手`
 * 改名时必须同步改这里，否则产物目录分叉。
 */
export const AGENT_ID =
  (import.meta.env.VITE_SMYY_AGENT_ID as string) || '14ef7e16-06c8-34ff-8845-c19866cb2689'

/** 产物树轮询间隔（ms）。0 = 不轮询，仅 run 结束或手动刷新时拉一次（推荐） */
export const ARTIFACTS_POLL_MS = Number(import.meta.env.VITE_SANDBOX_ARTIFACTS_POLL || 0)

/** 是否把工具结果结构化为 { stdout, stderr, exitCode } */
export const EXEC_STRUCTURED = (import.meta.env.VITE_SANDBOX_EXEC_STRUCTURED || 'true') !== 'false'

/** 会话产物保留天数，仅用于前端文案提示；0 = 不提示 */
export const RETENTION_DAYS = Number(import.meta.env.VITE_SANDBOX_RETENTION_DAYS || 0)

/** 附件单文件上限（MB），与后端 MAX_ATTACH_BYTES 保持一致 */
export const ATTACH_MAX_MB = Number(import.meta.env.VITE_SANDBOX_ATTACH_MAX_MB || 20)
