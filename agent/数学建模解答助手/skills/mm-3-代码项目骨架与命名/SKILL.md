---
name: mm-3-代码项目骨架与命名
description: 为数学建模代码阶段建立可审计的 Python 源码包骨架、规格文件、版本信息和命名隔离规则。
---

# 代码项目骨架与命名

## 目标

把已审核的题目契约和模型路线转化为结构清晰、可静态检查、可交给用户本地运行的源码包。此阶段只生成源码与运行契约，不执行题目程序，不生成正式数值结果。

## 输入前提

必须已有并版本一致：

- 原题与附件真实路径、hash、来源说明
- `problem_contract.json`
- `solution_map.json`
- 已审核分析与模型/算法选择
- 用户确认的关键假设、单位、输入字段、验收标准

缺任一关键项或版本冲突时停止，返回 `BLOCKED` 和缺口清单。

## 标准包结构

路径均为案例产物目录 `artifacts/<case_id>/` 内相对路径，禁止 `..`、绝对磁盘路径和覆盖原始输入；实际写入从会话目录起算，须带 `artifacts/<case_id>/` 前缀。

```text
code/
├── main.py              # 兼容入口，按 --only qNN 分派
├── spec.json             # case/revision/hash/问题规格
├── quality_contract.json # 质量台账：窗口/预算/参数/约束/指标/检验/算法/数据规则/交付矩阵
├── requirements.txt      # 直接依赖，不执行安装
├── README.md             # 兼容入口
├── README_RUN.md         # 用户安装、运行和回传说明
├── expected_outputs.json # 结果/图表/指标/单位/聚合语义契约
├── config/
│   └── params.json       # 窗口、预算、阈值、种子、样本门槛（问题模块不得写死）
├── src/
│   ├── run_q01.py       # 第 1 问的运行入口
│   ├── run_q02.py       # 第 2 问的运行入口
│   ├── common/
│   │   ├── validate.py   # 从 mm-3-自检运行与结果核验/templates/validate.py 复制
│   │   └── ...
│   └── problems/
│       └── qNN_mYY_aZZ.py # 对应该问的模型实现
├── data/                 # 用户放入或复制的输入数据，不放秘密
├── results/              # 用户运行生成，初始为空
├── figures/              # 用户运行生成，初始为空
├── logs/                 # 用户运行日志
├── selftest/             # 自检报告与隔离运行副本（不污染 results/）
└── run_metadata.json     # 版本、hash、状态和未验证边界
```

可增加 `tests/`、`configs/`，但根目录必须保留清晰入口和运行说明。

## 配置与常量纪律（2026-10-29 加，P0）

1. **问题模块零字面量**：`src/problems/*.py` 里不得出现日期（`2025-02-01`）、预算（`1425949.79`）、阈值（`0.85`）、样本门槛（`30`）、随机种子等业务常量。它们一律放 `config/params.json`，由入口读取后传入。
2. **每个常量必须登记**：`quality_contract.json` 的 `parameters[]` 逐项记录 `name/value/unit/level/source_anchor/estimator/dispersion`。模块级大写数值常量只要没登记，L0 审计判 FAIL。
3. **窗口唯一来源**：`quality_contract.window.start/end/days` 是唯一窗口定义；代码通过配置读取，禁止在问题模块里写第二份日期。
4. **预算唯一来源**：`quality_contract.budget.amount/time_basis/derivation` 是唯一预算定义；年度上限放 `annual_cap`，窗口额度放 `amount`，不得混用。
5. **配置读取失败要报错**：缺字段时抛 `ValidationError` 并以非零码退出，不许用默认值兜底——默认值会把口径错误藏起来。

配置示例：

```json
{
  "window": {"start": "2026-09-11", "end": "2026-09-17"},
  "budget": {"amount": 31151.73, "time_basis": "window", "annual_cap": 1425949.79},
  "params": {"min_clicks": 10, "min_words": 3, "seed": 20260911, "n_sim": 10000}
}
```

## 校验模块（必需）

复制 `mm-3-自检运行与结果核验/templates/validate.py` 为 `src/common/validate.py`。每个问题模块至少调用 2 个校验函数（表头、值域、有限性、守恒、日历覆盖、聚合语义、外推护栏中选）。用户运行结束时写 `results/validation.json`（代码里实现该写出逻辑，本智能体不运行）。

## 规格文件要求

`spec.json` 至少包含：

- `case_id`、`problem_id`、`title`、`code_revision`
- `language: python`
- `model.family`、`model.name`、`model.selection`
- `data.input_files`、字段、时间范围/步长、单位、缺失值策略
- 决策变量、目标、约束、求解器或算法库
- 输出文件、指标、验收检查
- `input_manifest`、`depends_on`、`stale_when_changed`

`quality_contract.json` 至少包含（字段示例见 `mm-3-自检运行与结果核验/templates/quality_contract.example.json`）：

- `window`（start/end/days/time_basis/source_anchor）
- `data_anchors`（annual_spend/annual_regs/window_history）
- `budget`（amount/time_basis/derivation/annual_cap/is_exogenous）
- `parameters[]`（name/value/unit/level/dispersion/source_anchor）
- `constraints[]`（id/type/expression/implementation/bound_source/binding_check；机会约束加 chance；Big-M 加 upper_bound_proof）
- `metrics[]`（source_granularity/time_basis/time_varying_driver/population）
- `tests[]`（statistic/grouping_variable/statistic_uses_grouping）
- `algorithms[]`（declared_method/implementation_method/dominance_check/truncation_check）
- `data_rules`（candidate_filter/shrinkage/zero_history_policy/extrapolation_guard）
- `estimators[]`（metric_id/estimator；多口径加 reconciliation）
- `deliverables[]`（requirement_anchor/output_path/status）
- `validation_plan[]`（check/implementation）

不确定信息写入 `assumptions` 或待确认清单，不静默猜测；**不得删字段来表示不适用**，要写 `null` 或 `not_applicable_reason`。

## 命名规则

- 每问只提供一个面向用户的运行入口 `src/run_qNN.py`，问题号统一补足两位。从 `code/` 运行第 1 问的命令是 `python src/run_q01.py`。根 `main.py` 保留原有用法，`python main.py --only q01` 调用同一份入口逻辑。
- 入口编排读入、求解、校验和写出。模型实现放在 `src/problems/qNN_mYY_aZZ.py`，保留问题、模型和算法编号。只有写出逻辑确需独立时才新增 `src/qNN_write_results.py`，由入口调用。
- 入口和辅助模块均从文件位置定位项目目录。每问在 `README_RUN.md` 只推荐一个逐问运行命令，附核心求解和辅助文件的用途。
- 结果 JSON/CSV 与图 PNG/SVG 均应带问题、模型和算法标识，避免覆盖。
- 每次重生成使用新目录或新 revision，不覆盖已经交给用户或用于回传的旧包。
- 共用逻辑集中到 `src/common/` 或等价模块；问题专属逻辑隔离。

## 版本与失效

`run_metadata.json` 或总控清单至少登记：

- `case_id`、`question_id`、`model_id`、`algorithm_id`
- `code_revision`
- `source_code_sha256`
- `input_manifest` 或输入来源 hash
- `spec_sha256`
- 生成时间、状态、依赖关系
- `external_run_verified: false`
- `stale_when_changed`

源码、输入、模型路线、单位或输出契约变化后，旧回传和旧论文引用必须失效，生成新版本。

## 脚手架边界

可以用通用脚手架生成结构，但骨架中的 `NotImplementedError` 表示待实现，不是可交付解题代码。带未实现占位的包只能是 `CODE_DRAFT`，不能标记为 `CODE_STATIC_CHECKED`。

**交付前必须过静态自检**（L0 反模式审计 → L1 静态与可移植性 → 逐问覆盖核对，入口为 `run_selftest.py --skip-run`），命令与判据见 `mm-3-自检运行与结果核验`。**不运行解题代码**；没有 `selftest/selftest.json` 与 `selftest/audit.json` 的包不得交接。
