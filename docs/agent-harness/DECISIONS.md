# Stable Development Decisions

## 2026-12-11 分析仓职责拆分

用户要求继续整理 analysis.ts 后，将独立状态与函数原样移入 stores/analysis：caseInput 管题目身份与附件暂存/上传/搬运，sessionBindings 管会话绑定和登记缓存，consumedGates 管已消费确认卡记录。入口保持公共导出与运行编排；保留单例、存储键及账号切换清理，不迁移 Pinia、不改接口或数据库。原有声明、导出类型及初始化副作用对照一致。见[任务与验证](tasks/2026-12-11-analysis-modules.md)。

## 2026-12-11 案例管理职责拆分

CaseManagementView 保留原模板和提交编排；列表筛选分页与代码分组编辑放 hooks/caseManagement，在 setup 内按组件实例创建。前端文件类型与静态上传规则单独维护，原 CSS 继续通过组件 scoped 加载。原有方法体、校验、文件元数据和请求协议不变，数据库及后端不修改。analysis.ts 因附件与会话生命周期相互依赖，本轮保留原样。见[第三轮验证](tasks/2026-12-11-project-cleanup-round3.md)。

## 2026-12-11 路径与双环境部署

工具入口按自身目录定位源码；案例同步显式提供清单、可配置业务源与内容根；浏览器探针共用可配置入口，验证输出归项目 .artifacts。245 和 86 各自保留代理、密钥及持久案例目录，不用本机 dist 覆盖远程后续上传的案例。后端移除固定 D 盘默认值，原来依赖该默认的环境须在更新前显式配置原 SMYY_CASE_CONTENT_ROOT。见[部署约定](../deployment-paths.md)与[修复验证](tasks/2026-12-11-path-portability.md)。

## 2026-12-11 第二轮原型生成链路

生成入口按脚本自身位置定位仓库，历史原型快照纳入 scripts/port/source，默认分片放 .artifacts/port/split；分片器只写自身输出，不递归清空传入目录。保留局部维护参数及旧全量差异保护，当前 core.ts 等运行模块不承诺由旧原型完整再生。维护时先改对应变换源、局部更新并验证，不用 --force 覆盖当前产品。见[入口地图](../../scripts/port/README.md)与[本轮验证](tasks/2026-12-11-project-cleanup-round2.md)。

## 2026-12-11 第一轮目录整理与产物存放

工具缓存保留本机路径并从 Git 排除；手工临时构建、截图和下载资料统一放 `.artifacts/<任务>/`，既有 outputs 验收证据保留。重复封面仅在 SHA256 相同、仓库引用和业务库封面字段均无原路径引用时归档，保留英文规范文件名。不因 legacy 或 agent 目录名称清理运行源码，不改生成链路。详见[本轮任务与恢复记录](tasks/2026-12-11-project-cleanup-round1.md)。

## 2026-12-10 案例编号与赛别释放

新建案例沿用后端最小空缺 p 编号规则，管理页预览采用同一规则，最终编号以保存结果为准。删除赛别时，在同一事务内将引用案例归入「未分配赛别」、删除扩展表的旧 tag 并删除该赛别及同名历史组别字典；案例编号、正文和文件保持原样。未分配状态无赛别配色，重新选择赛别保存后使用对应标签和配色；列表、详情和客户端字典同步失效刷新。题型、题号仍保留在用删除拦截，不新增表或迁移。详见 [任务与验证](tasks/2026-12-10-case-number-category.md)。

## 2026-11-27 建模验收区分必需检查与可选人工复核

P0 review 的 required 缺省为 true，只有显式 false 的可选人工检查可有依据地保留 NOT_TESTED；数值检查不允许可选，S1 冻结的必需性不能被 S3 降级。新任务从已审核逐问完整分析和用户选模生成代码，历史 global-route 仅保留兼容。库外方法使用 method_id=null 和稳定 model_id，不伪造方法卡片。总控汇总选择，由原产出方更新全局台账；验收通过后父会话采纳真实产物引用。继续按实际依赖影响失效/复跑，不扩大删除范围。本地修改及回归见 修复记录（历史任务 2026-11-27-modeling-conflict-repair，原文件当前未入库）。

## 2026-11-27 数学建模助手按用途减少新增文件

总控与全部子智能体在生成前统一读取公共交接协议的“最小必要输出”。未发布且未被审核/下游绑定的工作件固定路径复用，正式版本及依赖沿用已有追溯协议。临时件不登记，必要 QA 仍交接；不通过减少验收覆盖控制数量。先约束新增输出，不改后端、不删历史文件、不新增清理清单体系。具体范围与静态验证见 任务记录（历史任务 2026-11-27-modeling-output-discipline，原文件当前未入库）。本地定义不代表线上已生效。

This file records durable decisions that affect how coding agents work on this
repository. For architecture decisions with trade-offs, create a separate ADR
under `adr/`.

## 2026-11-25: 分析读取、对话对账与本地运行归属统一维护

分析产物读取集中在 `src/api/analysisRun.ts` 的 `readAnalysisSnapshot`；运行收集与历史恢复复用它，保留本轮 since 与历史恢复资格的差异。文本提取和 ID 对账集中在 `src/utils/analysis/live/workbenchTranscript.ts`；跟随只接当前及后续回复，重连可补历史气泡，原始转录与事件不改写。

`src/stores/analysis.ts` 合并本地和账号取消信号。重置、暂停、取消撤销旧运行的写入资格；旧 finally 不清除新 inflight，不重新接回旧会话。TaskHandle 检查账号/任务身份，不代替当前本地运行有效期。本地取消不声明后端已停止，后端 interrupt 仍由原调用方处理。

行为由 `tests/gate-resume-follow.test.mjs` 和 `scripts/verify/transcript-reconcile-browser.mjs` 覆盖；fixture 不等于认证后端端到端验证。

## 2026-11-25: 主站与沙箱共用输入反馈，保留专用布局

保持 tokens.scss 的青绿主色，共用 `src/styles/chatComposer.scss` 的输入区外框、文本框、按钮反馈。焦点由完整输入区呈现，不能重加 textarea 内部轮廓；动作有图标、文字、键盘焦点、按压与禁用反馈，减少动态效果时关闭运动。

`src/utils/chatEnter.ts` 统一普通 Enter 发送、Shift+Enter 换行和中文输入法/229 保护。主站队列、附件、沙箱审批和执行保留各自逻辑，不为外观统一强行合并业务组件。SiteNav 和沙箱 App 外壳仍是不同导航实现。

范围与证据见 [工作台体验与长期上下文任务](tasks/2026-11-25-workspace-context.md)。

## 2026-11-24: 闸门只在右栏展示

用户要求避免对话区与右栏的闸门入口冲突。平台闸门和旧流程闸门不再向对话回退；右栏未挂载时保留待处理中断，由现有同步在挂载后展示。恢复历史对话快照时清理闸门卡片，保留正文与运行容器。协议、审批提交和消息排队行为保持原样。见 `specs/gate-rail-only-20261124/task.md`。

## 2026-11-23: 对话按可见正文分隔过程

live 展示层只在实际可见正文或错误出现时分隔过程区。reasoning、工具调用、空文本和过滤后无正文的消息共享同一个过程区；单个 reasoning/tool 结束不代表整轮结束。保留折叠摘要与转圈节点，更新详情不重启动画。原始事件、正文和机器协议保持原样，讲解质量从总控定义的面向用户输出约定约束。见 `specs/dialogue-output-20261123/task.md`。

## 2026-11-23: S5 改用 LaTeX/PDF

用户版数学建模解答助手停用论文 Word 生成。保留 S5a 框架、Markdown 内容审查与 S4 证据链；S5b 在润色后编写同版 LaTeX，用 XeLaTeX/latexmk 编译，交付 PDF 与可独立编译的源码 ZIP。按用户随后澄清，模板类和样式与 E:/数模演易/模板/国赛LaTeX模板_CUMCMThesis 原件逐字节一致，停用替换字体的派生类；默认电子版无前置页。平台需预装原模板字体、完整 TeX/Poppler，缺环境明确失败，不回退 Word 或其他字体。

前端论文卡直接选择和预览 PDF，复用鉴权产物下载接口；成功 submit_result 后登记真实路径与版本，不把本地文件存在等同已交付。分析报告的 Word 导出和历史文件不受影响。编译、自动版式、视觉审核、数学证据与赛事合规分别报告。见 tasks/2026-11-23-latex-paper/。

同步 mm-case-factory 最新论文规范：默认 references_mode=empty，只保留空的参考文献标题，来源仍保存在支撑台账，用户明确要求时才补文献。新稿 writing_profile=evidence_depth_v1，逐问核对论证、解释、取舍、检验和局限，不以统一页数、字数或图数验深度；历史 user_fill 检查只供旧稿兼容。见该任务的 template-sync.md。

## 2026-11-20: S3公共数据入口与逐问独立解题

**Decision:** 数学建模解答助手新代码包声明 `shared-data-per-question-v1`，采用
`src/code1_data_prep.py` 集中整理数据，各问沿用 `src/run_qNN_具体任务.py`。
代码包根负责契约，运行工作区负责输入和输出；路径权威只在 `mm-0-路径与会话隔离`
第六节维护。模板根据当前环境解析，不拼接案例UUID或任务名，不保证平台注入工作区变量。

**Reason:** 各问重复定位、清洗和评价会产生口径分歧；案例与工作台目录不同，
代码文件也可能嵌在产物目录中，代码包根不能直接当作沙箱数据根。

**Consequences:** 公共接口固定为 `get_paths`、`resolve_attachment`、`load_problem_data`，
附件使用当前题目映射与可用哈希，缺失或歧义失败。保留分问入口及现有输出契约，
默认全部生成后统一静态自检；显式用户授权执行规则继续保留。L1增加新架构检查，
未声明新协议且无公共模块的旧包沿用原校验。合成回归和源码快照检查不能替代真实
Jupyter沙箱及平台生成验证；维护源升级不自动同步历史会话或部署。

## 2026-10-28: 智能体对话过滤统一放在显示层并默认开启

**Decision:** 按 SMYY 建模交接协议与实际平台注入规则扩展既有 `live/filter.ts`，由
`live/display.ts` 同时适配实时块和沙箱消息（历史恢复与轮询也由同一组件展示）。
默认模式改为 `on`，保留环境变量和 localStorage 的 `off` / `shadow` 回退。

**Reason:** 实时流、历史恢复各写一套过滤会造成刷新前后显示不一致；直接改原文会
影响去重、工具执行、产物探测和闸门重建。

**Consequences:** 明确的系统通知与常态进度不进入正文，纯通知消息不渲染空壳。
人工请求、阻塞/未知进度、TASK_RESULT、逐问模型与 QA JSON 保留；默认不缩写路径、
链接和版本哈希。不按未经证实的 PLAN/DECISION/LOG 等英文标签删消息。
透传并使用平台 synthetic 元数据和压缩摘要 id 识别内部注入；审批超时的
`[平台留痕]` 仍以系统身份可见。旧后端无 metadata 时回退到已核实的平台通知前缀。
原始消息与事件保留，错误块、工具/思考折叠和确认表单沿用原链路。
仅远端未标记来源的伪 user 通知被隐藏；本地真实输入经 transcript 确认后保留
`userAuthored` 标记。此来源标记仅在当前客户端内存有效，完整刷新后无法仅凭
文本区分「真实用户以保留协议头开头的输入」与「框架注入」；引用协议示例时
使用自然语言前缀或代码围栏。新规则应集中维护于过滤内核，并验证分片一致性。

## 2026-10-19: Introduce agent harness

**Decision:** Use `docs/agent-harness/` as the control plane for coding agents
working on this repository.

**Reason:** Coding agents need stable task classification, context selection,
gates, verification, and memory across sessions.

**Consequences:** Non-trivial development tasks should follow the task kinds and
gates documented here.

## 2026-10-20: 外包案例正文外置，DB 只存路径

**Decision:** `smyy_outsourced_cases` 不再保存案例正文。正文落盘到
`public/cases/<protoId>/<板块>/`，DB 的路径列（`*_file_name` /
`*_files_json` / `animation_segments_json` / 新增 `replay_file_name`）只存**相对路径**。
`/case-files/**` 由后端静态映射免鉴权暴露（同 `/covers` 口径）。
`SmyyCaseContentResolver` 按路径读文件、拼回**原有内联字段形状**返回，
前端 `core.ts` 渲染器与 DTO 契约零改动。

**Reason:** 正文混在库里难版本化，且让 `public/cases/` 形同虚设；单案例正文
0.6–1.8 MB，字段上限被迫卡到 2 MB / 8 MB。

**Consequences:**
- **内容列映射暂不删除**（与原计划不同）。192.168.1.245 是**多机共享库**，
  切片期只有 p3 迁完；删映射会让 p1/p2/p4~p9 共 7 个案例详情页立刻变空。
  Resolver 采用「路径优先 / 内联兜底」，全量迁移并与其他连库实例协调后才可删列。
- `*FilesJson` 条目的 `"size"` 字段由 Resolver 按 UTF-8 字节数还原。
  管理端「编辑案例」用 `formatBytes(file.size)` 显示文件大小，丢了会显示 `NaN B`。
- 管理端上传走同一套落盘逻辑（`upsert` / `replaceSection`），新增案例自动
  写回 `public/cases/<protoId>/<板块>/` 并在 DB 写路径。
- 生产发布必须把 `public/cases` 纳入产物，或改用后端独立内容根
  （`SMYY_CASE_CONTENT_ROOT` / `smyy.case-content-root`）。

## 2026-10-20: 全量推广 —— 7 个案例迁完，内联列已全空

**Decision:** p1/p2/p4/p5/p6/p7/p9 通过**真实管理端接口** `POST /api/smyy/admin/cases`
重放迁移（body 取改造前 API 快照 `.artifacts/cases-list-after.json`），不另写镜像写库脚本。
迁移由生产代码路径完成，`upsert` 的落盘布局天然等于未来上传的布局。

**Reason:** 手写脚本容易出现与生产逻辑不一致的落盘/命名；走接口能保证「迁移 = 一次上传」。

**Consequences:**
- `version` 因 `upsert` 语义各 +1（p1 12→13、p2 5→6、p4 7→10、p5 4→7、p6 2→3、p7 3→4、p9 2→3），
  文件名随之带新 `_v<n>`；p4/p5 的 `_v10`/`_v7` 偏大是因为此前多次编辑，不是本次多迁。
- p5 的 `slug` 由 `case-p5` 变成 `sem-ad-optimization`：`slug()` 对 p5 有固定可读别名
  （与 p3 同理），重放后按生产规则重算。slug 不参与渲染，仅影响文件名。
- 每个板块会落在两份文件：后端按板块正文写的主文件（`<protoId>_<slug>_<板块>_v<n>.*`）
  与 `*_files_json` 里按上传原名写的副本。这是 `upsert` 既有行为（管理端上传同样如此），
  不是迁移引入的重复。
- `*FilesJson` / `animationSegmentsJson` 保留**上传时的原始文件名**（含中文），
  以换取 resolver 拼回后的 JSON 与改造前**逐字节一致**。
- 旧内置兜底资源（`p1/anims`、`p2/anims`、`p5/anims`、`p5/anim-shots`、
  `p3/anims`、`p3/anim-shots`、`p3/microgrid-replay.html`）在磁盘上删除。
  `core.ts` 里指向它们的常量与兜底分支**保留不动**（8 个案例均有库记录，分支不可达）。
  若将来某个案例被删库，其内置演示会失效 —— 登记为已知限制。
- 内容列（`guide_html` / `animation_html` / `code_text` / `result_html` / `replay_html`）
  现在 8 行全为 NULL，但**实体映射仍保留**（多机共享库，删列需与其他连库实例协调后单独执行）。



## 2026-10-21: Reuse platform model and OAuth settings in the smyy backend

**Decision:** At the user's explicit request, reuse the model name, relay URL, model/read-image credential configuration and OAuth service/client settings from the local E:/agent-platform-java copy. Port only the default ModelCreationContext forwarding logic into the smyy AgentAssemblyService.

**Consequences:** The smyy backend continues using agent_platform, its existing JWT/encryption keys and case functionality. Deployment settings for the extra instance remain external in config/application.yml. Do not replace the entire YAML or the authentication implementation. Real model credentials and browser callback/login require deployment-time verification; secret values are not recorded here.

## 2026-10-23: 案例成果分类 + 二进制成果通道 + 上限调整

**Decision:** 案例提交的「成果」由单一文本板块拆成 4 个分类（paper / table / code / image）。
论文默认开启且不可移除，表格 / 代码 / 图片按需添加。单文件上限：论文 30MB、代码 30MB、
图片 30MB、表格 50MB；整单不设合计上限。二进制（PDF / docx / xlsx / 图片）不走 JSON，
改由 `POST /api/smyy/admin/case-assets` 流式暂存到 `<内容根>/.staging/<token>/`，
upsert 时搬到 `<protoId>/result/<category>/`，DB 只存 `{name,category,kind,path,url,size,mime}`。
案例页按扩展名分流渲染：PDF 内嵌、图片直显、HTML 内嵌、CSV 取文本渲染成表格、docx / xlsx 下载。

**落点（2026-10-23 修正）：** 后端实现只落在 `agents-backend-smyy`（包名 `com.tipdm.agent.demo`，
端口 8081），`agent-platform-java` 里同名类**不再承载**该功能——先前误改的那份已 `git checkout` 回滚，
避免两个后端各有一份分叉实现。

**Consequences:**
- `SmyyOutsourcedCaseService.MAX_SECTION_CHARS` 2MB → 30MB，`MAX_FILES_CHARS` 8MB → 32MB；
  `spring.servlet.multipart` 25MB → 60MB（表格 50MB 需容器层余量）。
- 二进制文件落盘名 ASCII 化（中文名压成 `result.*`，同名补 `-2`），展示名仍存原名；
  因此下载链接必须带 `download="<原名>"`，否则浏览器用落盘名。
- `/case-files/**` 是无鉴权静态映射，`.staging` 也在内容根下：暂存文件凭 UUID token 才能命中，
  24 小时后由下一次上传顺手清理；未做定时任务。
- `SmyyCaseContentResolver#filesJson` 必须回传 `path`：前端编辑态原样带回，缺 path 会被 upsert
  当成无内容条目，二进制成果会丢引用（自检脚本 `target/e2e-case-assets.mjs` 覆盖此回环）。
- 成果正文不再写单文件 `result`（`sections.result` 恒为 null），`resultHtml` 仅作旧数据兜底。
- `CaseManagementView` 原来不做任何体积校验，现前端也拦；`protoId='auto'` 由
  `agents-backend-smyy` 的 `nextProtoId()` 分配（该断点在那边早已修好，无需搬运）。

## 2026-10-23: 沙箱本机路径兼容层 + 依赖加载收敛 + 补 sklearn/lightgbm

**问题：** 案例代码写死本机绝对路径（`E:/Desktop/竞赛题目/C题/附件/附件1.xlsx`），
而 Pyodide 只有虚拟文件系统 `/workspace`，一跑就是 `FileNotFoundError`。
同时 `scikit-learn / lightgbm / joblib / threadpoolctl` 虽在 `pyodide-lock.json` 里，
但 wheel 没下载到 `public/python`，`loadPackage` 只报 `Failed to fetch`。

**Decision:** 三处最小改动，都不改用户代码。
1. `prepare-python.mjs` 的 `requested` 增加 `scikit-learn`、`lightgbm`（会带出 joblib / threadpoolctl），
   把 wheel 真正落到 `public/python`。
2. `python-worker.js` 启动时向 `/pyshim/localpaths.py` 装一层路径解析，在
   `builtins.open / io.open / os.makedirs / os.mkdir / os.listdir / os.path.exists|isfile|isdir / glob.glob`
   边界把本机绝对路径按 basename 映射到工作区：
   读路径命中 `data/` 下同名文件即用；`附件N.ext` 额外兜底 `N.ext`；
   写路径统一落到 `/workspace/output/<name>` 并自动建目录；找不到时抛中文错误并列出 `data/` 现有文件。
3. `loadPackagesFromImports` 改成只扫「入口文件 + 它递归 import 的本地模块」，
   不再把工作区所有 `.py` 的 import 拼一起（跑第 1 步不必加载 lightgbm）。

**Consequences:**
- 虚拟 FS 内部路径（`/workspace`、`/lib`、`/pyshim` 等）必须先排除，且要折叠 `//lib/...` 这类双斜杠，
  否则 Emscripten 的 distutils 路径会被误判成本机路径；`os.makedirs` 内部会调 `os.mkdir`，
  两个补丁必须共用同一份「已排除工作区」判断，否则会无限递归。
- 映射发生时向 stderr 打一行 `[沙箱] 本机路径已映射 A -> B`，不静默改路径。
- 验证脚本 `scripts/sandbox/probe-local-paths.mjs` 用 Node 起真实 Pyodide 跑 `p3_case_code_01_v15.py`：
  读 `附件1.xlsx`→`data/1.xlsx`、写产物→`output/附件1_预处理后.xlsx`（14480B）、
  sklearn `RandomForestRegressor` 与 `lightgbm.LGBMRegressor` 均可训练。
  该脚本需把运行时复制到带 `{"type":"commonjs"}` 的临时目录，否则仓库 `type: module` 会让
  `pyodide.asm.js`（require + 顶层 await 混用）报 `ERR_AMBIGUOUS_MODULE_SYNTAX`。
- 仍未解决：沙箱跨步骤不传产物（第 2 步读不到第 1 步的 `output/`），要跑完整链路还需另做持久化。

## 2026-10-23: 沙箱产物直写本机文件夹（File System Access）

**问题：** 沙箱产物只能待在浏览器内存里，用户必须手动点下载才拿得到 —— 对不熟悉 Python 的用户，
这一步是纯粹的摩擦，违背「网站帮小白做题」的初衷。

**Decision:** 点「运行文件」时先弹「产物放哪儿」，用户选一个本机文件夹后，
由 `src/engine/localFolder.ts`（`showDirectoryPicker({mode:'readwrite'})`）在该目录下建
`<题目标题>/data/` 与 `<题目标题>/output/`，运行前把本机 `data/` 读进工作区、
运行后把产物写回本机 `output/`；网站上仍保留一份 blob 供预览与下载。

**Consequences:**
- **拿不到完整路径字符串**（浏览器安全模型）。用户选 `D:/Desktop`，页面只知道句柄名 `Desktop`，
  界面一律用「Desktop / 题目 / output」的相对说法，不假装知道盘符。
- 仅 Chromium 系支持；Firefox / Safari 走「只在沙箱里跑」降级，功能不丢、多一步下载。
  必须 https 或 localhost（安全上下文）。
- 权限申请必须在用户手势内：挂载时只 `recallRoot()` 取句柄名做提示，
  `requestPermission()` 一律放在点击回调链路里；否则浏览器直接拒。
- 句柄存 IndexedDB，刷新后还在，但权限可能回到 prompt，用前要 `ensurePermission()`。
- 本机 `data/` 里同名文件**优先于**网站上的赛题数据（用户自己替换的数据不能被覆盖）；
  本机缺的赛题数据在首次运行时补齐写入，用户本机看得到原始数据。
- **跨步骤传递顺手解决了**：运行前把本机 `output/` 装回工作区（`loadHostOutput`），
  于是第 2 步能读到第 1 步的产物 —— 16 步链路第一次能连贯跑。
- 写盘路径禁止 `..`；单文件 20MB / 整次 32MB 的上限与快照层保持同一口径。
- 验证：`scripts/sandbox/probe-local-folder.mjs` 用内存假句柄跑通建目录 / 多级写入 /
  读回 / 越界拒绝 / 能力探测（9 项全 PASS）；`probe-local-paths.mjs` 确认 worker 提示语
  在选定目录后改为「会同步到你电脑的 xxx/output/」。vue-tsc 与 vite build 均通过。
- 未覆盖：`/sandbox/work`（工作台视图）的运行入口还没接这套流程，目前只在案例代码编辑器里生效。

## 2026-10-27: core.ts 第一阶段拆分（静态数据外置）

**Decision:** 把 `src/legacy/prototype/core.ts` 里的静态数据逐字迁到
`src/legacy/prototype/data/`（`problems.ts` / `ui.ts` / `cases/p1|p3|p5.ts`），
`core.ts` 保留 import + re-export 作为唯一门面；外部引用方
（`PrototypeShell.vue` / `outsourcedCaseSeeds.ts`）零改动。函数逻辑与 DOM 契约不动。

**Reason:** `core.ts` 已转为手工维护产物（见 2026-10-19 说明），6000+ 行里约 700 行
是可以零风险迁出的纯数据；先拆数据层，为后续共享状态与页面拆分降低风险。

**Consequences:**
- 迁出的 38 个声明与拆分前逐字一致；`core.ts` 导出面 213 个名字不变。
- 会被运行时重新赋值的绑定（`CATS`/`TYPES`/`YEARS`、`*_CUR`、`ANIM_BANK` 等）
  有意留在 `core.ts` —— ESM 下 import 方不能给导入的 `let` 赋值。
- `scripts/port/build-port.mjs` 与 `core.ts` 的失同步进一步扩大；`--force` 会覆盖
  门面，仍禁止使用。修改产物层后仍以 `npm run build`、`npm test` 与
  `scripts/port/probe-*.mjs` 为准。

## 2026-10-27: core.ts 第二阶段拆分（共享工具与状态收口）

**Decision:** DOM 工具（`$`/`esc`/`hl`/`fmt`/`toast`/`autoGrow`）迁到
`src/legacy/prototype/shared/dom.ts`；`state` 与 23 个跨模块可写变量迁到
`shared/state.ts`，后者收成 `runtime` 对象属性。`core.ts` 继续 import + re-export。

**Reason:** ESM 下 import 方不能给导入的 `let` 赋值；收成对象属性后，后续拆出的
模块可以直接读写同一份状态，不必再经过 core。

**Consequences:**
- 外部唯一改动：`PrototypeShell.vue` 的 `core.curStep` → `core.runtime.curStep`。
- `ANIM_*` / `*_CUR` / `workHosts` 等不再以顶层 export 暴露；新模块从
  `shared/state.ts` 取。
- 各子系统内部状态（轮播、流程 `qi`/`phase`、`miniTab`、右栏 `RAIL_*`）仍在
  core，等对应子系统拆出时再迁。

## 2026-10-27: core.ts 第三阶段拆分（首页 / 动画 / 详情页外置）

**Decision:** 首页（轮播 / 筛选 / 题库接管）→ `home.ts`；内置动画与真实动画
助手 → `animation/index.ts` / `animation/real.ts`；详情页指导书 / 代码 / 成果 /
复现 → `detail/*`；p2 占位数据 → `data/cases/p2.ts`。`core.ts` 只保留视图切换、
开题入口、工作台 / 分析 / 闸门 / 沙箱 / 右栏与全局注册。

**Reason:** 这三块对新模块没有反向依赖，边界干净；工作台集群仍互相成环，留到
后续 Vue 化时再拆。

**Consequences:**
- 122 个声明逐字迁出；`core.ts` 5295 → 3502 行；core 导出面 199 个名字不变。
- `outsourcedCaseSeeds.ts` 改为直接从 `data/cases/*` 取数据，切断 store → core 的环。
- 动画全屏的 ESC 监听随动画模块走；`detail/index.ts` 作为详情页 barrel。
- 工作台开题 / 分析 / 闸门 / 附件 / 沙箱 / 右栏仍在 core，下一步再拆。

## 2026-10-27: core.ts 第四阶段拆分（工作台外置）

**Decision:** 工作台对话 / 抽屉 / 分析 / 闸门 / 附件 / 真实通道 / 任务仓 / 右栏 /
沙箱拆到 `src/legacy/prototype/workbench/*.ts`；我的成果 → `mine.ts`；
视图切换 → `shell.ts`。`core.ts` 只保留 demoProblem / sendFromHome / openDetail /
openWorkFromDetail / initPrototype / installPrototypeGlobals 与 re-export 门面。

**Reason:** core.ts 剩余部分已全部是工作台及其桥接；按内聚性拆开后，单文件回到
可读规模，core 只承担站点外壳需要的入口。

**Consequences:**
- 207 个声明逐字迁出；`core.ts` 3503 → 716 行；core 导出面 199 个名字不变。
- 工作台 9 个模块之间是函数级循环引用（同一个 SCC）：都只有声明、没有顶层副作用，
  ESM 下安全；新增依赖不要放到模块顶层执行。
- 流程状态收进 `workbench/state.ts` 的 `resetFlow()`；startWork 不再给导入的 `let` 赋值。
- 测试 / 探针路径同步更新：mine-share → `mine.ts`；gate-card → `gates.ts` + `shared/dom.ts`；
  rail-fold → `rail.ts`。

## 2026-10-27: S2 动画改为「跟随智能体产物」，站点不再抢跑

**Decision:** 开题时不再由站点发 S2 动画 run。`startWork` 只做被动跟随
（`stores/animation.watch`）：每 15 秒看一眼同一会话的产物树，`animation/*.html`
出现就登记进右栏，`qa/qa_animation.json` 落盘即完成。S2 由智能体的状态机在
S1b 全部通过后自行派发（AGENTS.md §五），S3 随 S2 完成接上。

**Reason:** 旧口径在开题即发 S2，动画与 S1a 并行跑，与设计顺序
（S1a → 闸门 1'A → S1b 逐问 → 闸门 2' → S2 → S3）相反；同会话并发多条
模型流也放大了上游网关的流中断（RST_STREAM）。

**Consequences:**
- `animationBoot()` 保留，仅由右栏「重试生成演示」/「生成演示」（`curStep >= 4`
  时才出现）手动触发；启动时的入口是 `animationWatch()`。
- 完成判据仍是验收报告，不再依赖「站点自己那条 run 的流」。
- 刷新 / 切任务时 `resumeAssetsSoon` 也会启动跟随，并恢复右栏订阅（`animRailStart`）。
- 回归探针：`outputs/probe/watch-order.mjs`（开题只发 1 条 S1 run；产物出现后右栏被动接上）。

## 2026-10-27: 网关 5xx 与模型流中断的前端兜底

**Decision:** `api/http.ts` 对幂等请求（GET/HEAD，以及无副作用的登录 POST）
在 502/503/504 与网络错误时重试 2 次；HTML 网关错误页统一翻译成
「后端网关暂时不可用（HTTP xxx）」。S1/对话 run 遇到 `RST_STREAM` / transport
error 时不再立刻判失败：先跟随会话 5 分钟收产物/事件，接到内容就继续，
否则给出带可操作提示的原因。

**Reason:** 245 后端前面是 nginx，实测会瞬时回 502；模型网关也会偶发
`Received RST_STREAM: Protocol error`。旧逻辑把这两类当终态，用户看到的是
「连不上后端 / 导出没成功一屏 HTML / 智能体跑不起来」。

**Consequences:**
- POST /agui/run 等有副作用的请求不重试，避免一条 run 发两遍。
- 回归探针：`outputs/probe/http-retry-check.mjs`（重试、文案、POST 不重发、登录例外）。

## 2026-10-28: 撤掉「本机副本」；本站产物支持在线预览

**Decision:** 删除整条「把产物再写一份到用户本机文件夹」的链路
（`engine/localFolder.ts`、`RunTargetDialog.vue`、`FileSystemDirectoryHandle` 相关分支、
`PythonRunner.run` 的 `localDir`、worker 里的 `SMYY_LOCAL_DIR`）。产物只存平台。
「本站产物」面板从「只能下载」改为「点开即预览」：文本、图片、PDF、xlsx、csv/tsv。

**Reason:** 本机副本依赖 File System Access，只有 Chromium + https 可用，
手机 / Firefox / 企业微信里是死按钮；更要紧的是它让同一份代码在不同机器上读到
不同的 `data/` 与 `output/`，跨步骤问题反而更难复现。产物既然已经在平台上，
需要拿走时点下载即可。预览是配套的：产物存到服务端之后，最常做的一件事就是
「看看里面是什么」，而以前只有下载一条路，跑图脚本的 png 和结果表都打不开。

**Consequences:**
- 运行路径只剩一条，`executeRun` 不再有「本机能不能写」的分支。
- `loadCaseData` / `loadPrevOutput` / `landOutputs` 各去掉一个本机参数；
  输入只来自案例附件清单，产物只来自平台工作区。
- xlsx 预览不引新依赖：用已有的 jszip 直接读 OOXML（`utils/sandbox/sheetPreview.ts`），
  跳过隐藏页、按 `styles.xml` 识别日期格式、纯时间不套 1899 那个假日期、
  数值按最短往返显示（去掉 `0.42480000000000001` 这类双精度噪声）。
  行列上限 300×40，超出时界面明说「只显示前 300 行 / 40 列」。
- 单文件 20MB 以上不预览，直接引导下载（下载通道的上限本来是给装回沙箱定的）。
- 顺带清掉本文件里遗留的 6 行 git 冲突标记（只删标记，内容未动）。
- 回归：`tests/sheet-preview.test.mjs`（11 项），并用真实案例附件 xlsx 复检过
  时间列与数值列的实际显示效果。

## 2026-10-29 主工作台消息队列

主工作台 /work 采用前端 FIFO outbox，沿用既有 AG-UI、附件上传、run-status、interrupt 接口。
运行中“发送”表示待发送，只有 RUN_STARTED 后显示已受理；已受理后运行失败不自动重发。
“打断并发送”先请求中断，再等待父会话空闲；不将排队描述成任务不停的即时干预。
未决确认保持等待，不自动替用户提交/取消。队列仅在当前页面和任务内有效。
入口使用 Vue WorkChatComposer，保留 work-input 和 sendInWork 事件兼容旧快捷指令，不修改生成 core.ts。
详见 specs/work-chat-outbox/spec.md 与 progress.md。

## 2026-10-30 闸门提交后的去重、登记清理与 409 排队

**Decision:** 闸门提交/取消即记「已消费」（裸 toolCallId），守望层重建与发送前对账都跳过；
SSE 路径画出的闸门同样登记进 `shownGates`；卡片「是不是同一张」按裸 toolCallId 归一比对；
resume 受理后调用后端 `DELETE …/form-interrupts/{toolCallId}`；提交撞 409「会话忙」时
排队等空闲（上限 10 分钟）后自动补发、回执时钟顺延；`DEGRADED_HINT` 只在契约类失败时附加；
后端确认无未决中断时，重建出来的陈旧卡自动收回。

**Reason:** 提交受理 ≠ 后端立刻改口。框架 `pendingInterruptsByThread` 只在那条 run 收尾时
更新，转录里的 `tool_result` 也要等续跑那轮落库；窗口内 `rebuildPendingGate` 仍判定「待答」，
且重建 id 退化为裸 toolCallId、与 SSE 卡的复合 id 对不上 —— 去重失效，同一张闸门被当成新卡
再画一次；用户再点提交，撞上的正是自己上一次提交起的 run（409），读起来就是「提交完又弹」。

**Consequences:**
- 判定与实现见 `src/stores/analysis.ts` 的 `consumedGates`、`src/utils/analysis/gate.ts` 的
  `gateToolCallId`、`src/api/interruptRelease.ts` 的 `waitForIdle` 选项。
- 消费集合不跨刷新持久化：刷新后的去重依赖后端 DELETE 与 `/form-interrupts` 的存活过滤。
- 回归：`tests/interrupt-release.test.mjs`（忙排队三例）、`tests/gate-resume-follow.test.mjs`
  （提交后落库滞后期不重弹）。任务记录见 `tasks/2026-10-30-gate-submit-sync.md`。

## 2026-11-11 S2 新动画使用 puzzle-v1

S2 仅用 `puzzle-v1` 走 plan/seal/merge。全局与每问各交付一份离线 HTML，保留来源、选模、事实和输入版本对账。旧模板和生成入口已退役，旧检查点按当前来源重新封存。工作台保持按档加载，Blob 预览使用工作台自己的档位切换。

主视觉从讲解目的选择，重复图型在质量报告中列出供独立复核。模板只存可复用的画布、组件和动效，题目内容在本题配置内。详见 [接入验收记录](tasks/2026-11-11-s2-puzzle-template.md)。

S2 核心机制幕按分镜的预期反馈验证可见图元变化。静态报告标记讲解条件切换时主图配置相同的幕，背景图是否可保留由语义验收判定。移动对象复用图元 ID，依赖选择复用关系图标记层。详见 [机制联动验收](tasks/2026-11-13-s2-mechanism-animation.md)。

## 2026-11-13 S1 交付按题面证据与共享版本验收

独立复核先读题面与原附件，再按交付 ID 和文件哈希对账。求解保护上限与实际输出终点分别登记，跨问共用的方程与事件由 `solution_map` 管理版本。沿用总控已有确认及返工流程。详见 [任务与验证记录](tasks/2026-11-13-s1-evidence-gate.md)。

## 2026-11-13 仿真断言和实算证据

分析阶段复算带来源的公式断言，在题目契约冻结必需运行判据。S4 使用同次回传的原始数据复算并沿用 P0 检查 ID、独立质检及论文证据交接。对照试验的归因由独立质检核对实际配置。详见 [任务与验证记录](tasks/2026-11-13-modeling-numeric-evidence.md)。

## 2026-11-17 案例文档共用展示规则

案例管理预览和详情页共用静态文档渲染器。指导书和普通文档由平台排版；自带样式的静态成果 HTML 在禁止脚本的 iframe 中保留原排版。交互演示沿用原有的 iframe 沙箱配置，上传时可先检查手机宽度的效果。当前实现见 [CaseDocumentPreview](../../src/components/site/CaseDocumentPreview.vue)；原任务记录已不在当前仓库。

## 2026-11-23 注册与首页邀请奖励采用后台配置

注册页和首页邀请提示共用 InviteRewardHint，在显示时请求匿名只读接口 `/api/smyy/member/invite-rewards`。接口只公开邀请人和被邀请人的奖励数字，复用实际发放使用的规则服务，禁用浏览器响应缓存；完整规则和账户接口继续要求登录。读取失败时不显示固定金额，不阻断注册。沿用后端现有规则缓存，不增加轮询。当前前端入口见 [InviteRewardHint](../../src/components/site/InviteRewardHint.vue)；原任务记录已不在当前仓库。

## 2026-11-25 封面卡片使用缓存缩略图

案例原图和数据库封面字段保留。`/case-files/<id>/cover/<file>/thumbnail.jpg?width=480|960` 复用 Java ImageIO 按需生成 JPEG，存量封面同样生效；缩略图按源文件版本落盘缓存，仅带时间戳的封面 URL 使用长期 immutable 缓存。卡片以 srcset 选择普通/高分屏档位，失败退原图；编辑预览仍看原图。轮播按当前窗口加左右各一项分配 src，首屏可见图片立即加载。暂不为 WebP 引入图片编码依赖。详见 [任务与验证记录](tasks/cover-performance-20261125.md)。

## 2026-11-27 成果与会话分开保存

只修改前端和业务后端。成果索引与文件由业务后端独立持久化，每任务四类各保留最新一包，包内保留各问最新主文件与静态引用。网页在线且后台空闲时自动复制，关闭网页前未复制的产物不承诺保存。保留返回原对话；原会话缺失时可带入新对话，准备附件但不自动发送。移入回收站与清理会话分开。部署需业务库 V100 和独立持久卷。详见 任务与验证记录（历史任务 2026-11-27-retained-achievements，原文件当前未入库）。

## 2026-11-27 成果预览按需加载

成果类别选择只展示摘要；正文默认折叠，展开后才下载成果包和生成预览。收起时取消请求并释放预览，切换类别恢复折叠。预览组件动态导入，原生 details/summary 提供键盘操作。保存和返回对话流程保持原样。详见 验证记录（历史任务 2026-11-27-achievement-lazy-preview，原文件当前未入库）。

## 2026-11-27 归档成果使用现有阅读器

归档 HTML 在隔离 iframe 中运行，配套资源和动态 fetch 从 ZIP 解析，避免使用主站相对路由。论文 PDF 复用 PDF.js 阅读器，Markdown 复用公式/表格渲染，Word 无 PDF 时提供正文预览。继续默认折叠和按需加载，不增加智能体后端依赖。详见 验证记录（历史任务 2026-11-27-achievement-viewers，原文件当前未入库）。

## 2026-11-27 成果与工作台的全屏退出

成果预览复用原生 dialog 提供论文、动画、分析的全屏阅读与退出，原生 Esc 恢复行内状态；保持同一预览节点及按需加载。工作台展开舞台继续使用 Fullscreen API，退出按钮放在全屏元素内部并固定右上角，避免全屏后被屏幕外的工具栏遮蔽。详见 验证记录（历史任务 2026-11-27-achievement-fullscreen，原文件当前未入库）。

## 2026-11-27 案例讲解视频

讲解视频选填，MP4/WebM、单文件 100MB。复用案例资产暂存和现有 entries 扩展表，列表只返回 hasVideo，详情返回 videoFile 元数据；未传保留、null 移除。有视频默认打开指导书左侧的视频页签，无视频保留原四页签。点击播放才设置视频地址，离开详情或切页签暂停，沿用原静态资源访问规则。详见 [规格与验证](tasks/2026-11-27-case-video/README.md)。

## 2026-12-01 首页封面先出快照

公共案例列表写入 7 天本地快照，首页首帧优先使用快照里的封面地址，接口回来后按卡片签名判断是否需要重建。有实拍封面的卡片先用中性骨架承接，图片 `decode()` 完成后再淡入；列表内容未变、仅浏览次数更新时只改数字。没有封面的卡片继续保留品牌渐变和图标，不修改后端与缩略图缓存。详见 [任务与验证记录](tasks/cover-flash-20261201.md)。

## 2026-12-01 首页与案例媒体的承载上限

首页轮播的置顶案例最多取 12 个，其余留在「全部赛题」；编辑弹窗只预览封面缩略图，失败才回退原图；离开详情释放讲解视频的 `src` 与缓冲，切页签仍只暂停。200 条 mock 案例下网格重绘仅 12–17ms，首屏长任务与 60 条基本一致，因此不引入会把视口外卡片移出无障碍树的 `content-visibility`。未改后端、分页和筛选交互。详见 [任务与验证记录](tasks/media-capacity-20261201.md)。

## 2026-12-04 首页赛题网格布局

「全部赛题」筛选区下方、卡片上方提供「网格布局」选择器。默认按案例容器宽度显示最多五列、固定四行；手动提供 3×4、4×4、5×4。手动规格固定实际列数与每页容量，窄屏时按可容纳列数完整显示卡片，其余列由网格底部细薄、低对比度的横向滑条浏览；滑块长度按可见区域与内容总宽度的比例计算，以便在系统隐藏原生滚动条时仍可操作，不改变整页宽度。手动选择保存在本机，切回自动清除偏好；布局变化时保留当前页码，若超出新总页数则落到最后一页。详见 [任务与验证记录](tasks/2026-12-04-home-case-display-layout.md)。

## 2026-12-07 对话回执与后台输出恢复

回执超时只中止当前物理读流，不取消会话恢复生命周期。受理未知的消息显示为 confirming，按原 runId 的 RUN_STARTED 或原用户消息 ID 核对受理，不自动重复 POST；停止或换身份后迟到回执不能更新队列。明确发起新追问时清除上一轮的 skipped 标记。刷新先恢复对话，再读取标题和产物；事件与转录分别轮询，避免一个接口挂起拖住另一通道。后端仍忙时，旧台账的 DONE/IDLE 不构成跟随结束依据；实际确认卡继续优先等待。详见 [任务与验证记录](tasks/20261207-conversation-recovery.md)。

## 2026-12-10 工作台排队发送与恢复连接试用版

普通发送与 Enter 在忙时排队，后台子任务仍忙也等待；只有明确的「打断并发送」或「停止」操作才请求中断。独立「恢复连接」入口读取原会话并启动既有事件与转录恢复，不把重连文本作为新任务发送。此版排队不代表当前任务已收到补充，待发送条目沿用页面内存生命周期。详见 [实现与验证](tasks/2026-12-10-chat-queue-reconnect.md)。

## 2026-12-08 案例支撑材料两类

按用户要求，支撑材料仅展示「数据与参考资料」和「过程文件和结果」，管理页和 ZIP 复用同一分类定义。旧 data 分类保留，source/proof/ai/environment 及未分类材料展示到 process，编辑保存时归并分类但保留文件路径、内容与沙箱来源身份，论文仍独立。后端保存入口接受 process 并兼容旧分类，无数据库迁移和文件删除。详见 [任务与验证](tasks/2026-12-08-case-support-groups.md)。

## 2026-12-10 建模论文参考文献用途筛选

数学建模解答助手的书目只收支撑本题背景、模型、算法或数据的资料；排版规范/教程及赛事事务材料用于核对或支撑材料，不进入研究书目。检索、核验、构建和独立证据审核共用筛选，人工已核标记不能豁免；官方数据与领域技术标准按用途保留。常见题名筛选不代替全文相关性审核。详见 [修复与验证](tasks/2026-12-10-modeling-reference-filter.md)。

## 2026-12-10 复现页按需读取平台成果

WorkBuddy的mm-case-replay-guide生成HTML限2,000,000字节，动画/论文不重复内嵌；由SMYY现有隔离iframe向宿主请求当前案例文件，点击才读取animation/result分段。PDF用平台阅读器预览，下载由宿主处理。旧内嵌页保留，单独打开新页不提供离线动画/论文。用户要求停止测试并自行验收，最终PDF宿主通道尚未完成验证。详见 [实现与自测记录](tasks/2026-12-10-replay-platform-resources.md)。


## 2026-12-10 工作台对接现有非打断发送

以用户最新要求为准：不修改后端，不实现 guide 即时注入。参照平台自带前端，忙时提交服务端 input-queue，空闲沿用原直发；直发受理即释放输入通道，原输出流继续渲染。输入为空且忙时显示暂停，有文字或附件显示发送；重连只读原会话。服务端队列显示持久快照，未知提交保留原命令身份核对。替代试用版页面内存等待与单独打断按钮方案。详见 [规格与验证](specs/session-input-production/progress.md)。

## 2026-12-11 删除任务以平台确认为准

SMYY 复用现有平台主会话 clear 接口，由平台级联处理后台任务；成功后才删除本地任务、绑定和缓存，失败或超时保留记录及重试入口，不将 404 当成功。删除等待期间撤销本地运行、输入队列和开题轮询；新建及切换立即撤销旧分析链路，同题不同任务不复用 inflight。仅修改前端，平台返回成功不等于前端独立证明服务器所有进程均已终止。详见 [修复与验证](tasks/2026-12-11-task-deletion.md)。


## 2026-12-11 成果和历史任务共用会话目录

成果页、历史对话和工作台切换器统一读取 taskDirectory；同一会话的本地绑定、远端记录和独立成果归为一项。同名或相同 caseId 不证明属于同一次执行，不据此隐藏任务；子会话不独立成任务。12 条限制仅属于本机工作台缓存，远端目录不截断。产物、进度或目录读取失败保留可识别记录及错误；原会话清理后独立成果保留。回收站仅过滤成果视图，不能删除原对话。仅使用现有接口，不新增任务表或推测跨会话关系；永久任务存储留在后续范围。详见 [范围与证据](tasks/2026-12-11-task-directory.md)。
