#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""问题一：三个职业的 Gen-AI 冲击测算。

任务级替代/增强分解 → 单位劳动需求 → 需求弹性与复职效应 → 净就业与工资路径。
"""
import common as C

CAREERS = ("stem", "trade", "arts")
GRID = [round(0.1 + 0.05 * i, 2) for i in range(37)]  # 需求弹性 0.10–1.90


def eta_sweep(occ, final, grid):
    """需求弹性扫描：找出让净就业归零的临界值，验证结论不是单点巧合。"""
    out = []
    for eta in grid:
        phi, alpha = final["phi"], final["alpha"]
        dln = -phi + eta * final["saving"] + occ["nu"] * (phi + alpha)
        out.append((eta, dln))
    return out


def career_payload(occ, agg, rows):
    """单职业的汇总口径：以 2026 年为基年，报告相对变化而不是绝对值。"""
    final, first = rows[-1], rows[0]
    dln = final["dln"] - first["dln"]
    eta_star = C.critical_eta(occ, final)
    return {
        "label": occ["label"], "soc": occ["soc"],
        "employment_2024": occ["bls"]["employment_2024"],
        "median_wage_2024": occ["bls"]["median_wage_2024"],
        "bls_growth_pct": occ["bls"]["growth_pct_2024_34"],
        "exposure": round(agg["exposure"], 4),
        "phi_raw": round(agg["phi_raw"], 4),
        "alpha_raw": round(agg["alpha_raw"], 4),
        "gamma": round(agg["gamma"], 4),
        "eta": occ["eta"], "nu": occ["nu"],
        "eta_critical": round(eta_star, 4),
        "phi_final": round(final["phi"], 4),
        "alpha_final": round(final["alpha"], 4),
        "saving_final": round(final["saving"], 4),
        "dln_pct": round(dln * 100.0, 2),
        "employment_index": round(final["emp_index"], 4),
        "wage_index": round(final["wage_index"], 4),
        "premium_pct": round(final["premium"] * 100.0, 2),
        "verdict": C.verdict(dln),
    }


def career_row(key, occ, agg, final, eta_star, dln):
    return [
        key, occ["label"], occ["soc"], occ["bls"]["employment_2024"],
        occ["bls"]["median_wage_2024"], C.f(occ["bls"]["growth_pct_2024_34"], 1),
        C.f(agg["exposure"]), C.f(agg["phi_raw"]), C.f(agg["alpha_raw"]),
        C.f(agg["gamma"]), C.f(occ["eta"], 2), C.f(eta_star),
        C.f(final["phi"]), C.f(final["alpha"]), C.f(final["saving"]),
        C.f(dln * 100.0, 2), C.f(final["emp_index"]), C.f(final["wage_index"]),
        C.f(final["premium"] * 100.0, 2), C.verdict(dln),
    ]


def path_row(key, occ, row):
    return [
        row["year"], key, occ["label"], C.f(row["a"]),
        C.f(row["phi"]), C.f(row["alpha"]), C.f(row["saving"]),
        C.f(row["dln"] * 100.0, 2), C.f(row["emp_index"]),
        C.f(row["wage_index"]), C.f(row["premium"] * 100.0, 2),
    ]


def sensitivity(data):
    """关键假设 ±20% 的单因子敏感性：任务暴露度 E 与需求弹性 eta 各自缩放。"""
    import copy
    out = {}
    for key in CAREERS:
        occ = data["occupations"][key]
        agg, rows = C.simulate(occ)
        base = (rows[-1]["dln"] - rows[0]["dln"]) * 100.0
        values = []
        for factor in (0.8, 1.2):
            occ_e = copy.deepcopy(occ)
            for task in occ_e["tasks"]:
                task["E"] = max(0.0, min(1.0, task["E"] * factor))
            _, r = C.simulate(occ_e)
            values.append((r[-1]["dln"] - r[0]["dln"]) * 100.0)
            occ_n = copy.deepcopy(occ)
            occ_n["eta"] = occ["eta"] * factor
            _, r2 = C.simulate(occ_n)
            values.append((r2[-1]["dln"] - r2[0]["dln"]) * 100.0)
        out[key] = {"base_pct": C.f(base, 2),
                    "min_pct": C.f(min(values), 2),
                    "max_pct": C.f(max(values), 2)}
    return out


def solve():
    data = C.params()
    career_rows, path_rows, sweep_rows, payload = [], [], [], {}
    for key in CAREERS:
        occ = data["occupations"][key]
        agg, rows = C.simulate(occ)
        final, first = rows[-1], rows[0]
        eta_star = C.critical_eta(occ, final)
        dln = final["dln"] - first["dln"]
        payload[key] = career_payload(occ, agg, rows)
        career_rows.append(career_row(key, occ, agg, final, eta_star, dln))
        for row in rows:
            path_rows.append(path_row(key, occ, row))
        for eta, value in eta_sweep(occ, final, GRID):
            sweep_rows.append([key, C.f(eta, 2), C.f(value * 100.0, 2)])

    C.write_csv("result1_careers.csv",
                ["职业代码", "职业", "SOC", "2024就业人数", "2024中位年薪", "BLS预测增长率_pct",
                 "暴露度", "替代份额原始", "增强份额原始", "加权增强弹性", "需求弹性",
                 "临界需求弹性", "替代份额_2035", "增强份额_2035", "单位成本降幅_2035",
                 "净就业变化_pct", "就业指数_2035", "工资指数_2035", "工具溢价_pct", "判定"],
                career_rows)
    C.write_csv("result1_path.csv",
                ["年份", "职业代码", "职业", "扩散度A", "替代份额", "增强份额",
                 "单位成本降幅", "净就业变化_pct", "就业指数", "工资指数", "工具溢价_pct"],
                path_rows)
    C.write_csv("result1_eta.csv", ["职业代码", "需求弹性", "净就业变化_pct"], sweep_rows)
    payload["sensitivity"] = sensitivity(data)
    return payload
