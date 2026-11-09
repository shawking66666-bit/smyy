---
name: mm-1-子问题契约与依赖图
description: 将竞赛题拆分为稳定 ID 的逐问契约，明确每问的动词、输入、输出、约束、判据及问间依赖和复杂度增量。
---
# 子问题契约与依赖图

## 步骤
1. 依据题面原问编号建立 `q01`、`q02`…；不合并题面要求不同的任务。
2. 每问记录 `task_verb`、`objective`、`inputs`、`outputs`、`constraints`、`evaluation_criteria`、`deliverables`、`source_refs`。其中 `constraints` / `deliverables` 必须是**结构化数组**，不能只写一段话：
   - `constraints[]`：`{constraint_id, type, expression, source_anchor, bound_source, time_basis, decision_dependent, note}`；`type` 取 `budget/capacity/min_count/chance/big_m/logic/other`；预算必须写 `time_basis`（annual/window/daily）与换算；机会约束必须写随机变量与拟用方法。
   - `deliverables[]`：`{deliverable_id, requirement, output_form, acceptance_check}`；把题面/分析里的每个交付要求拆成可验收项（如“单元级得分表”“方案级得分表”“稳健性四连”）。
   - `acceptance_criteria[]`：`{criterion_id, metric, target, domain, source_anchor}`；比率类判据写清样本项数 n。
3. 说明问题类型（预测、优化、评价、分类、仿真、判定、解释或组合），允许标记待确认。
4. 对每条先后依赖记录 `from_question_id`、`to_question_id`、`dependency_type` 和依据；不得仅因题号先后假定依赖。
5. 写出问间共享状态/数据/符号，以及后问增加的参数、边界、时间范围、随机性或优化目标。
6. 说明依赖图拓扑顺序；发现循环依赖或不可判定关系时如实标注。

## 输出与自检
形成 `problem_contract.tasks` 与 `dependencies`。逐项对照题面，确认题目交付要求无遗漏、引用 ID 均存在。图形绘制不是本 Skill 产物；仅输出结构化边列表。

每问及每条交付项使用稳定、非空且在该问内唯一的 ID；`deliverables[]` 保留题面原文定位（页码、表号或附件位置）和必要的时间、单位、输出粒度。无法判断时标记待确认，不以机器映射通过代替对题面原文的核对。供下游 S3/S4 按 `mm-4-用户回传确定性核验/references/P0逐问核验.md` 映射和检查。

题面或本次适用的提交要求指定独立文件时，在交付项标 `delivery_kind: "file"` 并保留要求位置，供 P1 核对实际提交文件。需写入论文的公式、分析、表格和附录仍以正文定位验收。

## 逐问模型选择契约（2026-10-14 加）

逐问闭环（S1b）里，每一问的模型**不由 S1a 拍定**，而是每问单独由用户在闸门 1'B 选。以下字段名是**站点前端与下游共同读取的契约，不得改名**：

| 字段 | 含义 |
|---|---|
| `solution_map.routes[qNN].candidate_models[]` | 候选模型数组，每项 `{ name, method_id, reason, risk }`；`method_id` 必须真实存在于方法库 `索引.md`；2~3 项 |
| `solution_map.routes[qNN].selected_model_id` | **用户最终选定的 `method_id`**。**S2／S3 只认这个字段**；站点前端也按它渲染「已选」 |
| `solution_map.routes[qNN].selected_model_name` / `selected_at` / `selection_source` | 名称、时间、来源（`gate`＝闸门里选的，`dialogue`＝对话里说的） |
| `solution_map.routes[qNN].recommended_route` | S1a 的**推荐**路线，保留不动；用户跳过该问时下游回落到它 |

自检：`selected_model_id` 一旦存在，必须能在 `candidate_models` 里找到同 `method_id` 的项，否则须标 `user_specified` 并记用户原话。
