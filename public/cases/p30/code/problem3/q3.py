"""问题三：除草剂移除与蝙蝠引入。

任务：分析移除除草剂后生态系统的稳定性，并把蝙蝠作为食虫者与授粉者
纳入食物网，与传粉蜂对比，量化蝙蝠对害虫控制、作物授粉与系统稳定性
的影响。

输出：result3_herbicide.csv（除草剂移除前后对比）、
result3_bats.csv（蝙蝠与传粉蜂对比）、result3_sensitivity.csv（捕食系数灵敏度）。
"""

from __future__ import annotations

import json

import common as cm
from case_config import result_path


# 方案：(名称, 除草剂, 杀虫剂, 启用物种)
PLANS = [
    ("有除草剂", True, True, {}),
    ("移除除草剂", False, True, {}),
    ("移除+蝙蝠", False, True, {"B": True}),
    ("移除+传粉蜂", False, True, {"H": True}),
    ("移除+蝙蝠+蜂", False, True, {"B": True, "H": True}),
]


def solve_plan(herb: bool, pest: bool, opts: dict) -> dict:
    """求解单个方案：稳态与网络指标。"""
    steady = cm.steady_state(herbicide=herb, pesticide=pest, opts=opts)
    met = cm.network_metrics(steady, opts)
    return {"steady": steady, "metrics": met}


def plan_rows(plans: list[tuple]) -> list[dict]:
    """展开各方案的稳态对比行。"""
    base = solve_plan(True, True, {})["steady"]
    rows = []
    for name, herb, pest, opts in plans:
        steady = solve_plan(herb, pest, opts)["steady"]
        row = {"方案": name, "除草剂": "是" if herb else "否", "杀虫剂": "是" if pest else "否"}
        for key in cm.BASE_SPECIES + cm.BAT_SPECIES + cm.REGION_SPECIES:
            row[cm.NAMES[key]] = round(steady[key], 4)
        row["作物相对有除草剂"] = round(steady[cm.C] - base[cm.C], 4)
        row["害虫相对有除草剂"] = round(steady[cm.P] - base[cm.P], 4)
        rows.append(row)
    return rows


def stability_rows(plans: list[tuple]) -> list[dict]:
    """各方案的稳定性指标对比。"""
    rows = []
    for name, herb, pest, opts in plans:
        met = solve_plan(herb, pest, opts)["metrics"]
        row = {"方案": name}
        for field in ("node_count", "edge_count", "connectivity",
                      "avg_chain_length", "lambda_max", "shannon", "stability_index"):
            row[field] = round(met[field], 4)
        rows.append(row)
    return rows


def pollination_rows(plans: list[tuple]) -> list[dict]:
    """授粉效应：与模型同口径的饱和授粉增益及其对作物稳态的边际贡献。

    `poll` 是作物内禀增长率的相对提升（无量纲），附加生长量按
    bC*G_AVG*poll*C 折算成生物量速率，与 rhs 中的写法保持一致。
    """
    rows = []
    p = cm.PARAMS
    for name, herb, pest, opts in plans:
        steady = solve_plan(herb, pest, opts)["steady"]
        poll = cm.pollination_benefit(steady)
        rows.append({
            "方案": name,
            "蝙蝠生物量": round(steady[cm.B], 4),
            "传粉蜂生物量": round(steady[cm.H], 4),
            "授粉增益": round(poll, 4),
            "授粉附加生长": round(p["bC"] * cm.G_AVG * poll * steady[cm.C], 4),
        })
    return rows


def sensitivity_rows() -> list[dict]:
    """蝙蝠捕食系数变化对害虫与作物稳态的影响。"""
    rows = []
    saved = dict(cm.PARAMS)
    for scale in (0.5, 0.75, 1.0, 1.25, 1.5):
        cm.PARAMS["b2"] = saved["b2"] * scale
        steady = cm.steady_state(herbicide=False, pesticide=True, opts={"B": True})
        rows.append({
            "蝙蝠捕食系数": round(cm.PARAMS["b2"], 4),
            "蝙蝠稳态": round(steady[cm.B], 4),
            "害虫稳态": round(steady[cm.P], 4),
            "作物稳态": round(steady[cm.C], 4),
        })
    cm.PARAMS.update(saved)
    return rows


def run() -> dict:
    cm.prepare_outputs()
    rows = plan_rows(PLANS)
    stab = stability_rows(PLANS)
    poll = pollination_rows(PLANS)
    sens = sensitivity_rows()

    plan_header = ["方案", "除草剂", "杀虫剂"] + \
                  [cm.NAMES[k] for k in cm.BASE_SPECIES + cm.BAT_SPECIES + cm.REGION_SPECIES] + \
                  ["作物相对有除草剂", "害虫相对有除草剂"]
    cm.write_csv(result_path("result3_herbicide.csv"), plan_header,
                 [[r[h] for h in plan_header] for r in rows])
    stab_header = ["方案", "node_count", "edge_count", "connectivity",
                   "avg_chain_length", "lambda_max", "shannon", "stability_index"]
    cm.write_csv(result_path("result3_stability.csv"), stab_header,
                 [[r[h] for h in stab_header] for r in stab])
    poll_header = ["方案", "蝙蝠生物量", "传粉蜂生物量", "授粉增益", "授粉附加生长"]
    cm.write_csv(result_path("result3_pollination.csv"), poll_header,
                 [[r[h] for h in poll_header] for r in poll])
    sens_header = ["蝙蝠捕食系数", "蝙蝠稳态", "害虫稳态", "作物稳态"]
    cm.write_csv(result_path("result3_sensitivity.csv"), sens_header,
                 [[r[h] for h in sens_header] for r in sens])

    return {"稳态对比": rows, "稳定性": stab, "授粉": poll, "灵敏度": sens}


if __name__ == "__main__":
    print(json.dumps(run(), ensure_ascii=False, indent=2))
