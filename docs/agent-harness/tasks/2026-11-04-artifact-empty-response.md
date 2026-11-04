# Task: 产物栏空目录诊断

## 最新复查（2026-11-04）

用户再次提供浏览器当前请求：`GET /api/agents/14ef7e16-06c8-34ff-8845-c19866cb2689/sessions/main-4667f7ec-f53a-4201-9f09-9aa4e8fa1a7a/artifacts`，Response 为 `[]`（用户未提供 HTTP 状态码）。这是当前证据，不能继续把此前的两个空目录当作最新响应。

- 当前 `.env.local` 的智能体代理仍指向 `192.168.1.245:8084`；业务侧 localhost 配置不改变 `/api/agents` 的目标。
- 前端 `fetchArtifactTree → flattenFiles → resolveQuestionAnalyses → pickMainFiles` 中，接口数组在分类前已经为空，因此本次响应不支持“文件被五类筛选隐藏”的解释；也不能据此证明浏览器会话绑定正确。
- 对照当前 Java 源码：`tree()` 读取解析后的本会话 artifacts 及血缘服务返回的子会话目录，`mergedArtifactRoots()` 在合并内容为空时返回 `[]`。`collectChildren()` 对不存在目录返回空列表，对不可读目录记录 WARN 后也可能返回空列表。此响应不能区分目录定位错误、空目录、读取失败或子会话关联缺失。远端运行版本尚未核实。
- 截图“同步异常”来自 `fetchSessionClock` 的运行状态/事件请求失败，与产物树是独立请求，不能直接认定二者同源。
- 本次实时请求远端 `/actuator/info` 得到 HTTP 200、`text/html`、SPA 页面，未获得 workspace-root；无登录凭证调用本地产物代理得到 HTTP 401，不能代替用户认证后的响应。
- 本次执行 `node --test tests/paper-sources.test.mjs tests/artifact-retention.test.mjs`，24/24 通过；这只验证本地实现，不代表远端产物恢复。

用户确认暂时无法访问服务器。未修改业务代码、代理、会话映射或用户文件；原产物恢复仍未完成。后续需核对运行实例的有效 workspace-root、该会话解析后的 campaign/session 目录及其 artifacts 内容、相关“跳过不可读目录”日志，以及同一用户下的子会话关联；目录证据明确后再决定修复位置。

## Status / Kind

`BLOCKED`（前端诊断已修复，原文件恢复需服务端目录/关联取证）；`Bounded`。

## Evidence

用户提供会话 `main-4667f7ec-f53a-4201-9f09-9aa4e8fa1a7a` 的真实 `/artifacts` 响应：根节点 artifacts 下只有 `artifacts/artifacts` 和 `artifacts/user-4mbvi2` 两个目录，二者 children 均为空，没有任何 file 节点。前端 flatten 后文件数为 0，筛选器未收到文件，不能据此判定删除。

当前智能体代理仍为远端 8084，本次会员/案例修复只为 `/api/smyy` 补充专用代理，不改智能体目标。此次清理脚本未对该远端会话执行。

本地后端源码的 tree 接口依赖当前 workspace-root、会话 campaign 定位和 sessionLineageService；既有源码按父会话及子会话 artifacts 目录聚合。远端运行版本、实际目录、文件权限、子会话关联均未验证。未认证请求返回 401；远端 actuator 路径返回 SPA HTML，不能用它判断后端健康或根目录。用户目前没有服务器 SSH/目录信息。

## Change / Acceptance

- [x] 后端返回非空目录树但无文件时明确提示“后端只返回空目录”，不再写“这个会话还没有产物”。
- [x] API 入口拒绝非数组响应，不将格式错误静默变成空产物；保留最后一次成功计数。
- [x] 使用用户提供的真实目录结构补充刷新链路测试。
- [ ] 服务端定位当前 workspace-root 与该会话 campaign，核对原文件是否仍存在。
- [ ] 对照该会话历史交付的子会话 ID 核对聚合血缘，验证原产物恢复。

不扩大到跨会话扫盘、不猜测恢复路径、不关闭五类过滤来掩盖空响应，也不删除或移动任何用户产物。

## Verification

`node --test tests/paper-sources.test.mjs tests/artifact-retention.test.mjs`：24/24 通过，包括真实空目录响应和非数组响应。

`node node_modules/vue-tsc/bin/vue-tsc.js -b`：通过。`git diff --check`：通过，仅现有换行符提示。

以上验证只证明前端正确识别接口返回内容，不证明远端原文件已恢复。恢复工作仍被服务端访问条件阻断。

## 并行覆盖与前后对照

本次产物开发期间确实发生另一个操作覆盖 render.ts，用户确认另一处停止后进行合并。不能把这个事实直接当成当前空响应的原因。

将用户提供的同一份真实空目录响应分别交给改动前 `fdacee6` 的真实渲染实现和当前实现（通过 esbuild 在内存编译）：两者均为 rawFiles=0、shown=0。对照去除 CRLF 差异后的 `sessionThreadFor` 与 `threadIdsForCase`，两个会话选择函数与改动前一致；产物接口路径模板和 Vite 智能体代理规则未改。此对照说明仅回退过滤无法从这份响应恢复文件，但尚不能证明浏览器当前绑定与历史产物会话相同。

控制台 `/interrupts` 404 另发现明确接口契约不一致：当前后端源码提供 `GET .../live-interrupts` 并返回字符串 ID 数组。前端已改为对应路由并兼容字符串/对象条目，查询仍只有 GET，不会修改会话映射、取消中断或删除产物。真实远端的新端点行为待认证浏览器验证。

`node --test tests/interrupt-compatibility.test.mjs tests/interrupt-release.test.mjs tests/session-probe.test.mjs tests/paper-sources.test.mjs tests/artifact-retention.test.mjs`：70/70 通过。类型检查与差异检查通过。未将控制台 404 的修复称作原产物恢复。
