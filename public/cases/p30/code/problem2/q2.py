"""问题二：边缘生境成熟后的物种回归。

任务：随着边缘生境成熟，本地物种重新回到农业生态系统。引入猛禽（三级
消费者）与传粉蜂（传粉者）两种物种，量化它们对食物网结构、稳定性与
作物产量的影响，并与回归前对比。

输出：result2_species.csv（回归前后稳态对比）、
result2_network.csv（网络指标对比）、result2_resilience.csv（初始条件敏感性）、
result2_sensitivity.csv（猛禽初始密度灵敏度）。
"""

from __future__ import annotations

import json

import common as cm
from case_config import result_path


PLANS = [
    ("回归前", {}),
    ("猛禽+传粉蜂", {"R": True, "H": True}),
    ("仅猛禽", {"R": True}),
    ("仅传粉蜂", {"H": True}),
]


def solve_plan(opts: dict) -> dict:
    """求解单个回归方案：稳态与网络指标。"""
    steady = cm.steady_state(herbicide=False, pesticide=False, opts=opts)
    met = cm.network_metrics(steady, opts)
    return {"steady": steady, "metrics": met}


def plan_rows(plans: list[tuple]) -> list[dict]:
    """展开各方案的稳态对比行。"""
    base = solve_plan({})["steady"]
    rows = []
    for name, opts in plans:
        steady = solve_plan(opts)["steady"]
        row = {"方案": name}
        for key in cm.BASE_SPECIES + cm.REGION_SPECIES:
            row[cm.NAMES[key]] = round(steady[key], 4)
        row["作物相对回归前"] = round(steady[cm.C] - base[cm.C], 4)
        row["害虫相对回归前"] = round(steady[cm.P] - base[cm.P], 4)
        rows.append(row)
    return rows


def network_rows(plans: list[tuple]) -> list[dict]:
    """各方案的碳流网络指标对比。"""
    rows = []
    for name, opts in plans:
        met = solve_plan(opts)["metrics"]
        row = {"方案": name}
        for field in ("node_count", "edge_count", "connectivity",
                      "avg_chain_length", "lambda_max", "shannon", "stability_index"):
            row[field] = round(met[field], 4)
        rows.append(row)
    return rows


def resilience_rows(plans: list[tuple]) -> list[dict]:
    """韧性：害虫初始密度被拉偏后回到周期稳态的快慢。

    稳态本身与初始条件无关（稳定焦点），所以"扰动后稳态变化"恒为 0、没有
    信息量。真正刻画韧性的是暂态：初始偏差多大、多久衰减一半、多久回到
    稳态 ±10% 带内。
    """
    rows = []
    for name, opts in plans:
        ref = solve_plan(opts)["steady"][cm.P]
        for factor, label in ((0.4, "害虫锐减"), (2.5, "害虫暴发")):
            original = cm.initial_state

            def make_init(f):
                def init(o=None):
                    state = original(o)
                    state[cm.P] = 5.0 * f
                    return state
                return init

            cm.initial_state = make_init(factor)
            try:
                run = cm.integrate(days=3 * cm.YEAR, herbicide=False,
                                   pesticide=False, opts=opts, samples=3 * cm.YEAR)
            finally:
                cm.initial_state = original

            dev = [abs(p[cm.P] - ref) / ref for p in run["series"]]
            peak = max(p[cm.P] for p in run["series"])
            half = recover = None
            for t, d in zip(run["times"], dev):
                if half is None and d <= 0.5 * dev[0]:
                    half = t
                if d <= 0.10:
                    recover = t
                    break
            rows.append({
                "方案": name, "扰动": label,
                "初始偏差": round(dev[0], 4),
                "害虫峰值": round(peak, 4),
                "半衰期(d)": round(half, 1) if half is not None else "未衰减",
                "恢复时间(d)": round(recover, 1) if recover is not None else "未恢复",
            })
    return rows


def sensitivity_rows() -> list[dict]:
    """猛禽初始密度变化对稳态的影响。"""
    rows = []
    original = cm.initial_state
    for density in (0.2, 0.5, 1.0, 2.0, 4.0):
        def make_init(d):
            def init(o=None):
                state = original(o)
                state[cm.R] = d if (o or {}).get("R") else 0.0
                return state
            return init
        cm.initial_state = make_init(density)
        try:
            steady = cm.steady_state(herbicide=False, pesticide=False,
                                     opts={"R": True, "H": True})
            rows.append({
                "猛禽初始密度": density,
                "猛禽稳态": round(steady[cm.R], 4),
                "食虫鸟稳态": round(steady[cm.N], 4),
                "害虫稳态": round(steady[cm.P], 4),
                "作物稳态": round(steady[cm.C], 4),
            })
        finally:
            cm.initial_state = original
    return rows


def run() -> dict:
    cm.prepare_outputs()
    rows = plan_rows(PLANS)
    net = network_rows(PLANS)
    res = resilience_rows(PLANS)
    sens = sensitivity_rows()

    spec_header = ["方案"] + [cm.NAMES[k] for k in cm.BASE_SPECIES + cm.REGION_SPECIES] + \
                  ["作物相对回归前", "害虫相对回归前"]
    cm.write_csv(result_path("result2_species.csv"), spec_header,
                 [[r[h] for h in spec_header] for r in rows])
    net_header = ["方案", "node_count", "edge_count", "connectivity",
                  "avg_chain_length", "lambda_max", "shannon", "stability_index"]
    cm.write_csv(result_path("result2_network.csv"), net_header,
                 [[r[h] for h in net_header] for r in net])
    res_header = ["方案", "扰动", "初始偏差", "害虫峰值", "半衰期(d)", "恢复时间(d)"]
    cm.write_csv(result_path("result2_resilience.csv"), res_header,
                 [[r[h] for h in res_header] for r in res])
    sens_header = ["猛禽初始密度", "猛禽稳态", "食虫鸟稳态", "害虫稳态", "作物稳态"]
    cm.write_csv(result_path("result2_sensitivity.csv"), sens_header,
                 [[r[h] for h in sens_header] for r in sens])

    return {"稳态对比": rows, "网络指标": net, "韧性": res, "灵敏度": sens}


if __name__ == "__main__":
    print(json.dumps(run(), ensure_ascii=False, indent=2))
