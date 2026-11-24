# 闸门仅在右栏展示

## Status / Kind

READY_TO_SHIP / Bounded

## Scope

用户要求对话区域不显示闸门，避免与右栏冲突。关闭平台卡片与旧流程卡片的对话回退，恢复旧快照时移除对话内残留卡片。保留正文与简短状态提示、右栏的提交和恢复机制。不改审批协议、后端或消息排队逻辑。

## Acceptance / Plan

1. 右栏存在时，审批卡与普通表单只出现一张，且只在右栏；提交仍调用原处理器一次。
2. 右栏未挂载时不向对话回退；右栏恢复后下一次同步正常显示待处理闸门。
3. 旧会话快照的对话闸门被移除，旁边的正文保留；右栏仍按现有中断重建。
4. 使用真实模块的浏览器探针验证以上路径，运行相关闸门回归、类型检查与构建。

## Evidence

| 验收项 | 验证 | 结果 |
|---|---|---|
| 审批与恢复协议保留 | `node --test tests/gate-protocol.test.mjs tests/gate-rebuild.test.mjs tests/gate-resume-follow.test.mjs tests/interrupt-release.test.mjs` | 86/86 通过 |
| AC1–AC3 | `node scripts/verify/gate-rail-only-browser.mjs` | 1000px、420px、减少动画模式通过；真实模块验证无右栏不回退、恢复后去重、双击只提交一次、下一张普通表单出现、旧卡清理且正文和运行容器保留 |
| 类型与构建 | `pnpm build`，进程 TEMP/TMP 指向项目 `.artifacts/build-temp` | 通过；沿用已验证可写的项目临时目录 |
| 差异检查 | `git diff --check` | 通过 |

日志：`.artifacts/gate-rail-tests.log`、`.artifacts/gate-rail-build.log`。
浏览器快照与截图：`.artifacts/verify/gate-rail-only/`；手机截图已目视检查。
使用仓库已有实现和浏览器探针方式，不新增依赖。已查阅 [assistant-ui Tool UI](https://www.assistant-ui.com/docs/tools/tool-ui) 的自定义展示入口；本次无需引入外部组件。

验证范围是本地前端与构造的闸门数据，未调用真实模型、未向后端提交审批、未发布。截图中的聊天计划说明与排队提示属于普通正文，本次不按文本关键词删除。
