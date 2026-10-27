# 项目长期事实（smyy 数模演易）

## 仓库分工（最容易踩的坑）

| 用途 | 路径 |
|---|---|
| 前端（Vue3 + Vite） | `D:/Desktop/数模演易总文件/smyy/smyy` |
| **真实后端**（案例库接口，8081） | `D:/Desktop/数模演易总文件/agents-backend-smyy/agents-backend-smyy`（包名 `com.tipdm.agent.demo`） |
| 旧后端副本（勿改 Smyy 代码） | 本仓库的 `agent-platform-java/`、`agent-platform-245/` —— 里面的 Smyy 类停留在 2026-10-20，缺 summary / asset / cover |

改案例库功能，**只改 `agents-backend-smyy`**。

## 运行环境

- 数据库：`agents_backend_smyy` @ `192.168.1.245:5432`，账号密码均 `agent_platform`（**多机共享库**，改数据前先备份）。
- 前端 `.env.local` 的 `VITE_BACKEND_TARGET` 决定代理目标（优先级高于 `.env`）。
- 本机**没有安装 Maven**。编译后端用：
  `javac -cp "<fat jar 解出的 BOOT-INF/lib>\*;target/classes" -sourcepath src/main/java ...`；
  打包用 `jar uf`。原 jar 常被安全删除钩子锁住，新产物另存带日期的文件名。

## 案例内容存储

- 内容根（`SMYY_CASE_CONTENT_ROOT`）必须**只有一份**（服务器）。本地 `public/cases` 只作历史备份。
- DB 只存相对路径；`*_files_json` 是渲染事实来源，`*_file_name` 只是单文件兜底。
- 2026-10-26 起：文件保留上传原名，不再自动重命名；同一文件不再同时生成「主文件 + 原名副本」两份。

## 环境事实

- **245 只是临时环境**（2026-10-27）。正式/公网环境在**公司服务器，由前辈部署，访问是 https**。
  由此三条：
  ① 交付形态是「前端 dist + 后端 jar」，交给前辈替换，不是自己 push 就上线；
  ② 判断浏览器能力（File System Access、安全上下文等）以 https 为准，别拿 http 当结论；
  ③ 245 上的数据库改动、磁盘操作只影响临时环境，不能算正式环境已修。
- 245 后端的 JWT secret 与 `.env` 里的 `AGENT_PLATFORM_JWT_SECRET` **不一致**，自签 token 打 245 会 401。
- `/covers/**` 从未实现（全 404）。案例封面走 `/case-files/<protoId>/cover/...`。
- 245 无 SMB/NFS，SSH 需要密码 —— 涉及服务器磁盘的操作需要人工配合。

## 原型代码模块地图（2026-10-27 起，改功能先看这里）

`src/legacy/prototype/core.ts` 已是 **716 行门面**（只留 demoProblem / sendFromHome / openDetail /
openWorkFromDetail / initPrototype / installPrototypeGlobals + re-export）。**不要往里加实现**：

| 要改的东西 | 去哪 |
|---|---|
| 静态数据、题库、案例内容 | `data/`（`problems.ts` / `ui.ts` / `cases/pN.ts`） |
| 共享状态、DOM 工具 | `shared/`（`state.ts` 的 `runtime` 对象 / `dom.ts`） |
| 首页、轮播、筛选、题库接管、卡片封面 | `home.ts` |
| 详情页四个面板、代码卡、成果下载、赛题数据 | `detail/`（`index.ts` 调度 / `code.ts` / `guide.ts` / `result.ts`） |
| 工作台对话、抽屉、闸门、沙箱衔接、右栏 | `workbench/*.ts` |
| 内置动画、真实动画通道 | `animation/` |
| 我的成果、视图切换 | `mine.ts` / `shell.ts` |

- 全局 web 函数集中在 `installPrototypeGlobals()` 的白名单里 —— 新加的 inline onclick 处理函数
  **必须登记**，否则浏览器只在 window 上找不到（`downloadCaseDataZip` 就漏过）。计数 `PROTOTYPE_FN_COUNT` 同步 +1。
- 封面统一走 `utils/caseCover.ts`（`staticCaseCover` / `caseCoverOf`），静态图在 `public/cases/<id>/cover/cover.jpg`（p1–p11）。

## 沙箱产物存储（2026-10-27 起）

- 产物落**服务端**：`<sandbox-root>/<userId>/<protoId>/output/`，接口 `/api/smyy/sandbox/**`（要求登录）。
- `smyy.sandbox-root` 未配置时：内容根为 `<前端>/public/cases` → `<前端>/.sandbox-workspace`（**避开 public，否则被打进 dist**）；
  其它情况 → `<内容根>/.sandbox-workspace`。生产建议显式配 `SMYY_SANDBOX_ROOT`。
- **产物文件名必须保留原名（含中文）**，不能像案例资产那样 ASCII 化 —— 案例代码按名字读写，改名即 FileNotFound。
- 「直写用户本机文件夹」降级为可选增强：仅 Chromium + https 可用，不作为跨步骤传递的依据。

