# Task: 闸门提交后重复弹出 / 409 不排队

## Status

READY_TO_SHIP

## Kind

Bounded

## Goal

修掉「闸门提交后，右栏又弹出一张同样的闸门；再点提交撞上『该会话有正在执行的任务』」。
提交受理后不再重建同一张卡；撞 409 时排队重试；受理后清理登记表；陈旧卡自动收回。

## In Scope

- `src/stores/analysis.ts`：已消费集合、SSE 路径的呈现登记、守望层跳过与陈旧卡收回、
  闸门提交排队、受理后清登记表、degraded 提示收敛
- `src/api/interruptRelease.ts`：`submitResumeCoveringAll` 支持「会话忙」排队重试
- `src/api/formInterrupt.ts`：按 toolCallId 删除登记
- `src/utils/analysis/gate.ts` / `src/utils/analysis/sessionBusy.ts`：id 归一与忙判据
- `src/api/analysisRun.ts`：读题链路的闸门提交同样排队 + 受理后清登记
- `src/legacy/prototype/workbench/gates.ts`：卡片「同一张」按裸 toolCallId 比对

## Out of Scope

- 后端、部署、数据库、智能体提示词
- 刷新页面后的跨会话去重（依赖后端 DELETE 与 `/form-interrupts` 的存活过滤）
- 右栏版式与其它通道

## Acceptance Criteria

1. 提交成功的闸门，在转录 / 框架映射尚未落库的窗口里不会被守望层重建再画一次。
2. 闸门提交撞 409「会话有正在执行的任务」时，等会话空闲后自动补发；排队上限后如实报错。
3. 提交受理后按 toolCallId 清理 `/form-interrupts` 登记。
4. 后端确认没有任何未决中断时，重建出来的陈旧卡片自动收回。
5. 「当前账号读不到未决清单」只对契约类失败附加，不再挂到 409 上。
6. 发送前对账忽略本页已消费的中断，不误挡紧随其后的追问。

## Plan

1. 复现路径与根因（见 Decisions）。
2. 去重：消费集合 + 呈现登记 + id 归一。
3. 排队：`waitForIdle` 接入闸门提交，回执时钟顺延。
4. 清理：受理后 DELETE 登记；陈旧槽位收回。
5. 回归测试、全套测试、类型检查与构建。

## Evidence

根因：提交受理后框架 `pendingInterruptsByThread` 要等那条 run 收尾才更新，转录的
`tool_result` 也要等续跑那轮落库；窗口内 `rebuildPendingGate` 仍判「待答」，且重建
id 退化为裸 toolCallId，与 SSE 卡的复合 id 对不上，绕过去重再画一张。

| Check | Command / Method | Result |
|---|---|---|
| AC1 提交后不重弹 | `node --test tests/gate-resume-follow.test.mjs` 新增用例：提交成功 → 模拟空窗清去重 → 转录仍报待答，断言 `state.gate` 仍为 null | pass |
| AC2 409 排队 | `node --test tests/interrupt-release.test.mjs` 新增 3 例：忙→等→补发成功；等到上限如实报错且错误事件只交一次；未提供排队能力保持旧行为 | pass |
| AC3 登记表清理 | 同上用例断言受理后发生 `DELETE …/form-interrupts/{toolCallId}`（测试桩返回 204）；`analysisRun` / `askAgent` / `resumeAdopted` 三处受理回调均已接 | pass |
| AC4 陈旧卡收回 | 守望层 `!pending` 分支：探针未 degraded 且为空 → 清 `state.gate.adopt` 并回落 `completed` | pass（代码路径 + 既有 gate-rebuild 测试不回归） |
| AC5 提示收敛 | `degradedHintFor()` 仅在 `isUnresolvedInterruptsError` 时附加 | pass（类型检查覆盖） |
| AC6 发送前忽略已消费 | `askAgent` 预发送对账按 `gateConsumed` 过滤 | pass（`gate-resume-follow` 既有「远程未决中断」用例不回归） |
| 全套测试 | `node --test tests/*.test.mjs` | 264 passed, 0 failed |
| 类型检查 | `npx vue-tsc -b --pretty false` | pass |
| 生产构建 | `npx vite build` | pass |

## Decisions

- 消费去重以内存在本页为准（不持久化）：刷新后依赖后端 DELETE 与登记表存活过滤。
- 排队上限 10 分钟，与追问排队同量级；排过队时 20 秒回执超时顺延，不把「已受理但还在排」误报成「后端没收下」。
- 取消同样记「已消费」：取消本来就会把中断 release 掉，不应再被重扫回来。

## Follow-ups

- 用 245 生产后端做一次真实闭环：提交闸门后观察后端 `AG-UI resume contract` 日志与
  右栏卡片是否定格；必要时核对 `agui_events` 中是否出现重复的 `ui_form_advanced` tool_call。
- 若后端仍会以**新 toolCallId** 重发同一张闸门（HITL recovery 重渲染），前端会按新卡呈现 ——
  这属于后端行为，需另立任务。