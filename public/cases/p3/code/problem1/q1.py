"""问题 1：电价、负载、光伏预测均按典型日重复的单日确定性调度。"""

from __future__ import annotations

import json

import numpy as np

import case_config as cfg
import common as cm
import writers


SPEC_T = [60, 72, 84, 96, 108, 120]  # 10:00, 12:00, ..., 20:00 -starting intervals


def solve() -> dict:
    data = cm.read_typical_day()
    price = data["price"]
    load = data["load_kw"] * cfg.DELTA_T
    pv = data["pv_kw"] * cfg.DELTA_T

    res = cm.solve_day(price, load, pv, cfg.SOC_INIT, terminal_eq=cfg.SOC_INIT)
    if not res["success"]:
        raise RuntimeError(f"问题1 LP 求解失败: {res['message']}")

    b, c, d, s = res["b"], res["c"], res["d"], res["s"]
    baseline_cost = float(np.dot(price, np.maximum(load - pv, 0.0)))
    baseline_kwh = float(np.maximum(load - pv, 0.0).sum())

    out = {
        "success": True,
        "total_buy_kwh": float(b.sum()),
        "total_cost_yuan": float(res["buy_cost"]),
        "no_storage_buy_kwh": baseline_kwh,
        "no_storage_cost_yuan": baseline_cost,
        "saving_yuan": baseline_cost - res["buy_cost"],
        "saving_pct": 100.0 * (baseline_cost - res["buy_cost"]) / baseline_cost,
        "soc_0": cfg.SOC_INIT,
        "soc_24": float(s[-1]),
        "charge_kwh": float(c.sum()),
        "discharge_kwh": float(d.sum()),
        "specified_buy": {f"{h:02d}:00-{h+1:02d}:00"[:11]: float(b[t]) for h, t in zip([10, 12, 14, 16, 18, 20], SPEC_T)},
        "specified_buy_detail": [
            {"time": f"{h:02d}:00-{h:02d}:10", "buy_kwh": float(b[t]), "price": float(price[t])}
            for h, t in zip([10, 12, 14, 16, 18, 20], SPEC_T)
        ],
        "charge_blocks_kwh": cm.blocks(c).tolist(),
        "discharge_blocks_kwh": cm.blocks(d).tolist(),
        "soc_min": float(min(cfg.SOC_INIT, *s)),
        "soc_max": float(max(cfg.SOC_INIT, *s)),
    }
    return {"out": out, "price": price, "load": load, "pv": pv,
            "b": b, "c": c, "d": d, "s": s}


def main():
    cfg.RESULT_DIR.mkdir(parents=True, exist_ok=True)
    packed = solve()
    out = packed["out"]
    with open(cfg.RESULT_DIR / "q1.json", "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=2)

    with open(cfg.RESULT_DIR / "q1_intervals.csv", "w", encoding="utf-8-sig") as f:
        f.write("interval,price_yuan_per_kwh,load_kwh,pv_kwh,buy_kwh,charge_kwh,discharge_kwh,soc_end_kwh\n")
        for t in range(cm.T):
            f.write(f"{t+1},{packed['price'][t]:.10f},{packed['load'][t]:.10f},"
                    f"{packed['pv'][t]:.10f},{packed['b'][t]:.10f},{packed['c'][t]:.10f},"
                    f"{packed['d'][t]:.10f},{packed['s'][t]:.10f}\n")

    writers.write_result1(cfg.RESULT_DIR, packed["b"], packed["c"], packed["d"],
                          cfg.SOC_INIT, out["soc_24"])
    print(json.dumps(out, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
