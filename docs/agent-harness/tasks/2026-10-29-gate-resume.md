# Task: 闸门续跑正常收尾被误报失败

## Status

READY_TO_SHIP

## Kind

Bounded

## Goal

修复提交闸门后正常回复因没有新的分析产物而被判失败的问题。

## In Scope

- analysis store 中重建闸门续跑的收尾分支和跟随结束时的产物读取
- 使用现有 node:test 和 esbuild 验证实际 store 实现

## Out of Scope

- 后端、智能体提示词、API、数据库和部署
- 前端布局和初次分析的产物要求

## Acceptance Criteria

1. 台账确认本轮结束而没有新产物时，续跑不报产物缺失错误，也不伪造分析产物。
2. 跟随中出现新闸门时保留等待人工确认状态。
3. 在周期深读前结束时，仍尝试读取本轮新产物，不采纳过期文件。
4. 失联仍报告错误，停止不转成成功。

## Plan

1. 核对截图提示与实际分支。
2. 区分续跑对话收尾、产物完成、新闸门和停止。
3. 运行真实实现回归测试、全套测试和构建。

## Evidence

原源码中 followAdopted 无产物时无条件 failed；followSession 首轮可按台账退出，但周期深读尚未执行。

| Check | Command / Method | Result |
|---|---|---|
| AC1 正常收尾不要求新产物 | gate-resume-follow.test.mjs 覆盖 DONE / WAIT_HITL / IDLE，断言 idle、无 failure、无伪造 outcome、工作台 completed | pass |
| AC2 新闸门 | 同一测试文件断言保留 slot、工作台 waiting、无 failure | pass |
| AC3 收尾补读及文件时效 | 同一测试文件以真实 harvestAnalysis 读取新报告、拒绝一分钟前旧报告 | pass |
| AC4 停止、失联、超时 | 同一测试文件断言停止状态保留、失联仍 failed、超时不标 idle | pass |
| 全套测试 | npm test | 238 passed, 0 failed |
| 类型和生产构建 | npm run build，TEMP / TMP 指向项目 node_modules/.cache/build-temp | pass |
| 差异空白检查 | git diff --check | pass |

第一次构建已完成类型检查，但 esbuild 删除系统临时文件时 Access denied；将该次命令的临时目录放在项目内重跑成功，没有改构建配置。构建有现有 npm 配置和 Sass legacy API 警告。

## Decisions

正常对话结束且无新产物时，analysis.status 回到 idle；只有实际产物可用才设 done，避免把聊天回复当成分析完成。

## Follow-ups

尚未执行登录后的真实智能体端到端续跑。
