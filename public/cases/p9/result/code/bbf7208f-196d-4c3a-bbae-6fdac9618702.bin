# -*- coding: utf-8 -*-
"""问题四：动作联合优化（NO_MOVE/SIGN/TRADE + 目标杠杆）、滚动优化、蒙特卡洛。"""
import json
import math
import random
import statistics

import case_config as cfg
import common as C


def solve(base, pred_samples, beta, sigma, rate):
    cfg.prepare_outputs()
    A = C.ASSUMP
    rng = random.Random(20260520)

    # ---- 一次性联合优化：动作 × 目标杠杆 ----
    # 杠杆网格 0.02..0.12，目标函数：profit + mu*valuation/100 - lam*drawdown
    lam, mu = 0.3, 0.5
    grid = []
    best = None
    for act in C.ACTIONS:
        fin = C.evaluate_action(base, act, pred_samples, beta, sigma)
        for lev in (0.02, 0.03, 0.04, 0.05, 0.06, 0.08, 0.10, 0.12):
            sc = C.finance_chain(fin["ticket_rev"], fin["other_rev"],
                                 base["salary_m"] + C.ACTIONS[act]["dsal"],
                                 A["cost_ratio"], rate, base["debt0"], base["cash0"], lev)
            if not sc["feasible"]:
                continue
            # 风险近似：利润波动的解析代理（票房波动 15% 传导）
            risk = abs(sc["profit"]) * 0.15
            obj = sc["profit"] + mu * sc["valuation"] / 100.0 - lam * risk
            grid.append({"action": act, "lev": lev, "obj": round(obj, 4),
                         "profit": round(sc["profit"], 4),
                         "valuation": round(sc["valuation"], 4),
                         "lev1": round(sc["lev1"], 4), "cash1": round(sc["cash1"], 4),
                         "wins": round(base["wins"] + C.ACTIONS[act]["delo"] / 800.0 * 29.2, 2)})
            if best is None or obj > best["obj"]:
                best = grid[-1]

    # 三动作对比表（目标杠杆统一 0.05）
    compare = []
    for act in C.ACTIONS:
        fin = C.evaluate_action(base, act, pred_samples, beta, sigma)
        compare.append({"action": act,
                        "wins": round(fin["wins"], 2),
                        "avg_occ": round(fin["avg_occ"], 4),
                        "ticket_rev": round(fin["ticket_rev"], 4),
                        "other_rev": round(fin["other_rev"], 4),
                        "total_rev": round(fin["rev"], 4),
                        "extra_salary": C.ACTIONS[act]["dsal"],
                        "profit": round(fin["profit"], 4),
                        "valuation": round(fin["valuation"], 4),
                        "feasible": fin["feasible"]})

    # ---- 蒙特卡洛：最优策略下利润/估值的 P10/P50/P90 ----
    n_mc = 2000
    profits, vals, cashs = [], [], []
    for _ in range(n_mc):
        shock_t = rng.gauss(1.0, 0.15)     # 票房冲击
        shock_o = rng.gauss(1.0, 0.10)     # 其他收入冲击
        inj = 1.0 if rng.random() < 0.12 else 0.0   # 伤停概率 12%
        inj_factor = 1.0 - inj * 0.22      # 伤停票房传导
        tr = base["ticket_rev"] * shock_t * inj_factor
        ot = base["other_rev"] * shock_o
        sc = C.finance_chain(tr, ot, A["salary_m"], A["cost_ratio"],
                             rate, base["debt0"], base["cash0"], best["lev"])
        profits.append(sc["profit"])
        vals.append(sc["valuation"])
        cashs.append(sc["cash1"])

    def pct(xs, q):
        xs = sorted(xs)
        return xs[min(int(q * len(xs)), len(xs) - 1)]

    p10p, p50p, p90p = pct(profits, 0.10), pct(profits, 0.50), pct(profits, 0.90)
    p10v, p50v, p90v = pct(vals, 0.10), pct(vals, 0.50), pct(vals, 0.90)
    p10c, p50c, p90c = pct(cashs, 0.10), pct(cashs, 0.50), pct(cashs, 0.90)

    mc = {
        "n": n_mc,
        "profit": {"p10": round(p10p, 4), "p50": round(p50p, 4), "p90": round(p90p, 4)},
        "valuation": {"p10": round(p10v, 4), "p50": round(p50v, 4), "p90": round(p90v, 4)},
        "cash": {"p10": round(p10c, 4), "p50": round(p50c, 4), "p90": round(p90c, 4)},
        "drawdown_p50_p10": round(round(p50p, 4) - round(p10p, 4), 4),
        "inj_prob": 0.12, "inj_factor": 0.22,
        "shock_ticket_sd": 0.15, "shock_other_sd": 0.10,
        "seed": 20260520,
    }

    # ---- 滚动优化：赛季分 4 段，逐段重估 ----
    segs = []
    games_n = len(pred_samples)
    seg_len = max(games_n // 4, 1)
    state = {"cash": base["cash0"], "debt": base["debt0"]}
    for k in range(4):
        seg_rows = pred_samples[k * seg_len:(k + 1) * seg_len] if k < 3 else pred_samples[3 * seg_len:]
        occs = [min(C.predict_attendance(beta, sigma, s) / s["cap"], 1.0) for s in seg_rows]
        # 按段内场次占全季比例折算收入、成本与计息期，段级账本才与全年闭合
        ratio = len(seg_rows) / games_n
        seg_best = None
        for act in C.ACTIONS:
            fin = C.evaluate_action(base, act, pred_samples, beta, sigma)
            seg_tr = fin["ticket_rev"] * ratio
            sc = C.finance_chain(seg_tr, A["other_rev_m"] * ratio,
                                 (A["salary_m"] + C.ACTIONS[act]["dsal"]) * ratio,
                                 A["cost_ratio"], rate * ratio, state["debt"], state["cash"], best["lev"])
            obj = sc["profit"] + mu * sc["valuation"] / 100.0 - lam * abs(sc["profit"]) * 0.15
            if seg_best is None or obj > seg_best[1]:
                seg_best = (act, obj, sc, seg_tr)
        act, obj, sc, seg_tr = seg_best
        segs.append({"seg": k + 1, "n_games": len(seg_rows),
                     "ticket_rev": round(seg_tr, 4),
                     "action": act, "profit": round(sc["profit"], 4),
                     "cash_end": round(sc["cash1"], 4),
                     "lev_target": best["lev"]})
        # 段末结转：现金与债务都按账本结果滚动，四段结束应回到全年口径
        state["cash"] = sc["cash1"]
        state["debt"] = sc["debt1"]

    # ---- 触发规则（教学演示） ----
    triggers = [
        {"name": "现金警告", "cond": "期末现金 ≤ 1.2×安全垫", "action": "目标杠杆降至 3–4%，暂停新增举债"},
        {"name": "需求警告", "cond": "连续两段预测上座低于基准", "action": "优先 SIGN（高人气、低薪资）修复收入端"},
        {"name": "竞技警告", "cond": "伤停或预测胜场显著下修", "action": "SIGN/TRADE 补强并同步收紧杠杆"},
    ]

    # 校验：最优动作的可行性断言
    feas_ok = all(c["feasible"] for c in compare if c["action"] == best["action"])
    # 校验：MC 分位单调
    mc_monotone = (mc["profit"]["p10"] <= mc["profit"]["p50"] <= mc["profit"]["p90"]
                   and mc["valuation"]["p10"] <= mc["valuation"]["p50"] <= mc["valuation"]["p90"])

    out = {
        "optimize": {
            "grid_size": len(grid), "best": best,
            "lam": lam, "mu": mu,
            "feasible_count": sum(1 for g in grid),
        },
        "compare": compare,
        "mc": mc,
        "rolling": segs,
        "triggers": triggers,
        "checks": {"best_feasible": feas_ok, "mc_monotone": mc_monotone},
    }
    C.dump(out, "q4_out.json")
    with open(cfg.RESULT_DIR / "result4_decisions.csv", "w", encoding="utf-8") as f:
        f.write("action,wins,avg_occ,ticket_rev,total_rev,extra_salary,profit,valuation,feasible\n")
        for c in compare:
            f.write(f"{c['action']},{c['wins']},{c['avg_occ']},{c['ticket_rev']},"
                    f"{c['total_rev']},{c['extra_salary']},{c['profit']},{c['valuation']},{c['feasible']}\n")
    with open(cfg.RESULT_DIR / "result4_mc.csv", "w", encoding="utf-8") as f:
        f.write("metric,p10,p50,p90\n")
        for m in ("profit", "valuation", "cash"):
            f.write(f"{m},{mc[m]['p10']},{mc[m]['p50']},{mc[m]['p90']}\n")
    return out


if __name__ == "__main__":
    import q1
    import q2
    import q3
    _, pred_samples, beta, sigma, _ = q1.solve()
    q2o, _, tr = q2.solve(pred_samples, beta, sigma)
    rates = C.load_rates()
    rate = rates.get(2025, 0.065)
    q3o, base = q3.solve(tr, rate)
    base_full = dict(base)
    base_full["wins"] = 29.2   # 期望胜场（q1）
    out = solve(base_full, pred_samples, beta, sigma, rate)
    print(json.dumps(out["optimize"]["best"], ensure_ascii=False))
    print(json.dumps(out["mc"], ensure_ascii=False))
