/**
 * 前端运行期配置（沙箱 / 工作台）
 *
 * 后端：`E:\象数演易\agent-platform-java`（本机 :8080）。
 * 它与 kuaike 对接的 project01/backend 同属一个平台家族，路由与端点一致。
 * （本仓库自带的 `agent-platform/` 已不再使用，见 `.env.local` 说明。）
 *
 * agentId 由「智能体中文名」经 `agentIdFromName` 推导 —— 等价于 Java
 * `UUID.nameUUIDFromBytes(dirName.getBytes(UTF_8))`，即后端 FileSystemAgentLoader
 * 把 `workspace/agents/<目录名>/` 映射成 agentId 的算法。
 *
 * ⇒ **不要硬编码 UUID**：改名只改 `.env.local` 的 VITE_SMYY_AGENT_NAME 即可，
 *   无需手算、也不用改代码。算法在 `src/utils/nameUuid.ts`。
 *   校验：`node scripts/sandbox/check-agent-id.mjs 数学建模解答助手`
 */

import { agentIdFromName } from '@/utils/nameUuid'

/** 对接模式：mock = 本地假会话；real = 走真后端 */
export type SandboxMode = 'mock' | 'real'

const rawMode = import.meta.env.VITE_SANDBOX_MODE as string | undefined
export const SANDBOX_MODE: SandboxMode = rawMode === 'mock' ? 'mock' : 'real'

/** 是否为 mock 模式（UI 上要显式打标，避免把假数据当真结果） */
export const IS_MOCK = SANDBOX_MODE === 'mock'

/** 智能体中文目录名 —— 对应后端 workspace/agents/<此名>/ */
export const AGENT_NAME: string =
  (import.meta.env.VITE_SMYY_AGENT_NAME as string | undefined)?.trim() || '数学建模解答助手'

/**
 * 推导出的 agentId（如 `14ef7e16-06c8-34ff-8845-c19866cb2689`）。
 *
 * 允许 `.env.local` 用 VITE_SMYY_AGENT_ID 覆盖（仅在需要指向一个「名字对不上
 * 后端目录」的临时实例时才用）；正常情况留空，由目录名推导。
 */
export const AGENT_ID: string =
  (import.meta.env.VITE_SMYY_AGENT_ID as string | undefined)?.trim() ||
  agentIdFromName(AGENT_NAME)

/**
 * 「数模动画生成助手」—— 独立动画智能体（与解答助手并行的另一条通道）。
 *
 * 解答助手跑 S1 时，站点**同时**把它叫起来做可视化演示：它自带完整动画流水线
 * （盘点 → scene_map → 渲染分档 HTML → 静态验收），产物落它自己会话的
 * `animation/*.html`，站点边跑边收，做到「解答到哪一步，右边就出哪一步的演示」。
 * agentId 推导与 AGENT_ID 同一套算法，同样允许 .env.local 覆盖。
 */
export const ANIM_AGENT_NAME: string =
  (import.meta.env.VITE_SMYY_ANIM_AGENT_NAME as string | undefined)?.trim() || '数模动画生成助手'

export const ANIM_AGENT_ID: string =
  (import.meta.env.VITE_SMYY_ANIM_AGENT_ID as string | undefined)?.trim() ||
  agentIdFromName(ANIM_AGENT_NAME)

/** 产物树轮询间隔（ms）。0 = 不轮询，仅 run 结束或手动刷新时拉一次 */
export const ARTIFACTS_POLL_MS = Number(import.meta.env.VITE_SANDBOX_ARTIFACTS_POLL || 0)

/** 是否把工具结果结构化为 { stdout, stderr, exitCode } */
export const EXEC_STRUCTURED = (import.meta.env.VITE_SANDBOX_EXEC_STRUCTURED || 'true') !== 'false'

/** 会话产物保留天数，仅用于前端文案提示；0 = 不提示 */
export const RETENTION_DAYS = Number(import.meta.env.VITE_SANDBOX_RETENTION_DAYS || 0)

/** 附件单文件上限（MB），与后端 MAX_ATTACH_BYTES 保持一致 */
export const ATTACH_MAX_MB = Number(import.meta.env.VITE_SANDBOX_ATTACH_MAX_MB || 20)
