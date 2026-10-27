# 工作台智能体状态机 · Plan

## 实施顺序（垂直切片）

### T1 状态机模块（新文件）

`src/stores/workbenchAgent.ts`

- 九态类型 + 迁移表 `ALLOWED` + 聚合优先级；
- 通道记录（reactive）：`analysis` / `chat` / `animation` / `code:<qi>`；
- 上报 API：`agentConnect / agentTouch / agentStreamEvent / agentActivity /
  agentWaiting / agentResumed / agentBackground / agentDone / agentFailed /
  agentRecover / agentRecoverMiss / agentSkip / agentCancel* / agentDetail`；
- 活动量缓冲（160ms 合并刷新）：事件流自行计数，通道给了权威进度后只认权威值，避免工具次数翻倍；
- 终态停留与自动回落：完成 12s、失败 30s、空闲 45s（可经 `setAgentHoldTimings` 调整）；
- 取消处理器注册口（`setAgentCancelHandler`）与 `cancelAgentRun`。

### T2 通道接线

- `src/stores/analysis.ts`
  - `start()`：起跑报连接中，`onEvent` 报事件、`onProgress` 报活动量，`onGate` 报等待确认；
  - 流收尾进入 `harvesting` 报后台运行；`settle` / catch / follow 报完成或失败；
  - `askAgent()` 独立 `chat` 记录；闸门槽加 `owner` 以区分分析 / 对话；
  - `reuse()` 报恢复中 / 完成 / 未命中；
  - `skip / suspend / cancelRun / reset` 收口；`cancelRun` 为监控面板新增的取消入口。
- `src/stores/animation.ts`
  - `start()` 报恢复中 → 等待确认 / 连接中 → 思考中 → 后台运行 → 完成 / 失败；
  - `reuse()`、`reset()`；新增 `cancel()`。
- `src/stores/codegen.ts`
  - 按问上报连接 / 思考 / 后台 / 完成 / 失败；
  - `reuseQuestion()`、`reset()`；`skipQuestion(qi, reason?)` 可带取消话术；新增 `cancelQuestion()`。

### T3 顶栏 UI

- 新增 `src/components/workbench/AgentStateBadge.vue`
  - 徽标：状态点 + 状态名 + 已用时 + 并行通道数；活动态脉冲；
  - 面板：聚合说明、通道列表、取消按钮、最近状态变化；
  - 每秒自走计时；点击外部 / Esc 关闭；`prefers-reduced-motion` 降级。
- `src/views/PrototypeShell.vue`
  - 顶栏挂载 `<AgentStateBadge />`（`#w-stage` 之右）；
  - 注册取消处理器：先中断本题全部会话，再让本地通道收手。

### T4 测试

`tests/workbench-agent-state.test.mjs`

- esbuild 打包 TS 模块，`vue` 用恒等 `reactive` 打桩；
- 覆盖九态主链、聚合优先级、取消处理器成功/抛错、恢复命中/未命中、跳过等待、
  自动回落、终态保护、活动量去重。

### T5 校验与落档

- `npx vue-tsc -b`、`npx vite build`、`node --test tests/*.test.mjs`；
- 浏览器（dev server）实测九态文案与配色、面板、取消；
- 本目录 spec/plan/tasks/progress + `.workbuddy/memory/2026-10-25.md`。

## 风险与边界

- **不碰后端**：所有状态由既有 SSE 事件、闸门与产物轮询推导；取消复用既有 `interruptSession`。
- `analysis.ts` 引入 `workbenchAgent` 后，测试打包会把 Vue 带进 bundle。
  已修正 `resolve-case.test.mjs` 里 `process.env.NODE_ENV` 的 esbuild define
  漏写引号的问题（原先写成标识符 `production`，只因分析模块没引 Vue 才没暴露）。
- 终态自动回落是**显示层**行为，不动三条通道自己的状态；面板历史保留。
- 取消处理器按 `run.channel` 分派；`chat` 与 `analysis` 共用会话中断，按分析收口。
- 动画取消保留已收到的档位，不清空右栏。

## 不做的事

- 不改沙箱工作台 `WorkbenchView.vue` 的运行状态点（那是本地执行通道，不属于三条智能体链路）。
- 不把 `#w-stage` 的流程闸门文案并进状态机 —— 两者回答不同问题：下一步该点什么 vs 智能体在做什么。
- 不新增依赖、不改构建配置。