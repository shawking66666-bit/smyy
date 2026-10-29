# Task: 闸门续跑与排队追问顺序

## Kind

Bounded

## Status

READY_TO_SHIP

## Goal and scope

将重建闸门的续跑气泡固定在触发确认的消息之后；新消息在发送前检查待确认中断，保留确认供用户处理。仅修改前端续跑和追问链路，不改后端、API 或部署。

## Acceptance Criteria

1. 后来创建的追问气泡不改变闸门续跑的插入位置。
2. 排队期间或发送前出现未决闸门时，不发送裸 run，也不自动取消未决中断。
3. 后端拒绝提示使用可操作的中文，原确认可继续处理。
4. 既有测试和构建通过。

## Plan

固定闸门消息锚点；发送前对账；以真实 store 和 live 实现回归验证。

## Evidence

| 验收 | 证据 | 结果 |
|---|---|---|
| AC1 | live-channel.test.mjs 执行真实 liveBeginResume，在挂载新追问后断言顺序为原消息、续跑、新追问 | pass |
| AC2 | gate-resume-follow.test.mjs 执行真实 askAgent，覆盖远程未决中断和排队期间新闸门，断言零 run | pass |
| AC3 | 同文件模拟裸 run 的 SSE 拒绝，断言只发一次 run，无取消或重试，返回中文确认提示 | pass |
| AC4 | npm test | 242 passed, 0 failed |
| AC4 | npm run build（命令级 TEMP/TMP 指向项目 node_modules/.cache/build-temp） | pass |
| 差异检查 | git diff --check | pass |

首轮构建发现新增 gate 检查令 TS 将 state.gate 持续收窄为 null；改为既有 gateOf 读取后，重新运行测试及构建均通过。未执行登录后真实智能体端到端测试，未部署。

## Decisions

- 重建闸门时保存消息节点锚点，续跑插入其后，不随新追问的 mounted 容器变化。
- 发送前重建仅用于呈现确认，不进入既有的死中断自动清理分支。
- 本次移除追问错误路径中自动取消全部未决中断再重发的行为；后台原有巡检和用户主动取消流程保持现有行为。
