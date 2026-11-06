# 智能体改造规范：I/O 契约（解题材料 / 产出材料 / 命名）

- 版本：v1.1（v1.1 新增 §2.5 RESULTS_SOURCE 与 RUN 导入模式：结果与代码由论文智能体 RUN 目录产出，本智能体不自主实算）
- 适用 skill：`case-fivefolders`
- 关联文档：`SKILL.md`（调度与隔离纪律）、`references/spec.md`（内容制作规范）、`references/selfcheck.json`（自检条目）、`scripts/scaffold.py`、`scripts/verify.py`、`scripts/import_results.py`

## 0. 目的与范围

本规范定义 `case-fivefolders` 智能体的**输入输出契约**三要素：解题材料路径（输入）、产出材料路径（输出）、命名规范。它把智能体对外部文件系统的依赖收敛成可机器校验的约定，使平台调度层、本地调试形态、以及 `verify.py` 验收能共享同一套路径与命名事实。

本规范不重复 `SKILL.md` 的调度流程与 `spec.md` 的内容制作细则，只约束「文件从哪来、到哪去、叫什么名」。凡涉及数字纪律、三通道归因、模板哈希等，以 `spec.md` §1.6 / §8 / §9 为准，本规范在第 5 节做引用式衔接。

## 1. 交付物与文件夹映射

智能体一次任务产出五类交付物，固定映射如下五个文件夹。任一映射错位会导致 replay 内联五幕、产物卡片、论文附录全部对不上，因此本映射是命名规范的前提。

| 交付物（中文） | 文件夹 | 主要文件 | 形态与数量 |
|---|---|---|---|
| 动画 | `animation/` | `01_全局问题分析.html` … `05_问题四分析.html` | 5 份幕式动画，数字前缀 + 中文标题 |
| 论文（初稿） | `result/` | `<slug>_result_v<N>.html` | 1 份论文初稿 HTML |
| 论文支撑材料 | `result/` | `<slug>_result_02_v<N>.md` | 1 份支撑材料清单（可选但建议） |
| 代码 | `code/` | `<slug>_code_v<N>.py` | 1 份 Python 主程序 |
| 复现 | `replay/` | `<slug>_replay_v<N>.html` | 1 份复现页（shadow-DOM 内联五幕） |
| 实训指导书 | `guide/` | `<slug>_guide_v<N>.html` | 1 份实训指导书 |

> 复现页（`replay/`）自 v2 起改为 shadow-DOM 全内联，内部五幕通过 `data-act-title` 与 `animation/` 五份文件**标题对齐**，不再依赖 `ANIM_FILES` 外链映射或 `../animation/` iframe（见 `spec.md` §6.1、§9.1）。

> **RUN 导入模式（v1.1）**：注入 `RESULTS_SOURCE` 时交付面恢复四文件夹——`code/`（RUN 主程序复制改名）与 `result/`（RUN 论文 HTML 复制改名 + 支撑材料清单 MD）回到交付面，内容**从论文智能体 RUN 目录搬运**，本智能体不自主实算（见 §2.5、§3.3）。独立实算模式（本地无 RUN）维持裁剪后两文件夹交付面。

## 2. 解题材料路径（输入契约）

### 2.1 平台注入形态（主形态）

智能体运行在平台调度层之下，题源由平台在创建任务时注入，注入为一个**题源目录路径** `PROBLEM_SOURCE`：

- 智能体**只读** `PROBLEM_SOURCE`，不扫描 `problems/`、不推断题源位置、不读取隔离区之外的交付树。
- `PROBLEM_SOURCE` 指向一个目录，目录内至少包含题面，并建议包含附件与可选参考实现。
- 题源目录由平台保证在任务开始时已就位；智能体启动首步即校验其存在性与题面可得性，缺失则直接中止并报告，不进入生成阶段。

### 2.2 题源目录内部组成约定

为让智能体能确定性地解析题面与附件，`PROBLEM_SOURCE` 内部建议遵循以下摆放约定（解析规则按优先级回退，不强制文件名唯一）：

| 内容 | 解析规则 | 说明 |
|---|---|---|
| 题面 | 目录内首个 `.pdf`（或约定名 `题面.pdf` / 多个 PDF 时取体积最大者） | 必须存在，否则中止 |
| 附件 | 目录内所有 `.xlsx / .csv / .docx / .txt`（排除题面 PDF） | 数值与字段来源 |
| 参考实现 | 可选 `参考实现/` 子目录，或平台另行注入的参考实现根 | 用于对齐既有风格（如 `p5`） |

若平台对题面/附件有显式元数据（如分别给出 `problem_pdf`、`attachment_dir`），优先采用元数据，目录内约定仅作回退。

### 2.3 本地 / 手动调试形态（fallback）

无平台时，通过参数指向本地题源，与现有 `problems/` 约定对齐：

```bash
python scripts/scaffold.py init p6 --root public/cases --problem "problems/2026/E题"
```

调试形态下 `--problem` 缺省回退到 `problems/<年份或批次>/<题号>题/`，与 §2.2 的目录内部约定一致。该形态仅用于本地验证，不进入平台交付链路。

### 2.4 输入校验

| 校验项 | 条件 | 失败处置 |
|---|---|---|
| 题源存在 | `PROBLEM_SOURCE` 路径存在且为目录 | 中止，报「题源缺失」 |
| 题面可得 | 至少一个可解析 PDF | 中止，报「题面缺失」 |
| 题号一致 | 注入/推断的 `<pX>` 与目录题号一致 | 告警并显式确认 |

### 2.5 RESULTS_SOURCE：论文智能体 RUN 目录（RUN 导入模式输入）

平台正式形态下，除题源外还注入 **RESULTS_SOURCE**：论文生产智能体（math-modeling-paper-agent）一次运行的 RUN 目录，**只读**。注入即切换为 RUN 导入模式——「结果与代码」由该 RUN 产出，本智能体对 RUN **零写入、零现算**。目录契约见该智能体 `references/artifact-contract.md`，关键事实：

| 事实 | 内容 |
|---|---|
| 固定子目录 | `解析/` `代码/`（含 `.runlogs/`）`数据/`（含 `manifest.json`）`图表/` `论文/`（paper.md、paper.html、paper_trace.yaml、paper_manifest.json 等）`校验报告/`（validation.json 等）`.state/` |
| 数据清单 | `数据/manifest.json` 覆盖 `数据/` 与 `图表/` 全部非隐藏文件的 path/bytes/sha256/modified_at |
| 导入前置 | `校验报告/validation.json` 的 `status` 必须为 `pass` |
| 数字溯源 | `论文/paper_trace.yaml` 的 `claims[]`（id/text/value/unit/channel/source/locator/paper_anchor）：`source` 须在 `数据/` 或 `图表/` 下（`quote` 另可用 `解析/`）；`value` 须能在 source 的数值集合中找到 |

导入动作由 `tools/import_results.py` 完成（或平台物化副本 `skills/spec-2-构建验收与交接/scripts/import_results.py`）：四道校验（结构齐全 / validation=pass / manifest 逐文件 sha256 重算 / trace 勾稽）全部通过后，把证据复制到 `__build__/_stage/imported/` 并写 `import_report.json`（导入凭证，`scaffold.py finalize` 与 `verify.py` 据此切导入模式门禁）。任何一道失败即整体失败，不落半份 imported/。

| 校验项 | 条件 | 失败处置 |
|---|---|---|
| RUN 结构齐全 | 六个固定子目录 + 关键产物存在 | 中止，报缺失项 |
| 校验结论 | `validation.json` `status=pass` | 中止，报「上游未过校验，不导入」 |
| 清单哈希 | manifest 逐文件 sha256 重算一致 | 中止，报被改/丢失文件 |
| trace 勾稽 | claims 的 source 落点合法、value 命中 source 数值集 | 中止，报失败 claim |

## 3. 产出材料路径（输出契约）

### 3.1 双层根模型

| 符号 | 含义 | 写入方 |
|---|---|---|
| `R`（运行态根） | `runtimes/{agentId}/{sessionId}` | 智能体唯一可写域 |
| `D`（外部交付根） | `public/cases` | 仅平台 publish 步骤写入 |

本地/手动形态下 `R` 等同 `public/cases`，无 `D` 区分（见 §2.3）。

### 3.2 隔离构建区（生成阶段唯一写入处）

独立实算模式（默认，本地无 RUN）：

```
R/<pX>/
├─ __build__/                      ← 隔离构建区（生成阶段唯一写入处）
│  ├─ _stage/                      ← 中间物：build_data.py / data.json / 临时片段
│  │  ├─ code/                     ← 中间物：实算脚本 <slug>_code_v<N>.py（不进交付面，仅作溯源凭证）
│  │  └─ imported/                 ← （导入模式）RUN 证据副本 + 上级 import_report.json
│  ├─ animation/  01_…html … 05_…html
│  └─ replay/     <slug>_replay_v<N>.html
└─ animation/  replay/  _stage/    ← finalize 后存在（事务性落盘，可重入）
```

RUN 导入模式（注入 RESULTS_SOURCE 时，交付面恢复四文件夹）：

```
R/<pX>/
├─ __build__/
│  ├─ _stage/
│  │  ├─ import_report.json        ← 导入凭证（import_results.py 产出，status=pass 才可 finalize）
│  │  ├─ imported/                 ← RUN 证据：数据/(含 manifest) 图表/ 代码/ 论文/(paper.html 等) 校验报告/
│  │  └─ data.json                 ← 依据 imported/ 证据池撰写，每个数值标 source，数字零现算
│  ├─ animation/  replay/
│  ├─ code/       <slug>_code_v<N>.py      ← RUN 代码/ 主程序复制改名（哈希须与 imported/代码/ 一致）
│  └─ result/     <slug>_result_v<N>.html  ← RUN 论文/paper.html 复制改名（哈希一致）
│                 <slug>_result_02_v<N>.md ← 依据 paper_trace.yaml 生成的支撑材料清单
└─ animation/  replay/  code/  result/  _stage/   ← finalize 后存在
```

### 3.3 落盘顺序与 finalize 门禁

独立实算模式：

```
code/_stage（跑出真实数字） → build_data.py（产出 data.json） → animation/（用 data.json 数字）
→ replay/（最后）
```

RUN 导入模式：

```
import_results.py（校验并导入 RUN → _stage/imported/ + import_report.json）
→ 依据 imported/ 证据池撰写 data.json（数字零现算，键标 source）
→ animation/（用 data.json 数字） → code/ 与 result/ 搬运改名（可与 animation 并行，finalize 前就位）
→ replay/（最后）
```

`scaffold.py finalize` 在落盘前执行**硬门禁**：若 `animation/` 已写入 `.html` 但 `__build__/_stage/data.json` 缺失或 JSON 非法，直接 `sys.exit`，不落残缺、不污染交付树（详见 `spec.md` §8）；导入模式下另校验 `import_report.json` 的 `status=pass`。

### 3.4 finalize 与 publish

- `finalize`：staging 校验齐全 → 同盘原子 rename → 删 `__build__`，可重入；任一文件夹缺失则中止。
- `publish`：`R/<pX>/` → `D/<pX>/` 外推 + git 提交，由平台步骤执行，凭据不进脚本。

### 3.5 路径纪律

1. 生成阶段只写 `R/<pX>/__build__/<folder>/`，禁止在仓库根、`.workbuddy/`、桌面或任何 `__build__` 之外落文件。
2. 中间物全部进 `__build__/_stage/`，不污染交付树。
3. 用户中止或自检失败：`__build__` 是唯一产物，删之即干净，交付树保持原状。
4. 严禁冗余副本：动画只留 `01_…05_` 五份；code/guide/result 各只留无 `_01_` 的那一个。

## 4. 命名规范

### 4.1 一致性前提

五文件夹共享同一 `<slug>` 与 `<N>`。平台形态下 `slug/N` 由平台集中发号注入；本地形态下可从 `PROBLEM_SOURCE` 或 `public/cases/<pX>/` 现有文件推断后显式确认。`slug` 不一致会导致 replay、产物卡片、论文附录全部对不上。

### 4.2 各交付物命名

| 文件夹 | 命名规则 | 示例 |
|---|---|---|
| `animation/` | `NN_中文标题.html`，`NN` ∈ 01–05，5 份 | `01_全局问题分析.html` |
| `code/` | `<slug>_code_v<N>.py` | `sem-ad-optimization_code_v16.py` |
| `guide/` | `<slug>_guide_v<N>.html` | `sem-ad-optimization_guide_v16.html` |
| `result/` | `<slug>_result_v<N>.html` | `sem-ad-optimization_result_v16.html` |
| `result/`（支撑） | `<slug>_result_02_v<N>.md` | `sem-ad-optimization_result_02_v16.md` |
| `replay/` | `<slug>_replay_v<N>.html` | `sem-ad-optimization_replay_v16.html` |

> 上表 `code/` 与 `result/` 两行在 RUN 导入模式下生效（内容从 RUN 搬运，见 §2.5/§3.2）；独立实算模式下 code 落 `_stage/code/`、result 不产出（见 §1 注）。

### 4.3 约束

- `animation/` 五份必须 `01`–`05` 连续、无缺号、无 `_01_` 之外的冗余。
- `code/guide/result/replay` 文件名不得含 `_01_`（版本号只体现在 `v<N>` 后缀）。
- `replay/` 内联五幕的 `data-act-title` 文本与 `animation/` 五份文件标题逐一对应（标题对齐，非文件引用）。
- `<slug>` 全小写英文短横线；`<N>` 为非负整数，五文件夹同号。

## 5. 与数据纪律 / 验收的衔接（引用）

本规范的路径与命名约束，由 `spec.md` 与 `verify.py` 的既有机制兜底，本规范不再重复定义，仅做衔接：

- **data.json 先行**：`animation/` 上屏数字全部来自 `data.json`（`spec.md` §1.6）；finalize 硬门禁（§8）与本规范 §3.3 同源。
- **数字纪律双模式**（`spec.md` §0.3）：独立实算模式数字来自 `_stage/code/` 实算；RUN 导入模式数字必须 ⊆ `_stage/imported/` 证据池（imported/数据 文本数值 + trace claim 值），`verify.py` 的 `check_import_provenance` 实测。
- **搬运未改写**（导入模式）：`code/` 与 `imported/代码/`、`result/` 论文 HTML 与 `imported/论文/paper.html` 分别做 SHA-256 哈希一致校验；`imported/数据+图表` 按 manifest 复验哈希。
- **模板未被改写**：`assets/` 五类模板 SHA-256 比对 `references/asset_baseline.json`（`spec.md` §9.1）。
- **replay 全内联**：无 `../animation/` iframe、无 `ANIM_FILES` 外链、五幕内联、零外链（§9.1）。
- **动画数值纪律**：游离数字与示意词扫描（§9.1）。
- **内容深度下限**：每份动画 5–8 幕；5 板块关键词覆盖（§9.1）。

验收命令：

```bash
python scripts/verify.py --root <R> --pX <pX> --phase all
python scripts/verify.py --selftest
```

退出码：`0`=全过，`1`=有失败，`2`=自测异常。

## 6. 开放项

- 平台注入 `PROBLEM_SOURCE` 的元数据类型（是否分别给 `problem_pdf` / `attachment_dir`）尚待平台侧确认；本规范 §2.2 以目录内约定为主、元数据为优。
- `<slug>` 在平台形态下是否允许从题面自动派生，待平台发号策略确定；本规范以「平台注入」为前提。
- `RESULTS_SOURCE` 的注入方式（任务文本键值 or 环境变量）与 RUN 目录在平台侧的转存位置待确认；本规范以「平台注入只读路径」为前提，注入即切导入模式。
- 导入模式下 `result/_02` 支撑材料清单的模板格式（claim id → 数据文件 → 论文锚点三列）暂由生成侧按 `paper_trace.yaml` 自行组织，未锁定模板。
