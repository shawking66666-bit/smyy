# 智能体输出显示过滤

- 任务类型：Bounded
- 依据：TJDC 建模助手的产物交接协议、平台实际注入消息、既有 tjdc 过滤内核；kuaike 仅作实现参考
- 目标：实时流、历史恢复和通知触发的同步共用显示规则，默认启用

## 范围与规则

- 隐藏以 `[异步任务完成通知]`、`[停滞自检]`、`[HITL_RECOVERY]` 开头的框架通知消息。
- 不把 `[DECISION]`、`[LOG]`、`[PLAN]`、`[PROGRESS]` 标签视为本项目内部协议：没有平台注入依据，可能是正常决策、计划或用户输入。
- 隐藏行首 `<system-notification>` 多行通知块，闭合后的正文保留；不闭合则隐藏到消息结束。
- `[进度]` 省略状态为 `执行中` / `已完成` 的常态行；等待人工、已阻塞、部分完成转换为中文状态/待办/下一步；未知或缺失状态保留原文。混有普通说明的代码围栏不能整段删除。
- `[HITL_REQUIRED]` 转为“需要你确认”提示并完整保留问题/选项/影响；不能假定表单总能登记或恢复成功。
- `【TASK_RESULT】` 的状态、说明、缺件影响和下一步转换为中文回报，内部产物清单/字段名不铺正文；完整原文保留在消息数据中，工作台实时渲染收进过程折叠。有代码围栏时以闭合围栏为回报边界，后续普通正文继续显示；无显式结束标记也在收尾时转换。off 回退保留原文。普通 JSON 不按 question_id、primary_artifacts、qa_report 等字段名隐藏。
- 默认不短写任务 ID、会话路径、相对链接与哈希：TJDC 的逐问模型选择、沙箱运行和 S4 版本核验需要这些原值。短写仅作为显式开启的可选能力。
- 普通正文、Markdown 表格、普通代码围栏、用户本地输入、错误块与待填表单保留。
- 框架以 user 角色写入的远端通知不冒充真实用户：支持 synthetic 元数据、压缩摘要 id，以及明确的平台通知前缀；本地用户发送相同前缀的输入保留。
- `[平台留痕]` 的审批超时信息必须可见，显示身份为“系统”，不伪装成用户发言；优先级高于 synthetic 隐藏规则。
- 仅处理展示结果，不改原始消息、AG-UI 事件、产物探测、工具执行、闸门状态或后端数据。
- 默认 `on`，保留 `off` / `shadow` 环境变量与本地覆盖，用于回退。
- 不新增依赖；不迁移 kuaike 的教材专用产物目录过滤。

## 代码与业务依据

- `agent/数学建模解答助手/skills/mm-0-产物交接协议/SKILL.md`：TASK_RESULT 的四种状态、逐问台账、原样路径、人工确认和五种进度状态。
- `agent/数学建模解答助手/AGENTS.md`：逐问模型选择、用户运行后回传、缺件即停、S4 证据核验；静态检查不能当作数值通过。
- `agent-platform-java/backend/.../service/AgentRuntimeService.java`：transcript 会透传 metadata.synthetic，压缩摘要 id 前缀为 `__compaction_summary__:`。metadata 可缺省，兼容没有该字段的旧版本。
- 本地 `agent-platform-java` 和 `agent-platform-245` 的 `AguiWakeupTarget`、`SessionProgressService`、`HitlRecoveryGuardMiddleware`：三类明确的内部注入前缀。
- 两个副本的 `HitlTimeoutReaper`：`[平台留痕]` 为用户需要知道的审批超时事实，必须可见。

这些是本地定义与源码证据，不代表已验证远端部署与本地版本完全一致。

## 验收与验证

1. 分片到单字符的流式协议头不闪现，最终结果与完整文本过滤一致。
2. 实时块与沙箱对话（含恢复/轮询的消息）使用同一过滤规则；纯协议气泡不留空壳。
3. 原始消息不被改写；普通正文、用户消息、代码、错误和交互卡片保留。
4. `node --test tests/dialogue-filter.test.mjs tests/live-channel.test.mjs tests/continuity.test.mjs` 通过。
5. `npm test`、`npm run build`、`git diff --check` 通过。
6. 手工路径：`#/work` 查看实时正文与过程折叠，`#/sandbox/work/:problemId` 查看对话、刷新与待填表单。

## 状态

本地实现与验证完成，未部署。

| 验收 | 证据 |
| --- | --- |
| 分片与保留规则 | 过滤用例包含所有切分位置、单字符递增显示、跨片 CRLF、长协议行、普通代码/表格、闭合/未闭合通知块 |
| 实时 / 历史一致 | `live-channel` 覆盖事件 → 打字机 → HTML，`dialogue-filter` 覆盖沙箱显示，`continuity` 覆盖本地输入确认与去重；原始文本不改写 |
| 全量测试 | `npm test`：178/178 通过；定向的过滤/事件流/会话连续性用例 78/78 通过 |
| 构建 | `npm run build`：Python 运行时校验、vue-tsc、Vite 均通过 |
| 浏览器 | `node .artifacts/verify/dialogue-filter/browser.mjs`：Chrome 无头浏览器通过，0 pageErrors；真实 ChatPanel 与实时渲染器，受控消息数据，API 请求由验证夹具拦截 |
| 补充检查 | `git diff --check` 通过 |

首次打包遇到系统 TEMP 下 esbuild 临时文件删除被拒；仅在构建子进程中设置
`TEMP` / `TMP` 为项目内 `node_modules/.tmp/dialogue-build` 后构建通过，无全局环境修改。

浏览器验证覆盖协议隐藏、消息计数、无空气泡、逐字生成、历史替换、错误可见，
以及逐问模型 JSON、路径/哈希保留、平台留痕以系统身份可见、表单缺失时人工确认提示可见，
待填卡片仍能选择并启用提交按钮。没有点击提交或调用真实模型；
未把夹具验证称为真实账号/后端端到端验证。截图位于
`.artifacts/verify/dialogue-filter/browser.png` 与 `browser-business.png`。

## 使用与回退

规则入口：`src/utils/analysis/live/filter.ts`。所有客户端显示入口经 `display.ts` 适配。
默认启用；若浏览器以前显式设为 shadow/off，则保留该覆盖。
可在控制台执行 `localStorage.setItem('tjdc.dialogueFilter', 'on')` 并刷新启用；
改为 `off` 可显示原文，改为 `shadow` 可仅统计。移除该键恢复环境变量/默认值。

完整刷新后，若真实用户输入本身以保留协议标记开头，纯文本 transcript 无法再识别其
本地来源，可能按明确的平台通知前缀隐藏；普通英文计划/决策标签不在此集合，
自然语言前缀或代码围栏中的引用保留。
产物列表与后端文件未调整；任务开始前已有的 `public/python/runtime.json` 改动保留。
