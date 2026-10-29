# Task: 旧存档恢复后追问无响应

## Kind

Bounded

## Status

READY_TO_SHIP（本地受理等待修复；线上无输出根因未确认）

## Scope

通过真实存档与发送实现验证原会话续聊；修复追问等不到后端受理时无限转圈及已发送提示不准确的问题。仅前端，不改后端或自动重发任务。

## Acceptance Criteria

1. 保存、移除、恢复存档后，追问沿用存档 threadId，且显示返回的新回复。
2. HTTP 流建立或首事件长时间没有确认时，结束本地等待并明确提示受理未知，不假装后端已停止。
3. 收到事件后解除受理时限，不截断正常长任务。
4. 测试和生产构建通过。

## Evidence

- localhost:5181 返回 Vite 开发页面；实际提供的 analysis 模块包含前两轮补丁。
- 真实 store 的存档恢复加新回复集成测试通过；后端回复由测试传输提供，不等于真实模型端到端通过。
- 未能直接读取当前浏览器请求或后端会话日志，真实后端无输出原因仍待核实。

| 验收 | 方法 | 结果 |
|---|---|---|
| AC1 | gate-resume-follow.test.mjs 使用真实 saveDemoBackup / removeTask / restoreDemoTask / askAgent，断言原 threadId 和新回复 | pass |
| AC2 | 同文件覆盖 HTTP 一直未返回，以及已建流但无事件，两者都返回受理未知，且仅发送一次 | pass |
| AC3 | 同文件在受理事件后延迟返回正文，断言未被受理时限截断 | pass |
| AC4 | npm test | 246 passed, 0 failed |
| AC4 | npm run build，TEMP/TMP 使用项目缓存目录 | pass |

## Limits

没有修改后端，也没有确认真实请求是否有 RUN_STARTED。收到受理事件之后正常长任务仍持续等待，不把暂时无文字输出强制判为失败。首轮构建发现 DOM/Node 定时器类型差异，改为浏览器 number 类型后重跑构建、测试通过。
