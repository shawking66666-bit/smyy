"""问题 3（及问题 4 的滚动调整场景）：四次光伏预报下的滚动重规划。"""

from __future__ import annotations

import json

import numpy as np

import case_config as cfg
import common as cm
import writers


ISSUE_HOURS = [0, 6, 12, 18]
FREEZE_T = [0, 36, 72, 108]  # 每次预报到达时已冻结的时段数
SCENARIO_DAYS = 8


def _error_scenarios(load_f: np.ndarray, pv_f: np.ndarray,
                     load_year: np.ndarray, pv_year: np.ndarray, day_idx: int,
                     dates: list, forecasts: dict):
    """用最近 8 天“实际 - 0:00 预报”的误差构造场景，保持预报基准与当前一致。"""
    idx = np.arange(max(0, day_idx - SCENARIO_DAYS), day_idx)
    if len(idx) == 0:
        return None
    load_s = []
    pv_s = []
    for j in idx:
        prev = dates[j]
        prev_fc = cm.expand_hourly_forecast(forecasts[(prev, 0)], 0)
        load_s.append(load_f + load_year[j] - load_f)
        pv_s.append(pv_f + pv_year[j] - prev_fc)
    return np.array(load_s), np.array(pv_s)


def run_scenario(price_year: np.ndarray, *, name: str, template: str) -> dict:
    typical = cm.read_typical_day()
    load_f = typical["load_kw"] * cfg.DELTA_T
    forecasts = cm.read_forecast()

    dates, load_year = cm.read_year_matrix(cfg.FILE_A2, "小区负载")
    _, pv_year = cm.read_year_matrix(cfg.FILE_A2, "光伏发电实际功率")
    load_year = load_year * cfg.DELTA_T
    pv_year = pv_year * cfg.DELTA_T

    soc = cfg.SOC_INIT
    plan_arrays, adjust_arrays, daily = [], [], []
    emergency_map = {}
    dispatch_rows = []
    ablation_acc = {0: 0.0, 1: 0.0, 2: 0.0, 3: 0.0}
    ablation_emergency = {0: 0.0, 1: 0.0, 2: 0.0, 3: 0.0}

    for day_idx, dt in enumerate(dates):
        p = price_year[day_idx]
        pv_forecasts = [
            cm.expand_hourly_forecast(forecasts[(dt, h)], h) for h in ISSUE_HOURS
        ]
        schedule = None
        penalties = []
        stage_schedules = []
        for stage in range(4):
            pv_f = pv_forecasts[stage]
            if stage == 0:
                fixed = None
            else:
                fixed = np.full(cm.T, np.nan, dtype=float)
                fixed[: FREEZE_T[stage]] = schedule[: FREEZE_T[stage]]
            # 对已冻结时段，pv_f 为 NaN；这些时段 b 已固定，pv 取 0 不影响结果
            pv_for_lp = np.nan_to_num(pv_f, nan=0.0)
            if stage == 0:
                scenarios = _error_scenarios(load_f, pv_f, load_year, pv_year, day_idx,
                                             dates, forecasts)
                if scenarios is not None:
                    res = cm.solve_day_scenarios(p, scenarios[0], scenarios[1], soc,
                                                 terminal_min=cfg.PLAN_TARGET_SOC)
                else:
                    res = cm.solve_day(p, load_f, pv_f, soc,
                                       terminal_min=cfg.PLAN_TARGET_SOC)
            else:
                res = cm.solve_day(
                    p, load_f, pv_for_lp, soc,
                    terminal_min=cfg.PLAN_TARGET_SOC,
                    fixed_b=fixed,
                    penalty_ref=schedule,
                    allow_emergency=True,
                )
            if not res["success"]:
                raise RuntimeError(f"{name} {dt} 第{stage+1}次规划失败: {res['message']}")
            schedule = res["b"].copy()
            stage_schedules.append(schedule)
            if stage > 0:
                penalties.append(float((cfg.ADJUST_PENALTY * p * res["z"]).sum()))
        b0 = stage_schedules[0]
        b_final = stage_schedules[-1]
        adjust_penalty = float(sum(penalties))

        exe = cm.solve_day(p, load_year[day_idx], pv_year[day_idx], soc,
                           fixed_b=b_final, allow_emergency=True)
        if not exe["success"]:
            raise RuntimeError(f"{name} {dt} 执行 LP 失败: {exe['message']}")
        segs = cm.emergency_segments(exe["e"])
        emergency_map[dt] = segs

        # 消融：分别用 0:00、6:00、12:00、18:00 后形成的计划执行，
        # 只改变可用预报时刻，其他输入与成本口径一致。
        cumulative_penalty = 0.0
        for stage in range(4):
            if stage > 0:
                cumulative_penalty += penalties[stage - 1]
            if stage == 3:
                e_run = exe
            else:
                e_run = cm.solve_day(p, load_year[day_idx], pv_year[day_idx], soc,
                                     fixed_b=stage_schedules[stage], allow_emergency=True)
                if not e_run["success"]:
                    raise RuntimeError(f"{name} {dt} 消融执行 LP 失败: {e_run['message']}")
            ablation_acc[stage] += (
                float(np.dot(p, stage_schedules[stage])) + cumulative_penalty
                + e_run["emergency_cost"]
            )
            ablation_emergency[stage] += float(e_run["e"].sum())

        charge_blocks = cm.blocks(exe["c"])
        discharge_blocks = cm.blocks(exe["d"])
        rec = {
            "date": dt.isoformat(),
            "soc0": float(soc),
            "soc24": float(exe["terminal_soc"]),
            "charge_blocks": charge_blocks.tolist(),
            "discharge_blocks": discharge_blocks.tolist(),
            "plan_total": float(b0.sum()),
            "plan_cost": float(np.dot(p, b0)),
            "adjust_total": float(b_final.sum()),
            "adjust_penalty": adjust_penalty,
            "adjust_cost": float(np.dot(p, b_final) + adjust_penalty),
            "emergency_kwh": float(exe["e"].sum()),
            "emergency_cost": float(exe["emergency_cost"]),
            "total_cost": float(np.dot(p, b_final) + adjust_penalty + exe["emergency_cost"]),
        }
        daily.append(rec)
        plan_arrays.append(b0)
        adjust_arrays.append(b_final)
        for t in range(cm.T):
            dispatch_rows.append((dt, t + 1, b0[t], b_final[t], exe["c"][t],
                                  exe["d"][t], exe["e"][t], exe["s"][t]))
        soc = exe["terminal_soc"]

    out_dates = cm.date_range_for_output(dates)
    start = dates.index(out_dates[0])
    out_plan = np.asarray(plan_arrays[start:], dtype=float)
    out_adjust = np.asarray(adjust_arrays[start:], dtype=float)
    out_daily = daily[start:]
    out_emergency = {d: emergency_map[d] for d in out_dates}
    _write_outputs(name, out_dates, out_plan, out_adjust, out_daily,
                   out_emergency, template, dispatch_rows)

    return {
        "name": name,
        "total_plan_cost": float(sum(r["plan_cost"] for r in out_daily)),
        "total_adjust_penalty": float(sum(r["adjust_penalty"] for r in out_daily)),
        "total_adjust_cost": float(sum(r["adjust_cost"] for r in out_daily)),
        "total_emergency_cost": float(sum(r["emergency_cost"] for r in out_daily)),
        "total_cost": float(sum(r["total_cost"] for r in out_daily)),
        "total_plan_kwh": float(out_plan.sum()),
        "total_adjust_kwh": float(out_adjust.sum()),
        "total_emergency_kwh": float(sum(r["emergency_kwh"] for r in out_daily)),
        "days": len(out_daily),
        "soc_at_output_start": out_daily[0]["soc0"],
        "soc_at_output_end": out_daily[-1]["soc24"],
        "specified": _specified(out_dates, out_daily, out_emergency, out_plan, out_adjust),
        "ablation_total_cost": {f"through_{h:02d}": float(v) for h, v in zip(ISSUE_HOURS, ablation_acc.values())},
        "ablation_emergency_kwh": {f"through_{h:02d}": float(v) for h, v in zip(ISSUE_HOURS, ablation_emergency.values())},
        "daily": out_daily,
    }


def _write_outputs(name, dates, plan, adjust, daily, emergency, template, dispatch_rows):
    with open(cfg.RESULT_DIR / f"{name}_plan.csv", "w", encoding="utf-8-sig") as f:
        f.write("date," + ",".join(f"t{t+1}" for t in range(cm.T)) + ",total_kwh,total_cost\n")
        for i, dt in enumerate(dates):
            f.write(dt.isoformat() + "," + ",".join(f"{v:.10f}" for v in plan[i])
                    + f",{daily[i]['plan_total']:.10f},{daily[i]['plan_cost']:.10f}\n")

    with open(cfg.RESULT_DIR / f"{name}_adjust.csv", "w", encoding="utf-8-sig") as f:
        f.write("date," + ",".join(f"t{t+1}" for t in range(cm.T)) + ",total_kwh,total_cost\n")
        for i, dt in enumerate(dates):
            f.write(dt.isoformat() + "," + ",".join(f"{v:.10f}" for v in adjust[i])
                    + f",{daily[i]['adjust_total']:.10f},{daily[i]['adjust_cost']:.10f}\n")

    with open(cfg.RESULT_DIR / f"{name}_daily.csv", "w", encoding="utf-8-sig") as f:
        cols = ["date", "soc0", "soc24", "plan_total", "plan_cost", "adjust_total",
                "adjust_penalty", "adjust_cost", "emergency_kwh", "emergency_cost", "total_cost"]
        cols += [f"charge_b{k+1}" for k in range(6)] + [f"discharge_b{k+1}" for k in range(6)]
        f.write(",".join(cols) + "\n")
        for r in daily:
            vals = [r["date"], r["soc0"], r["soc24"], r["plan_total"], r["plan_cost"],
                    r["adjust_total"], r["adjust_penalty"], r["adjust_cost"],
                    r["emergency_kwh"], r["emergency_cost"], r["total_cost"]]
            vals += r["charge_blocks"] + r["discharge_blocks"]
            f.write(",".join(f"{v:.10f}" if isinstance(v, (int, float)) else str(v) for v in vals) + "\n")

    with open(cfg.RESULT_DIR / f"{name}_emergency.csv", "w", encoding="utf-8-sig") as f:
        f.write("date,start,end,kwh\n")
        for dt in dates:
            for start, end, kwh in emergency.get(dt, []):
                f.write(f"{dt.isoformat()},{start},{end},{kwh:.10f}\n")

    with open(cfg.RESULT_DIR / f"{name}_dispatch.csv", "w", encoding="utf-8-sig") as f:
        f.write("date,t,buy,final_buy,charge,discharge,emergency,soc_end\n")
        wanted = {d.isoformat() for d in dates}
        for row in dispatch_rows:
            if row[0].isoformat() in wanted:
                f.write(row[0].isoformat() + f",{int(row[1])},"
                        + ",".join(f"{v:.10f}" for v in row[2:]) + "\n")

    writers.write_daily_result(cfg.RESULT_DIR, template, dates, plan, daily, emergency,
                               adjust=adjust)


def _specified(dates, daily, emergency, plan, adjust):
    out = {}
    idx = {d: i for i, d in enumerate(dates)}
    for dt in cm.SPECIFIED_DATES:
        if dt not in idx:
            continue
        i = idx[dt]
        out[dt.isoformat()] = {
            "plan_total": daily[i]["plan_total"],
            "plan_cost": daily[i]["plan_cost"],
            "adjust_total": daily[i]["adjust_total"],
            "adjust_penalty": daily[i]["adjust_penalty"],
            "adjust_cost": daily[i]["adjust_cost"],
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

    q3 = run_scenario(price_base, name="q3", template="result3.xlsx")
    q4_3 = run_scenario(price_float, name="q4_3", template="result4-3.xlsx")

    with open(cfg.RESULT_DIR / "q3.json", "w", encoding="utf-8") as f:
        json.dump(q3, f, ensure_ascii=False, indent=2)
    with open(cfg.RESULT_DIR / "q4_3.json", "w", encoding="utf-8") as f:
        json.dump(q4_3, f, ensure_ascii=False, indent=2)

    summary = {k: v for k, v in q3.items() if k != "daily"}
    summary["q4_3"] = {k: v for k, v in q4_3.items() if k != "daily"}
    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
