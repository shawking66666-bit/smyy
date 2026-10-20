# smyy · 数模演易前端

Vue 3 + TypeScript + Vite + Element Plus + Pinia，**hash 路由**，开发端口 **5181**。

后端是同仓库的 [`agent-platform-java/`](agent-platform-java/)，默认 `:8080`。**本文只讲前端怎么跑**，后端启动看 [agent-platform-java/README.md](agent-platform-java/README.md#本地启动)。

## 目录

```text
src/
├── api/         请求层：http（统一出口·401 刷新·SSE）/ agui / auth / session / artifact / attachment…
├── stores/      Pinia：analysis / animation / codegen / sandbox / tasks / user …
├── views/       路由页：LoginView / PrototypeShell / WorkbenchView / ArtifactView / FileEditorView …
├── components/  组件（sandbox 面板为主，其余为规划占位）
├── config/      运行期配置（读 .env.local，agentId 运行时推导）
├── utils/       纯函数：nameUuid / parseToolExec / analysis/*
├── engine/      本地代码执行引擎
├── legacy/      原型移植层（prototype/ 与 bridge/ 皆为生成产物）
├── router/  styles/  types/  data/  hooks/  directives/
└── main.ts / App.vue
```

`legacy/prototype/core.ts` 与 `views/PrototypeShell.vue` 由 `scripts/port/build-port.mjs` 生成，**手改会被覆盖**，改原型后重跑脚本。

## 启动

前置：Node.js 20+、pnpm。

```bash
pnpm install --frozen-lockfile    # 装依赖（锁版本，不动 lock）
cp .env.example .env.local        # 首次：生成本地配置（Windows 直接复制文件即可）
pnpm dev                          # → http://localhost:5181/#/login
```

登录页**必须带 `#`**；写 `/login` 会落到首页 `#/`。

`.env.local` 里只需关心一项：`VITE_BACKEND_TARGET`（默认 `http://localhost:8080`）。改完**必须重启 vite**，环境变量是编译期注入的。

## 后端

- 源码在 `agent-platform-java/`，启动方法见该目录的 README（默认 `:8080`）。
- 前端代码一律写相对路径（`/api`、`/agui`、`/covers`），由 `vite.config.ts` 代理到 `VITE_BACKEND_TARGET`。
- 判断某个端点存不存在**不能只看状态码**：未知 `GET` 路径会被后端 SPA 兜底成 `200 + HTML`，要看响应体是不是 JSON。
- 智能体按**目录名**识别：`VITE_SMYY_AGENT_NAME` 对应后端 `workspace/agents/<目录名>/`；agentId 由目录名运行时推导，**不要硬编码 UUID**。核对：`node scripts/sandbox/check-agent-id.mjs <目录名>`。

## 常用命令

| 命令 | 作用 |
|---|---|
| `pnpm dev` | 开发服务器 `:5181` |
| `pnpm build` | 校验 Python → `vue-tsc` → 产物到 `dist/` |
| `pnpm preview` | 预览构建产物（同样走 proxy） |
| `pnpm test` | `node:test` 单测（`tests/*.test.mjs`） |
| `pnpm python:check` / `python:prepare` | 检查 / 准备沙箱 Python 运行时 |

## 开关

都在 `.env.local`，彼此独立：

| 变量 | 值 | 作用 |
|---|---|---|
| `VITE_AUTH_MODE` | `real` / `mock` | 登录走后端还是本地演示账号 |
| `VITE_ANALYSIS_MODE` | `real` / `mock` | 是否真调智能体做分析 |
| `VITE_SANDBOX_MODE` | `real` / `mock` | 沙箱走真会话还是本地假会话 |
| `VITE_SANDBOX_EXEC_CHANNEL` | `local` / `backend` | 代码执行通道（`local` 只支持 JS/TS，非安全隔离） |

后端没起时把上面两个 `MODE` 设为 `mock` 仍可演示全流程。完整清单见 `.env.example` 与 [docs/smyy配置清单.md](docs/smyy配置清单.md)。

## 排坑

- **`Failed to resolve import "file-saver"`**（或 `jszip` / `html2pdf.js`）：不是代码问题，是 `node_modules` 没装全，重跑 `pnpm install --frozen-lockfile`。自查：`ls node_modules | wc -l` 应为 19。
- **`pnpm dev` 起不来、提示 esbuild 缺失**：构建白名单没生效，检查 `.npmrc` 与 `pnpm-workspace.yaml` 的 `allowBuilds`。
- **改了 `.env.local` 不生效**：没重启 vite。
- **刷新子路由 404**：路由是 hash 模式，地址里要带 `#`。

## 其他文档

- [docs/smyy配置清单.md](docs/smyy配置清单.md) — 各项配置的逐条说明
- [docs/sandbox-python-ide.md](docs/sandbox-python-ide.md) — 沙箱与 Python 运行时
- [docs/工程范式参考.md](docs/工程范式参考.md) — 分层与代码风格
- [agent-platform-java/README.md](agent-platform-java/README.md) — 后端启动、认证、权限码
