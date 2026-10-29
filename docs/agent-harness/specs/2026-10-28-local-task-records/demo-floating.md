# 本地演示浮窗调整

类型：Bounded。授权：2026-10-29 用户要求移除历史对话入口、本地演示可移动、紧凑浮窗选择多个对话、修复保存无反馈。

范围：App 入口、DemoBackupPanel、demoBackup 存储和对应回归；保留其他工作区修改。后端、普通任务及生成代码不改。

方案：Vue Teleport + Transition 独立浮层，复用 Element Plus 开源图标，不增加依赖。参考 https://reka-ui.com/docs/components/popover 的浮层交互分离。原 ElDialog 在实际入口未加载 Element Plus 样式，验收页却单独加载了该样式，旧验证没有覆盖真实页面前提。移除该依赖，浮窗自身样式完整。

验收：历史对话不再挂载；入口及浮窗可拖动且不会拖动后误打开；固定定位不增加页面高度，桌面/手机均可关闭与选择；按任务 ID 保存多条对话，同任务更新且明确提示结果；原单条记录可读，刷新和账号隔离保留，写入失败不丢旧记录；真实模块测试、无 Element Plus 全局样式浏览器验收、类型检查和构建通过。

限制：存档保存在当前浏览器和原账号下，包含对话快照与草稿，不包含后端文件字节；已有任务继续沿用最新内容。localStorage 配额不足时提示失败。

实施：存储集合兼容 → 浮层及拖动 → 回归测试和浏览器检查 → 记录证据。

状态：READY_TO_SHIP（本地验证完成，未部署）

## 验证与复查

- 历史对话：App.vue 已移除组件挂载和 import；保留旧文件与其他工作区修改。
- `node --test tests/task-identity.test.mjs`：18/18，覆盖旧单条兼容、多对话独立保存、更新不重复、刷新读盘、账号隔离与配额失败保留原备份。
- `npm test`：204/204；日志 `.tmpaudit/demo-floating-tests.log`。
- `npm run build`：Python 检查、vue-tsc、Vite 通过；日志 `.tmpaudit/demo-floating-build.log`。首次 esbuild 使用系统临时目录时权限失败，改用项目内 TEMP/TMP 后通过。沿用既有 Sass 与包体积告警。
- `node .tmpaudit/check-demo-floating-ui.mjs`：独立无头 Chrome 通过，直接挂载真实 Vue 组件与存储模块，不加载 Element Plus 全局样式。覆盖打开不增加页面高度、保存更新与成功时间、多对话选择及草稿恢复、刷新保留、失败提示、Escape 关闭、真实鼠标拖动不误打开；12 条存档时列表滚动且浮窗不越界。
- 桌面和手机截图已逐张检查；手机 390×844，浮窗 left=82/right=382/top=271/bottom=588，无横向溢出。修复了入口靠右时文字换行，最终截图 `.tmpaudit/demo-floating-mobile.png`，桌面 `.tmpaudit/demo-floating-desktop.png`。
- `git diff --check` 通过，仅有已有换行规范提示。
- 质量复查：沿用 Vue、localStorage、现有开源图标，无新增依赖；写盘成功后才更新内存及成功提示。需求复查：移除历史入口、可移动、小浮窗、多条存档及保存反馈均有对应实现和证据。

未改后端 API、数据库、普通任务恢复规则或生成源文件。未接入用户当前浏览器标签页及真实后端会话；继续已有任务保留最新内容，后端文件仍取决于原后端可用性。
