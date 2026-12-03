# Task: 合入公司 develop（2026-12-03）

## Status

`IMPLEMENTING`

## Kind

`Feature` — 跨登录、成果、分页和案例详情模块的代码整合；不包含发布。

## Goal

把公司 `develop` 的新增提交合入本地前端，逐处解决冲突，保留仍需要的本地修复和所有未提交工作。

## Scope and acceptance

见同目录 `spec.md`、`plan.md`、`tasks.md`。当前公司快照为 `64b508a`，本地提交为 `ed203d1`；合并前重新核对引用。

## Constraints

- 不删除用户文件、目录或 Git 历史；不执行 `reset --hard`、`rebase` 或推送。
- 不修改 `.env`、密钥、CI/CD、数据库；不启动后端或运行迁移。
- 原工作区已有暂存的缓存清理、未暂存的源码修改和未跟踪 P30 文件，必须原样保护。
- 公司提交与本地修复都要按行为和测试核对，不整文件盲选一边。
