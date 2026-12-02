#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""问题二：Borealis 蓄热体与保温协同的 RC 网络设计。

两节点（室内空气 / 蓄热体）显式 Euler；以学年供暖电/燃气与被动舒适小时为目标，
枚举热容、热阻与冬夏 SHGC，给出可复核的折中方案。
"""
import itertools
import math

import common as C

SITE = "Borealis"
CARBON = 2.0e7
DT = 3600.0


def q1_geometry():
    q1 = C.read_json("q1_out.json")
    return {f["orientation"]: f["chosen"] for f in q1["facades"]}


def prepare_solar(site=None, samples=None):
    """按问题一选出的几何，预计算各朝向逐时入射与几何遮挡。

    site 指定气候站点；samples 可直接传入自定义样本（问题三的恒温扫描用）。"""
    geometry = q1_geometry()
    rows = []
    base = samples if samples is not None else C.hourly_samples(site or SITE)
    for idx, sample in enumerate(base):
        solar = 0.0
        for orientation in C.ORIENTATIONS:
            az = C.BUILDING["facade_azimuth_deg"][orientation]
            irradiance, _, _, _ = C.surface_irradiance(sample["lat"], sample["n"], sample["hour"], az)
            if irradiance <= 0:
                continue
            alt, sun_az, _, _, _ = C.solar_angles(sample["lat"], sample["n"], sample["hour"])
            design = geometry[orientation]
            geo, _, _ = C.geometric_shade(
                alt, sun_az, az, design["overhang"], design["fin"]
            )
            solar += irradiance * geo * C.louver_factor(design["tilt"]) * C.window_area(orientation)
        rows.append({**sample, "solar_w_reference": solar})
    return rows


def simulate_rc(rows, mass_capacity, wall_r, shgc_winter, shgc_summer, use_mass=True):
    """逐时模拟；返回供暖、制冷、被动舒适小时与室内温度轨迹。"""
    total_wall = sum(C.BUILDING["wall_area_m2"].values())
    ua_envelope = total_wall / wall_r
    ua_vent = C.PHYS["ventilation_ach"] * C.BUILDING_VOLUME_M3 * C.PHYS["air_heat_capacity_j_m3k"] / 3600.0
    ua_total = ua_envelope + ua_vent
    contact_area = C.BUILDING["floor_area_m2"] * 0.75
    c_mass = max(mass_capacity if use_mass else 5.0e6, 5.0e6)
    k_mass = min(contact_area / max(wall_r, 0.1), c_mass / (DT * 1.2))
    internal = C.PHYS["internal_gain_w_m2"] * C.BUILDING["floor_area_m2"] * 0.30

    air_temp = 20.0
    mass_temp = 20.0
    heating_kwh = cooling_kwh = 0.0
    passive_comfort = 0.0
    trace = []
    for row in rows:
        shgc = shgc_summer if row["month"] in (6, 7, 8) else shgc_winter
        solar = row["solar_w_reference"] * shgc
        q_env = (row["outdoor_c"] - air_temp) * ua_total
        q_mass = (mass_temp - air_temp) * k_mass
        natural = air_temp + (q_env + q_mass + solar + internal) * DT / CARBON
        mass_next = mass_temp - q_mass * DT / c_mass
        low, high = C.comfort_band(row["month"])
        if low <= natural <= high:
            passive_comfort += row["weight_hours"]
        heat_w = cool_w = 0.0
        if natural < low:
            heat_w = (low - natural) * CARBON / DT
            air_temp = low
        elif natural > high:
            cool_w = (natural - high) * CARBON / DT
            air_temp = high
        else:
            air_temp = natural
        mass_temp = mass_next
        energy_scale = row["weight_hours"]
        heating_kwh += heat_w * energy_scale / 1000.0
        cooling_kwh += cool_w * energy_scale / 1000.0
        trace.append({
            "month": row["month"], "hour": row["hour"], "outdoor_c": row["outdoor_c"],
            "natural_c": natural, "air_c": air_temp, "mass_c": mass_temp,
            "heating_kw": heat_w / 1000.0, "cooling_kw": cool_w / 1000.0,
        })
    natural_sweep = max(t["natural_c"] for t in trace) - min(t["natural_c"] for t in trace)
    return {
        "heating_kwh": heating_kwh,
        "heating_fuel_kwh": C.heating_fuel_kwh(heating_kwh),
        "cooling_kwh": cooling_kwh,
        "cooling_electric_kwh": C.cooling_electric_kwh(cooling_kwh),
        "passive_comfort_hours": passive_comfort,
        "passive_comfort_ratio": passive_comfort / 8760.0,
        "indoor_swing_c": natural_sweep,
        "trace": trace,
        "ua_total_w_k": ua_total,
        "k_mass_w_k": k_mass,
    }


def candidate_grid():
    return itertools.product(
        (C.PHYS["mass_capacity_range_j_k"][0], 1.0e7, 2.0e7, 3.5e7, 5.0e7),
        (0.8, 1.5, 2.5, 3.5, 4.5),
        (0.35, 0.50, 0.65, 0.80),
        (0.20, 0.30, 0.40),
    )


def objective(metrics):
    return metrics["heating_fuel_kwh"] + 0.6 * metrics["cooling_electric_kwh"] - 2.0 * metrics["passive_comfort_hours"]


def write_hourly_table(baseline, chosen):
    rows = []
    for month in (1, 7):
        for hour in range(24):
            b = baseline["trace"][(month - 1) * 24 + hour]
            o = chosen["trace"][(month - 1) * 24 + hour]
            rows.append([
                month, hour, round(b["outdoor_c"], 2), round(b["natural_c"], 2),
                round(b["air_c"], 2), round(o["natural_c"], 2), round(o["air_c"], 2),
                round(b["heating_kw"], 3), round(o["heating_kw"], 3),
            ])
    C.write_csv(
        "result2_hourly.csv",
        ["月份", "小时", "室外_C", "无蓄热自然温度_C", "无蓄热控制后_C",
         "优化自然温度_C", "优化控制后_C", "无蓄热热功率_kW", "优化热功率_kW"],
        rows,
    )


def solve():
    rows = prepare_solar()
    baseline = simulate_rc(rows, 1.0e5, 1.0, 0.65, 0.65, use_mass=False)
    best = None
    evaluated = 0
    for mass, wall_r, shgc_w, shgc_s in candidate_grid():
        metrics = simulate_rc(rows, mass, wall_r, shgc_w, shgc_s, use_mass=True)
        evaluated += 1
        score = objective(metrics)
        if best is None or score < best["score"]:
            best = {
                "score": score, "mass_capacity_j_k": mass, "wall_r": wall_r,
                "shgc_winter": shgc_w, "shgc_summer": shgc_s, **metrics,
            }
    chosen = best
    table = [
        ["轻量基准", 5.0e6, 1.0, 0.65, 0.65,
         round(baseline["heating_fuel_kwh"], 2), round(baseline["cooling_electric_kwh"], 2),
         round(baseline["passive_comfort_ratio"] * 100, 2), round(baseline["indoor_swing_c"], 2)],
        ["优化蓄热方案", chosen["mass_capacity_j_k"], chosen["wall_r"],
         chosen["shgc_winter"], chosen["shgc_summer"],
         round(chosen["heating_fuel_kwh"], 2), round(chosen["cooling_electric_kwh"], 2),
         round(chosen["passive_comfort_ratio"] * 100, 2), round(chosen["indoor_swing_c"], 2)],
    ]
    C.write_csv(
        "result2_thermal.csv",
        ["方案", "蓄热体热容_JK", "墙体热阻_Km2W", "冬季SHGC", "夏季SHGC",
         "年供暖燃气_kWh", "年制冷电_kWh", "被动舒适比例_pct", "室内温度波动_C"],
        table,
    )
    write_hourly_table(baseline, chosen)
    out = {
        "site": SITE,
        "baseline": {k: v for k, v in baseline.items() if k != "trace"},
        "chosen": {k: v for k, v in chosen.items() if k not in ("trace", "score")},
        "evaluated": evaluated,
        "heating_reduction_pct": C.format_pct(chosen["heating_fuel_kwh"], baseline["heating_fuel_kwh"]),
        "comfort_gain_pct_points": (chosen["passive_comfort_ratio"] - baseline["passive_comfort_ratio"]) * 100,
        "swing_reduction_pct": C.format_pct(chosen["indoor_swing_c"], baseline["indoor_swing_c"]),
        "method": "两节点 RC 显式积分；枚举热容/热阻/季节 SHGC，目标函数含供暖、制冷与被动舒适",
    }
    C.write_json("q2_out.json", out)
    return out


if __name__ == "__main__":
    answer = solve()
    print("Q2 供暖降幅 %.2f%%  被动舒适提升 %.1f 个百分点  枚举 %d 组" % (
        answer["heating_reduction_pct"], answer["comfort_gain_pct_points"], answer["evaluated"]))
