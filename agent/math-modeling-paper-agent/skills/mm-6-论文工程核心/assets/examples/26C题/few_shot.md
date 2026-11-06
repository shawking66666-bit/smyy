# 26C 题少样本示范

本文件展示每一层产物应达到的形态。示例中的常数来自题面；标注「运行后填入」的位置必须替换为本次代码导出的真实值，不得沿用占位符。

## 1. 输入

```
26C题/题目/C题.pdf
26C题/题目/附件/附件1.xlsx  # 一天，10 分钟粒度，电价/负载/光伏预测
26C题/题目/附件/附件2.xlsx  # 全年，10 分钟粒度，负载/光伏实际
26C题/题目/附件/附件3.xlsx  # 全年，0/6/12/18 时，未来 24 小时光伏预报
26C题/题目/附件/附件4.xlsx  # 全年，10 分钟粒度电价
26C题/题目/附件/附件5/     # result 模板
```

## 2. 解析产物（节选）

`解析/problem_spec.json`：

```json
{
  "schema_version": "1.0",
  "problem_id": "26C",
  "title": "微网与外部电网电力调控策略",
  "questions": [
    {
      "id": "Q1",
      "title": "固定电价与负载下的日计划购电",
      "statement": "电价和小区负载每天相同，给定光伏预测，微网供电不低于负载，储能 0:00 与 24:00 储电量相同，制定当天计划购电策略。",
      "source": "题面第 1 页，问题 1",
      "required_outputs": ["result1.xlsx", "表1", "表2"]
    },
    {
      "id": "Q2",
      "title": "固定电价、逐时负载与光伏下的紧急购电",
      "statement": "电价每天相同，负载和光伏随时间变化，缺电需按 5 倍电价紧急购电，制定每天 0:00 的计划购电策略。",
      "source": "题面第 1 页，问题 2",
      "required_outputs": ["result2.xlsx", "表3"]
    },
    {
      "id": "Q3",
      "title": "多时刻光伏预报下的计划与调整",
      "statement": "每天 0/6/12/18 时获得未来 24 小时光伏预报，可调整计划，计划下调与上调分别按 0.5 倍和 1.5 倍电价计费。",
      "source": "题面第 2 页，问题 3",
      "required_outputs": ["result3.xlsx", "预报价值分析"]
    },
    {
      "id": "Q4",
      "title": "波动电价下的重算",
      "statement": "外网电价实时波动，基于附件 4 的电价重算问题 2 与问题 3。",
      "source": "题面第 2 页，问题 4",
      "required_outputs": ["result4-2.xlsx", "result4-3.xlsx"]
    }
  ],
  "constants": [
    {"name": "储能最大容量", "value": 12000, "unit": "kWh", "source": "题面附录 1"},
    {"name": "最大充放电功率", "value": 5000, "unit": "kW", "source": "题面附录 1"},
    {"name": "初始储电量", "value": 6000, "unit": "kWh", "source": "题面附录 1，2025-01-01 0:00"},
    {"name": "储电量下限", "value": 1200, "unit": "kWh", "source": "题面附录 1"},
    {"name": "储电量上限", "value": 10800, "unit": "kWh", "source": "题面附录 1"},
    {"name": "充放电效率", "value": 0.9, "unit": "1", "source": "题面附录 1"},
    {"name": "紧急购电倍率", "value": 5, "unit": "倍", "source": "题面问题 2"}
  ],
  "assumptions": [
    {"id": "A1", "text": "每个 10 分钟时段内功率恒定。", "rationale": "附件按 10 分钟给出，题面未提供更细粒度。"},
    {"id": "A2", "text": "储能同一时段不同时充放电。", "rationale": "同时充放电只会增加损耗，最优解不会采用。"},
    {"id": "A3", "text": "光伏优先本地消纳，剩余可弃。", "rationale": "题面未说明上网电价，弃光不产生收益。"}
  ],
  "symbols": [
    {"symbol": "p_t", "meaning": "第 t 时段计划购电功率", "unit": "kW"},
    {"symbol": "c_t", "meaning": "第 t 时段充电功率", "unit": "kW"},
    {"symbol": "d_t", "meaning": "第 t 时段放电功率", "unit": "kW"},
    {"symbol": "s_t", "meaning": "第 t 时段末储电量", "unit": "kWh"},
    {"symbol": "L_t", "meaning": "第 t 时段负载功率", "unit": "kW"},
    {"symbol": "G_t", "meaning": "第 t 时段光伏功率", "unit": "kW"}
  ],
  "attachments": [
    {"path": "题目/附件/附件1.xlsx", "role": "单日电价、负载、光伏预测", "sheets": ["Sheet1"]},
    {"path": "题目/附件/附件2.xlsx", "role": "全年负载与光伏实际", "sheets": ["小区负载", "光伏发电实际功率"]},
    {"path": "题目/附件/附件3.xlsx", "role": "全年多时刻光伏预报", "sheets": ["Sheet1"]},
    {"path": "题目/附件/附件4.xlsx", "role": "全年逐时电价", "sheets": ["Sheet1"]}
  ]
}
```

要点：`statement` 必须完整到不看题面也能理解约束；`source` 写到页码与问题号；常数只登记题面明确给出的值。

## 3. 计划产物（节选）

`解析/plan.json` 的问题条目：

```json
{
  "id": "Q1",
  "model_type": "optimization",
  "method": "以 144 个 10 分钟时段为粒度的线性规划，决策变量为 p_t、c_t、d_t、s_t。",
  "rationale": "目标与约束均为线性，10 分钟粒度与附件一致，规模可自写单纯形求解。",
  "data_needs": ["附件1 的电价、负载、光伏预测"],
  "algorithm": "自写两阶段单纯形；变量约 576 个，约束约 432 个。",
  "feasibility": {
    "data": "附件1 共 144 个时段，无缺失。",
    "compute": "纯 Python 单纯形在 1 分钟内可解，无需 scipy。",
    "time": "建模 1 小时，编码与调试 3 小时。"
  },
  "risks": [
    {"risk": "功率与电量单位混用", "impact": "费用放大 6 倍", "mitigation": "统一用功率建约束，导出时乘 1/6 转 kWh"}
  ],
  "outputs": [
    {"path": "数据/q1_result.csv", "kind": "table", "description": "逐时段购电、充放电、储电量"},
    {"path": "图表/q1_soc.png", "kind": "figure", "description": "储电量轨迹"}
  ]
}
```

Q1 的数学模型：

```
min  Σ_t  price_t × p_t × (1/6)
s.t. p_t + G_t + d_t − c_t ≥ L_t                 ∀t
     s_{t+1} = s_t + 0.9 × c_t × (1/6) − d_t × (1/6) / 0.9   ∀t
     s_0 = s_144 = 6000
     1200 ≤ s_t ≤ 10800
     0 ≤ c_t, d_t ≤ 5000
     0 ≤ p_t
```

Q2 在此基础上加入紧急购电变量 `e_t`，目标增加 `5 × price_t × e_t`，供需约束改为 `p_t + G_t + d_t − c_t + e_t ≥ L_t`。Q3 把 `p_t` 拆成计划量 `p0_t` 与调整量 `Δp_t`，目标按 `Δp_t` 的符号分别乘 0.5 与 1.5。Q4 只替换电价序列。

## 4. 求解代码（结构示例）

`代码/common.py`：

```python
from __future__ import annotations

import csv
from pathlib import Path

import openpyxl

RUN = Path(__file__).resolve().parents[1]
DATA = RUN / "数据"
FIGS = RUN / "图表"
INTERVAL_HOURS = 1 / 6


def read_attachment1(path: Path) -> tuple[list[str], list[float], list[float], list[float]]:
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    ws = wb["Sheet1"]
    rows = list(ws.iter_rows(values_only=True))
    header = [str(x) for x in rows[0]]
    times, prices, loads, pvs = [], [], [], []
    for row in rows[1:]:
        if row[0] is None:
            continue
        times.append(str(row[0]))
        prices.append(float(row[1]))
        loads.append(float(row[2]))
        pvs.append(float(row[3]))
    return times, prices, loads, pvs


def write_csv(path: Path, header: list[str], rows: list[list[float | str]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8-sig", newline="") as fh:
        writer = csv.writer(fh)
        writer.writerow(header)
        writer.writerows(rows)
```

`代码/q1_solve.py`：

```python
from common import DATA, INTERVAL_HOURS, read_attachment1, write_csv

CAP, P_MAX = 12000.0, 5000.0
SOC_MIN, SOC_MAX = 1200.0, 10800.0
SOC0, ETA = 6000.0, 0.9
T = 144


def build_model(prices, loads, pvs):
    # 变量顺序：p[0..T-1], c[0..T-1], d[0..T-1], s[0..T-1]
    n = 4 * T
    c_obj = [prices[t] * INTERVAL_HOURS for t in range(T)] + [0.0] * (3 * T)
    A_ub, b_ub = [], []

    # 供需：-p - d + c <= G - L
    for t in range(T):
        row = [0.0] * n
        row[t] = -1.0
        row[2 * T + t] = 1.0
        row[T + t] = -1.0
        A_ub.append(row)
        b_ub.append(pvs[t] - loads[t])

    # 充电功率 <= P_MAX；放电功率 <= P_MAX
    for t in range(T):
        row = [0.0] * n
        row[T + t] = 1.0
        A_ub.append(row)
        b_ub.append(P_MAX)
        row = [0.0] * n
        row[2 * T + t] = 1.0
        A_ub.append(row)
        b_ub.append(P_MAX)

    # SOC 递推与上下界、终端约束由 lp_solver 组装等式/边界
    return n, c_obj, A_ub, b_ub


if __name__ == "__main__":
    times, prices, loads, pvs = read_attachment1(
        DATA.parent / "题目" / "附件" / "附件1.xlsx"
    )
    assert len(prices) == T, f"期望 {T} 个时段，实际 {len(prices)}"
    n, c_obj, A_ub, b_ub = build_model(prices, loads, pvs)
    # 调用 代码/lp_solver.py 的 simplex，得到解 x
    # x 拆分为 p, c, d, s，按 1/6 转 kWh 后写 数据/q1_result.csv
```

要点：

- 功率建约束，电量只在导出时换算；
- 变量与约束数量写进计划，避免求解超时；
- `assert` 校验时段数，防止附件结构变化；
- 求解器缺失时自写单纯形，不自动安装 scipy。

## 5. 核验产物（节选）

`校验报告/validation.json`：

```json
{
  "schema_version": "1.0",
  "problem_id": "26C",
  "status": "pass",
  "checks": [
    {"id": "V001", "name": "时段电量换算", "category": "dimension", "status": "pass",
     "detail": "所有功率均按 1/6 转为 kWh", "evidence": ["代码/common.py"]},
    {"id": "V002", "name": "SOC 递推", "category": "conservation", "status": "pass",
     "detail": "144 个时段残差最大 3.6e-12", "evidence": ["数据/q1_result.csv"]},
    {"id": "V003", "name": "终端储电量", "category": "boundary", "status": "pass",
     "detail": "0:00 与 24:00 均为 6000", "evidence": ["数据/q1_result.csv"]},
    {"id": "V006", "name": "费用复算", "category": "recompute", "status": "pass",
     "detail": "目标函数值与结果表复算一致", "evidence": ["数据/q1_result.csv"]}
  ],
  "summary": {"pass": 4, "warn": 0, "fail": 0, "waived": 0}
}
```

## 6. 论文与 trace（节选）

正文：

```markdown
## 5 模型建立与求解

储能设备的最大容量为 12000 kWh，最大充放电功率为 5000 kW，初始储电量为
6000 kWh，运行区间为 1200 至 10800 kWh，充放电效率为 90%（题面附录 1）。
记第 $t$ 个 10 分钟时段的购电功率为 $p_t$，充电、放电功率分别为 $c_t$、$d_t$，
负载与光伏功率分别为 $L_t$、$G_t$，则供电约束为

$$p_t + G_t + d_t - c_t \ge L_t .$$

储电量递推为

$$s_{t+1} = s_t + \frac{0.9 c_t}{6} - \frac{d_t}{6 \times 0.9}.$$

求解得到全天购电量为 RUN_TOTAL_PURCHASE kWh，全天购电费为 RUN_TOTAL_COST 元
（数据/q1_result.csv）。储电量轨迹见图 1，夜间低谷充电、午间光伏高峰放电，
与电价结构一致。
```

`论文/paper_trace.yaml`：

```yaml
schema_version: "1.0"
problem_id: 26C
claims:
  - id: C001
    statement: 储能最大容量为 12000 kWh
    value: 12000
    unit: kWh
    channel: quote
    source: 解析/problem_spec.json
    locator: "constants[name=储能最大容量].value"
  - id: C002
    statement: 全天购电量为 RUN_TOTAL_PURCHASE kWh
    value: RUN_TOTAL_PURCHASE
    unit: kWh
    channel: derived
    source: 数据/q1_result.csv
    locator: "summary[row=total_purchase,col=value]"
    method: 线性规划目标与约束求解，见 代码/q1_solve.py
```

`RUN_TOTAL_PURCHASE` 与 `RUN_TOTAL_COST` 必须替换为实际数值，且与 CSV 完全一致；保留占位符时 `validate` 会失败，这是预期行为。

## 7. 审计与修复示例

假设审计输出：

```
[N003] 第 42 行数字 5：未在题面、附件数据或已核验 trace 中找到同源数值
原文：储能效率约为 5%
```

处置：题面写的是 90%，改为「储能充放电效率为 90%（题面附录 1）」，重新提交。禁止删除「5%」了事，也禁止把 5 加入 trace 伪造来源。

修复后：

```json
{"status": "pass", "totals": {"numbers": 58, "traceable": 47, "exempt": 11, "issues": 0}}
```

## 8. 交付形态

```
artifacts/26C/
  解析/  problem_spec.json, plan.json, attachments_profile.json
  代码/  common.py, lp_solver.py, q1_solve.py, q2_solve.py, q3_solve.py, q4_solve.py
  数据/  q1_result.csv, q2_daily_cost.csv, q3_adjustment.csv, q4_comparison.csv
  图表/  q1_soc.png, q2_emergency.png, q3_forecast_value.png
  论文/  paper.md, paper_trace.yaml, paper_manifest.json, paper.docx
  校验报告/ validation.json, audit.json, 校验清单.md
```
