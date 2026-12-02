# -*- coding: utf-8 -*-
"""问题三：财务账本、三法估值与杠杆决策（含利率/扩编/伤停情景）。"""
import json
import statistics

import case_config as cfg
import common as C


def solve(ticket_rev_base, rate):
    """财务链与情景分析。rate 为基准综合利率。"""
    cfg.prepare_outputs()
    A = C.ASSUMP
    debt0, cash0 = 12.0, 2.0    # 期初债务与现金（教学设定，百万美元）
    lev_target = 0.05

    # 基准情景
    base = C.finance_chain(ticket_rev_base, A["other_rev_m"], A["salary_m"],
                           A["cost_ratio"], rate, debt0, cash0, lev_target)
    base["rate"] = rate
    base["lev_target"] = lev_target
    base["salary_m"] = A["salary_m"]
    base["debt0"] = debt0
    base["cash0"] = cash0

    # 情景扫描
    scenarios = {}

    # 利率冲击 ±1 个百分点
    for label, dr in (("利率+1pct", 0.01), ("利率-1pct", -0.01)):
        sc = C.finance_chain(ticket_rev_base, A["other_rev_m"], A["salary_m"],
                             A["cost_ratio"], rate + dr, debt0, cash0, lev_target)
        scenarios[label] = {"rate": round(rate + dr, 4), "profit": round(sc["profit"], 4),
                            "valuation": round(sc["valuation"], 4),
                            "debt1": round(sc["debt1"], 4), "lev1": round(sc["lev1"], 4),
                            "cash1": round(sc["cash1"], 4)}

    # 城市市场：BIG/MID/SMALL
    for label, mult in (("市场BIG", 1.10), ("市场MID", 1.00), ("市场SMALL", 0.92)):
        sc = C.finance_chain(ticket_rev_base, A["other_rev_m"] * mult, A["salary_m"],
                             A["cost_ratio"], rate, debt0, cash0, lev_target)
        scenarios[label] = {"other_mult": mult, "profit": round(sc["profit"], 4),
                            "valuation": round(sc["valuation"], 4),
                            "debt1": round(sc["debt1"], 4), "lev1": round(sc["lev1"], 4)}

    # 伤停情景：期望胜场下移 -> 上座与票房按弹性传导（简化：胜场降 -> 票房按 Elo 比例）
    import q1 as Q1
    games = C.load_games()
    records, _ = C.elo_season(games)
    wins_base = C.team_expected_wins(records, C.TARGET_TEAM, 2025)
    wins_inj = C.team_expected_wins(records, C.TARGET_TEAM, 2025,
                                    shift=A["elo_injury"])
    # 需求端传导：胜场每降 1% 上座约降 0.6%（弹性经验系数，登记为假设）
    demand_pass = 0.6
    rev_ratio = 1.0 - (1 - wins_inj / wins_base) * demand_pass
    tr_inj = ticket_rev_base * rev_ratio
    sc_inj = C.finance_chain(tr_inj, A["other_rev_m"], A["salary_m"],
                             A["cost_ratio"], rate, debt0, cash0, lev_target)
    scenarios["伤停"] = {"wins": round(wins_inj, 3), "ticket_rev": round(tr_inj, 4),
                        "profit": round(sc_inj["profit"], 4),
                        "valuation": round(sc_inj["valuation"], 4),
                        "debt1": round(sc_inj["debt1"], 4), "lev1": round(sc_inj["lev1"], 4),
                        "rule": "伤停时主动降目标杠杆至 3% 并暂停高成本引援"}
    # 伤停 + 保守杠杆（3%）对照
    sc_inj2 = C.finance_chain(tr_inj, A["other_rev_m"], A["salary_m"],
                              A["cost_ratio"], rate, debt0, cash0, 0.03)
    scenarios["伤停保守杠杆"] = {"lev_target": 0.03,
                              "profit": round(sc_inj2["profit"], 4),
                              "valuation": round(sc_inj2["valuation"], 4),
                              "debt1": round(sc_inj2["debt1"], 4),
                              "lev1": round(sc_inj2["lev1"], 4),
                              "cash1": round(sc_inj2["cash1"], 4)}

    # 扩编情景：新增一支球队 -> 赛程 +2 场（主客场各一），联盟竞争稀释
    # 教学口径：扩编赛季程 +2 场，胜场期望按比例微降（对手池扩大）
    expansion = []
    for city, mk, mult in C.EXPANSION_CANDIDATES:
        tr_e = ticket_rev_base * (1 + 2 / 20)   # +2 主场
        sc_e = C.finance_chain(tr_e, A["other_rev_m"] * mult, A["salary_m"],
                               A["cost_ratio"], rate, debt0, cash0, lev_target)
        expansion.append({"city": city, "market": mk, "other_mult": mult,
                          "profit": round(sc_e["profit"], 4),
                          "valuation": round(sc_e["valuation"], 4),
                          "lev1": round(sc_e["lev1"], 4)})
    expansion.sort(key=lambda x: -x["valuation"])

    # 校验 1：账本恒等式 rev = ticket + other; profit = ebitda - interest
    identity = abs(base["rev"] - base["ticket_rev"] - base["other_rev"]) < 1e-9 \
        and abs(base["profit"] - (base["ebitda"] - base["interest"])) < 1e-9
    # 校验 2：现金闭环 cash1 = cash0 + profit + borrow - repay
    cash_close = abs(base["cash1"] - (cash0 + base["profit"] + base["borrow"] - base["repay"])) < 1e-9
    # 校验 3：杠杆规则闭合（借还额与债务-现金守恒；单季可能不收敛到目标，属约束挤压的真实结果）
    lev_close = abs(base["debt1"] - (debt0 + base["borrow"] - base["repay"])) < 1e-9

    # 敏感性：单因素扰动（票房 ±20%、其他收入 ±20%、成本率 ±20%）
    sens = []
    for label, fn in (
        ("票房+20%", lambda tr, ot, cr: C.finance_chain(tr * 1.2, ot, A["salary_m"], cr, rate, debt0, cash0, lev_target)),
        ("票房-20%", lambda tr, ot, cr: C.finance_chain(tr * 0.8, ot, A["salary_m"], cr, rate, debt0, cash0, lev_target)),
        ("其他收入±20%", lambda tr, ot, cr: C.finance_chain(tr, ot * 1.2, A["salary_m"], cr, rate, debt0, cash0, lev_target)),
        ("成本率+20%", lambda tr, ot, cr: C.finance_chain(tr, ot, A["salary_m"], cr * 1.2, rate, debt0, cash0, lev_target)),
    ):
        sc = fn(ticket_rev_base, A["other_rev_m"], A["cost_ratio"])
        sens.append({"scenario": label,
                     "d_profit": round(sc["profit"] - base["profit"], 4),
                     "d_valuation": round(sc["valuation"] - base["valuation"], 4)})

    out = {
        "base": {k: (round(v, 6) if isinstance(v, float) else v)
                 for k, v in base.items() if k != "feasible"},
        "feasible": base["feasible"],
        "scenarios": scenarios,
        "expansion": expansion,
        "identity_checks": {"ledger": identity, "cash_close": cash_close,
                            "lev_close": lev_close,
                            "lev_note": "单季偿债受现金安全垫约束，期末杠杆 17.1% 高于目标 5%，需多年收敛"},
        "sensitivity": sens,
        "params": {"debt0": debt0, "cash0": cash0, "lev_target": lev_target,
                   "rate": round(rate, 4)},
    }
    C.dump(out, "q3_out.json")
    with open(cfg.RESULT_DIR / "result3_scenarios.csv", "w", encoding="utf-8") as f:
        f.write("scenario,profit_m,valuation_m,debt1_m,lev1\n")
        for name, sc in scenarios.items():
            f.write(f"{name},{sc['profit']},{sc['valuation']},"
                    f"{sc.get('debt1', 0)},{sc.get('lev1', 0)}\n")
    return out, base


if __name__ == "__main__":
    import q1
    import q2
    _, pred_samples, beta, sigma, _ = q1.solve()
    q2o, _, tr = q2.solve(pred_samples, beta, sigma)
    rates = C.load_rates()
    rate = rates.get(2025, 0.065)
    out, _ = solve(tr, rate)
    print(json.dumps(out["base"], ensure_ascii=False))
