# 步骤 1 · 题目解析

## 目标

建立事实底座：逐题拆解问题，提取题面常数与约束，映射附件字段，列出假设与符号。此步骤不建模、不算结果。

## 输入

- `解析/problem_text.md`：已提取的题面，含 `<!-- page N -->` 页码标记。
- `解析/attachments_profile.json`：附件画像（行数、列数、类型、缺失率、数值统计、样例）。
- `解析/data_dictionary.csv`：字段级数据字典。

若任一文件缺失，先执行：

```
python scripts/mm_agent.py extract --run <运行目录>
```

## 必须产出

### 1. `解析/problem_spec.json`

严格遵循 `agent/schemas/problem_spec.schema.json`。要求：

- `questions`：每题一条，`id` 用 `Q1`、`Q2`；`statement` 忠实摘录题面要求，不改写结论；`source` 写页码或段落。
- `constants`：题面给出的每个常数（容量、价格、比例、时段数等）必须单列，`source` 指向题面出处。**不得把模型设定值混入题面常数。**
- `assumptions`：每条假设可辩护，说明理由；不要写「假设数据真实」这类空话。
- `symbols`：全文统一，符号与含义、单位一一对应。
- `attachments`：登记每个附件的角色、sheet 与用途。

### 2. `解析/问题拆解.md`（可选但推荐）

用表格列出：题号、要求、已知、求解目标、对应附件字段、拟输出。

### 3. 检查

- 附件字段是否覆盖全部 sheet 与列；单位是否明确；缺失值是否记录。
- 题面中的每个数字是否已进入 constants，或明确标注为日期、编号等非建模常数。
- 是否存在题面未给出但建模必需的量；若有，写入 assumptions，不得自行赋值。

## 完成

执行：

```
python scripts/mm_agent.py commit --run <运行目录> --step parse
```

校验通过后进入闸门 1，等待人工确认事实底座。
