# 删除本地演示存档

## Status / Kind
READY_TO_SHIP / Bounded

## Goal and scope
本地演示浮窗支持删除选中存档，复用现有 Vue 动画、Element Plus 图标与账号分区存储。只改 DemoBackupPanel、demoBackup store 及对应回归，不改当前任务、后端会话、文件或其他工作区改动。

## Acceptance Criteria
1. 选中存档后可删除；列表、计数与选中项随之更新，无存档时删除禁用。
2. 只删除所选存档，当前对话、其他存档和其他账号数据保持不变；不发网络请求。
3. 删除最后一条后刷新仍为空，不被首次自动保存恢复；允许手动保存。
4. 本地写入失败时保留原存档并显示错误，成功后显示反馈。
5. 删除入口复用按钮微交互与图标，移除列表项和反馈复用现有过渡。

## Plan
1. 新增 store 删除方法，先持久化再更新内存；记录本账号是否已初始化存档。
2. 浮窗接入删除与提示，首次自动保存只在未初始化时执行。
3. 测试删除持久性、隔离、失败保留与重新保存；执行 npm test、npm run build、git diff --check。

## Evidence
- `node --test tests/task-identity.test.mjs`：21/21，通过。新增删除持久化、当前任务保留且无网络、删空后初始化状态、手动重存、账号隔离和写入失败保留原数据回归。
- `npm test`：249/249，通过。
- `npm run build`：Python 资源检查、vue-tsc 和 Vite 通过，TEMP/TMP 使用项目内 node_modules/.cache/chat-build-temp。保留原有依赖/Sass 告警。
- `node .tmpaudit/check-demo-delete-ui.mjs`：真实 Vue 组件与存储、独立 Chrome 通过，验证按钮删除、计数与选择变化、当前任务保留、错误可见、删空禁用、刷新后等待首次保存时限仍为空、手动重存。
- 桌面和手机截图已检查，探针、截图与隔离浏览器配置已归档到 `.artifacts/verify/demo-delete-20261029/`。手机 390×844，面板 left=18/right=318/top=494.5/bottom=792，无溢出。截图包含故意触发的写入失败提示。
- 浏览器首次在沙箱内启动失败，获准以独立无头 Chrome 验证后通过；未接入用户当前浏览器标签页或真实后端。
- `git diff --check`：通过，只有仓库已有的 LF/CRLF 提示。

## Decisions and review
- 删除只写当前账号的本地演示存储键，不调用任务删除或后端接口。
- 空存档集合仍持久化；`demoBackupInitialized` 区分首次使用和用户主动删空，避免自动保存恢复已删记录。
- 删除成功后先前待执行的首次自动保存计时器取消；手动保存保持可用。
- 删除按钮复用现有 Element Plus Delete 图标与按钮过渡；列表移除、选中变化和反馈沿用原 Vue Transition/TransitionGroup。
- 已复查代码质量及五条验收条件，没有新增依赖，没有修改生成物、当前工作台任务或后端文件。
