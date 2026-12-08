# BUG-004 / BUG-015 浏览器验收收尾

## Status

`READY_TO_SHIP`（隔离验收完成；真实原会话尚未现场核验）

## Kind

`Bounded`

## Goal

接手现有未提交修复，完成隔离浏览器验收，并修复验收中发现的同范围回归。

## In Scope

- BUG-004：伪 `running=true` 时状态收尾、计时冻结和追问发送。
- BUG-015：闸门记录去重与滚动稳定；已提交闸门刷新后不重弹。
- 相关单测、构建和模拟接口浏览器验证。

## Out of Scope

- 真实账号上启动运行或提交闸门；不改缺陷表。
- 与本次缺陷无关的 `public/cases` 工作区变更。

## Acceptance Criteria

1. 后端报 `running=true, backgroundBusy=false` 且转录确认没有活动 run 时，工作台状态收敛、计时冻结，新追问无需中断旧会话即可发送。
2. 同一闸门重复提交只保留一条历史记录；右栏无变化时保留 DOM 与滚动位置。
3. 已受理的闸门在页面刷新后，即使旧中断仍短暂出现在后端读取结果中，也不重新弹出；新闸门仍能展示。
4. 相关单测和生产构建通过。

## Relevant Context

- 前端工作台、会话状态、闸门存储和右栏。
- 原任务日志记录 178/178 单测与构建通过，但浏览器验收未完成。
- 真实任务操作可能改变状态并消耗积分，本次只用隔离模拟接口。

## Plan

1. 复现并定位浏览器验收失败。
2. 在现有缺陷范围内修复根因。
3. 重跑浏览器、单测、构建，记录仍需现场验证的边界。

## Progress

- [x] 复现：`workChat.ts` 的发送前探针只读 `run-status.running`，将泄漏的活动计数误判成忙并调用中断接口。
- [x] 修复发送前探针并完成隔离浏览器验收。
- [x] 完成相关回归测试与构建。

## Evidence

| Check | Command / Method | Result |
|---|---|---|
| 闸门右栏基础浏览器 | `node scripts/verify/gate-rail-only-browser.mjs` | 桌面、手机、减少动态效果通过 |
| BUG-004 / BUG-015 隔离浏览器 | `node scripts/verify/bug004-015-browser.mjs` | 通过：伪运行收尾、计时冻结、仅发送一次且不误中断；记录去重与滚动保持；已提交闸门刷新不重弹且新闸门出现 |
| 相关回归单测 | `node --test tests/gate-resume-follow.test.mjs tests/live-channel.test.mjs tests/gate-rebuild.test.mjs tests/message-outbox.test.mjs tests/follow-policy.test.mjs tests/status-capsule.test.mjs tests/task-identity.test.mjs tests/gate-history-rail.test.mjs tests/interrupt-release.test.mjs` | 208/208 通过 |
| 全量单测 | `pnpm test` | 654/655 通过；唯一失败为仓库外“实训指导书_点金风格示例.html”缺失，与本次改动无关 |
| 生产构建 | `pnpm build` | 通过 |
| 补丁格式 | `git diff --check` | 通过 |

## 真实页面复测进度（2026-12-08）

- BUG-015：用户在本地页面提交 `ui_form_advanced` 单选 A 后，右侧待办清空、记录显示「已提交，智能体继续处理」；用户确认刷新后没有重复提交卡。此为本地直接提交路径的现场通过证据，正式站仍待复测。
- BUG-004：当前真实案例在人工确认卡处，尚未观察到正常运行结束后的状态与计时；用户计划在正式站复测。旧案例曾在 AgentHub 手动暂停，不能代替正常结束场景。

## Decisions

- 发送前对账只用前台活动 run 判断是否需要打断；后台任务和中断仍分别由现有探针处理。

## Follow-ups

- BUG-004 正常结束场景、BUG-015 正式站及网络异常路径仍需现场核验；不得把隔离模拟或本地复测写成正式站缺陷已验收。
- 全量单测缺失的仓库外示例文件需由该案例资料的维护者恢复；本任务不补造文件。
