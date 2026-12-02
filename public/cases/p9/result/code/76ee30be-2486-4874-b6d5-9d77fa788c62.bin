# -*- coding: utf-8 -*-
"""问题二：动态票价与票房收入模型（附加经营决策：分段调价 + 价格弹性）。"""
import json
import math
import statistics

import case_config as cfg
import common as C


def solve(pred_samples, beta, sigma):
    """票房与票价层：分段调价、弹性情景、逐场明细。"""
    cfg.prepare_outputs()
    A = C.ASSUMP
    # 基准（无弹性）：逐场调价与上座
    rows = []
    for s in pred_samples:
        occ0 = min(C.predict_attendance(beta, sigma, s) / s["cap"], 1.0)
        pm = C.tier_rate(occ0)
        occ_e = C.attendance_with_elasticity(occ0, pm)
        att_e = min(occ_e * s["cap"], s["cap"])
        price = C.game_price(occ0)
        rev = att_e * price / 1e6
        rows.append({"date": str(s["date"]), "opp": s["away"], "cap": s["cap"],
                     "occ0": round(occ0, 4), "price_mult": pm,
                     "price": round(price, 2), "occ_e": round(occ_e, 4),
                     "att": round(att_e), "rev_m": round(rev, 4)})
    ticket_rev_base = sum(r["rev_m"] for r in rows)

    # 弹性情景扫描：epsilon in {0, 0.25, 0.45}
    eps_scan = []
    for eps in (0.0, 0.25, 0.45):
        tr = C.ticket_revenue([(r["occ0"], r["cap"]) for r in rows], eps)
        eps_scan.append({"eps": eps, "ticket_rev_m": round(tr, 4)})

    # 灵敏度：调价档位整体 ±10%
    sens = []
    for label, mult in (("提价档+10%", 1.10), ("提价档-10%", 0.90)):
        old = (A["tier_high"], A["tier_mid"], A["tier_low"])
        A["tier_high"] = old[0] * mult
        A["tier_mid"] = old[1] * mult
        A["tier_low"] = old[2] * mult
        tr = C.ticket_revenue([(r["occ0"], r["cap"]) for r in rows])
        sens.append({"scenario": label, "ticket_rev_m": round(tr, 4)})
        A["tier_high"], A["tier_mid"], A["tier_low"] = old
    # 固定价对照（全部 ×1.0，无调价）
    tr_fixed = sum(min(r["occ0"] * r["cap"], r["cap"]) * (A["price_floor"] * A["k0"])
                   for r in rows) / 1e6
    sens.append({"scenario": "固定票价", "ticket_rev_m": round(tr_fixed, 4)})

    # 校验：调价档位计数与提价场次比例
    n_high = sum(1 for r in rows if r["price_mult"] > 1.0)
    n_low = sum(1 for r in rows if r["price_mult"] < 1.0)

    # 需求预测分布直方（供图）
    occs = [r["occ0"] for r in rows]
    hist = {"bins": [0.2, 0.4, 0.6, 0.8, 0.95, 1.0],
            "counts": [sum(1 for o in occs if lo <= o < hi)
                       for lo, hi in ((0.0, 0.2), (0.2, 0.4), (0.4, 0.6),
                                      (0.6, 0.8), (0.8, 0.95), (0.95, 1.01))]}

    out = {
        "pricing": {
            "n_games": len(rows),
            "ticket_rev_base_m": round(ticket_rev_base, 6),
            "avg_price": round(statistics.mean(r["price"] for r in rows), 2),
            "avg_occ": round(statistics.mean(r["occ0"] for r in rows), 4),
            "n_raise": n_high, "n_lower": n_low, "n_flat": len(rows) - n_high - n_low,
            "price_floor": A["price_floor"], "k0": A["k0"],
            "tiers": {"high": A["tier_high"], "mid": A["tier_mid"], "low": A["tier_low"]},
        },
        "eps_scan": eps_scan,
        "sens": sens,
        "hist": hist,
    }
    C.dump(out, "q2_out.json")
    with open(cfg.RESULT_DIR / "result2_tickets.csv", "w", encoding="utf-8") as f:
        f.write("date,opp,cap,occ0,price_mult,price,occ_e,att,rev_m\n")
        for r in rows:
            f.write(f"{r['date']},{r['opp']},{r['cap']},{r['occ0']},{r['price_mult']},"
                    f"{r['price']},{r['occ_e']},{r['att']},{r['rev_m']}\n")
    return out, rows, ticket_rev_base


if __name__ == "__main__":
    import q1
    _, pred_samples, beta, sigma, _ = q1.solve()
    out, _, _ = solve(pred_samples, beta, sigma)
    print(json.dumps(out["pricing"], ensure_ascii=False))
