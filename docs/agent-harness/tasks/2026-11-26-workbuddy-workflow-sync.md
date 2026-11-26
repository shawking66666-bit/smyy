# Task: 同步 WorkBuddy 数学建模赛题解答总控

## Status

DONE

## Kind

Bounded

## Goal / Scope

将五步流程优化同步到当前安装专家及本地专家源包，保留 WorkBuddy 原生工具映射和各自元数据。不操作专家运行会话，不变更安装注册表、版本号或其他专家。

## Acceptance / Evidence

- 从 installed_plugins.json 确认当前安装版本为 1.1.0；源包为本地 my-experts 插件库，元数据 profession 确认为目标专家。
- 用 scripts/sync-workbuddy-modeling.py prepare 生成逐文件 payload、原文件备份及前后 SHA-256 清单；实际同步前已核对关键规则。
- 经用户授权的工作区外写入，apply 同步 30 个文件至两个目标；逐文件回读 SHA-256 全部匹配。
- 平台子智能体映射为 mm-stages references，技能保留已有 WorkBuddy 适配；主专家和阶段手册明确五项更新在 WorkBuddy 的实际执行口径，不调用平台专有工具或伪装后台任务。
- 证据：outputs/workbuddy-workflow-sync-20261126/manifest.json、backup/、sync-result.json。

## Limitations

磁盘同步完成，未验证 WorkBuddy 运行中会话是否重新加载定义，未实测端到端耗时。
