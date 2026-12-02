"""问题 2（及问题 4 的无调整对照）：逐日滚动计划 + 实时紧急补购。"""

from __future__ import annotations

import json
from datetime import datetime

import numpy as np

import case_config as cfg
import common as cm
import writers


SCENARIO_DAYS = 8  # 日前计划使用的历史误差场景数（ causal，只用决策日之前的数据）


def build_scenarios(load_forecast: np.ndarray, pv_forecast: np.ndarray,
                    load_year: np.ndarray, pv_year: np.ndarray, day_idx: int):
    """用最近 SCENARIO_DAYS 天相对典型日的偏差构成等概率误差场景。"""
    idx = np.arange(max(0, day_idx - SCENARIO_DAYS), day_idx)
    if len(idx) == 0:
        return None
    load_s = np.array([load_forecast + load_year[j] - load_forecast for j in idx])
    pv_s = np.array([pv_forecast + pv_year[j] - pv_forecast for j in idx])
    return load_s, pv_s


def run_scenario(price_year: np.ndarray, *, name: str, template: str) -> dict:
    """逐日求解单一场景。

    price_year: (365,144) 元/kWh。计划阶段只用典型日负载/光伏预测，
    执行阶段使用附件 2 的实际负载/光伏；储能 SOC 跨日连续传递。
    """
    typical = cm.read_typical_day()
    load_f = typical["load_kw"] * cfg.DELTA_T
    pv_f = typical["pv_kw"] * cfg.DELTA_T
    dates, load_year = cm.read_year_matrix(cfg.FILE_A2, "小区负载")
    _, pv_year = cm.read_year_matrix(cfg.FILE_A2, "光伏发电实际功率")
    load_year = load_year * cfg.DELTA_T
    pv_year = pv_year * cfg.DELTA_T

    soc = cfg.SOC_INIT
    plan_rows, dispatch_rows, daily = [], [], []
    emergency_map = {}
    plan_arrays, adjust_placeholder = [], None

    for day_idx, dt in enumerate(dates):
        p = price_year[day_idx]
        scenarios = build_scenarios(load_f, pv_f, load_year, pv_year, day_idx)
        if scenarios is None:
            plan = cm.solve_day(p, load_f, pv_f, soc, terminal_min=cfg.PLAN_TARGET_SOC)
        else:
            plan = cm.solve_day_scenarios(p, scenarios[0], scenarios[1], soc,
                                          terminal_min=cfg.PLAN_TARGET_SOC)
        if not plan["success"]:
            raise RuntimeError(f"{name} {dt} 计划 LP 失败: {plan['message']}")
        exe = cm.solve_day(p, load_year[day_idx], pv_year[day_idx], soc,
                           fixed_b=plan["b"], allow_emergency=True)
        if not exe["success"]:
            raise RuntimeError(f"{name} {dt} 执行 LP 失败: {exe['message']}")

        segs = cm.emergency_segments(exe["e"])
        emergency_map[dt] = segs
        charge_blocks = cm.blocks(exe["c"])
        discharge_blocks = cm.blocks(exe["d"])
        rec = {
            "date": dt.isoformat(),
            "soc0": float(soc),
            "soc24": float(exe["terminal_soc"]),
            "charge_blocks": charge_blocks.tolist(),
            "discharge_blocks": discharge_blocks.tolist(),
            "plan_total": float(plan["b"].sum()),
            "plan_cost": float(plan["buy_cost"]),
            "emergency_kwh": float(exe["e"].sum()),
            "emergency_cost": float(exe["emergency_cost"]),
            "total_cost": float(plan["buy_cost"] + exe["emergency_cost"]),
        }
        daily.append(rec)
        plan_rows.append((dt, plan["b"], rec))
        for t in range(cm.T):
            dispatch_rows.append((dt, t, plan["b"][t], exe["c"][t], exe["d"][t],
                                  exe["e"][t], exe["s"][t]))
        plan_arrays.append(plan["b"])
        soc = exe["terminal_soc"]

    out_dates = cm.date_range_for_output(dates)
    start = dates.index(out_dates[0])
    out_plan = np.asarray(plan_arrays[start:], dtype=float)
    out_daily = daily[start:]
    out_emergency = {d: emergency_map[d] for d in out_dates}

    _write_outputs(name, out_dates, out_plan, out_daily, out_emergency, template, dispatch_rows)

    return {
        "name": name,
        "total_plan_cost": float(sum(r["plan_cost"] for r in out_daily)),
        "total_emergency_cost": float(sum(r["emergency_cost"] for r in out_daily)),
        "total_cost": float(sum(r["total_cost"] for r in out_daily)),
        "total_plan_kwh": float(out_plan.sum()),
        "total_emergency_kwh": float(sum(r["emergency_kwh"] for r in out_daily)),
        "days": len(out_daily),
        "soc_at_output_start": out_daily[0]["soc0"],
        "soc_at_output_end": out_daily[-1]["soc24"],
        "specified": _specified(out_dates, out_daily, out_emergency, out_plan),
        "daily": out_daily,
    }


def _write_outputs(name, dates, plan, daily, emergency, template, dispatch_rows):
    with open(cfg.RESULT_DIR / f"{name}_plan.csv", "w", encoding="utf-8-sig") as f:
        f.write("date," + ",".join(f"t{t+1}" for t in range(cm.T)) + ",total_kwh,total_cost\n")
        for i, dt in enumerate(dates):
            f.write(dt.isoformat() + "," + ",".join(f"{v:.10f}" for v in plan[i])
                    + f",{daily[i]['plan_total']:.10f},{daily[i]['plan_cost']:.10f}\n")

    with open(cfg.RESULT_DIR / f"{name}_daily.csv", "w", encoding="utf-8-sig") as f:
        cols = ["date", "soc0", "soc24", "plan_total", "plan_cost", "emergency_kwh",
                "emergency_cost", "total_cost"] + [f"charge_b{k+1}" for k in range(6)] + [
                f"discharge_b{k+1}" for k in range(6)]
        f.write(",".join(cols) + "\n")
        for r in daily:
            vals = [r["date"], r["soc0"], r["soc24"], r["plan_total"], r["plan_cost"],
                    r["emergency_kwh"], r["emergency_cost"], r["total_cost"]]
            vals += r["charge_blocks"] + r["discharge_blocks"]
            f.write(",".join(f"{v:.10f}" if isinstance(v, (int, float)) else str(v) for v in vals) + "\n")

    with open(cfg.RESULT_DIR / f"{name}_emergency.csv", "w", encoding="utf-8-sig") as f:
        f.write("date,start,end,kwh\n")
        for dt in dates:
            for start, end, kwh in emergency.get(dt, []):
                f.write(f"{dt.isoformat()},{start},{end},{kwh:.10f}\n")

    with open(cfg.RESULT_DIR / f"{name}_dispatch.csv", "w", encoding="utf-8-sig") as f:
        f.write("date,t,buy,charge,discharge,emergency,soc_end\n")
        wanted = {d.isoformat() for d in dates}
        for dt, t, b, c, d, e, s in dispatch_rows:
            if dt.isoformat() in wanted:
                f.write(f"{dt.isoformat()},{t+1},{b:.10f},{c:.10f},{d:.10f},{e:.10f},{s:.10f}\n")

    writers.write_daily_result(cfg.RESULT_DIR, template, dates, plan, daily, emergency)


def _specified(dates, daily, emergency, plan):
    out = {}
    idx = {d: i for i, d in enumerate(dates)}
    for dt in cm.SPECIFIED_DATES:
        if dt not in idx:
            continue
        i = idx[dt]
        out[dt.isoformat()] = {
            "plan_total": daily[i]["plan_total"],
            "plan_cost": daily[i]["plan_cost"],
            "emergency_kwh": daily[i]["emergency_kwh"],
            "emergency_cost": daily[i]["emergency_cost"],
            "emergency_segments": emergency.get(dt, []),
            "charge_blocks": daily[i]["charge_blocks"],
            "discharge_blocks": daily[i]["discharge_blocks"],
            "soc0": daily[i]["soc0"],
            "soc24": daily[i]["soc24"],
            "buy_at_specified": {
                f"{h:02d}:00-{h:02d}:10": float(plan[i][h * 6])
                for h in [10, 12, 14, 16, 18, 20]
            },
        }
    return out


def main():
    cfg.RESULT_DIR.mkdir(parents=True, exist_ok=True)
    typical = cm.read_typical_day()
    price_base = np.tile(typical["price"], (365, 1))
    _, price_float = cm.read_year_matrix(cfg.FILE_A4, "Sheet1")

    q2 = run_scenario(price_base, name="q2", template="result2.xlsx")
    q4_2 = run_scenario(price_float, name="q4_2", template="result4-2.xlsx")

    with open(cfg.RESULT_DIR / "q2.json", "w", encoding="utf-8") as f:
        json.dump(q2, f, ensure_ascii=False, indent=2)
    with open(cfg.RESULT_DIR / "q4_2.json", "w", encoding="utf-8") as f:
        json.dump(q4_2, f, ensure_ascii=False, indent=2)

    summary = {k: v for k, v in q2.items() if k != "daily"}
    summary["q4_2"] = {k: v for k, v in q4_2.items() if k != "daily"}
    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
