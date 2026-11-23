# Task: 安全移除沙箱代码助手前端模块

## Status

DONE（移除已验证；全量测试有 1 个与本次移除无关的失败）

## Kind

Bounded

## Goal

移除沙箱编辑页的代码助手入口、对话栏、专用状态、样式及配置，编辑区使用完整可用宽度。

## In Scope

- FileEditorView 的助手集成、CodeAssistantPanel 及仅供其使用的文件定位工具和测试。
- 专用运行配置、环境变量类型和示例。

## Out of Scope

- 平台代码助手 Agent 定义、后端接口和已有会话数据。
- Python 运行、编辑保存、产物及主建模对话。
- 工作区已有的其他未提交修改。

## Acceptance Criteria

1. 前端源码及环境变量示例无代码助手入口、组件、专用配置和请求调用；以引用搜索、类型检查和构建验证。
2. 编辑页保留文件区、编辑器和终端分栏，助手占位列消失；以差异审查和构建验证。
3. 现有其余测试通过，Agent 定义和后端无本次改动；以 npm test 和 Git 差异验证。

## Plan

1. 核对引用和已有修改，保留共享接口及运行逻辑。
2. 移除助手专用前端实现和配置。
3. 执行测试、构建及差异审查，记录结果。

## Decisions

- 本次为移除现有功能；沿用 Vue、CodeMirror、Element Plus 等现有开源依赖，不引入新项目或工具。
- 2026-11-11-sandbox-code-assistant-panel.md 为历史实现记录，当前前端行为以本任务为准。

## Evidence

| Check | Command / Method | Result |
|---|---|---|
| 专用前端引用 | rg 搜索 src、tests、scripts、.env.example 中的助手标签、组件、配置、线程及工具名 | 无匹配，满足验收 1 |
| 类型检查和生产包 | npm run build；进程 TEMP、TMP、GOTMPDIR 指向项目 .tmp_remove-assistant | 通过，满足验收 1、2；系统 Temp 清理权限错误在普通及提权重跑中均出现，改用项目临时目录后成功 |
| 桌面及窄屏编辑布局 | 基于 scripts/verify/sandbox-stop-browser.mjs 的临时副本 .tmp_remove-assistant/browser.mjs，增加助手 DOM 消失及工作区占满宽度断言 | 1920、1366、420 px 全部通过，满足验收 2 |
| 保留的运行行为 | 同一浏览器检查，模拟 Jupyter 后端 | 运行、停止及辅助模块提示断言通过；未连接真实后端 |
| 全量 Node 测试 | npm test | 462 通过、1 失败；验收 3 的全量通过条件未达成 |
| 失败对照 | 单独运行 outsourced-cases.test.mjs，并在临时副本中用 esbuild onLoad 注入 HEAD 版本的 src/config/index.ts | 两者均在 VITE_AUTH_MODE 处因 import.meta.env 为 undefined 而失败；与本次配置删除无关，未修改测试及其他业务代码 |
| 改动边界 | 定向 git diff、git diff --check、git diff --name-only -- agent/代码助手 | 本次差异检查通过；Agent 定义无改动，其余现有用户改动未动 |

## Follow-ups

- 案例库测试的环境变量装配失败留待独立修复，不扩大本次移除范围。
- 未发布或部署。历史 Agent 会话及平台定义保留。
