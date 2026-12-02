# -*- coding: utf-8 -*-
"""一键复跑四问。工作目录：本脚本所在目录。"""
import json
import time

import case_config as cfg
import common as C
import q1, q2, q3, q4


def main():
    started = time.time()
    out = {
        "meta": {
            "title": "2026 ICM-D 体育赛事管理",
            "role": "中文教学案例",
            "method_source": "支撑材料/参考资料/D_2608869_Finalist.pdf 的方法结构参照，结果独立复算",
            "runtime_s": 0.0,
        },
        "inputs": {
            "assumptions": C.ASSUMP,
            "target_team": C.TARGET_TEAM,
        },
    }
    q1o, pred_samples, beta, sigma, records = q1.solve()
    out["q1"] = q1o
    q2o, rows, ticket_rev = q2.solve(pred_samples, beta, sigma)
    out["q2"] = q2o
    rates = C.load_rates()
    rate = rates.get(2025, 0.065)
    out["meta"]["rate_2025"] = round(rate, 4)
    q3o, base = q3.solve(ticket_rev, rate)
    out["q3"] = q3o
    base_full = dict(base)
    base_full["wins"] = q1o["elo"]["wins_base"]
    q4o = q4.solve(base_full, pred_samples, beta, sigma, rate)
    out["q4"] = q4o
    out["meta"]["runtime_s"] = round(time.time() - started, 2)

    with open(cfg.RESULT_DIR / "results.json", "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1, default=str)
    print(json.dumps({
        "wins_base": q1o["elo"]["wins_base"],
        "ticket_rev_m": q2o["pricing"]["ticket_rev_base_m"],
        "profit_m": q3o["base"]["profit"],
        "valuation_m": q3o["base"]["valuation"],
        "best_action": q4o["optimize"]["best"]["action"],
        "runtime_s": out["meta"]["runtime_s"],
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()
