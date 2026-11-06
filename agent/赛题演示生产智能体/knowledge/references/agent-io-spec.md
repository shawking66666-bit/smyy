# 智能体改造规范：I/O 契约（解题材料 / 产出材料 / 命名）

- 版本：v1.0
- 适用 skill：`case-fivefolders`
- 关联文档：`SKILL.md`（调度与隔离纪律）、`references/spec.md`（内容制作规范）、`references/selfcheck.json`（自检条目）、`scripts/scaffold.py`、`scripts/verify.py`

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

## 3. 产出材料路径（输出契约）

### 3.1 双层根模型

| 符号 | 含义 | 写入方 |
|---|---|---|
| `R`（运行态根） | `runtimes/{agentId}/{sessionId}` | 智能体唯一可写域 |
| `D`（外部交付根） | `public/cases` | 仅平台 publish 步骤写入 |

本地/手动形态下 `R` 等同 `public/cases`，无 `D` 区分（见 §2.3）。

### 3.2 隔离构建区（生成阶段唯一写入处）

```
R/<pX>/
├─ __build__/                      ← 隔离构建区（生成阶段唯一写入处）
│  ├─ _stage/                      ← 中间物：build_data.py / data.json / 临时片段
│  ├─ animation/  01_…html … 05_…html
│  ├─ code/       <slug>_code_v<N>.py
│  ├─ guide/      <slug>_guide_v<N>.html
│  ├─ result/     <slug>_result_v<N>.html  +  <slug>_result_02_v<N>.md
│  └─ replay/     <slug>_replay_v<N>.html
└─ animation/  code/  guide/  result/  replay/   ← finalize 后存在（事务性落盘，可重入）
```

### 3.3 落盘顺序与 finalize 门禁

生成严格遵循：

```
code/（跑出真实数字） → build_data.py（产出 data.json） → animation/（用 data.json 数字）
→ guide/ → result/ → replay/（最后）
```

`scaffold.py finalize` 在落盘前执行**硬门禁**：若 `animation/` 已写入 `.html` 但 `__build__/_stage/data.json` 缺失或 JSON 非法，直接 `sys.exit`，不落残缺、不污染交付树（详见 `spec.md` §8）。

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

### 4.3 约束

- `animation/` 五份必须 `01`–`05` 连续、无缺号、无 `_01_` 之外的冗余。
- `code/guide/result/replay` 文件名不得含 `_01_`（版本号只体现在 `v<N>` 后缀）。
- `replay/` 内联五幕的 `data-act-title` 文本与 `animation/` 五份文件标题逐一对应（标题对齐，非文件引用）。
- `<slug>` 全小写英文短横线；`<N>` 为非负整数，五文件夹同号。

## 5. 与数据纪律 / 验收的衔接（引用）

本规范的路径与命名约束，由 `spec.md` 与 `verify.py` 的既有机制兜底，本规范不再重复定义，仅做衔接：

- **data.json 先行**：`animation/` 上屏数字全部来自 `data.json`（`spec.md` §1.6）；finalize 硬门禁（§8）与本规范 §3.3 同源。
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
