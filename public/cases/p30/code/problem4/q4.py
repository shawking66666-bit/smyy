"""问题四：有机农业转型的情景分析与经济权衡。

任务：评估农户转向有机/再生农业的可行性，对比不同方案在虫害控制、
作物健康、生物多样性、长期可持续性与成本效益上的表现，为农户提供
可执行的转型建议。

输出：result4_schemes.csv（方案综合对比）、result4_economics.csv（成本效益）、
result4_sensitivity.csv（价格与产量敏感性）。
"""

from __future__ import annotations

import copy
import json

import common as cm
from case_config import result_path


# 方案：(名称, 成本引擎方案, 药剂, 物种回归)
SCHEMES = [
    ("常规", "常规", True, True, {}),
    ("有机", "有机", False, False, {"R": True, "H": True}),
    ("再生", "再生", False, False, {"R": True, "H": True, "B": True}),
]


def ecological_rows(schemes: list[tuple]) -> list[dict]:
    """各方案的生态指标：稳态生物量、网络稳定性、Shannon 多样性。"""
    rows = []
    for name, _, herb, pest, opts in schemes:
        steady = cm.steady_state(herbicide=herb, pesticide=pest, opts=opts)
        met = cm.network_metrics(steady, opts)
        rows.append({
            "方案": name,
            "作物": round(steady[cm.C], 4),
            "杂草": round(steady[cm.W], 4),
            "害虫": round(steady[cm.P], 4),
            "食虫鸟": round(steady[cm.N], 4),
            "节点数": met["node_count"],
            "连通性": round(met["connectivity"], 4),
            "稳定性指数": round(met["stability_index"], 4),
            "Shannon多样性": round(met["shannon"], 4),
        })
    return rows


def economic_rows(schemes: list[tuple]) -> list[dict]:
    """各方案的经济指标：调用全局唯一成本引擎。"""
    rows = []
    for name, cost_name, *_ in schemes:
        result = cm.cost_engine(cost_name)
        rows.append({
            "方案": name,
            "单位投入": round(result["单位投入"], 2),
            "单位收入": round(result["单位收入"], 2),
            "产量": round(result["产量"], 2),
            "生态服务": round(result["生态服务"], 2),
            "年净现金流": round(result["年净现金流"], 2),
            "净现值": round(result["净现值"], 2),
        })
    return rows


def combined_rows(schemes: list[tuple]) -> list[dict]:
    """生态与经济的综合对比，含单位投入产出比。"""
    eco = {r["方案"]: r for r in ecological_rows(schemes)}
    econ = {r["方案"]: r for r in economic_rows(schemes)}
    rows = []
    for name, *_ in schemes:
        e, c = eco[name], econ[name]
        roi = round(c["净现值"] / c["单位投入"], 4) if c["单位投入"] else 0.0
        rows.append({
            "方案": name,
            "作物": e["作物"],
            "害虫": e["害虫"],
            "稳定性指数": e["稳定性指数"],
            "Shannon多样性": e["Shannon多样性"],
            "单位投入": c["单位投入"],
            "净现值": c["净现值"],
            "投入产出比": roi,
        })
    return rows


def price_sensitivity(schemes: list[tuple]) -> list[dict]:
    """农产品价格变化对净现值的影响。"""
    rows = []
    saved = copy.deepcopy(cm.COSTS)
    for price_scale in (0.8, 0.9, 1.0, 1.1, 1.2):
        for name, cost_name, *_ in schemes:
            cm.COSTS[cost_name]["产出价格"] = saved[cost_name]["产出价格"] * price_scale
            result = cm.cost_engine(cost_name)
            rows.append({
                "方案": name,
                "价格系数": price_scale,
                "净现值": round(result["净现值"], 2),
            })
        for cost_name in saved:
            cm.COSTS[cost_name]["产出价格"] = saved[cost_name]["产出价格"]
    return rows


def yield_sensitivity(schemes: list[tuple]) -> list[dict]:
    """产量系数变化对净现值的影响。"""
    rows = []
    saved = copy.deepcopy(cm.COSTS)
    for yield_scale in (0.8, 0.9, 1.0, 1.1, 1.2):
        for name, cost_name, *_ in schemes:
            cm.COSTS[cost_name]["产量系数"] = saved[cost_name]["产量系数"] * yield_scale
            result = cm.cost_engine(cost_name)
            rows.append({
                "方案": name,
                "产量系数": yield_scale,
                "净现值": round(result["净现值"], 2),
            })
        for cost_name in saved:
            cm.COSTS[cost_name]["产量系数"] = saved[cost_name]["产量系数"]
    return rows


def run() -> dict:
    cm.prepare_outputs()
    eco = ecological_rows(SCHEMES)
    econ = economic_rows(SCHEMES)
    comb = combined_rows(SCHEMES)
    price = price_sensitivity(SCHEMES)
    yield_s = yield_sensitivity(SCHEMES)

    eco_header = ["方案", "作物", "杂草", "害虫", "食虫鸟", "节点数",
                  "连通性", "稳定性指数", "Shannon多样性"]
    cm.write_csv(result_path("result4_ecology.csv"), eco_header,
                 [[r[h] for h in eco_header] for r in eco])
    econ_header = ["方案", "单位投入", "单位收入", "产量", "生态服务", "年净现金流", "净现值"]
    cm.write_csv(result_path("result4_economics.csv"), econ_header,
                 [[r[h] for h in econ_header] for r in econ])
    comb_header = ["方案", "作物", "害虫", "稳定性指数", "Shannon多样性",
                   "单位投入", "净现值", "投入产出比"]
    cm.write_csv(result_path("result4_schemes.csv"), comb_header,
                 [[r[h] for h in comb_header] for r in comb])
    price_header = ["方案", "价格系数", "净现值"]
    cm.write_csv(result_path("result4_price.csv"), price_header,
                 [[r[h] for h in price_header] for r in price])
    yield_header = ["方案", "产量系数", "净现值"]
    cm.write_csv(result_path("result4_yield.csv"), yield_header,
                 [[r[h] for h in yield_header] for r in yield_s])

    return {"生态": eco, "经济": econ, "综合": comb,
            "价格敏感性": price, "产量敏感性": yield_s}


if __name__ == "__main__":
    print(json.dumps(run(), ensure_ascii=False, indent=2))
