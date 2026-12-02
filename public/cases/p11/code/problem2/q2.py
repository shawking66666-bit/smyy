#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""问题二：三所院校的课程配方。

在总学时、专业核心下限、工具课上界与合规底线上，最大化「能力现值 − 依赖风险」，
并给出不同风险厌恶权重下的帕累托方案。
"""
import common as C

OMEGAS = [(0.0, "不设风险权重"), (0.6, "轻度约束"), (1.2, "均衡"), (2.0, "强约束")]
MAIN = 1.2


def solve():
    data = C.params()
    tau = data["curriculum"]["tau"]
    risk_base = data["curriculum"]["risk_base"]
    rows, front = [], []
    payload = {}
    for inst in data["institutions"]:
        occ = data["occupations"][inst["career"]]
        agg, path = C.simulate(occ)
        final = path[-1]
        th = C.theta(inst["career"], agg, final)
        hours = inst["hours"]

        base_share = inst["baseline"]
        base_value, base_risk = C.allocation_value(
            {k: base_share[k] * hours for k in base_share}, th, tau, risk_base, final["phi"], MAIN)

        results = []
        for omega, label in OMEGAS:
            plan = C.solve_allocation(inst, th, tau, risk_base, final["phi"], omega)
            results.append((omega, label, plan))
            front.append([
                inst["id"], inst["name"], C.f(omega, 1), label,
                C.f(plan["share"]["tool"] * 100.0, 2), C.f(plan["share"]["crit"] * 100.0, 2),
                C.f(plan["share"]["judge"] * 100.0, 2), C.f(plan["share"]["core"] * 100.0, 2),
                C.f(plan["value"]), C.f(plan["risk"]),
            ])
        main = next(item for item in results if item[0] == MAIN)[2]
        gain = (main["value"] - base_value) / base_value * 100.0
        rows.append([
            inst["id"], inst["name"], inst["program"], inst["career"], hours,
            C.f(base_share["core"] * 100.0, 1), C.f(base_share["tool"] * 100.0, 1),
            C.f(base_share["judge"] * 100.0, 1), C.f(base_share["crit"] * 100.0, 1),
            C.f(main["share"]["core"] * 100.0, 1), C.f(main["share"]["tool"] * 100.0, 1),
            C.f(main["share"]["judge"] * 100.0, 1), C.f(main["share"]["crit"] * 100.0, 1),
            C.f(base_value), C.f(base_risk), C.f(main["value"]), C.f(main["risk"]),
            C.f(gain, 2), C.f(base_share["tool"] * hours, 0), C.f(main["split"]["tool"], 0),
            C.f(main["split"]["crit"], 0),
        ])
        payload[inst["id"]] = {
            "name": inst["name"],
            "program": inst["program"],
            "career": inst["career"],
            "hours": hours,
            "theta": {k: round(v, 4) for k, v in th.items()},
            "baseline": {k: round(v, 4) for k, v in base_share.items()},
            "baseline_value": round(base_value, 4),
            "baseline_risk": round(base_risk, 4),
            "optimum": {k: round(v, 4) for k, v in main["share"].items()},
            "optimum_value": round(main["value"], 4),
            "optimum_risk": round(main["risk"], 4),
            "hours_optimum": {k: round(v, 1) for k, v in main["split"].items()},
            "gain_pct": round(gain, 2),
            "optimum_tool_pct": round(main["share"]["tool"] * 100.0, 2),
            "optimum_crit_pct": round(main["share"]["crit"] * 100.0, 2),
            "front": [{"omega": omega, "label": label, "tool": round(p["share"]["tool"], 4),
                       "crit": round(p["share"]["crit"], 4), "value": round(p["value"], 4),
                       "risk": round(p["risk"], 4)} for omega, label, p in results],
            "phi": round(final["phi"], 4),
            "alpha": round(final["alpha"], 4),
        }

    C.write_csv("result2_curriculum.csv",
                ["院校代码", "院校", "专业", "职业", "总学时",
                 "基准核心_pct", "基准工具_pct", "基准判断_pct", "基准批判_pct",
                 "最优核心_pct", "最优工具_pct", "最优判断_pct", "最优批判_pct",
                 "基准能力现值", "基准风险", "最优能力现值", "最优风险",
                 "提升_pct", "基准工具学时", "最优工具学时", "最优批判学时"],
                rows)
    C.write_csv("result2_front.csv",
                ["院校代码", "院校", "风险权重", "方案", "工具_pct", "批判_pct",
                 "判断_pct", "核心_pct", "能力现值", "依赖风险"],
                front)
    return payload
