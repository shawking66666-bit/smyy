# Task: 模型回传与后台对话续接

## Status
READY_TO_SHIP（前端定向验证通过；全量测试存在其它模块失败）

## Kind
Bounded

## Goal / In Scope
仅修复前端：准确解释 DeepSeek 历史思考内容缺失错误，并恢复后台续跑消息。

## Out of Scope
不修改智能体后端、数据库、权限、模型选择、提示词、动画或线上部署。保留已有未提交改动。

## Acceptance Criteria
1. reasoning_content 回传错误不误判为临时断流，不承诺发送继续任务即可恢复，保留原始诊断。
2. 普通对话结束或跟随结束后继续只读恢复消息，不再要求刷新或发送继续任务。
3. 跟随包含已落库的后台事件，事件接口不可用时仍补拉转录；切换任务后忽略旧响应。

## Plan / Verification
复用现有前端恢复通路；扩展现有行为测试；运行前端测试及构建。

## Evidence
- 定向回归：`node --test tests/gate-resume-follow.test.mjs tests/interrupt-release.test.mjs tests/live-channel.test.mjs tests/session-history.test.mjs tests/follow-policy.test.mjs`，93/93 通过。
- 新增验证：回传协议错误不误判为临时断流、接回已落库事件、事件接口缺失时补转录、保留原气泡并追加多条后台回复；沿用切任务隔离测试。
- `npm run build` 通过，含 Python 检查、vue-tsc 和 Vite 构建。首次遇到系统临时目录 esbuild 删除权限错误，随后仅将本次进程 TEMP/TMP 指向项目 outputs/build-tmp 后通过。
- `npm test`：357 项，340 通过、17 失败；失败集中于成果库读取/生成幂等和 Word 分段函数大括号，未扩展到这些模块修复。日志：`outputs/continuity-full-test.log`。
- `git diff --check` 通过。
- 用户明确限定不修改智能体后端后，已撤回全部本次后端源码及测试/文档变更，AgentAssemblyService 无剩余差异。

## Decisions and limitations
- 复用已有只读恢复和转录归并，不自动补发用户消息或新建模型运行。
- 事件跟随从最近一轮开始补读，不再从最新水位之后直接跳过；普通回复、无正文/失败回复、开题和闸门续跑结束后保持只读恢复。
- 思考内容回传 400 的根因位于模型调用端；前端仅准确说明原因，不能修复模型历史。
- 前端默认智能体目标是远程 8084。本次未部署，未执行真实账号/模型端到端验证。
