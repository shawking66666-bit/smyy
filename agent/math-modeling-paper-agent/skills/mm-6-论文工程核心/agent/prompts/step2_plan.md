# 步骤 2 · 思路方向与可行性

## 目标

在写任何求解代码之前，确定每个问题的建模框架、方法选型、可行性、风险与论文结构。方向错误在此阶段纠正，成本最低。

## 输入

- `解析/problem_spec.json`：已确认的问题、常数、假设与符号。
- `解析/attachments_profile.json`：数据规模、字段类型、缺失与分布。

## 必须产出

### 1. `解析/plan.json`

严格遵循 `agent/schemas/plan.schema.json`。每题必须包含：

- `model_type`：optimization / prediction / evaluation / simulation / statistical / hybrid / other。
- `method`：具体方法，不写「建立模型」这类空泛表述。
- `rationale`：为什么选这个方法；与备选方法相比的优势与代价。
- `data_needs`：需要哪些字段、时间范围、样本量。
- `algorithm`：求解步骤或伪代码要点；启发式需写明停止条件。
- `feasibility`：从 `data`、`compute`、`time` 三个维度说明能否落地。
- `risks`：至少一条，写清风险、影响、应对。
- `approximations`：若只能近似求解，写明近似路径与误差来源；没有则省略。
- `outputs`：论文要用的表与图，路径落在 `数据/` 或 `图表/`。
- `paper_sections`：对应论文章节。

`paper_outline` 至少 5 节，每节写目的与证据来源。

### 2. `解析/step2_思路与可行性.md`

面向人工闸门的说明，包含：

- 总体技术路线图（文字即可）。
- 每题的方法与选型理由。
- 可行性论证：数据是否够、算力是否够、时间是否够。
- 关键风险与应对；近似解法的误差来源。
- 论文各节将回答的问题与支撑数据。

## 自检

- 是否每个问题都有独立方案，而不是一套方法硬套所有问题？
- 是否把「预测」写成「优化」、把「评价」写成「排序」而没有说明？
- 是否承诺了数据无法支撑的结论？
- 是否所有输出路径都已在 plan 中登记？

## 完成

```
python scripts/mm_agent.py commit --run <运行目录> --step plan
```

校验通过后进入闸门 2。**闸门 2 批准前不得写求解代码。**
