---
name: mm-1-机理识别与模型路线比较
description: 从题目机制和任务目标推导候选模型与算法，从本 Skill 附带的方法库检索候选方法并推荐最小可行主路线，说明适用条件、所需数据、风险和可检验性。
---
# 机理识别与模型路线比较

## 阶段范围

S1a 只登记候选路线、适配理由、所需数据、风险和需要确认的选择，不为每条候选提前推导完整模型。下文 `algorithm_spec`、`estimator_spec`、`parameter_strategy`、`test_design`、`metric_spec` 中依赖选模的实施细节，在 S1b 完整分析时补齐；题面已明确的口径仍直接记录。选模后只深化选定路线，不重新完整推导所有备选。

## 方法库检索（先于逐问推导）

本 Skill 目录附带结构化**方法库**（35 张方法卡片 + 协议，运行时随 Skill 物化）。用 `glob_files(pattern="**/方法库/索引.md")` 定位后按文件工具读取：

| 文件 | 内容 |
|---|---|
| `方法库/索引.md` | 全部方法卡片总索引：method_id / 名称 / family / task_types / selection_tags |
| `方法库/<method_id>.md` | 单张卡片全文：核心思想、数学形式、假设、硬约束、优缺点、验证、敏感性、组合与降级 |
| `方法库/调用协议.md` | 方法选择输出格式（§1.2）、组合规则（§1.4）、决策树（§10）、统一验证协议（§11）、调用模板与状态定义（§12）、最小方法组合（§13）、禁止事项（§14） |

已有当前本问候选和核对记录时先复用，不因从全局进入初析而重新全库检索。用户选模后的完整阶段只读取选定方法卡片中仍需的规则，不强制重读全部备选；输入或要求改变、候选缺少依据时，才按下列顺序补充检索。

首次或需要补充时的检索顺序：
1. 按 `调用协议.md` §10 决策树（预测/分类、优化/决策、评价/排序、网络/空间、仿真/风险、识别/诊断）得到候选 method_id 短名单；
2. 在 `方法库/索引.md` 上用 `grep_files` 按 selection_tags 或任务关键词过滤确认；
3. 打开命中的 2~3 张 `方法库/<method_id>.md` 读完整卡片，再进入下方逐问推导。

两条边界：
- 方法库是候选清单，不替代题目判断。库内候选的 method_id 必须真实存在于索引，并沿用该 ID 作为选择键。库外候选填写 JSON `method_id: null`，另给本问内稳定且不重复的 `model_id`（例如 q01_external_01），说明方法名称、适用理由、来源或推导、假设和风险，使用 model_id 作为选择键；不要把“库外”附在 null 字面值后。用户选定后 selected_model_id 保存该选择键；修订名称/措辞不改键，新增不同路线才用新键。不得编造库内 ID，也不能把库外的 null 当作没有选模。
- `调用协议.md` §1.1 的题目契约抽取**不要重复执行**——本流水线里它已由 `mm-1-子问题契约与依赖图` 产出的 `problem_contract.json` 承担，直接复用其字段。

## 步骤
1. 先判定任务是预测、解释、优化、评价、分类、仿真、判定或组合任务，再归纳支撑该任务的机制证据。
2. 仅在题目/数据支持时考虑守恒、动力学、扩散/传热、统计规律、几何、资源约束、因果、网络或经验关系等机制；不要为套模型而套机制。
3. 对每问至少给出一个候选路线，并从方法库为该路线登记 `method_id`；数据或机制不充分时，将其标为暂定并说明缺少何种证据。
4. 优先推荐可解释、参数可获得、能满足题目输出的最小可行模型；复杂模型作为有明确启用条件的备选——方法卡片的 `hard_constraints` 不满足时必须降级到其 `fallbacks`。
5. 每条路线记录输入、核心关系/目标/约束的文字表达、参数标定需求、求解步骤、适用边界、优缺点和主要风险；方法卡片的 `assumptions`/`validation`/`sensitivity` 字段可直接引用改写，不必另起炉灶。
6. 算法选择须服务于模型结构与规模；可解析求解时说明，数值/优化算法只给建议及停止/终止条件，不生成代码或结果。
7. 提出适配的评价指标、基线/对照及验证计划，指出需由求解或质检成员实际完成的工作；验证计划不得低于方法卡片 `validation` 字段与 `调用协议.md` §11 的要求。

## 输出与自检
输出 `solution_map`。在原有字段基础上，每条路线补充：

- `method_id`：方法库唯一标识（如 `M-OPT-001`）；库外路线填 `null（库外）`。
- `selection_summary`：按 `调用协议.md` §1.2 格式的精简版——`primary_method_id`、`backup_method_ids`、`problem_fit`、`data_fit`、`validation_plan`、`key_assumptions`、`known_risks`、`reason_for_selection`、`disqualifying_conditions`（评分为 0~1，`problem_fit` 与 `data_fit` 是硬门槛优先项）。
- `algorithm_spec`（2026-10-29 加）：`{declared_method, epsilon_grid?, pareto_required?, dominance_check?, truncation_check?, solver, fallback}`。声称 ε-约束必须给 ε 网格；若是贪心就写 `declared_method: greedy`，不得写成 ε-约束。Pareto 必须要求支配性检查与截断检查。
- `estimator_spec`：每个随机输出指标的估计口径（`deterministic` / `mc_mean` / `mc_quantile`），以及是否存在多口径对账需求。
- `parameter_strategy`：关键参数的估计层级（global/unit/keyword/day）、单元间离散度与收缩方法；极差 > 3 倍不得默认全局。
- `test_design`：每个统计检验的 `statistic/grouping_variable/statistic_uses_grouping/population`；统计量不得含分组变量。
- `metric_spec`：每个指标的 `source_granularity/time_basis/population/aggregation/time_varying_driver`；日度指标若由年度数据加权，必须写明分解或限制。

自检项：
- 路线逐问覆盖、符号与 problem_contract 一致，模型选择理由可追溯；
- 每条 `method_id` 都真实存在于 `方法库/索引.md`（防止编造 ID）；
- 主路线与备选路线的卡片 `hard_constraints` 均已逐条核对，未满足项已写明降级去向；
- 未违反 `调用协议.md` §14 禁止事项（不得见"最优"就上启发式/线性规划、不得把相关当因果、不得虚构参数/权重/分布等）；
- 禁止宣称算法已运行或路线已验证。

## 逐问候选模型与写回（S1b，2026-10-14 加）

逐问闭环初析给出 2~3 个有依据的候选，写入本会话 `questions/qNN/candidate_models.json`（每项 `name, method_id, reason, risk`，库外另含稳定 `model_id` 及来源）。总控汇总真实交接后，续派 S1a 原产出方合入原 `solution_map.routes[qNN].candidate_models`。逐问作者不直接写全局 solution_map，不跨会话写文件，也不新增另一份全局台账。

- 库内 method_id 必须真实存在于方法库索引；库外按上述 null + 稳定 model_id 规则表示，不强套卡片；
- 候选最好覆盖三种口味——「最小可行基线」「更贴合题目机制」「更保守稳健」——方便用户点选；
- **初析阶段不写完整分析、不替用户拍定**：推荐归推荐，选定权在用户（闸门 1'B）；
- **完整分析阶段**按父任务注入的 `selected_model_id` 落地，并把选择记进本问的 `selection.json`；
- ⚠ **不要把 `recommended_route` 当成用户的选择**：`recommended_route` 是 S1a 的建议，`selected_model_id` 才是用户拍定的值。S2／S3 与站点前端只读 `selected_model_id`。
