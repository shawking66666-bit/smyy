# Task: 主工作台自由对话与消息队列

Kind: Feature
Status: READY_TO_SHIP
Authorization: 用户 2026-10-29 明确要求按纯前端方案开始改。

Goal: 在 /work 提供文字附件同发、可编辑取消的串行队列和打断后发送。
Scope: 主工作台输入与桥接、现有 askAgent 的取消/受理反馈、回归测试。
Non-goals: 后端、协议、数据库、智能体定义、沙箱工作台、发布。
Reference: https://github.com/ag-ui-protocol/ag-ui 沿用现有事件协议，不引新依赖。

