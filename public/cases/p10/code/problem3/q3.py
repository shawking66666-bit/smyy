#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""问题三：模型跨纬度迁移与策略切换阈值。

沿用问题一的几何与问题二选出的围护方案，用同一套两节点 RC 引擎（q2.simulate_rc）
在五个代表气候上重算冷热负荷，保证与问题二口径一致；临界温度由恒温扫描得到。
"""
import common as C
import q2


SITES = ("Sungrove", "Shanghai", "Urumqi", "Berlin", "Borealis")
SITE_CN = {
    "Sungrove": "Sungrove 低纬高温",
    "Shanghai": "上海 亚热带季风",
    "Urumqi": "乌鲁木齐 温带大陆",
    "Berlin": "柏林 温带海洋",
    "Borealis": "Borealis 高纬严寒",
}
DESIGN_KEYS = ("overhang", "fin", "transmittance", "tilt")


def q1_designs():
    q1 = C.read_json("q1_out.json")
    return {f["orientation"]: f["chosen"] for f in q1["facades"]}


def q2_envelope():
    return C.read_json("q2_out.json")["chosen"]


def design_for(chosen):
    return {**{k: chosen[k] for k in DESIGN_KEYS},
            "tilt_summer": chosen["tilt"], "tilt_winter": 0.0}


def daylight_hours(geoms, samples):
    """采光小时仍用稳态口径（RC 不输出照度），只取 daylight_hours 一项。"""
    total = 0.0
    for orientation in C.ORIENTATIONS:
        total += C.annual_simple_load(
            samples, orientation, design_for(geoms[orientation]))["daylight_hours"]
    return total / len(C.ORIENTATIONS)


def rc_load(envelope, samples):
    """同一 RC 引擎（与问题二完全一致）算制冷电与供暖燃气。"""
    rows = q2.prepare_solar(samples=samples)
    return q2.simulate_rc(rows, envelope["mass_capacity_j_k"], envelope["wall_r"],
                          envelope["shgc_winter"], envelope["shgc_summer"], use_mass=True)


def strategy_of(cooling, heating):
    if heating <= 0:
        return "遮阳主导"
    if cooling <= 0:
        return "保温蓄热主导"
    ratio = cooling / heating
    if ratio >= 1.5:
        return "遮阳主导"
    if ratio <= 0.67:
        return "保温蓄热主导"
    return "季节切换混合"


def threshold_temperature(envelope, latitude, low=-15.0, high=45.0):
    """扫描恒温环境：返回「供暖归零」温度与「制冷超过供暖」温度。

    RC 引擎在恒温下也会计入太阳与内热，因此低温段仍可能有少量制冷，
    不能再用「制冷归零」定义上界；改用 cooling > heating 的交叉点，语义更贴近策略切换。"""
    heat_zero = None
    cool_dominate = None
    prev_heat = None
    prev_dom = None
    for tenth in range(int(low * 10), int(high * 10) + 1):
        temp = tenth / 10.0
        m = rc_load(envelope, C.constant_temp_samples(temp, latitude))
        heat = m["heating_fuel_kwh"]
        cool = m["cooling_electric_kwh"]
        if heat_zero is None and prev_heat is not None and prev_heat > 0 and heat <= 0:
            heat_zero = round(temp, 1)
        dom = cool > heat
        if cool_dominate is None and prev_dom is not None and (not prev_dom) and dom:
            cool_dominate = round(temp, 1)
        prev_heat, prev_dom = heat, dom
    return heat_zero, cool_dominate


def solve():
    geoms = q1_designs()
    envelope = q2_envelope()
    rows = []
    summary = []
    for site in SITES:
        samples = C.hourly_samples(site)
        m = rc_load(envelope, samples)
        metrics = {
            "cooling_electric_kwh": m["cooling_electric_kwh"],
            "heating_fuel_kwh": m["heating_fuel_kwh"],
            "total_electric_equivalent_kwh": (m["cooling_electric_kwh"]
                                              + m["heating_fuel_kwh"] * C.PHYS["eff_heating"]),
            "daylight_hours": daylight_hours(geoms, samples),
        }
        strategy = strategy_of(metrics["cooling_electric_kwh"], metrics["heating_fuel_kwh"])
        rows.append([
            SITE_CN[site], round(C.SITES[site]["latitude_deg"], 1),
            round(metrics["cooling_electric_kwh"], 2),
            round(metrics["heating_fuel_kwh"], 2),
            round(metrics["total_electric_equivalent_kwh"], 2),
            strategy,
        ])
        summary.append({"site": site, "cn": SITE_CN[site],
                        "latitude": C.SITES[site]["latitude_deg"], **metrics, "strategy": strategy})

    heat_zero, cool_dominate = threshold_temperature(envelope, 31.2)
    C.write_csv(
        "result3_climates.csv",
        ["地点", "纬度_度", "年制冷电_kWh", "年供暖燃气_kWh", "等效总能_kWh", "推荐策略"],
        rows,
    )
    out = {
        "sites": summary,
        # 切换带：低于 cool_dominate 供暖主导；cool_dominate~heat_zero 为混合带；高于 heat_zero 制冷主导
        "critical_low_c": cool_dominate,
        "critical_high_c": heat_zero,
        "critical_heat_zero_c": heat_zero,
        "critical_cool_dominate_c": cool_dominate,
        "envelope": {"wall_r": envelope["wall_r"],
                     "mass_capacity_j_k": envelope["mass_capacity_j_k"],
                     "shgc_winter": envelope["shgc_winter"],
                     "shgc_summer": envelope["shgc_summer"]},
        "method": "五地复用问题二的两节点 RC 引擎与围护方案，只改纬度与参数化月均温；临界温度由恒温扫描得到",
        "scope": "教学参数化气候，不是实测气象或全球通用阈值",
    }
    C.write_json("q3_out.json", out)
    return out


if __name__ == "__main__":
    answer = solve()
    print("Q3 策略切换区间 %.1f–%.1f C，五个地点重算完成" % (
        answer["critical_low_c"], answer["critical_high_c"]))
