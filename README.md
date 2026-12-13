# smyy · 数模演易前端

数模演易的前端工作台，基于 **Vue 3 + TypeScript + Vite + Element Plus + Pinia** 构建，使用 hash 路由，开发端口为 `5181`。

本 README 只说明本项目的前端启动方式。后端是独立仓库：业务后端见 [`agents-backend-smyy/README.md`](../agents-backend-smyy/README.md)，智能体平台见 [`agent-platform-java/README.md`](../../象数演易/agent-platform-java/agent-platform-java/README.md)。这些链接使用本机工作区布局，单独克隆前端时需要另行取得对应后端。

## 项目结构

```text
smyy/
├── src/                    # 前端源码
├── public/                 # 静态资源
├── scripts/                # 构建与运行检查脚本
├── tests/                  # 前端测试
├── agent/                  # 智能体定义与技能，保留原有五个目录
├── docs/                   # 设计、接口约束与任务验证记录
├── outputs/                # 历史验收证据与验证输出
├── .artifacts/             # 本地临时验证与构建工作区（忽略）
├── dist/                   # 前端构建产物
├── .env.example            # 环境变量模板
├── package.json            # 前端脚本与依赖
└── vite.config.ts          # Vite 配置与后端代理
```

完整目录职责和本次清理记录见 [项目结构说明](docs/project-structure.md)，手工脚本入口见 [scripts/README.md](scripts/README.md)。

临时构建、截图和手工验证输出放在 `.artifacts/<任务>/`；工具缓存留在本机并忽略，不提交 Git。`outputs/` 中已跟踪的历史验收证据继续保留。

上传服务器前请核对 [245 与 86 部署路径说明](docs/deployment-paths.md)，尤其是服务器反向代理与后端持久案例目录。

## 前置环境

- Node.js `20+`
- pnpm
- 可访问并已启动的后端服务，默认地址为 `http://localhost:8080`

如果还没有安装 pnpm：

```bash
npm install --global pnpm
```

## 启动项目

### 1. 启动后端

后端启动、数据库、Redis、环境变量和模型配置均在独立项目中维护：

业务后端：[`agents-backend-smyy/README.md`](../agents-backend-smyy/README.md)；智能体平台：[`agent-platform-java/README.md`](../../象数演易/agent-platform-java/agent-platform-java/README.md)。

请先按照对应后端 README 启动服务，并使下方代理地址与实际监听地址一致。未配置时默认使用 `8080`。

### 2. 启动前端

在本项目根目录执行：

```bash
pnpm install
```

复制环境变量模板：

```bash
# Windows PowerShell
Copy-Item .env.example .env.local

# macOS / Linux
cp .env.example .env.local
```

如后端不是默认地址，修改 `.env.local`：

```dotenv
VITE_BACKEND_TARGET=http://localhost:8080
```

启动开发服务器：

```bash
pnpm dev
```

启动后访问：

```text
http://localhost:5181/
```

前端通过 `vite.config.ts` 将以下请求代理到后端：

- `/api`
- `/agui`
- `/covers`

修改 `.env.local` 后需要重启 Vite 才会生效。

### 连接 8084 的智能体历史对话

在 `.env.local` 中设置智能体平台地址，业务侧 `VITE_BACKEND_TARGET` 使用当前环境的原值：

```dotenv
VITE_BACKEND_TARGET_AGENT=http://192.168.1.245:8084
```

重启前端并重新登录后，点击页面左下角「历史对话」。窗口按当前智能体账号读取会话列表（含归档），支持搜索和向前加载消息；查看不会触发任务运行或停止。`VITE_SMYY_AGENT_NAME` / `VITE_SMYY_AGENT_ID` 必须对应目标平台的智能体。

`/agent-auth`、`/api/agents` 与 `/api/config/upload-policy` 由 Vite 代理到智能体平台，生产部署需配置同样的反向代理。工作台选文件时读取上传策略里的 `attachmentMaxBytes`，策略不可用时由上传接口判定大小。平台的 `sessions` 由后端接口读取，浏览器不直接访问磁盘；当前接口依赖平台会话状态，不能保证状态被清理后仍能从残留 JSONL 恢复。不同部署的登录态和旧任务绑定不会自动共用。

## 常用命令

```bash
pnpm dev             # 启动开发服务器
pnpm dev:fast        # 跳过 Python 运行包准备，直接启动 Vite
pnpm build           # 类型检查并构建生产文件
pnpm preview         # 预览构建产物
pnpm test            # 运行前端测试
pnpm python:check    # 检查本地 Python 运行环境
pnpm python:prepare  # 准备本地 Python 运行环境
```

构建产物默认输出到 `dist/`。如果只需要查看前端静态页面，可以先执行 `pnpm build`，再执行 `pnpm preview`；需要真实登录、智能体调用和数据读写时，仍然必须启动后端。

## 常见问题

### 页面能打开，但接口请求失败

检查：

1. 后端是否已经启动
2. `VITE_BACKEND_TARGET` 是否指向正确地址
3. 后端是否监听 `8080` 端口
4. 修改环境变量后是否重启了 Vite

### 依赖安装或启动时报缺少包

在项目根目录重新安装依赖：

```bash
pnpm install --frozen-lockfile
```

### 需要修改后端配置

不要在本 README 中补充后端启动命令。请直接查看并维护：

业务后端见 [`agents-backend-smyy/README.md`](../agents-backend-smyy/README.md)，智能体平台见 [`agent-platform-java/README.md`](../../象数演易/agent-platform-java/agent-platform-java/README.md)。

## 开发约定

- 前端接口使用相对路径，不要在业务代码中写死后端域名
- `src/legacy/` 中部分文件由脚本生成，修改前先确认对应的源文件和生成脚本
- `.env.local` 仅用于本地配置，不要提交密钥和机器专属配置
