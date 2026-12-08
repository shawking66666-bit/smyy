# 数学建模解答助手（组装中）

面向数学建模竞赛的**文件型 Agent**：一个总控 + 八个子智能体，把「题目解析 → 分析动画 → 解题代码包 → 用户回传结果 → 论文初稿框架 → 标准化论文」串成带人工闸门的流水线。最终交付形态遵循《数学建模解答智能体构建方案》§三（七角色 + 24 个原子 Skill 的设计总纲）。

**当前状态：八个子智能体定义已齐备，S4/S5 尚未进行真实案例端到端验证**。S3采用「一个公共数据整理模块＋每问一个独立解题入口」，全部源码生成后统一静态自检修复并一次性交付；默认不运行解题代码（静态自检无L2/L3），已有的用户明确授权执行入口继续保留。公共数据模块按路径Skill集中适配案例、工作台和本地运行位置，正式结果沿用S4回传核验。S5分为论文初稿框架和标准化论文两段，缺少已核验结果时保留显式待回填。

S5 于 2026-11-03 拆成两段：S5a 搭论文框架并给每节「最低完成标准」，产 `paper_outline_v1.0.md` + `draft_spec.json`；S5b（2026-12-07 升级）改为填写结构化 `paper_spec.json` 并调用 `search_refs.py` 检索与 `--verify` 核验真实文献，再经 `build_paper.py` 确定性同源生成 `.tex` 与审查稿 `.md`，由 `build_paper_latex.py` 编译 PDF 与打包源码 ZIP，并由 `check_pdf_layout.py` / `check_paper_format.py` / `check_paper_evidence.py` 核验。唯一排版出口为 LaTeX → PDF（`cumcmthesis.cls` + `cumcm2026.sty`），不再生成 Word。作者与独立质检共用 mm-5 的 S5A-01～S5A-13、S5-01～S5-23 判据。


## 目录

```text
数学建模解答助手/
├── AGENTS.md                       # 总控：硬约束 / 子智能体注册表 / 状态机 / 闸门 / 输出协议
├── subagents/
│   ├── 题目解析智能体.md            ✅ 就绪（源自 数模演易/题目分析智能体）
│   ├── 分析动画智能体.md            ✅ 就绪（源自 数模动画生成助手/动画生成智能体，已实测跑通）
│   ├── 解题代码智能体.md            ✅ 就绪（原有；已补全 frontmatter）
│   ├── 结果接收智能体.md            ✅ 已定义（待实测）
│   ├── 论文初稿智能体.md            ✅ S5a：框架与每节最低完成标准（待实测）
│   ├── 论文标准化智能体.md          ✅ S5b：paper_spec.json 确定性生成 + LaTeX/PDF + 文献核验（待实测）
│   ├── 论文润色智能体.md            成稿表达修订，由论文标准化智能体核对发布
│   └── 质检智能体.md                ✅ 已定义（待实测）
├── skills/                         # 20 个现有 Skill（方案目标 24 个，尚未全部实现）
│   ├── mm-0-路径与会话隔离          ✅ 平台路径契约
│   ├── mm-0-产物交接协议            ✅【TASK_RESULT】/进度行/[HITL_REQUIRED] 口径
│   ├── mm-0-文档书写规范            中文交付文档的书写与排版
│   ├── mm-0-论文降AIGC             论文表达润色
│   ├── mm-1-* ×6                   ✅ 题目盘点 / 子问题契约 / 假设符号 / 数据质量 / 机理路线 / 覆盖审核
│   ├── mm-2-* ×3                   ✅ 分析到场景映射 / Web动画实现规范（含脚本+模板）/ 动画一致性验收
│   ├── mm-3-* ×5                   ✅ 代码骨架 / 数据预处理 / 算法实现 / 输出契约与运行包 / **静态自检与反模式审计（2026-11-04 改静态）**
│   ├── mm-4-用户回传确定性核验   ✅ S4 文件契约离线核验（不证明真实执行）
│   ├── mm-5-CUMCM论文模板             ✅ S5a/S5b 两阶段规范 + build_paper.py/search_refs.py/LaTeX 编译检查
│   └── （待建）mm-0-证据版本与变更失效、mm-4-*×3、其余 mm-5 原子 Skill、mm-6-*×2
└── （源包）                         # 数模演易、数模动画生成助手 保留在 test/ 下作为来源
```

## 成稿润色

总控在 S5b 论文正文成稿后调用 `论文润色智能体`。原作者将润色后的表达修订回写 `paper_spec.json`，再经 `build_paper.py` 与 `build_paper_latex.py` 同源生成最终 Markdown、LaTeX 与 PDF 并交独立质检。用户可在对话中点名整篇论文或其中一个章节再次润色。

## 部署

打包或复制时仅选择 `AGENTS.md`、`README.md`、`skills/` 和 `subagents/`，不要直接打包整个目录。发布前检查文件清单，排除 `sessions/`、会话日志（`*.jsonl`）、缓存与机器专属配置；`.gitignore` 不会自动过滤普通复制或压缩操作。历史会话备份放在仓库 `.artifacts/backups/`，不放回智能体定义目录。

```bash
# 在 agent/ 下操作，只复制定义内容（目录名即 Agent 名）
mkdir -p "<workspace-root>/agents/数学建模解答助手"
cp -r 数学建模解答助手/{AGENTS.md,README.md,skills,subagents} "<workspace-root>/agents/数学建模解答助手/"
# 重启后端才会扫描注册
```

部署后它和「数模动画生成助手」（独立版）会同时存在：后者用来单点验证动画链路，前者是最终流水线。等组装版跑通后可决定是否退役独立版。

## 组装时做过的修复（相对源包）

| 修复 | 位置 |
|---|---|
| 子智能体 frontmatter 补齐（`mode`/`steps: 50`/`workspace.mode: shared`/`tools` 白名单，均不含 `agent_spawn`） | 三个 subagent |
| `artifacts` 登记口径改为**会话组相对路径（旧版 YAML）**（`<会话目录>/<相对路径>`），否则平台核对不到 | 三个 subagent + `mm-0` |
| 补 `[进度]` 行与 `[HITL_REQUIRED]` 口径 | 三个 subagent + `mm-0` |
| 题目解析智能体补 `read_image`/`execute`/`grep_files`/`glob_files`（原来只有 3 个工具，**读不了 PDF/xlsx**） | `题目解析智能体.md` |
| 补执行环境说明；**宿主自适应**（Windows 受限 cmd / POSIX `sh`）与 `<RUN>` 占位符 | 三个 subagent + `mm-0` |
| 明确 `schemas/` 运行时读不到，契约字段以 Skill 为准 | `题目解析智能体.md` + `AGENTS.md` |
| 术语统一：动画生成智能体 → **分析动画智能体**；新增输入契约（消费已审核分析产物，不再自行解题） | `分析动画智能体.md` |

## 平台约束备忘（踩过的坑，别再走一遍）

- **脚本必须放在某个 Skill 目录下**：使用本轮工作区可见的 `skills/` 或平台注入的实际脚本路径，不固定 `.harness` 所在层级；顶层 `tools/` 不作为约定入口。
- **`python` 不在 PATH 上**（平台只注入固定的 `PATH`，`inheritEnv=false`），跑脚本一律经 **`<RUN>`** —— 它是宿主相关占位符，Windows 展开为 `<MM2_SCRIPTS>\run.cmd`、Linux/macOS 为 `sh <MM2_SCRIPTS>/run.sh`；定义见 `skills/mm-0-路径与会话隔离` §4.2。它会按候选清单自动挑一个已装依赖的解释器；`python_path.txt` 可覆盖（**机器专属，别跨机拷**）。
- 包装脚本的行尾/编码要求（`.cmd` 纯 ASCII+CRLF、`.sh` 纯 ASCII+LF）属**维护者须知**，见 `skills/mm-0-路径与会话隔离` 末尾。
- **定义区只读**：`AGENTS.md`/`skills/`/`subagents/` 读得到、写不了；`schemas/`、`examples/` 没有可寻址的绝对路径，运行时等于读不到。
- **上传的附件名会丢中文**（`附件1.xlsx` → `<uuid>-1.xlsx`），配对要用附件列表接口拿原始文件名。

## 变更记录

- 2026-12-07 对齐 `mm-case-animation` 与 `mm-case-paper`：
  1. **动画升级**：`mm-2-Web动画实现规范` 同步 `stage3d.js`、`drive.js`、`smyy-stage.css`、`starter-3d/`、`starter-drive/`、`whole_demo.py`、`whole_demo_browser.py` 及《3D场景与题型适配》《一题一形与场景契约》《连续驱动与状态场》；`init` 默认 `stage3d`（纯一维题退回 `drive`），强制三层源码与 `scene.js ≤ 220 行`、3–5 控件、`data-scene-object` 与 `verify-model.mjs` 独立复算。
  2. **论文升级**：保留 S5a/S5b 两阶段；`mm-5-CUMCM论文模板` 集成 `build_paper.py`（支持 `--stem`/`--md-out`/`--allow-partial`/`--references-mode` 同源产出 `.tex` 与 `.md`）、`search_refs.py`（CNKI CLI + OpenAlex/Crossref + `--verify` 核验）及跨平台 `cumcmthesis.cls`；默认 `references_mode=verified_auto`；清理废弃 Word 脚本与模板。

- 2026-11-27 修复规则冲突：可选人工 review 用显式 required=false 记录，缺省必需且不能降级冻结要求；新代码任务只使用已审逐问完整分析；统一库外模型选择键、台账写入责任、按用途登记、受控依赖、单份整题桌面演示和按影响重跑。补齐回传 units、本地同字体路径配置、验收后 accept_artifact 及非阻塞派发指引。QA 目录保护和存量文件保持原样，未同步线上或 WorkBuddy。范围与验证见仓库根 `docs/agent-harness/tasks/2026-11-27-modeling-conflict-repair.md`。

- 2026-11-27 增加“最小必要输出”：总控在首次/续派传递约束，八个子智能体在生成前读取公共交接协议。未发布工作件固定路径复用，临时件不登记；分析按需渲染页图，动画复用现有检查截图，数据不默认多格式重复导出，论文页图与构建缓存不混入成果。保留正式版本、运行依赖及必要验收证据，不设置统一数量上限。本次仅修改本地定义与指导，未改后端、未删历史文件、未同步线上或 WorkBuddy；静态验证见仓库根 `docs/agent-harness/tasks/2026-11-27-modeling-output-discipline.md`，实际生成效果待发布后验证。

- 2026-11-20 S3新增 `shared-data-per-question-v1`：标准源码为 `src/code1_data_prep.py` 加每问一个 `src/run_qNN_具体任务.py`。公共模块集中附件映射、真实运行工作区适配和数据口径，支持案例/工作台两类目录以及本地包；提供只读诊断。总控、代码与质检、路径权威及相关mm-3规范同步，L1新增协议/公共接口/分问调用/明显导入副作用检查，旧包保留兼容分支。默认仍为全部生成后统一静态自检，用户明确授权执行规则保留。通用合成回归与前端源码快照通路的验证记录见 `docs/agent-harness/tasks/2026-11-20-shared-data-paths/`（仓库根）；真实远端沙箱和线上生成未验证，未同步历史运行态副本或部署。

- 2026-11-04 论文排版按用户格式表校准：`标准化论文格式规范.md` 改为“用户格式表为准、优秀论文样本只作结构参考”；题目改为小二黑体（段前段后各 1 行）、“摘要”四号黑体、一级标题小三黑体、二级标题四号黑体、三级标题宋体小四加粗首行缩进、图表标题/表内文字五号宋体单倍行距、参考文献正文五号宋体单倍行距、页脚页码小五；关键词改为 3–5 个中文分号分隔。`build_paper_docx.py` 落实字体/字号/行距、西文 Times New Roman、作者/单位行、可选目录页（`<!-- toc -->`/`--toc`）与页眉（`--header`）；`check_paper_format.py` 新增 C18 关键词分隔检查，`check_docx_layout.py` 新增 `--toc` 三页版式校验；S5a `draft_spec` 增加可选 `front_matter`；S5b/AGENTS/S5-16/S5-22 与前端 `wordDocument.ts` 的 paper 导出样式同步。
- 2026-09-28 从 `数模演易` + `数模动画生成助手` + 原 `数学建模解答助手` 三个包合并成组装体；补齐三个子智能体的平台契约；新增本 README 与 `AGENTS.md`。源包已备份到 `test/.backup-20260928-101808/`。
- 2026-10-29 完善代码生成与交付质检：新增 `mm-3-自检运行与结果核验`（L0 反模式审计 + L1 静态 + L2 隔离真跑 + L3 输出契约），新增 `quality_contract.json` 质量台账与 `audit_package.py`；代码智能体改为「不自造正式结果，但必须自证能跑」；质检智能体增加 S3 独立审计与关键数字复算；题目解析与 mm-1 技能补约束/指标/检验/参数/算法的可实施字段。
- 2026-11-04 S3 改为「先生成全部、再统一静态自检、最后一次性交付、不运行代码」：解题代码智能体按每一小问的分析与 `selected_model_id` 逐问生成源码，全部生成完后统一跑 L0/L1 与逐问覆盖核对并修复；`run_selftest.py --skip-run` 为唯一自检入口，L2/L3 停用；总控 S3、质检智能体与 mm-3 技能同步改为静态口径；交接固定 `executed_problem_code: false`、`execution_scope: none`，状态收口为 `CODE_STATIC_CHECKED` → `WAIT_USER_RUN`。
- 2026-11-04 参考文献改为「知网不可自动检索时留框架」：平台没有联网检索工具，知网检索页依赖内网服务/登录/反爬，不自动抓取。S5a/S5b 默认 `references_mode=user_fill`，保留「参考文献」章 + `reference_keywords`（5–10 个）+ `【待用户补充参考文献】`，正文引用用 `[待引]`；用户提供可核查文献时用 `user_provided`。`check_outline.py` 校验 `references_mode/reference_keywords`，`check_paper_format.py` 的 C6 在 `user_fill` 时记 WARN 不阻断；质检与 S5A-10/S5-11/S5-12 同步。
- 2026-11-03 P0 论文版式与硬检查：左右页边距改为 2.7cm，摘要收紧到 650–800 字（硬上限 820）；新增 `check_docx_layout.py` 用 WPS/Word/LibreOffice 导出 PDF 验证摘要一页、第 2 页从问题重述开始；`check_paper_format.py` 增加分点、问题重述三选一、附件盘点、图后/表后解释、图数下限和 DOCX 版式检查；`check_outline.py` 增加框架长度、图数计划和问题重述/附件检查。
- 2026-11-03 P1 论文框架变体：新增 `structure_variant`（unified/per_question）与逐问 `question_template`（optimization/prediction/evaluation/simulation/geometry）+ `subsections`；统一式一个模型总章，分章式每问一个模型章；`check_outline.py` 增加 O9d/O11，`check_paper_format.py` 增加 C17 结构一致性检查，S5a/S5b/质检/AGENTS 同步。


## 2026-11-26 整题演示升级


## 当前动画入口

S2 只使用 whole-problem-v1，默认 `stage3d` 三维舞台（`S2Stage3D` + `smyy-stage.css`，纯一维题退回 `--example drive`），主题沿用 SMYY。实现与验收见 `skills/mm-2-Web动画实现规范/references/整题可视化开发与验收.md`、`3D场景与题型适配.md` 与 `一题一形与场景契约.md`。旧分档模板、生成/检查脚本和兼容指令已移到智能体目录外备份。可视化仅保留新版整题演示。S4结果核验和论文流程保留。

本地质量迭代按 skills/mm-2-Web动画实现规范/references/首次交付质量.md：先写控件教学价值与数量口径，仅做桌面适配；正常/低动效分别执行真实操作和独立预期值断言，内部局部修复后交付。旧工程缺设计字段先出提示，不用字段齐全替代独立语义审核。尚未更新线上，WorkBuddy安装目录不随本源包自动同步。
