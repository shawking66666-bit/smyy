#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""问题一：Sungrove 既有教学楼动态遮阳改造。

方法：逐时太阳几何 + 围护入射 + 几何遮挡/材料透射/百叶耦合；
四个朝向分别做全因子枚举与非支配筛选，取归一化膝点。
"""
import itertools
import math

import common as C


SITE = "Sungrove"


def prepare_orientation(orientation):
    """预计算与决策变量无关的逐时天文/气象量。"""
    az = C.BUILDING["facade_azimuth_deg"][orientation]
    rows = []
    for sample in C.hourly_samples(SITE):
        irr, cos_inc, dni, dhi = C.surface_irradiance(sample["lat"], sample["n"], sample["hour"], az)
        alt, sun_az, _, _, _ = C.solar_angles(sample["lat"], sample["n"], sample["hour"])
        rows.append({
            **sample,
            "az": az,
            "irradiance": irr,
            "cos_inc": cos_inc,
            "dni": dni,
            "dhi": dhi,
            "altitude": alt,
            "sun_azimuth": sun_az,
        })
    return rows


def evaluate_candidate(rows, orientation, overhang, fin, transmittance, tilt):
    """一个设计方案的学年指标。"""
    cooling = heating = daylight = 0.0
    ugr_peak = 0.0
    area = C.window_area(orientation)
    ua = C.envelope_ua(orientation, transmittance)
    vent_ua = (C.PHYS["ventilation_ach"] * C.BUILDING["floor_area_m2"]
               * C.PHYS["air_heat_capacity_j_m3k"] / 3600.0 / len(C.ORIENTATIONS))
    low, high = C.PHYS["daylight_lux_range"]
    for row in rows:
        geo, _, _ = C.geometric_shade(
            row["altitude"], row["sun_azimuth"], row["az"], overhang, fin
        )
        shgc = C.effective_shgc(geo, transmittance, tilt)
        solar = row["irradiance"] * shgc * area
        internal = C.PHYS["internal_gain_w_m2"] * C.BUILDING["floor_area_m2"] * 0.25
        conduction = (ua + vent_ua) * (row["outdoor_c"] - 22.0)
        net = solar + internal + conduction
        hours = row["weight_hours"]
        if row["outdoor_c"] >= 22.0 and net > 0:
            cooling += net * hours / 1000.0
        elif row["outdoor_c"] < 18.0 and net < 0:
            heating += -net * hours / 1000.0
        lux = C.daylight_lux(row["irradiance"], shgc)
        if low <= lux <= high:
            daylight += hours
        if row["irradiance"] > 0:
            ugr_peak = max(ugr_peak, C.ugr_proxy(row["irradiance"], shgc))
    return {
        "cooling_thermal_kwh": cooling,
        "cooling_electric_kwh": C.cooling_electric_kwh(cooling),
        "heating_thermal_kwh": heating,
        "heating_fuel_kwh": C.heating_fuel_kwh(heating),
        "daylight_hours": daylight,
        "ugr_peak": ugr_peak,
    }


def winter_sun_hours(rows, orientation, overhang, fin, transmittance):
    """冬至代表日：窗面仍有直射进入的小时数。"""
    az = C.BUILDING["facade_azimuth_deg"][orientation]
    count = 0.0
    for row in rows:
        if row["month"] != 12 or row["cos_inc"] <= 0:
            continue
        geo, _, _ = C.geometric_shade(
            row["altitude"], row["sun_azimuth"], az, overhang, fin
        )
        if geo * transmittance >= 0.12:
            count += 1.0
    return count


def candidate_space():
    return itertools.product(
        C.RANGES["overhang_m"],
        C.RANGES["vertical_fin_m"],
        C.RANGES["glass_transmittance"],
        C.RANGES["louver_tilt_deg"],
    )


def solve_orientation(orientation):
    rows = prepare_orientation(orientation)
    baseline = evaluate_candidate(rows, orientation, 0.0, 0.0, 0.65, 0.0)
    points, records = [], []
    for overhang, fin, tau, tilt in candidate_space():
        metrics = evaluate_candidate(rows, orientation, overhang, fin, tau, tilt)
        sun = winter_sun_hours(rows, orientation, overhang, fin, tau)
        if orientation == "south" and sun < 1.0:
            continue
        points.append((metrics["cooling_electric_kwh"], -metrics["daylight_hours"], metrics["ugr_peak"]))
        records.append({
            "overhang": overhang, "fin": fin, "transmittance": tau, "tilt": tilt,
            "winter_sun_hours": sun, **metrics,
        })
    front = C.pareto_front(points)
    best = C.knee_index(points, front)
    chosen = records[best]
    baseline_sun = winter_sun_hours(rows, orientation, 0.0, 0.0, 0.65)
    return {
        "orientation": orientation,
        "orientation_cn": C.ORIENTATION_CN[orientation],
        "wall_area_m2": C.BUILDING["wall_area_m2"][orientation],
        "window_area_m2": C.window_area(orientation),
        "baseline": baseline,
        "chosen": chosen,
        "baseline_winter_sun_hours": baseline_sun,
        "front_size": len(front),
        "candidate_count": len(records),
        "reduction_pct": C.format_pct(
            chosen["cooling_electric_kwh"], baseline["cooling_electric_kwh"]
        ),
    }


def write_hourly_trace():
    az = C.BUILDING["facade_azimuth_deg"]["south"]
    rows = []
    for sample in C.hourly_samples(SITE):
        if sample["month"] not in (3, 6, 12):
            continue
        irr, cos_inc, dni, dhi = C.surface_irradiance(sample["lat"], sample["n"], sample["hour"], az)
        alt, sun_az, _, _, _ = C.solar_angles(sample["lat"], sample["n"], sample["hour"])
        rows.append([
            sample["month"], sample["hour"], round(alt, 3), round(sun_az, 3),
            round(cos_inc, 3), round(irr, 2), round(dni, 2), round(dhi, 2),
            round(sample["outdoor_c"], 2),
        ])
    C.write_csv(
        "result1_hourly.csv",
        ["月份", "小时", "太阳高度角_度", "太阳方位角_度", "入射余弦", "立面辐照_Wm2",
         "法向直射_Wm2", "散射_Wm2", "室外温度_C"],
        rows,
    )
    return len(rows)


def solve():
    results = [solve_orientation(o) for o in C.ORIENTATIONS]
    base_total = sum(r["baseline"]["cooling_electric_kwh"] for r in results)
    opt_total = sum(r["chosen"]["cooling_electric_kwh"] for r in results)
    base_heat = sum(r["baseline"]["heating_fuel_kwh"] for r in results)
    opt_heat = sum(r["chosen"]["heating_fuel_kwh"] for r in results)
    daylight = sum(r["chosen"]["daylight_hours"] for r in results)
    table = []
    for r in results:
        c = r["chosen"]
        table.append([
            r["orientation_cn"],
            round(r["wall_area_m2"], 1),
            round(r["window_area_m2"], 2),
            round(r["baseline"]["cooling_electric_kwh"], 2),
            round(c["cooling_electric_kwh"], 2),
            round(r["reduction_pct"], 2),
            round(daylight / len(C.ORIENTATIONS), 1),
            round(c["winter_sun_hours"], 1),
            c["overhang"], c["fin"], c["transmittance"], c["tilt"],
            round(c["ugr_peak"], 2), r["front_size"],
        ])
    C.write_csv(
        "result1_facade.csv",
        ["朝向", "墙面积_m2", "窗面积_m2", "基准制冷电_kWh", "优化制冷电_kWh",
         "制冷电降幅_pct", "有效采光小时", "冬至直射小时", "挑檐_m", "竖鳍_m",
         "玻璃透光率", "百叶倾角_度", "峰值UGR代理", "Pareto点数"],
        table,
    )
    trace_n = write_hourly_trace()
    out = {
        "site": SITE,
        "facades": results,
        "baseline_cooling_electric_kwh": base_total,
        "optimized_cooling_electric_kwh": opt_total,
        "reduction_pct": C.format_pct(opt_total, base_total),
        "baseline_heating_fuel_kwh": base_heat,
        "optimized_heating_fuel_kwh": opt_heat,
        "effective_daylight_hours": daylight / len(C.ORIENTATIONS),
        "hourly_trace_rows": trace_n,
        "method": "全因子枚举 + 非支配排序 + 膝点；非随机，可逐行复核",
    }
    C.write_json("q1_out.json", out)
    return out


if __name__ == "__main__":
    answer = solve()
    print("Q1 制冷电降幅 %.2f%%  有效采光 %.1f h  候选 %d 组" % (
        answer["reduction_pct"], answer["effective_daylight_hours"],
        sum(r["candidate_count"] for r in answer["facades"])))
