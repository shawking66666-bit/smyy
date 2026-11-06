# 工作台智能体状态机 · Progress

## 状态

已完成（2026-10-25）。等真实后端联调。

## 证据

### 类型检查

```text
cd e:\调查演易\tjdc
npx vue-tsc -b
→ exit 0（无 TS 错误）
```

### 生产构建

```text
npx vite build
→ ✓ built in 13.30s / 11.69s（两次构建均通过）
dist/assets/index-*.js 中九态文案全部命中：
空闲 / 连接中 / 思考中 / 等待用户确认 / 后台运行 / 完成 / 失败 / 取消中 / 恢复中
```

### 单元测试

```text
node --test tests/*.test.mjs
→ tests 158 / pass 158 / fail 0
```

新增 `tests/workbench-agent-state.test.mjs` 共 11 例：九态主链、取消期间 failed 忽略、
聚合优先级、并行说明、取消处理器成功/抛错、恢复命中/未命中、跳过等待、自动回落、
终态保护、活动量去重。

> 顺带修正：`tests/resolve-case.test.mjs` 的 esbuild define 把 `process.env.NODE_ENV`
> 定义成了标识符 `production`（应带引号）。此前分析 store 不引 Vue，这段代码从未执行；
> 接入状态机后 Vue 被带进测试 bundle 才暴露。已改成 `'"production"'`。

### 浏览器实测（dev server，无后端）

用 `vite` dev server 在 `#/work` 视图驱动状态机：

| 驱动 | 徽标 | 状态点颜色 |
| --- | --- | --- |
| `agentClearAll()` | 空闲 | rgb(143,166,173) |
| `agentConnect` | 连接中 | rgb(30,111,168) |
| `agentStreamEvent(RUN_STARTED)` | 思考中 | rgb(18,165,148) |
| `agentWaiting` | 等待用户确认 | rgb(217,144,28) |
| `agentBackground` | 后台运行 | rgb(91,110,224) |
| `agentDone` | 完成 | rgb(43,164,113) |
| `agentFailed` | 失败 | rgb(217,92,69) |
| `agentCancelling` | 取消中 | rgb(192,57,43) |
| `agentRecover` | 恢复中 | rgb(23,162,196) |

- 双通道并行时徽标显示「思考中 · 2 路」，面板说明为
  「题目分析、动画生成 同时进行 · …」，工具次数 / 最近工具 / 输出字数按通道分别显示；
- 面板点击外部关闭、Esc 关闭正常；窄视口下以徽标右缘对齐、不溢出；
- 等待确认时点「取消」→ 状态机回到空闲，取消处理器被调用；
- 混合状态串色回归：聚合为「思考中」时，面板里失败通道仍保持红色
  （`as-run state-failed` → rgb(217,92,69)），不会被根状态染色。

## 未验证

- 真实后端（245）上的分析 / 闸门 / 动画 / 代码全链路状态切换；需要登录态与后端。
- 取消时后端 `interruptSession` 的真实耗时与失败路径（本地无后端，未实测）。
- `prefers-reduced-motion` 的视觉效果只做了 CSS 静态检查，未在系统设置下实测。