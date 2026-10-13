# smyy — 数模演易 · Agent 平台 + 智能体定义

**基于官方稳定版 `agent-platform-java v0.1.0`**（harness `2.0.3-tipdm`）。跑起来是三件事：起后端、起前端、备好 Python 环境（最后一件决定智能体能不能真干活）。

> 与上游 v0.1.0 的差异全部列在[第五节「本地改动」](#五本地改动vs-上游-v010)，共 10 处。

## 目录

```text
smyy/
├── dist/                          ← 已构建产物（不想装 Maven/Node 就直接用它）
│   ├── agent-platform-backend.jar   后端（Spring Boot fat jar，需要 Java 21）
│   └── frontend/                    前端静态文件（任意静态服务器托管）
├── agent-platform/                ← 平台源码（官方 v0.1.0）
│   ├── backend/                     Spring Boot 后端
│   ├── frontend/                    React + Vite 前端（无 node_modules）
│   ├── deploy/                      Helm chart（K8s 部署用，含 postgres/redis/ingress）
│   ├── docker-compose.yml           postgres + redis（本地起基础设施）
│   ├── docs/                        协议与契约文档
│   └── scripts/  docker/  README.md（上游原始说明）
├── workspace/                     ← 平台工作区：Agent 定义放这里，产物也写这里
│   ├── agents/
│   │   ├── 数学建模解答助手/         总控 + 3 个子智能体 + 15 个 Skill
│   │   └── 数模动画生成助手/         独立动画生成 Agent
│   └── runtimes/                    运行期产物（自动生成，勿手工改）
├── src/                           ← 数模演易前端工程（Vue3 + TS + Vite，dev :5181，见文末）
├── scripts/                       ← 构建/探针脚本（port/build-port 生成原型层；sandbox 校验）
├── tests/                         ← node:test 单测（continuity / production-flow）
├── backend.env.example            ← 环境变量模板（复制成 .env 再填）
└── .gitignore
```

> ⚠ **后端不在本仓库**：`agent-platform/` 是官方 v0.1.0 源码（保留作参考），前端**已不再打它**；
> 真正的后端是 `E:\象数演易\agent-platform-java`（:8080）。详见文末「smyy 前端工程」。

---

## 本环境实况（已写死的默认配置）

本包是**给这套内网环境用的**，不是通用模板：基础设施不在本机跑 Docker，全部常驻在内网机器上。
下表的值已写死成 `application.yml` 的默认值与 `backend.env.example` 的示例值，**不配环境变量也能直接起**。

| 用途 | 地址 | 说明 |
|---|---|---|
| PostgreSQL | `192.168.1.245:5432` | 库 / 用户 / 密码均为 `agent_platform`（PG 16.15）。Flyway 已迁到 **v53**，与 v0.1.0 一致；实测 JDBC 直连通过 |
| Redis | `192.168.1.245:6379` | **未设密码**，所以 `REDIS_PASSWORD` 必须留空。权限码缓存、`admin:access` 管理员判定都依赖它 |
| 统一认证中心 | `http://192.168.1.96:9623/` | 登录委托给它；权限码走 `GET /api/user/permissions?name=智能体基座` |
| Nexus（Maven 镜像） | `http://192.168.1.186:8081/repository/maven-public/` | 配在 `~/.m2/settings.xml`；离线构建时需要它可达 |

> ⚠ **两个 Redis 别搞混**：`192.168.1.245:6379` 是平台用的（无密码）；`192.168.1.96:6379` 是另一套（**有密码**）。
> 填错的表现：对无密码实例报 `AUTH called without any password configured`，对有密码实例报 `NOAUTH Authentication required`。

**仍然必须自己填的**（属凭证，按本包口径不进 git）：`AGENT_PLATFORM_JWT_SECRET`、`AGENT_PLATFORM_EXTERNAL_KEY`、
`AGENT_PLATFORM_OAUTH_CLIENT_ID`、`AGENT_PLATFORM_OAUTH_CLIENT_SECRET`。前两个缺失会让应用**直接起不来**。

### 这个包是怎么来的（仓库与本地目录的关系）

| 本地目录 | 是什么 | 与本包的关系 |
|---|---|---|
| `E:\agent-platform-java-v0.1.0` | **稳定脚手架**（本机实际运行的就是它） | 本包 `agent-platform/` 的来源；差异见[第五节](#五本地改动vs-上游-v010) |
| `E:\xsyy\test\` | **智能体定义的编写副本**（数学建模解答助手 / 数模动画生成助手 / 设计文档 / 原始素材） | 本包 `workspace/agents/` 的来源 |
| `E:\agent-platform-java-develop` | 早期脚手架（模型走 `model-relay`，已停用） | 仅作配置对照；**它的权限码表是另一套，排查权限问题别参考它** |
| `E:\smyy`（本包） | **交付包** = v0.1.0 脚手架 + 智能体定义，合成一个整体 | —— |

同步方向：在 `E:\xsyy\test\` 改 Agent 定义 → 拷进本包 `workspace/agents/` → **重启后端**。
注意本机跑的平台工作区是 `E:\xsyy\test\workspace`，不是本包的 `workspace/`。

---

## 一、启动后端

**前置**：Java 21；PostgreSQL（需 pgvector 扩展）；Redis（管理端权限判定依赖它，**不是可选**）。
本环境的这两样都已经常驻在 `192.168.1.245` 上（见上一节），**不需要**本地 Docker。

```bash
# 1) 环境变量：复制模板，只需补 4 个凭证项（地址类已写死默认值）
cp backend.env.example .env

# 2) 起基础设施 —— 本环境已常驻 245，跳过这步
#    只有在没有现成 DB/Redis 时才需要：
#    docker compose -f agent-platform/docker-compose.yml up -d postgres redis

# 3) 起后端 —— 三选一
#    a. 直接用已构建的 jar（不需要 Maven）
java -jar dist/agent-platform-backend.jar
#    b. 从源码跑（开发用，改代码即时生效）
cd agent-platform/backend && mvn spring-boot:run
#    c. 从源码打包再跑
cd agent-platform/backend && mvn package -DskipTests && java -jar target/*.jar
```

启动成功的标志（日志里应出现）：

```
Current version of schema "public": <版本号>            ← Flyway 自动建表/迁移完成
Loaded N file-based agent(s) from <workspace>/agents    ← 扫到了工作区里的 Agent
Started AgentPlatformApplication in ... seconds
```

**要点**：

- **`.env` 会被自动读取，不用手工 export**（本地改动 #7）：三种启动方式（在仓库根 `java -jar`、在 `backend/` 下 `mvn spring-boot:run`、在 `agent-platform/` 下跑）都能自动找到 `E:\smyy\.env`。想覆盖某一项，直接设同名环境变量即可——**环境变量优先级高于 `.env`**。
- ⚠ `.env` 是当作 Java properties 解析的，**写 Windows 路径必须用正斜杠**（`E:/smyy/workspace`）：写成 `E:\smyy\workspace` 会被当成转义符吃掉（`\t` `\n` `\s` 全部变形）。
- `AGENT_PLATFORM_WORKSPACE_ROOT` 必须指向本包的 `workspace/`，否则日志是 `Loaded 0 file-based agent(s)`；
- **改了 Agent 定义要重启后端**——定义在启动时扫描并缓存。

### ⚠ v0.1.0 的三处启动期 fail-fast 校验（缺一个都起不来）

v0.1.0 比早期版本严格：配置不合格**宁可起不来**，也不退化成不安全默认值。实测踩过：

| 校验 | 要求 | 不满足时的报错 |
|---|---|---|
| `AuthProperties.validateJwtSecret` | `AGENT_PLATFORM_JWT_SECRET` 长度 **≥32 字节** | `JWT 签名密钥未配置或长度不足 32 字节（当前 0 字节）` |
| `ExternalApiKeyCipher` | `AGENT_PLATFORM_EXTERNAL_KEY` 必须是 base64 且解码后**正好 32 字节** | `未配置外部凭据加密密钥 agent-platform.external.key` |
| `AuthProperties.validateOauthConfig` | OAuth 已启用（`auth-server-url` + `client-id` 均非空）时，`userinfo-url` 必须给 | `OAuth 已启用…但 oauth.userinfo-url 为空` |

生成前两个（`backend.env.example` 里也标了）：

```bash
export AGENT_PLATFORM_JWT_SECRET="$(python -c 'import secrets,base64;print(base64.b64encode(secrets.token_bytes(48)).decode())')"
export AGENT_PLATFORM_EXTERNAL_KEY="$(python -c 'import secrets,base64;print(base64.b64encode(secrets.token_bytes(32)).decode())')"
```

> `EXTERNAL_KEY` 用于加密存储外部 API Key，**一旦设定要固定保存**——换了它，已加密存的凭据就解不开。

### 首次启动会自动迁移数据库

Flyway 在启动时把 schema 迁到最新（v0.1.0 是 **v53**）。实测从早期版本的 v42 迁到 v53 会应用 11 个脚本，**单向、不回滚**——升级前建议先 `pg_dump` 备份。

### ⚠ 模型凭证改在管理端配（v0.1.0 的架构变化）

早期版本用 `agent-platform.model-relay.*` 在 yml 里配中转站；**v0.1.0 没有这个配置段了**：

- 模型凭证改为 **`ModelCredential` 实体**，在管理端「模型凭证」页维护（provider + base-url + api-key），**用 `AGENT_PLATFORM_EXTERNAL_KEY` 加密存库**；
- 对话时前端可选凭证（run 请求带 `forwardedProps.credential_id + model`），请求头/参数路径见 `docs/openapi.yaml`；
- yml 里只剩默认模型名：`agent-platform.model: dashscope:qwen3.8-flash` 与 `dashscope.multimodal-model`；
- 所以 `EXTERNAL_KEY` 不是可选项——不配它连启动都过不去，而配了它才能加密存任何外部凭据（模型、知识库）。

## 二、启动前端

```bash
# a. 开发模式（改前端代码用；端口 5174，已配好把 /api 和 /agui 代理到 :8080）
cd agent-platform/frontend && pnpm install && pnpm dev

# b. 静态托管已构建产物（不需要 Node）
#    把 dist/frontend/ 交给任意静态服务器，并把 /api、/agui 反代到后端 :8080
```

静态托管时注意三点，否则会出问题：

- **`/agui` 是 SSE 长连接**：必须关掉代理缓冲（如 nginx `proxy_buffering off;`），读超时放长（生成动画可能跑很久）；
- **前端是 SPA**：需要 history 回退（找不到的路径回 `index.html`），否则刷新子路由 404；
- 附件上传：单文件上限 20MB、multipart 上限 25MB，静态服务器的 body 上限要留余量。

浏览器打开前端地址 → 登录 → 进 `/space` → 应能看到「数学建模解答助手」「数模动画生成助手」。

## 三、准备 Python 环境（智能体干活的前提）

**这一步不能省**：平台的 `execute` 是在**平台所在的那台机器**上执行命令的，智能体的脚本（解析 PDF/附件、渲染动画 HTML）都在那里跑，所以依赖必须装在那台机器上。

```bash
cd workspace/agents/数模动画生成助手/skills/mm-2-Web动画实现规范/scripts
./install_deps.py                 # 或 run.cmd install_deps.py / sh run.sh install_deps.py
# 依赖：python-docx / openpyxl / pymupdf / latex2mathml（+ pypdf 兜底），见同目录 requirements.txt
```

**指定解释器**：`run.cmd`（Windows）/ `run.sh`（Linux/macOS）会自动探测一个已装依赖的解释器；要固定用某个，就在同目录放 `python_path.txt`，内容一行——解释器绝对路径（如 `/opt/venv/bin/python` 或 `D:\Python310\python.exe`）。该文件是**机器专属**的，已在 `.gitignore` 里排除。

## 四、环境变量

完整清单见 [backend.env.example](backend.env.example)。**本环境只需填 4 个凭证项**（`AGENT_PLATFORM_JWT_SECRET`、
`AGENT_PLATFORM_EXTERNAL_KEY`、`AGENT_PLATFORM_OAUTH_CLIENT_ID`、`AGENT_PLATFORM_OAUTH_CLIENT_SECRET`），
地址类都已写死为默认值（见「本环境实况」一节）：

| 变量 | 作用 |
|---|---|
| `AGENT_PLATFORM_WORKSPACE_ROOT` | 工作区根（本包 `workspace/`），决定扫描哪个 `agents/` |
| `DB_HOST/PORT/NAME/USER/PASSWORD` | PostgreSQL 连接，默认 `192.168.1.245` / `agent_platform` |
| `REDIS_HOST/PORT/PASSWORD` | Redis（登录权限码缓存），默认 `192.168.1.245:6379`，**无密码** |
| `AGENT_PLATFORM_JWT_SECRET` | JWT 签名密钥，**生产必须换** |
| `AGENT_PLATFORM_MODEL` | 主模型（默认 `openai:glm-5.3-flash`） |
| `AGENT_PLATFORM_MODEL_RELAY_URL` / `_KEY` | OpenAI 兼容中转站（留空则走官方） |
| `DASHSCOPE_VL_MODEL` | 读图模型（智能体读题目页码图用） |
| `AGENT_PLATFORM_OAUTH_*` | 登录委托的外部认证服务 |
| `AGENT_PLATFORM_MAX_ITERS` | 单轮迭代上限（默认 50，子智能体 `steps` 与它对齐） |
| `AGENT_PLATFORM_HITL_TIMEOUT_*` | **v0.1.0 新增**：闸门超时提醒/告警 |
| `AGENT_PLATFORM_ALERT_*` | **v0.1.0 新增**：告警（含企微 webhook） |
| `AGENT_PLATFORM_SKILL_REPO_*` | **v0.1.0 新增**：技能仓库导入 |
| `SERVER_PORT` | 后端端口，默认 8080 |

## 权限码：菜单缺失 / 「403 · 暂无访问权限」的排查

**实测踩过（2026-09-28）**：管理员账号登录成功、但侧边栏没有「工作台」、点广场或任何对话入口就弹
`403 · 暂无访问权限`。**不是前端缓存问题**（无痕同样复现）——是**认证中心下发的权限码和平台要的对不上**。

链路是这样两段，各认各的码：

- **前端**（路由守卫 / 菜单显隐）：只读登录响应里的 `permissions`，存在 `localStorage.user_info`（[auth.ts](agent-platform/frontend/src/api/auth.ts) / [ProtectedRoute.tsx](agent-platform/frontend/src/components/auth/ProtectedRoute.tsx)）；
- **后端**（接口鉴权 / 管理端判定）：只读 Redis 缓存 `agent-platform:auth:perm:<userId>`，`admin:access` 为管理员口径，**fail-close**（读不到即非管理员，[PermissionCodeCache.java](agent-platform/backend/src/main/java/com/tipdm/agentplatform/service/PermissionCodeCache.java)）。

两段的数据同源：登录时 `fetchAndSavePermissions()` 从认证中心拉一次，**既写 Redis 又回给前端**。所以
「Redis 里有 / 前端没有」这种情况不存在，出问题就是**认证中心那份清单不对**。

**怎么查**（不用翻日志、不用问前端）：

```bash
# 245 的 Redis 没有密码，直接连；<userId> 用登录响应/ localStorage.user_info.userId
redis-cli -h 192.168.1.245 -p 6379 GET agent-platform:auth:perm:<userId>
```

**本环境实测的差集**（认证中心实收 33 个码 vs 平台代码引用的码）：

| 平台要的码 | 认证中心实际发的 | 后果 |
|---|---|---|
| `space:index`、`space:agents`、`space:schedules`、`space:models`、`space:knowledge`、`space:skills` | **全部没有** | 「工作台」整组菜单不显示；`/space` 与所有 `/space/*` 路由一律 403（`/admin/skills` 旧链接重定向到 `/space/skills`，也 403） |
| `tool:manage`、`mcp:manage`、`knowledge:manage`、`channel:manage`、`credential:manage` | 发的是 `tool:menu`、`mcp:menu`、`knowledge:menu`、`channel:menu`、`credential:menu` | 管理端「工具 / MCP / 知识库 / 渠道 / 模型凭证」五个菜单不显示 |
| `skills:hub` | 发的是 `skill:hub`（少了复数 s） | 「技能广场」菜单不显示 |
| `skill:new/edit/switch/remove`、`tool:new/edit/block/remove` | 发的是 `skill:create/update/status/delete`、`tool:create/update/delete/status` | 技能页/工具页的**新建、编辑、启停、删除按钮**全部不显示、后端接口也 403 |
| `user:create`（管理端建户） | 没有 | 管理端建用户 403 |

> 平台官方的码表在 `agent-platform/docs/智能体平台资源权限清单.xlsx`（第二张表带「认证中心已下发」列）。
> 注意：**那份表的「已下发」标记和 245 环境实测结果对不上**，以 Redis 里的实收码为准。

**两种修法**（选一个）：

1. **改认证中心**（推荐，不动代码）：在「智能体基座」这个应用下补齐上表左列的码，并授权给账号。
   只补 `space:index` + `space:agents` 就能解锁工作台与全部对话入口。
2. **改前端**（若认证中心那边不便改）：把 `space:index` / `space:agents` 这类「结构节点」从路由守卫里去掉
   （`docs/智能体平台资源权限清单.xlsx` 里它们的标注就是"不作为独立权限码下发 / 仅登录"），
   改 [navigation.ts](agent-platform/frontend/src/lib/navigation.ts) 与 [App.tsx](agent-platform/frontend/src/App.tsx) 后重出前端产物。

> 权限变更后**必须重新登录**（前端把权限存在 localStorage，刷新页面不会重新拉）；登出会清 Redis 缓存。

## 五、本地改动（vs 上游 v0.1.0）

十处，都在版本控制里，升级上游时**记得重新打**：

| # | 文件 | 改动 | 原因 |
|---|---|---|---|
| 1 | `agent-platform/frontend/src/components/chat/attachments.ts` | `MAX_ATTACH_COUNT`：`5 → 20` | 赛题一轮要传「题目 PDF + 多份附件」6~8 个文件，5 个不够。后端只校验单文件大小与扩展名，**没有数量上限** |
| 2 | `agent-platform/backend/src/main/resources/application.yml` | 清空 3 处敏感项的默认值：`AGENT_PLATFORM_JWT_SECRET`、`AGENT_PLATFORM_OAUTH_CLIENT_ID`、`AGENT_PLATFORM_OAUTH_CLIENT_SECRET` → 改为必须由环境变量注入 | 上游带开发默认值；本包要进 git，不能把凭证明文提交上去 |
| 3 | `agent-platform/backend/src/main/java/.../service/AgentAssemblyService.java` | `read_image` 工具改为**按能力择优注册**：配了 `agent-platform.image.*` → 用新工具；否则配了 `DASHSCOPE_API_KEY` → 用框架版；都没有 → 跳过并告警 | 上游无条件注册 DashScope 版，key 为空时构造器直接抛异常，导致**任何触碰 Agent 装配的接口 500**（转录/对话/管理全废）。按相邻 bocha 工具的"未配置不阻断"口径修正 |
| 4 | `agent-platform/backend/src/main/java/.../service/PlatformImageTool.java`（新增文件） | 用 **OpenAI 兼容端点**（`/chat/completions` + `image_url` data URL）实现同名同参数的 `read_image` 工具 | 框架版端点写死百炼原生协议（`dashscope.aliyuncs.com`），**OpenAI 兼容中转（kuaipao 等）无法复用** → 没有百炼账号就读不了图。实测 `qwen3-vl-flash` 经中转读题目页码图可正确识别 |
| 5 | `agent-platform/backend/src/main/resources/application.yml` + `backend.env.example` | 把本环境的**非凭证**地址写死为默认值：`DB_HOST=192.168.1.245`、`REDIS_HOST=192.168.1.245`（无密码）、`AGENT_PLATFORM_OAUTH_SERVER_URL=http://192.168.1.96:9623/`、`permissions-scope=智能体基座` | 本环境基础设施常驻在内网（245 的 PG+Redis、96 的认证中心），不在本机跑 Docker。写死后不配环境变量也能直接启动；仍可用同名环境变量覆盖 |

| 6 | `agent-platform/backend/src/main/java/.../service/credential/ModelProviderRegistry.java` | 给 `openai` 供应商的模型目录补 2 个**经中转站提供**的模型：`qwen3.8-flash`、`gpt-5.5` | 对话页选模型**只能从内置目录选**（没有手填入口），而 kuaipao 中转的 49 个模型里**不含** `gpt-4o`/`gpt-4.1`/`o3` 任何一个 → 不补这几行就是「建了凭证也选不出可用模型」。中转是 OpenAI 兼容协议，所以挂在 `openai` 供应商下。<br>⚠ 实测：`qwen3.8-flash` 可调；`gpt-5.5` 报 `503 model_not_found ... under group China (distributor)`——该 key 分组无 GPT 通道，需 kuaipao 侧开通 |

| 7 | `agent-platform/backend/src/main/resources/application.yml`（`spring.config.import`） | 让应用**自动读取仓库根的 `.env`**：列了 `./.env`、`../../.env`、`../.env` 三条 `optional:` 路径，覆盖三种启动方式的当前目录 | 上游不读 `.env`，`mvn spring-boot:run` 也不继承任何东西 → 实测直接报 `JWT 签名密钥未配置或长度不足 32 字节` 起不来，必须手工 export 三个 fail-fast 项。加了这个之后 `mvn spring-boot:run` / `java -jar` 都开箱即用（已两种方式各实测启动通过）。真实环境变量优先级仍高于 `.env` |
| 8 | `.../service/AgentAssemblyService.java`（新增 `applyDefaultModel`） | **默认模型也显式解析**：用 Spring 配置的 `agent-platform.dashscope.api-key` 构造 `Model` 实例交给装配器，不再把模型名交给框架去 lazy 解析 | 框架解析模型名时用 `System.getenv("DASHSCOPE_API_KEY")` 取密钥——那是**操作系统环境变量**，而本地改动 #7 把 .env 当配置文件读，值只进 Spring 配置系统，`getenv` 看不见 → 默认模型装配必抛 `IllegalStateException: Environment variable DASHSCOPE_API_KEY is required to auto-create model` → 任何触碰装配的请求 500（实测踩到）。解析不了时回退成原来的字符串写法，不在装配期炸 |
| 9 | `application.yml`（新增 `agent-platform.default-model.*` + `model` 改为 `${AGENT_PLATFORM_MODEL:openai:qwen3.8-flash}`） + `AgentAssemblyService` 读这两个配置 | **默认模型指向中转**：默认模型不再用百炼，改为 `openai:qwen3.8-flash` + `agent-platform.default-model.base-url/api-key`（本环境 = kuaipao 中转） | 本环境没有百炼账号，默认模型走百炼原生协议根本调不通，只能靠占位的 `DASHSCOPE_API_KEY` 让装配别报错、再在对话里手动选凭证。改成直连中转后：**不用百炼账号、不用占位值、不用每次选凭证** |

| 10 | `.../harness/SubagentRecoveryGuardMiddleware.java`（新增）+ `AgentAssemblyService`（挂到中间件链） | 新增**子会话孤儿工具调用修复守卫**：父智能体即将 `agent_send` 进一个**已存在**的子会话之前，先把该子会话里「已发出、无结果」的 pending 工具调用补成中断结果，使它能被续跑 | 子智能体撞 `steps` 上限被框架强制中断时，最后那条**未执行**的工具调用会以 `state=pending` 留在子会话状态里（`agentscope_generate_reason=MAX_ITERATIONS`），框架**不补结果**；而 `enablePendingToolRecovery` 平台只给**父**智能体开（`SubagentDeclaration` 没有对应字段）→ 父编排下一次 `agent_send` 重进该子会话，框架前置校验直接抛 `Pending tool calls exist without results`，**整轮产出作废**（2026-09-30 实测：S1 子智能体 50 回合只落盘 1 个交付件，`truth/*` 与 `analysis_result.json` 全缺，重派即从零重做）。平台原有的 `SubagentSessionMaintenance` 能修这种状态，但**只在启动时 + 每天 04:30 跑**（还跳过 `isRunning` 的），救不了「子会话刚被中断、几十秒后父就 `agent_send` 回来」这段窗口。守卫复用同一套 `planRepair` 逻辑、搬到调用点（`onActing`）。<br>⚠ 两个必须保留的细节：①写回必须走 **CAS**（`saveIfVersion`）——`ReActAgent.activateSlotForContext` 在 store 版本号与内存 `stateCache` 一致时会**复用缓存**，普通 `save` 不涨版本号，改完会被缓存盖掉、修复静默失效；②实现 `MiddlewareBase` 而非 `HarnessRuntimeMiddleware`——后者会被 `filterCopyableMiddlewares` **复制进子智能体** |

改完第 1 条要重新 `pnpm build` 出 `dist/frontend`；第 2~10 条改的是后端，要重新 `mvn package` 出 jar。

### 模型与读图的配置口径（v0.1.0）

- **对话模型**：不用改 yml —— 登录后在**管理端「模型凭证」**（或用户侧「我的模型」，普通用户即可建）新建一条：provider 选 `openai`（OpenAI 兼容）或 `dashscope`，填 **base-url + api-key + 模型名**；对话时选中该凭证即可（run 请求带 `credential_id + model`，走 model-override 装配路径）。
- **`read_image`（多模态读图）**：三种配置按优先级生效（改动 #3/#4）——
  1. **推荐**：配 `AGENT_PLATFORM_IMAGE_BASE_URL` + `_API_KEY` + `_MODEL`，指向任意 **OpenAI 兼容**端点（自建中转/官方），无需百炼账号。实测：`base-url=<中转>/v1`、`model=qwen3-vl-flash`，读题目页码图可正确识别题目与问法。
  2. 有百炼账号：配 `DASHSCOPE_API_KEY`，走框架原生实现。
  3. 都不配：不注册该工具（平台照常运行），智能体读不了图，公式只能依赖 PDF 文本层（会被拉平）。
- yml 里的 `agent-platform.model: dashscope:qwen3.8-flash` 是**默认模型**，装配默认模型时同样需要 `DASHSCOPE_API_KEY`（哪怕是占位值），否则相关接口 500。

## 六、平台文档（`agent-platform/docs/`）

改东西前先看这几份：

- `vertical-agent-dev-guide.md` —— **垂类智能体开发指南**：AGENTS.md 写法、子智能体 frontmatter、路径契约、闸门与 AG-UI 事件协议
- `agent-constraint-backstops.md` —— 硬约束对应到哪段代码兜底（哪些是平台强制的、哪些只靠提示词）
- `workspace-layout.md` —— 工作区两层（定义区 / 运行态）与路径约定
- `openapi.yaml` + `api.md` —— REST 接口契约（自建前端时看这个）
- `README.md`（上游原始说明，含 v0.1.0 的功能清单与变更）

## 附：K8s 部署

v0.1.0 自带 Helm chart：`agent-platform/deploy/`（backend / frontend / postgres / redis / ingress / secret 全套模板 + `values.yaml`）。需要集群环境时按 chart 里的 `values.yaml` 填参数即可；单机部署用第一节的方式更简单。

---

## smyy 前端工程（dev :5181）启动步骤

`src/` 是本仓库的**前端工程**（Vue 3 + TypeScript + Vite + Element Plus + Pinia，**hash 路由**，dev 端口 **5181**）。
它与上面的平台自带前端（`agent-platform/frontend/`，官方 React，:5174）是**两个不同的前端**；本工程是数模演易自己的前端。

### 后端在哪

**后端 = `E:\象数演易\agent-platform-java`**（与 kuaike 对接的 `project01/backend` 同属一个平台家族，路由与端点一致），本机跑在 **:8080**。

- 本仓库自带的 `agent-platform/` **已不再作为后端使用**——保留作参考，但前端不打它。
- 前端代码**一律写相对路径**（`/api`、`/agui`），由 `vite.config.ts` 代理到 `.env.local` 里的 `VITE_BACKEND_TARGET`。
- ⚠ **判端点是否存在不能只看状态码**：未知 `GET` 路径会被后端 SPA 兜底成 `200 + HTML`，必须看响应体是不是 JSON。

### 智能体（File Agent）

- 定义目录：`agent-platform-java/.../workspace/agents/<目录名>/`，后端启动日志里有 `Loaded N agent(s)`。
- `VITE_SMYY_AGENT_NAME` 填**目录名**（默认 `数学建模解答助手`）。
- **agentId 由目录名运行时推导**，等价 Java `UUID.nameUUIDFromBytes(名字.getBytes(UTF_8))`（算法在 `src/utils/nameUuid.ts`）。
  **不要硬编码 UUID** —— 改名只改 `.env.local` 一处，不用手算、不用改代码。
  - 核对/换算：`node scripts/sandbox/check-agent-id.mjs 数学建模解答助手`
  - 只有要指向一个「目录名对不上后端 workspace」的临时实例时，才用 `VITE_SMYY_AGENT_ID` 覆盖。

### 目录结构（分层，参照 kuaike）

```text
src/
├── api/         请求层：http(统一出口·401刷新·SSE) / agui / auth / session / artifact /
│                attachment / formInterrupt / taskSync / analysisRun·animRun·codeRun / waitForArtifact / exportDoc
├── config/     运行期配置（读 .env.local；agentId 运行时推导）
├── stores/     Pinia：analysis / animation / codegen / sandbox / problemSession / tasks / user / notifyStream
├── views/      路由页：LoginView / PrototypeShell / WorkbenchView / ArtifactView / FileEditorView
├── components/ 组件：sandbox/(面板)；common·home·member·problem·theater·user·workbench 为规划占位
├── utils/      纯函数：nameUuid / parseToolExec / analysis/(render·gate·intent·normalize·report·live·artifact)
├── engine/     代码执行引擎：localRunner / runnable
├── data/       mock 数据与题面/交接数据：mockSandbox / problemStatement / runHandoff
├── types/      TS 类型：agui / analysis / sandbox
├── legacy/     原型移植层：prototype/(core·hooks·boot) + bridge/(analysis·animation·codegen Hooks)
├── router/     vue-router（hash 模式，`base:'./'`）
├── styles/     全局样式令牌
└── main.ts / App.vue
```

> `legacy/prototype/core.ts` 与 `views/PrototypeShell.vue` 都是 `scripts/port/build-port.mjs` 的**产物**，手改会被下次生成覆盖 —— 改原型后重跑脚本。详见技能 `smyy-prototype-anchor-patch`。

### 启动

前置：Node.js 20+ / pnpm（`npm i -g pnpm`）。开一个终端，在 **smyy 根目录**：

```bash
cd /d e:\数模演易\smyy
pnpm install --ignore-scripts          # 只装一次
pnpm --config.verify-deps-before-run=false dev
# 打开 http://localhost:5181/ ——端口与 /api、/agui 代理都在 vite.config.ts
```

两条参数不能省：

- `--ignore-scripts`：本机 `pnpm install` 的 esbuild postinstall 会 `EBUSY` 失败，而 `@esbuild/win32-x64/esbuild.exe` 本身是好的，跳过即可。
- `--config.verify-deps-before-run=false`：否则 pnpm 每次启动前重跑 `install`，postinstall 一失败整条命令就中断。

> 构建白名单（esbuild / @parcel/watcher / vue-demi）已配好——`.npmrc` 的 `onlyBuiltDependencies[]` 与 `pnpm-workspace.yaml` 的 `allowBuilds` 都放行了，换机器 clone 后不用再改。

**配置与排坑**：

- 生效配置是 **`.env.local`**（从 `.env.example` 复制）。**改完必须重启 vite** —— 环境变量是编译期注入的。
  - 校验 vite 到底吃到了什么：`curl http://localhost:5181/src/config/index.ts`，看编译出来的 `import.meta.env`。
- **登录页必须带 `#`**：`http://localhost:5181/#/login`（写 `/login` 会落到首页 `#/`）。
- 后端没起时，把 `VITE_SANDBOX_MODE` 设为 `mock` 仍可演示沙箱——本地通道是纯前端执行，不依赖后端。
- `VITE_ANALYSIS_MODE=mock` 则连智能体分析也不真调（与沙箱开关**分开**，默认 `real`）。
