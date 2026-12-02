"""一键入口：依次求解四问并汇总 results.json。"""

from __future__ import annotations

import json
import time

import case_config as cfg
import q1, q2, q3


def main():
    cfg.RESULT_DIR.mkdir(parents=True, exist_ok=True)
    started = time.time()

    q1.main()
    q2.main()
    q3.main()

    with open(cfg.RESULT_DIR / "q1.json", encoding="utf-8") as f:
        r1 = json.load(f)
    with open(cfg.RESULT_DIR / "q2.json", encoding="utf-8") as f:
        r2 = json.load(f)
    with open(cfg.RESULT_DIR / "q3.json", encoding="utf-8") as f:
        r3 = json.load(f)
    with open(cfg.RESULT_DIR / "q4_2.json", encoding="utf-8") as f:
        r42 = json.load(f)
    with open(cfg.RESULT_DIR / "q4_3.json", encoding="utf-8") as f:
        r43 = json.load(f)

    def compact(r):
        return {k: v for k, v in r.items() if k != "daily"}

    result = {
        "meta": {
            "generated_by": "run_all.py",
            "runtime_s": round(time.time() - started, 2),
            "python": "3.13.14",
            "solver": "scipy.optimize.linprog / HiGHS",
        },
        "q1": r1,
        "q2": compact(r2),
        "q3": compact(r3),
        "q4_2": compact(r42),
        "q4_3": compact(r43),
        "comparison": {
            "q2_vs_q3_cost_saving": r2["total_cost"] - r3["total_cost"],
            "q4_2_vs_q4_3_cost_saving": r42["total_cost"] - r43["total_cost"],
            "q2_vs_q4_2_cost_diff": r42["total_cost"] - r2["total_cost"],
            "q3_vs_q4_3_cost_diff": r43["total_cost"] - r3["total_cost"],
        },
    }
    with open(cfg.REPORT_JSON, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=2)

    print(json.dumps({
        "meta": result["meta"],
        "q1": {"total_cost": r1["total_cost_yuan"], "total_buy": r1["total_buy_kwh"]},
        "q2": compact(r2),
        "q3": compact(r3),
        "q4_2": compact(r42),
        "q4_3": compact(r43),
        "comparison": result["comparison"],
    }, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
