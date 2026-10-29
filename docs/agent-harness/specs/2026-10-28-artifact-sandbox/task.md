# 产物栏代码文件的沙箱入口

类型：Bounded；状态：READY_TO_SHIP（本地实现及验证完成，未部署）。

目标：在工作台产物栏的代码卡片旁提供“进入沙箱”，打开当前任务同一会话中的确切代码文件。

范围：复用现有沙箱编辑器、交接单和 Element Plus VideoPlay 图标；不新增依赖。开源参考 https://github.com/element-plus/element-plus 。保留文件预览、产物过滤和下载行为，不修改生成的 PrototypeShell、不改后端、不自动执行代码。

验收：
1. 代码卡片有独立沙箱按钮；分析稿、图片等无此按钮，不产生嵌套 button。
2. 点击打开当前任务的 `/sandbox/editor/{caseId}`，交接单记录原始完整文件路径；不新建会话、不发 run。
3. 编辑器优先打开被点的完整路径，同名 main.py 不串文件；旧选择不抢占新入口，指定文件缺失时提示，不默默打开其他代码。
4. 普通预览和刷新继续可用；按钮有键盘焦点、进入/退出与悬停/按下动画；手机无横向溢出。
5. 运行真实实现回归、浏览器交互、类型检查与构建；远端真实账号及代码运行不纳入本轮完成声明。

计划：卡片与事件委托 → 现有交接通路接入 → 精确文件选择 → 测试与验证。

边界依据：core.ts 自 2026-10-19 起手工维护、2026-10-27 拆分为模块，原生成器禁止覆盖；本轮只改手工模块。

## 实现与验收证据

| 验收 | 实现与证据 | 结果 |
|---|---|---|
| 代码专属入口 | cardHTML 按代码类型生成预览与沙箱两个相邻按钮；独立 Chrome 检查 3 个代码按钮、分析稿无按钮、无嵌套 button | 通过 |
| 原任务与会话 | artifactSandbox 通过当前任务 caseId 写入既有交接单；实际路由打开 FileEditorView，sandbox.sessionId 保持 main-code-entry，任务总数仍为 1 | 通过 |
| 精确文件 | 交接单新增可选 artifactPath；真实编辑器分别打开 q01/main.py、q02/main.py 和 model.js；再次进入时旧选择不抢占，缺失路径提示且 selectedPath 为空 | 通过 |
| 预览、刷新与交互 | 事件委托保留预览分支；刷新后按钮可点击；点击 SVG 子节点也能跳转；键盘聚焦通过。CSS 入场/悬停/按下、Web Animations 退出；支持减少动态效果 | 通过 |
| 视觉与响应式 | 查看 artifact-sandbox-desktop.png / artifact-sandbox-mobile.png；桌面卡片保留预览、下方蓝色入口；390px 手机单列无横向溢出 | 通过 |
| 运行边界 | 浏览器请求记录均为 GET；保存离开前对话快照，未调用 run/stop/clear | 通过 |
| 类型检查 | npx vue-tsc -b --pretty false | 通过 |
| 全量回归 | npm test；.tmpaudit/artifact-sandbox-tests.log | 203/203 |
| 生产构建 | npm run build；TEMP/TMP 指向项目内 .tmpaudit/esbuild-temp；.tmpaudit/artifact-sandbox-build.log | 通过，Vite 10.83 秒 |
| 差异检查 | git diff --check | 通过 |

浏览器探针：`.tmpaudit/check-artifact-sandbox-ui.mjs`；结果日志：`.tmpaudit/artifact-sandbox-ui.log`。使用独立临时 Chrome、真实路由/编辑器/状态仓及模拟 HTTP；未使用用户当前标签页或账号，未执行代码。首次验收页用了运行时模板而没有渲染 RouterView，改成标准渲染函数后通过；产品代码未为此调整。

复查：路径保持接口原值，显示文件名与实际定位路径分开；右栏重用时事件从容器读取最新 caseId；已有预览/下载、过滤逻辑保持；没有新增依赖、后端或数据库修改。当前工作区其他已有改动保留。

限制：未验证远端真实账号和文件执行；执行能力仍取决于现有沙箱支持的语言及依赖。新入口不自动运行代码。
