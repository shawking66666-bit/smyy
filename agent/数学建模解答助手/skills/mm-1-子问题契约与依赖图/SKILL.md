---
name: mm-1-子问题契约与依赖图
description: 将竞赛题拆分为稳定 ID 的逐问契约，明确每问的动词、输入、输出、约束、判据及问间依赖和复杂度增量。
---
# 子问题契约与依赖图

## 阶段范围

S1a 登记题面事实、任务边界、交付判据和依赖。约束表达式只转录题面明确的公式或条件；依赖选模的变量、模型派生约束及算法参数留到 S1b 完整分析，不编造占位数学式。题面给定的单位、采样、终点和来源锚点仍须保留。

S1b 完整分析补充选定模型的约束及共享定义，经审核后由全局契约原产出方更新。候选不视为用户选择。供下游使用的每问必须具备完整模型与当前已审契约。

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

每项交付写 `source_anchor`；指定文件名时写 `filename`。定量采样写 `sampling`，例如 `{"time":{"step":60,"unit":"s"},"space":{"step":0.1,"unit":"cm"}}`；指定离散点用 `values` 替代 `step`。论文表与结果文件分别登记。题面指定终点或要求覆盖完整过程时写 `end`，分别使用 `{"kind":"fixed","value":1800,"unit":"s"}` 或 `{"kind":"event","event_ref":"drying_complete"}`。必要时在 `end` 记录终点是否需要单独成行。题面典型时长、附件覆盖、求解保护上限和输出终点分别记录，保护上限写入路线的 `solver_limit`，不得填进事件的终点字段。适用字段必须明确，无此要求时省略。

需要跨问复用或容易出现全局/逐问方程冲突时，用 `solution_map.shared_definitions[definition_id]` 记录 `revision`（从 1 递增）、`kind`（如 `model` 或 `event`）、`definition`（坐标含义、方程及适用假设，或完整终点判据）、`source_anchor`。使用它的问在 `routes[qNN].shared_refs` 写 `{definition_id: revision}`。事件型交付必须引用本问路线登记的 `event` 定义；共享轨迹的问引用同一个结束事件。分析索引记录正文实际使用的 `shared_refs`，全局稿对应整份共享定义，逐问稿对应本问路线。改变定义时由原产出方递增版本并交接，引用者重新核验，不能靠只更新引用版本跳过正文修订。

题面或本次适用的提交要求指定独立文件时，在交付项标 `delivery_kind: "file"` 并保留要求位置，供 P1 核对实际提交文件。需写入论文的公式、分析、表格和附录仍以正文定位验收。

## 逐问模型选择契约

逐问闭环（S1b）里，每一问的模型**不由 S1a 拍定**，而是S1a备齐各问候选后，用户在合并1'A/1'B的一张表中逐问选择；仅某问/重做才单发1'B。以下字段名是**站点前端与下游共同读取的契约，不得改名**：

| 字段 | 含义 |
|---|---|
| `solution_map.routes[qNN].candidate_models[]` | 候选模型数组，每项 `{ name, method_id, reason, risk }`；`method_id` 必须真实存在于方法库 `索引.md`；2~3 项 |
| `solution_map.routes[qNN].selected_model_id` | **用户最终选定的 `method_id`**。S2/S3读取已合并字段；跨会话只读待合并时以明确selection为准并记录来源；站点仍按原字段渲染 |
| `solution_map.routes[qNN].selected_model_name` / `selected_at` / `selection_source` | 名称、时间、来源（`gate`＝闸门里选的，`dialogue`＝对话里说的） |
| `solution_map.routes[qNN].recommended_route` | S1a 的**推荐**路线，保留不动；用户明确跳过逐问交互时沿用它补齐完整分析，审核后再交下游 |

自检：选择须对应真实候选选择键，库内method_id、库外稳定model_id；自填先登记真实候选和用户原话。机械合并用核心速查merge_selection，只读时保留selection来源，不改机器字段。
