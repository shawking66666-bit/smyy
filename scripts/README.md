# 脚本导航

日常开发从项目根目录执行 `pnpm dev`、`pnpm build`、`pnpm test`。本目录里的浏览器、联调和运维脚本不属于统一自动测试入口，按脚本头部说明和参数单独运行。

| 目录或脚本 | 职责 | 整理结论 |
|---|---|---|
| `sandbox/prepare-python.mjs` | 下载和校验浏览器 Python 运行包 | `pnpm python:prepare`、`pnpm dev` 调用，保留 |
| `sandbox/check-python.mjs` | 检查运行包完整性 | `pnpm python:check`、`pnpm build` 调用，保留 |
| `sandbox/check-agent-id.mjs` | 检查目标平台智能体配置 | 手工联调入口，保留 |
| `sandbox/probe-*`、`sandbox/test-*` | Python、编辑器、执行协议及文件系统探针 | 手工验证，不能按无引用判定废弃 |
| `port/build-port.mjs`、`port/split-prototype.mjs` | 原型分片与源码生成 | 是生成代码的源头，不能当作迁移残留删除 |
| `port/animation-isolation.mjs`、`artifact-workbench.mjs`、`mine-library.mjs`、`workbench-status.mjs` 等 | 各功能生成或更新模块 | 被 build-port 和现有测试使用，保留原路径 |
| `port/probe-*` | 原型迁移与页面诊断探针 | 保留，部分依赖本机 Chrome、已有服务和测试账号 |
| `port/fixtures/` | 产物与会话样例 | 保留夹具及相对路径 |
| `verify/` | 浏览器验证、论文导出及人工验收 | 保留；有些脚本会启动浏览器、访问后端或修改验收数据，先阅读再执行 |
| `upgrade/contract-checks.mjs` | 工作流与解题契约检查 | `tests/upgrade-contracts.test.mjs` 直接引用，保留 |
| `ops/purge-sessions.mjs` | 会话清理运维 | 保留手工入口，本次整理未执行 |
| `samples/prepare-national-c.ps1` | 准备样例 | 保留手工入口 |
| `check-artifact-flow.mjs`、`check-flow-workspace.mjs` | 产物与工作区诊断 | 保留手工入口 |
| `sync-cases-from-245.mjs`、`submit-outsourced-cases.mjs` | 案例同步、提交 | 保留，本次整理未执行 |

本次将 `port/.diag-seed.mjs`、`port/.diag-switch.mjs` 移至仓库外备份。这两个脚本是一次性本机诊断，其中 `.diag-switch.mjs` 自述“临时脚本，不进仓库”。恢复位置见 [项目结构说明](../docs/project-structure.md)。其余脚本没有机械搬迁，避免破坏相对导入、生成器路径和历史复现入口。

`pnpm test` 仅运行 `tests/*.test.mjs`；Python 测试和浏览器脚本应按对应任务记录执行，不能把 Node 测试通过称为所有端到端验证通过。
