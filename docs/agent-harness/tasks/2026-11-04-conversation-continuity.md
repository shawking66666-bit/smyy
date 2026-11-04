# Task: 模型回传与后台对话续接

## Status
IMPLEMENTING

## Kind
Bounded

## Goal / In Scope
修复 DeepSeek 经 OpenAI 兼容入口时的历史思考内容回传，以及工作台后台续跑消息丢失。

## Out of Scope
不修改数据库、权限、模型选择、提示词、动画或线上部署。保留已有未提交改动。

## Acceptance Criteria
1. DeepSeek 兼容入口复用依赖中的 DeepSeekFormatter，真实 ThinkingBlock 随工具调用历史回传；其它模型保持原适配。
2. 普通对话结束或跟随结束后继续只读恢复消息，不再要求刷新或发送继续任务。
3. 跟随包含已落库的后台事件，事件接口不可用时仍补拉转录；切换任务后忽略旧响应。

## Plan / Verification
复用现有适配器和恢复通路；扩展现有行为测试；运行前端测试及构建、后端定向测试。

## Evidence
待验证。前端默认智能体目标是远程 8084，本地验证不等于线上部署验证。
