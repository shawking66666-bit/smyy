/**
 * 原型题库 ↔ 沙箱题库的 id 桥
 *
 * 两套题库各自成体系，题目 id 完全对不上，必须显式映射，不能让任一侧去猜：
 *   - 原型侧（src/legacy/prototype/core.ts 的 PROBLEMS）：p1 … p11
 *   - 沙箱侧（src/modules/sandbox/data/problems.ts）：2026-C / 2026-A / 2021-ICM-D
 *
 * 只登记**真的建了沙箱环境**的题。映射表里登记了、后端却没有环境，用户点进去
 * 只会看到一个空工作台，比「明说还没开放」更糟。
 */

export const PROTO_TO_SANDBOX: Record<string, string> = {
  // 2026 国赛 C 题 · 微网电力调控 —— prototype 里 demo:true 的那道
  p3: '2026-C',
}

/** 原型题目 id → 沙箱题目 id；没有映射返回空串（调用方据此给提示） */
export function sandboxIdOf(protoId: string | null | undefined): string {
  if (!protoId) return ''
  return PROTO_TO_SANDBOX[protoId] ?? ''
}
