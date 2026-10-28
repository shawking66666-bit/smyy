# 项目长期事实（smyy 数模演易）

## 仓库分工（最容易踩的坑）

| 用途 | 路径 |
|---|---|
| 前端（Vue3 + Vite） | `D:/Desktop/数模演易总文件/smyy/smyy` |
| **真实后端**（案例库接口，8081） | `D:/Desktop/数模演易总文件/agents-backend-smyy/agents-backend-smyy`（包名 `com.tipdm.agent.demo`） |
| 旧后端副本（勿改 Smyy 代码） | 本仓库的 `agent-platform-java/`、`agent-platform-245/` —— 里面的 Smyy 类停留在 2026-10-20，缺 summary / asset / cover |

改案例库功能，**只改 `agents-backend-smyy`**。

## ⚠ jar 必须带 -parameters（2026-10-28，最容易误判的一条）

`mvn package` 出来的 jar 若没编译参数 `-parameters`，**所有写成裸 `@PathVariable` / 裸 `@RequestParam`
的接口在 jar 上全部 500**（`IllegalArgumentException: Name for argument ... not specified`），
而 **IDE 内运行完全正常**（IDEA 默认加 -parameters）—— 症状像业务 bug，实则构建配置问题。

- 已修：`pom.xml` 显式声明 `maven-compiler-plugin` 的 `<parameters>true</parameters>`
  （不要依赖 spring-boot-starter-parent 的隐式配置；这个项目 2026-10-27 打出的 jar 就是缺的）。
- 排查特征：接口一律 500 + `GlobalExceptionHandler` 的 `Unhandled exception` 堆栈里出现
  `-parameters` 字样。别去改业务代码。
- 受影响的典型接口：`/api/smyy/sandbox/**`（沙箱产物）、`/api/smyy/cases/{protoId}`。
  沙箱产物上传曾因此从上线起就没成功过一次。

## 运行环境

- 数据库：`agents_backend_smyy` @ `192.168.1.245:5432`，账号密码均 `agent_platform`（**多机共享库**，改数据前先备份）。
- 前端 `.env.local` 的 `VITE_BACKEND_TARGET` 决定代理目标（优先级高于 `.env`）。当前指向 `http://localhost:8081`。
- 本机**是装了 Maven 和 JDK21 的**（2026-10-27 更正，之前记的「没有 Maven」已过时）：
  Maven `D:/Desktop/apache-maven-3.9.16`，JDK21 `C:/Program Files/Eclipse Adoptium/jdk-21.0.12.101-hotspot`。
  已有 `scripts/run-local.sh`（mvn spring-boot:run，会重新编译，慢）；想快就直接跑打好的 jar。
- 本地后端启动（推荐，已验证）：
  `SMYY_CASE_CONTENT_ROOT=D:/Desktop/数模演易总文件/smyy/smyy/public/cases`、
  `AGENTS_DEMO_JWT_SECRET=$(grep ^AGENT_PLATFORM_JWT_SECRET= smyy/smyy/.env|cut -d= -f2-)`、
  `java -jar target/agents-backend-demo-0.1.0-SNAPSHOT-YYYYMMDD.jar --server.port=8081`
  （spring-boot:run 起的旧进程可能缺 `/case-files/**` 等新代码，改了后端记得换 jar 重启）

## ⚠ 案例内容缓存（最坑的一条）

`SmyyCaseContentResolver` 用 `ConcurrentHashMap<UUID, Cached>` 缓存解析结果，键是 **`(caseId, version)`，没有 TTL**。
只有上传/替换/删除（`evict`）或后端重启才会重算。
⇒ **往内容根里手工放文件后，不重启后端就等于没放**，API 会一直返回 `missing:true`。
⇒ 排查「文件明明在、页面却空」先怀疑这个，别改文件名。
⇒ **改已有文件的正文同理**（2026-10-28 又踩一次）：`codeFilesJson` 的 `text` 是解析时读盘的快照，
   改完 .py 后 `/api/smyy/cases/<id>` 仍返回旧正文，案例页和进沙箱的草稿都是旧的。
   判别方法：`curl /case-files/<path>`（直读磁盘）是新版、`curl /api/smyy/cases/<id>` 是旧版 ⇒ 100% 是缓存。
   现场重启命令见上（PID 变了、内容根与 JWT secret 照抄那三行）。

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

## 沙箱 Python 能力与路径契约（2026-10-28 定稿）

- **能装什么**：`public/python/` 里有 emscripten wheel 的是 pandas 1.5.3 / numpy 1.26.4 /
  matplotlib 3.5.2 / scipy 1.11.2 / scikit-learn 1.3.1 / **lightgbm 4.3.0** / Pillow；
  `pulp` 是 `/pyshim/pulp.py` 兼容层（底层 GLPK via optlang+swiglpk），`openpyxl` 已解包到 /pyshim。
  ⇒ **装不上的是多进程**（`multiprocessing`）与原生二进制求解器，不是 sklearn/lightgbm。
- **路径契约**：代码里一律用相对路径 —— 输入 `data/<原名>`，产物 `output/<问号>/<文件>`。
  平台侧由 `FileEditorView` 的 `loadCaseData`（装 data/）与 `loadPrevOutput`（装 output/）保证。
- **cwd 陷阱**：`public/python-worker.js` 跑之前会 `FS.chdir(parent)`（entry 文件的目录）。
  entry 放在子目录里时 cwd 就不是 /workspace，纯相对路径会断 —— 脚本里应有
  `os.chdir(_smyy_root(os.getcwd()))` 式锚定，或保证代码文件平铺在工作区根。
- **中文字体**：运行时没有 CJK 字体，matplotlib 中文全是方块。代码层面修不了，
  要往 public/python 放 ttf 并在 worker 里注册。

## 案例输入（赛题数据 / 题目附件）的口径（2026-10-28）

案例「输入」在库里有**两个字段**，别只认一个：

| 来源 | 字段 | 落盘目录 |
|---|---|---|
| 赛题数据（成果第 5 类） | `resultFilesJson` 里 `category='data'` | `<protoId>/result/data/` |
| 题目附件（提交案例时上传） | `attachmentFilesJson` | `<protoId>/attachments/` |

统一入口：`src/data/caseInputs.ts` 的 `caseInputFiles(case)`（同名去重，data 优先）。
详情页数据卡 / `CASE_DATA_FILES` / 编辑器 `loadCaseData` / 工作台数据条 / 流程图都走它。
⇒ **新案例只要附件不放在 data 类、只在 attachmentFilesJson，也必须能装进 `data/`**。

装进沙箱时用条目的 `name`（原中文名），不是附件落盘的 ascii 名（`1.xlsx`）——
代码里写的是原名。`/case-files/**` 免鉴权，可直接 fetch。

## 产物流程图（2026-10-28）

- `src/utils/sandbox/flowGraph.ts`（纯函数，有单测 `tests/artifact-flow.test.mjs`）
  从产物树 + 代码正文静态推步骤与输入输出，用「谁写谁读」拓扑排序。
- 文件三态：`ready` / `attachment`（案例附件，读 `data/…` 且工作区没有）/ `pending`（真未生成）。
  判定按「读的目录」区分，不看文件名；**写永远不算附件**（附件常带同名参考结果 result2.xlsx）。
- **数据源是两套**：会话产物树（`sandbox.tree`）+ 本站产物（`sandboxWorkspaceApi.list`）。
  只认前者，编辑器里跑出来的文件永远判 pending。清单必须按 `problemId` 惰性拉
  （`ensureWorkspaceFiles`）——组件 setup 时 `problemId` 还是空串，一次性拉必然拿不到。
- 只存在本站的文件点开走 `emit('openWorkspace')` → `ArtifactPanel` 里的 `WorkspacePanel :initial-path`。
- `ArtifactPanel.vue` 顶部「流程 / 文件」切换，默认流程；png 现在走 objectURL 真出图。
- 加载态只能「首次」占位（`treeLoading && !tree`、`loading && !graph`），否则每次轮询
  （5~20s）都会卸载重挂流程图，滚动位置回顶。
- 改这块先跑 `node scripts/check-artifact-flow.mjs`（真实脚本）和
  `node scripts/check-flow-workspace.mjs <protoId>`（真实落盘产物，断言「工作区有的必须 ready」）。
- 已知分析边界：f-string 只能按「前缀+后缀」模式模糊匹配；纯数字扩展名当目录
  （`output/4.3`）已排除；路径当**函数实参**传出去（`save_result(df, "output/…")`）靠
  `WRITE_FN`/`READ_FN` 猜被调函数名，命名不像 save/load 的仍会漏 → 兜底进「最终产物」。

## 沙箱产物存储（2026-10-27 起）

- 产物落**服务端**：`<sandbox-root>/<userId>/<protoId>/output/`，接口 `/api/smyy/sandbox/**`（要求登录）。
- `smyy.sandbox-root` 未配置时：内容根为 `<前端>/public/cases` → `<前端>/.sandbox-workspace`（**避开 public，否则被打进 dist**）；
  其它情况 → `<内容根>/.sandbox-workspace`。生产建议显式配 `SMYY_SANDBOX_ROOT`。
- **产物文件名必须保留原名（含中文）**，不能像案例资产那样 ASCII 化 —— 案例代码按名字读写，改名即 FileNotFound。
- 2026-10-28 起**本机副本整条链路已删除**（`engine/localFolder.ts`、`RunTargetDialog.vue`、
  `FileSystemDirectoryHandle` 分支、`PythonRunner.run` 的 `localDir`、worker 的 `SMYY_LOCAL_DIR`）。
  产物只存平台，`executeRun` 不再有分支；输入也只来自案例附件清单，不读本机 `data/`。
- 「本站产物」面板（`WorkspacePanel.vue`）点开文件即预览：图片/PDF 走 objectURL，xlsx 用
  jszip 直接读 OOXML（`utils/sandbox/sheetPreview.ts`，无新依赖），csv/tsv 走状态机解析。
  单文件 20MB 以上不预览、引导下载。
- **跨步骤传递的唯一通道就是这一层**：沙箱是 Pyodide 内存 FS（`/workspace`），一次运行结束即销毁。
  所以「第一步打印已保存、第二步读不到」几乎一定是上传没成，不是路径写错 ——
  先看终端有没有「已保存到本站」，再看 `curl /api/smyy/sandbox/<proto>/workspace` 是否 200。
- 前端取产物工作区 key 必须用 `handoff.protoId || props.problemId`（FileEditorView 的 `protoId` computed）。
  **只取 handoff 会静默断掉整条链路**：直开 `/sandbox/editor/p3` 或刷新页面后交接单为 null，
  附件因有兜底照常能读，产物却全不落盘 —— 现象就是「data/ 读得到、output/ 读不到」。

