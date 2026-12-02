#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""问题四：多因素评价、外部成本修正与外推校验。

就业不是唯一尺度。加入工资、工作自主性与 AI 外部成本后，重算三职业排序；
再把归属风险折回课程权重，看配方怎么变；最后用十个职业做方向与外推检验。
"""
import common as C

REF = {"emp": 1.25, "wage": 1.25, "discretion": 0.70}
MODALITY = {"stem": "code", "trade": "text", "arts": "image"}
CAREERS = ("stem", "trade", "arts")


def discretion(occ):
    """工作自主性代理：未被 AI 覆盖的工时占比，反映现场判断与手感的分量。"""
    return sum(t["w"] * (1.0 - t["E"]) for t in occ["tasks"])


def external_cost(occ, key, data):
    """外部成本：单位能耗按模态取值，归属风险按输出可溯源的难度取值。"""
    cfg = data["multicriteria"]
    wh = cfg["ai_cost_per_task_wh"][MODALITY[key]]
    risk = cfg["attribution_risk"][MODALITY[key]]
    exposure = sum(t["w"] * t["E"] for t in occ["tasks"])
    water = exposure * wh * cfg["water_l_per_kwh"] / 1000.0
    return 0.6 * (exposure * wh / 8.0) + 0.4 * risk, exposure * wh, water


def weighted_score(row, weights):
    """四项分数按参考值折算到 0–1 后加权；外部成本越低越好。"""
    parts = {
        "emp": C.clamp(row["emp"] / REF["emp"], 0.0, 1.0),
        "wage": C.clamp(row["wage"] / REF["wage"], 0.0, 1.0),
        "discretion": C.clamp(row["discretion"] / REF["discretion"], 0.0, 1.0),
        "cost": C.clamp(1.0 - row["cost"], 0.0, 1.0),
    }
    total = (weights[0] * parts["emp"] + weights[1] * parts["wage"]
             + weights[2] * parts["discretion"] + weights[3] * parts["cost"])
    return total, parts


def adjust_curriculum(inst, data, agg, final):
    """把归属风险折回批判权重：图像类职业的合规学时应当上移。"""
    tau = data["curriculum"]["tau"]
    risk = data["multicriteria"]["attribution_risk"][MODALITY[inst["career"]]]
    th = C.theta(inst["career"], agg, final)
    before = C.solve_allocation(inst, th, tau, data["curriculum"]["risk_base"], final["phi"], 1.2)
    lifted = dict(th)
    lifted["crit"] = th["crit"] * (1.0 + risk)
    after = C.solve_allocation(inst, lifted, tau, data["curriculum"]["risk_base"], final["phi"], 1.2)
    return {"risk": risk,
            "crit_before": round(before["split"]["crit"], 1),
            "crit_after": round(after["split"]["crit"], 1),
            "crit_delta_pct": round((after["split"]["crit"] - before["split"]["crit"])
                                    / before["split"]["crit"] * 100.0, 2)}


def backtest(data):
    """十个职业同口径重算：与 BLS 比方向与秩，据此报告模型的解释边界。"""
    pairs, rows = [], []
    a = C.rollout(data["rollout"]["year_end"])
    for item in data["backtest"]:
        phi = a * item["phi_raw"]
        alpha = a * item["alpha_raw"]
        saving = 1.0 - C.labour_requirement(phi, alpha, item["gamma"])
        dln = -phi + item["eta"] * saving + item["nu"] * (phi + alpha)
        pairs.append((dln, item["growth_pct_2024_34"]))
        model_label = "扩张" if dln > 0.02 else "收缩" if dln < -0.02 else "持平"
        bls_label = "扩张" if item["growth_pct_2024_34"] > 3.0 else \
            "收缩" if item["growth_pct_2024_34"] < -3.0 else "持平"
        rows.append([
            item["label"], C.f(item["growth_pct_2024_34"], 1), C.f(item["phi_raw"]),
            C.f(item["eta"], 2), C.f(dln * 100.0, 2), model_label, bls_label,
            "命中" if model_label == bls_label else "偏离",
        ])
    rho, pval = C.spearman_perm_p(pairs)
    return (rho, pval), rows


def solve():
    data = C.params()
    raw, agg_map = {}, {}
    for key in CAREERS:
        occ = data["occupations"][key]
        agg, path = C.simulate(occ)
        final = path[-1]
        cost, wh, water = external_cost(occ, key, data)
        raw[key] = {"label": occ["label"], "emp": final["emp_index"],
                    "wage": final["wage_index"], "discretion": discretion(occ),
                    "cost": cost, "wh": wh, "water": water, "phi": final["phi"]}
        agg_map[key] = (agg, final)

    score_rows, weight_rows, board = [], [], {}
    for scenario, weights in data["multicriteria"]["weights"].items():
        scored = {key: weighted_score(row, weights) for key, row in raw.items()}
        order = sorted(scored, key=lambda k: -scored[k][0])
        board[scenario] = order
        for key in CAREERS:
            total, parts = scored[key]
            score_rows.append([
                scenario, key, raw[key]["label"], C.f(parts["emp"]), C.f(parts["wage"]),
                C.f(parts["discretion"]), C.f(parts["cost"]), C.f(total), order.index(key) + 1,
            ])
        weight_rows.append([scenario, weights[0], weights[1], weights[2], weights[3],
                            "、".join(raw[k]["label"] for k in order)])

    adjust = {inst["id"]: adjust_curriculum(inst, data, *agg_map[inst["career"]])
              for inst in data["institutions"]}
    (rho, pval), rows = backtest(data)

    C.write_csv("result4_scores.csv",
                ["权重情景", "职业代码", "职业", "就业分", "工资分", "自主性分",
                 "外部成本分", "综合分", "排名"], score_rows)
    C.write_csv("result4_weights.csv",
                ["权重情景", "就业", "工资", "自主性", "外部成本", "排序"], weight_rows)
    C.write_csv("result4_backtest.csv",
                ["职业", "BLS增长率_pct", "替代份额原始", "需求弹性", "模型净就业变化_pct",
                 "模型判定", "BLS判定", "对照结果"], rows)

    return {
        "raw": {k: {name: (round(v, 4) if isinstance(v, float) else v)
                    for name, v in row.items()} for k, row in raw.items()},
        "ranking": {scenario: [raw[k]["label"] for k in order]
                    for scenario, order in board.items()},
        "adjust": adjust,
        "backtest": {
            "spearman": round(rho, 4),
            "spearman_p_perm": round(pval, 4),
            "direction_hit": sum(1 for row in rows if row[7] == "命中"),
            "total": len(rows),
            "rows": [{"label": r[0], "bls": r[1], "model": r[4],
                      "verdict": r[5], "bls_verdict": r[6], "hit": r[7]} for r in rows],
        },
    }
