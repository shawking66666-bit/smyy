---
name: mm-3-输出契约图表代码与用户运行包
description: 定义数学建模代码的结果、图表、指标和单位契约，生成用户运行说明及可核验回传清单。
---

# 输出契约、图表代码与用户运行包

## 输出契约

按 `mm-4-用户回传确定性核验/references/P0逐问核验.md` 在 `expected_outputs.json` 增加 `p0_contract`：逐问逐项映射 `problem_contract.tasks[].deliverables[]` 到同问输出，声明有题面或已确认模型依据的可执行范围/线性检查及单位、容差。其他类型的验证记录为未执行，不能用无依据的断言凑通过。缺少稳定交付项 ID 或无法关联输出时回到分析阶段处理，不虚构映射。

`spec.json` 和 `expected_outputs.json` 必须逐项一致，登记：

- 结果文件、图表文件和相对路径
- `question_id`、`model_id`、`algorithm_id`
- 字段、主键、行数/覆盖检查和单位
- **每个数值字段的 `aggregation`**（sum/mean/weighted_mean/ratio/quantile/count/level/min/max）与 `estimator`（deterministic/mc_mean/mc_observed/...）
- **`population`**（该字段/指标的定义域：哪些日期、哪些单元、哪个过滤后的表）
- 指标定义、方向、计算窗口和精度要求
- `acceptance_checks`
- `external_run_verified: false`

**聚合语义是硬契约**：价格/比率字段（竞价、CPC、CPM、单价、率、占比、CTR、CVR）只能是 `weighted_mean` 或 `ratio`，声明 `sum` 直接判 FAIL。累计量（点击/浏览/注册/展现/消费）才可以 `sum`。

**日度输出必须有 `date_coverage` 断言**：窗口内每一天都要在结果里出现；不投的日期用 0 行或“停投”备注。

**比率判据必须可满足**：写 `hits >= ceil(threshold * n)`，并在 `checks[].basis.n_items` 声明 n；L0 会枚举 `k/n` 验证区间是否可达。`0.85 ≤ coverage ≤ 0.95` 配 2 个回测项是恒不可满足的反例。

路径禁止绝对路径和 `..`。不同问题、模型和算法使用独立命名空间，结果 JSON/CSV 与 PNG/SVG 不得覆盖。

推荐结果目录：

```text
results/
├── q01_m01_a01_summary.json
├── q01_m01_a01_table.csv
└── validation.json
figures/
└── q01_m01_a01_<figure-name>.png
```

图表代码必须从运行生成的数据读取，明确标题、坐标轴、单位、图例、时间/样本索引和数据来源；不得把示例数字或静态截图当作正式图表。

## 用户运行包

必须提供：

- `README.md`：兼容入口
- `README_RUN.md`：隔离环境、依赖安装、输入放置、运行命令、输出位置、验收检查和回传方式
- `requirements.txt`：仅列直接依赖和兼容版本/范围，不执行安装
- `spec.json`
- `quality_contract.json`：质量台账（字段见 `mm-3-自检运行与结果核验/templates/quality_contract.example.json`）
- `expected_outputs.json`
- `run_metadata.json`
- `config/params.json`：窗口、预算、阈值、种子、样本门槛
- `src/common/validate.py`：从模板复制，所有问题模块调用
- `data/`、`results/`、`figures/`、`logs/`

运行命令由用户在自己的隔离环境执行。代码 Agent **不运行任何解题代码**（2026-11-04 起）：`code/` 下不得出现 `results/`、`figures/` 或 `selftest/run/`；交付时明确写「本轮未执行代码」，任何数值都标待运行。

## 结果文件硬约束

- **禁止占位文本**：结果单元格不得出现 `【待…】`、`TODO`、`XXX`、`占位`；确实缺数据用 `null` + `limit_note`，并在 `deliverables` 标 `DEFERRED`（需用户确认）。
- **禁止占位列**：跨问依赖（如问题四用问题三的词表）必须真实读取上游结果，不能写一句“由问题三带入”。
- **模板表头逐字一致**：xlsx 结果必须写模板副本、只填数值区，`checks` 里加 `header_equals`。
- **全窗口覆盖**：日度结果必须有 `date_coverage`；缺天要输出 0 行或备注，不能静默缺失。

## 交付覆盖矩阵

`quality_contract.deliverables[]` 必须把分析里的每条验收要求映射到输出：

```json
{"id":"D1","requirement_anchor":"问题一分析 §4 单元级得分","output_path":"results/q01_unit_scores.csv","status":"DELIVERED"}
{"id":"D2","requirement_anchor":"问题一分析 §6.5 稳健性四连","output_path":null,"status":"DEFERRED","reason":"...","approved_by_user":true}
```

`status=MISSING` 直接 FAIL；`DEFERRED` 必须写原因且经用户确认。不得用“时间不够”静默少交。

## 静态检查与交接

交付前必须过静态自检（**不运行解题代码**）：

1. **L0 反模式审计**：`audit_package.py`，查预算口径/参数层级/约束有效性/接受判据/聚合语义/占位符/交付矩阵；
2. **L1 静态与可移植性**：`check_package.py`；
3. **逐问覆盖核对**：每一问的分析要求与 `selected_model_id` 是否在代码和 `expected_outputs.json` 中落地。

入口与断言写法见 `mm-3-自检运行与结果核验`（`run_selftest.py --skip-run`）。静态检查通过也不证明依赖可用、代码能跑或结果可信。

交接必须明确：已写文件、revision/hash、静态自检状态、未测试项、缺失产物、`executed_problem_code: false`、`execution_scope: none`、`selftest_numbers_are_official: false`、`user_executed_verified: false` 和下一步用户动作。

## 回传清单

用户运行后至少回传：

```text
return_manifest.json
run_log.txt
results/
figures/
source_snapshot/       # 运行前修改过源码时必须提供
```

`return_manifest.json` 至少包含：

- `case_id`、`code_revision`
- `source_code_sha256`、`input_data_sha256`
- `run_timestamp`
- Python/依赖/求解器环境
- 执行命令、退出码、seed
- 每个文件的相对路径、hash、`question_id`、`kind`

只有版本、hash、结构、单位和范围均核验通过，才能登记 `user_executed_verified`；用户口述数字或截图只能标记 `user_reported_unverified`。用户明确确认前不得进入论文阶段。

## 失败与重生成

- 环境失败：先修依赖或运行说明。
- 输入失败：修字段、单位、清洗规则或要求用户修数据。
- 实现失败：升 revision 修源码。
- 模型失败：保留证据，修约束/路线并重新确认模型。
- 版本、输入或模型变化：保留旧包和旧回传，生成新版本，旧结果标记 `STALE`。
