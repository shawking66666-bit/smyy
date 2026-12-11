# smyy 项目结构与整理记录

最近核查：2026-12-11。范围是 `E:/数模演易/smyy`，不包含相邻独立后端的内部清理。下文 2026-11-23 的统计与验证结果是历史快照，不是当前数量或本轮验证结果。

agent 目录保留原有五个目录；2026-11-23 曾移出的两个智能体已完整恢复。2026-12-11 第一轮仅处理误入 Git 的缓存、临时资料和重复封面，见[本轮任务记录](agent-harness/tasks/2026-12-11-project-cleanup-round1.md)。

## 目录职责

| 路径 | 用途与维护方式 |
|---|---|
| `src/api/` | 前端接口调用 |
| `src/components/`、`src/views/` | 可复用组件及页面 |
| `src/config/`、`src/router/` | 配置入口及路由 |
| `src/stores/`、`src/hooks/` | 状态与组合式逻辑 |
| `src/stores/analysis/` | 题目与附件暂存、会话绑定、已消费确认卡记录；由 analysis.ts 保持原有公共导出和运行编排 |
| `src/hooks/caseManagement/` | 案例列表筛选分页、代码分组编辑；每次组件 setup 创建独立状态 |
| `src/config/caseManagement.ts`、`src/types/caseManagement.ts` | 前端既有上传规则与内部文件编辑类型，不定义数据库表或后端协议 |
| `src/styles/caseManagement.css` | 案例管理原有样式，由 CaseManagementView.vue 继续以 scoped 方式加载 |
| `src/engine/` | 浏览器 Python 执行与文件运行能力 |
| `src/legacy/` | 原型迁移代码；部分由 `scripts/port/` 生成，先确认源头再改 |
| `scripts/port/source/` | 仓库内历史原型快照，仅供移植分片；当前局部维护入口和输出地图见[原型维护说明](../scripts/port/README.md) |
| `src/assets/`、`src/styles/` | 前端资源和样式 |
| `src/data/`、`src/types/`、`src/utils/` | 数据、类型与公共工具 |
| `public/cases/`、`public/samples/` | 案例及输入样例，不能作为临时输出清理 |
| `public/brand/`、`public/hero-assets/`、`public/third-party/` | 静态素材及第三方资源 |
| `public/python/` | Python 运行包；二进制按需下载，runtime.json、LICENSE、pulp.py 保留在 Git |
| `agent/数学建模解答助手/` | 用户版建模总控、子智能体及技能源码 |
| `agent/代码助手/` | 代码助手定义及技能 |
| `agent/预览图生成助手/` | 预览图助手定义及技能 |
| `agent/赛题演示生产智能体/` | 赛题演示智能体定义及技能，已恢复 |
| `agent/math-modeling-paper-agent/` | 内部论文智能体定义及技能，已恢复 |
| `scripts/` | 运行包准备、源码生成、运维及手工验证，见 [脚本导航](../scripts/README.md) |
| `tests/` | Node 回归、Python 校验及夹具；`pnpm test` 只运行顶层 `*.test.mjs` |
| `docs/agent-harness/` | 协作规则、需求和验证记录，历史记录不因清理而删除 |
| `docs/upgrade/`、`docs/sql/` | 升级契约、历史同步与 SQL 资料，执行前需核对当前环境 |
| `outputs/` | 部分已跟踪的历史验收证据，不能整体加入忽略或删除 |
| `.artifacts/` | 已忽略的本地构建、浏览器验证与临时资料 |
| `.cache/`、`.tmp/`、`.pytest_cache/` | 本机工具缓存与历史临时工作区，均不进入 Git；新的手工验证输出优先使用 `.artifacts/<任务>/` |
| `dist/`、`node_modules/`、`logs/` | 构建产物、依赖和日志，均不进入 Git |

业务后端在相邻的 [agents-backend-smyy](../../agents-backend-smyy/README.md)，智能体后端在 [agent-platform-java](../../../象数演易/agent-platform-java/agent-platform-java/README.md)。仓库内当前没有 `agent-platform-java/` 目录，旧 README 中该相对链接已修正。代理配置以 `vite.config.ts` 为准。

## 2026-12-11 第三轮：案例管理职责拆分

案例管理页由 4027 行减至 2305 行，分别提取列表筛选分页、代码分组编辑、文件类型/上传规则及原样 CSS。模板与原样式内容保持一致，原有方法体保持一致；页面继续维护表单、字典操作、材料上传和提交编排，避免引入一个覆盖全页的大包装器。

第三轮初段仅评估 analysis.ts；用户随后要求继续优化，拆分结果见下节。按用户补充要求，数据库、迁移、数据源配置、后端接口和实际写库实现均不修改；案例管理浏览器验证使用本地夹具，无真实后端请求或写入。验证见[第三轮记录](agent-harness/tasks/2026-12-11-project-cleanup-round3.md)。

## 2026-12-11 补充：分析仓职责拆分

`src/stores/analysis.ts` 由 3648 行减至 3036 行，仍负责分析、取消、恢复及后台跟随。内部的 `caseInput.ts` 维护题目身份、文件角色与附件暂存/上传/搬运，`sessionBindings.ts` 维护任务会话映射与登记缓存，`consumedGates.ts` 维护已消费确认卡的内存和 sessionStorage 去重。三者均为模块单例，不反向导入入口仓；调用方继续使用原有导出。

存储键、题目标识、任务与账号隔离、接口和部署方式保持不变。本轮为职责整理，不宣称分析速度提升。验证与边界见[分析仓拆分记录](agent-harness/tasks/2026-12-11-analysis-modules.md)。

## 2026-12-11 第二轮：生成链路

原型输入纳入 `scripts/port/source/`，build-port 和 split-prototype 均按脚本位置计算仓库根，默认分片目录统一为 `.artifacts/port/split/`。分片器不再递归清空输出目录，索引定义当轮有效分片。原有局部参数和显式分片目录调用保留。

旧全量生成不能完整再生当前运行源码；保留差异检测与整体跳过写入保护。维护入口、来源、输出和操作边界见[原型维护说明](../scripts/port/README.md)，验证见[第二轮任务记录](agent-harness/tasks/2026-12-11-project-cleanup-round2.md)。本轮不修改业务源码或案例正文。

## 2026-12-11 第一轮整理

- 初始 Git 跟踪 2067 个文件，工作区干净。
- `.cache/npm/` 的 9 个文件（9,492,486 字节）退出 Git 跟踪，本机文件仍在原路径；增加根目录缓存、临时目录、pytest 缓存和 Shell 转储的忽略规则。
- `.tmp/mwg-guide-41360-1796887754538.md` 是临时下载的表单开发指南，与根目录 `sh.exe.stackdump` 一起归档。
- `public/hero-assets/` 中 9 张中文长文件名原图与英文规范名逐组 SHA256 相同，移出重复原图共 15,569,919 字节（约 14.85 MiB）。保留所有英文规范名和不重复图片。
- 归档前检查已跟踪文本（含生成器、案例 HTML、文档和 outputs），没有原图文件名或 URL 编码名引用；只读核对 245 当前业务库 `agents_backend_smyy` 全部 22 条案例的封面字段，也无这些路径引用。未修改数据库。
- 不调整 src、生成器、智能体定义、案例正文、环境配置、历史验收证据或后端。

归档根：`.artifacts/project-cleanup-20261211/archive/`，保留原目录层级；清单：`.artifacts/project-cleanup-20261211/manifest.json`，记录原路径、归档路径、大小、SHA256 和处理方式。20 个条目包括 9 个仍保留本机缓存的备份和 11 个移走文件，均逐文件校验。备份位于本机忽略区，交付或换机前如需保留应另行备份。

恢复时从清单找到原路径和备份路径，确认原路径没有新文件，再用 `Copy-Item -LiteralPath <backup> -Destination <original>` 恢复；不要覆盖后来生成的内容。缓存本机未移动，无需恢复。恢复忽略目录中的 Git 跟踪还需显式调整忽略规则并重新加入索引。

本轮归档降低后续提交的文件数量和构建静态资源体积；文件仍有本机备份，且既有 Git 历史未改写，不代表释放磁盘空间或缩小历史仓库。

## 2026-11-23 审计发现（历史）

整理前 Git 索引共 1513 个文件。以下统计为整理前实际文件大小，不包含 `.git/`，跳过符号链接；MiB 按 1024² 换算。

| 区域 | 实际文件数 | Git 跟踪数 | 大小 MiB | 结论 |
|---|---:|---:|---:|---|
| 根目录文件 | 26 | 16 | 218.69 | 混入发布包、误命名压缩包、临时 JSON 和日志 |
| `agent/` | 476 | 375 | 8.12 | 原有 5 个目录，用户取消清理后全部保留 |
| `src/` | 211 | 211 | 2.20 | 保留现有分层 |
| `scripts/` | 134 | 133 | 3.19 | 共 106 个可执行脚本，含两个一次性隐藏诊断脚本 |
| `tests/` | 55 | 48 | 0.62 | 保留测试与夹具 |
| `docs/` | 177 | 171 | 1.41 | 含其他任务未提交记录，保留 |
| `outputs/` | 507 | 297 | 17.14 | 混合证据及生成物，只忽略明确的构建临时子目录 |
| `.artifacts/` | 22511 | 0 | 1295.58 | 本地验证区，保留 |
| `.tmp-build/` | 2078 | 0 | 956.84 | 移至仓库外备份 |
| `.tmpaudit/` | 9474 | 0 | 546.18 | 含旧浏览器环境与证据，完整移至备份 |
| `node_modules/` | 23381 | 0 | 1757.03 | 已安装依赖，保留以继续开发 |
| `public/` | 293 | 262 | 225.82 | 大部分额外体积来自本地 Python 运行包，保留 |
| `dist/` | 345 | 0 | 230.73 | 当前构建产物，保留 |

扫描发现 52 个脚本在所查文本范围内没有其他文件引用，但手工命令入口本来就可能没有引用，不能据此判定废弃。扫描范围为已跟踪的源码、脚本、测试和文档文本，排除锁文件和 outputs。只归档其中明确标为临时用途的 `.diag-seed.mjs`、`.diag-switch.mjs`。

重复内容主要是技能各自的 `run.cmd`、`run.sh` 和不同测试会话的页面截图；前者用于技能独立分发，后者保留夹具路径语义，不合并。未做全项目任意二进制去重。

## 已归档内容与恢复

备份根：`E:/数模演易/_备份/smyy-cleanup-20261123/`。最初归档 17 项，移出 1,809,021,233 字节；现已恢复其中两个智能体目录，剩余 15 项归档，净移出 1,805,267,065 字节（约 1.68 GiB）。备份保留在同一磁盘，因此降低项目目录体积，不释放磁盘总空间。

| 原路径 | 处理与依据 |
|---|---|
| `agent/赛题演示生产智能体/` | 已撤销归档，93 个文件恢复原路径并逐文件核对 SHA-256 |
| `agent/math-modeling-paper-agent/` | 已撤销归档，96 个文件恢复原路径并逐文件核对 SHA-256 |
| `-C` | 根目录误命名 gzip 文件，约 99 MiB，不是源码 |
| `frontend-new.tar.gz` 及 `.sha256` | 根目录部署包与校验文件，约 99 MiB；与 `-C` 内容不同，分别备份 |
| `.tmp_cases.json`、`.tmp_p12.json` | 已忽略的临时数据快照，约 20 MiB |
| `.tmp-build/`、`.tmpaudit/`、`.tmp_remove-assistant/` | 本地临时验证工作区，整体保留原内容到备份 |
| 根目录 `output-paper-*.log`、`phase1-frontend-*.log` | 5 个旧验证日志 |
| `scripts/port/.diag-seed.mjs`、`.diag-switch.mjs` | 一次性本机诊断脚本，没有发现其他文件引用 |

备份中的 `migration-plan.json`、`migration-result.json` 保留最初迁移记录；`agent-restoration.json` 记录两个智能体已恢复，原备份路径已移回仓库。恢复其他条目时先检查原路径没有新文件，再按清单用 PowerShell `Move-Item -LiteralPath <backup> -Destination <original>` 恢复所需条目，不要覆盖后来生成的新内容。旧任务文档中指向 `.tmpaudit/` 等历史证据的路径，可按此映射在备份中查找。

没有修改 `.env`、`.env.local`、`.env.bak`，没有同步到平台或删除远程智能体；agent 目录清理已撤销。其他任务的未提交文档保留。

## 后续存放约定

路径已按 [2026-12-11 修复记录](agent-harness/tasks/2026-12-11-path-portability.md)统一：浏览器入口为 scripts/browser-paths.mjs，探针输出归 .artifacts/verify，失效的旧内置代码测试已备份退役。两个环境的上传目录、代理与持久案例目录见[部署说明](deployment-paths.md)。

- 临时构建、截图、浏览器 profile 优先放 `.artifacts/<任务>/`，避免再次在根目录增加 `.tmp*` 文件夹。
- 工具自动生成的缓存保留工具路径并由忽略规则排除；不为清缓存中断正在运行的工具。`.tmp/` 中旧下载资料按任务归档，不作为源码维护。
- 首页封面使用现有英文规范文件名。重复原图先核对 SHA256、仓库引用和业务库封面路径，再归档；不能按中文文件名批量删除。
- 发布压缩包放 `.artifacts/releases/`，不提交根目录压缩包。新增的窄范围忽略规则参考 [github/gitignore Node 模板](https://github.com/github/gitignore/blob/main/Node.gitignore)，没有整体屏蔽测试或 outputs。
- 手工验证脚本按现有目录分组，长期复用后再考虑统一参数；没有为了这次整理引入新依赖或清理工具。
- 历史脚本是否可退役，应先确认对应能力的替代验证及复现需求；本轮没有运行会删除会话、改数据库或请求模型的脚本。

旧文档曾引用 `agent-harness/tasks/2026-11-23-project-cleanup.md`，当前仓库没有该文件，历史验证仅保留下方摘要。本轮实际验证见[2026-12-11 任务记录](agent-harness/tasks/2026-12-11-project-cleanup-round1.md)。

结果：138 个已跟踪归档文件与 Git 索引一致；Node 测试 476 通过、1 个既有失败；类型检查、生产构建和 Python 运行包检查通过。可执行脚本由 106 个减为 104 个，其余保留原因见脚本导航。
