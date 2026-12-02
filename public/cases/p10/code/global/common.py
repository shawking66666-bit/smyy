#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""公共层：题面参数、太阳几何、晴空辐照、遮挡与负荷核算。

路径集中在 case_config.py；四问只依赖这一份公共层。纯标准库实现。
"""
import csv
import json
import math

import case_config as cfg

PARAMS_PATH = cfg.attachment_path("题面参数.json")
with open(PARAMS_PATH, encoding="utf-8") as _f:
    PARAMS = json.load(_f)

BUILDING = PARAMS["building"]
SITES = PARAMS["assumed_sites"]
PHYS = PARAMS["physics"]
RANGES = PARAMS["decision_ranges"]
RESULT_DIR = str(cfg.RESULT_DIR)

ORIENTATIONS = ("south", "east", "north", "west")
ORIENTATION_CN = {"south": "南", "east": "东", "north": "北", "west": "西"}
# 建筑体积 = 楼面面积 × 单层层高（两层合计楼面 2880 m² × 3.6 m = 10368 m³），通风按体积换气
BUILDING_VOLUME_M3 = BUILDING["floor_area_m2"] * BUILDING["floor_height_m"]
DAYS_IN_MONTH = (31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31)


def write_csv(name, header, rows):
    """把结果表写到配置好的结果目录。"""
    path = cfg.result_path(name)
    with open(path, "w", encoding="utf-8-sig", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(header)
        writer.writerows(rows)
    return path


def write_json(name, obj):
    path = cfg.result_path(name)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=2)
    return path


def read_json(name):
    with open(cfg.result_path(name), encoding="utf-8") as f:
        return json.load(f)


def clamp(value, low, high):
    return max(low, min(high, value))


def rad(deg):
    return deg * math.pi / 180.0


def deg(rad_value):
    return rad_value * 180.0 / math.pi


def day_of_year(month, day):
    return sum(DAYS_IN_MONTH[: month - 1]) + day


def declination(n):
    """Cooper 近似：太阳赤纬，单位度。"""
    return 23.45 * math.sin(rad(360.0 * (284 + n) / 365.0))


def equation_of_time(n):
    """时差修正，单位分钟。"""
    b = 2.0 * math.pi * (n - 81) / 364.0
    return 9.87 * math.sin(2 * b) - 7.53 * math.cos(b) - 1.5 * math.sin(b)


def solar_vector(lat_deg, n, hour, longitude=0.0):
    """返回太阳单位向量的东/北/天顶分量与赤纬。"""
    delta = rad(declination(n))
    phi = rad(lat_deg)
    omega = rad(15.0 * (hour + (4 * (longitude - 15 * round(longitude / 15)) + equation_of_time(n)) / 60.0 - 12.0))
    east = -math.cos(delta) * math.sin(omega)
    north = math.cos(phi) * math.sin(delta) - math.sin(phi) * math.cos(delta) * math.cos(omega)
    up = math.sin(phi) * math.sin(delta) + math.cos(phi) * math.cos(delta) * math.cos(omega)
    return east, north, up, delta


def solar_angles(lat_deg, n, hour, longitude=0.0):
    east, north, up, _ = solar_vector(lat_deg, n, hour, longitude)
    altitude = deg(math.asin(clamp(up, -1.0, 1.0)))
    azimuth = deg(math.atan2(east, north)) % 360.0
    return altitude, azimuth, east, north, up


def air_mass(altitude_deg):
    if altitude_deg <= 0:
        return 1e6
    alpha = rad(altitude_deg)
    return 1.0 / (math.sin(alpha) + 0.50572 * pow(altitude_deg + 6.07995, -1.6364))


def direct_irradiance(altitude_deg):
    if altitude_deg <= 0:
        return 0.0
    m = air_mass(altitude_deg)
    return PHYS["solar_constant_w_m2"] * math.exp(-PHYS["extinction_k"] * m)


def angular_gap(a_deg, b_deg):
    gap = (a_deg - b_deg + 180.0) % 360.0 - 180.0
    return gap


def surface_irradiance(lat_deg, n, hour, wall_az_deg):
    """垂直立面逐时入射辐照；返回总辐照、直射余弦、法向直射与散射。"""
    altitude, azimuth, east, north, up, = solar_angles(lat_deg, n, hour)
    dni = direct_irradiance(altitude)
    if dni <= 0:
        return 0.0, 0.0, 0.0, 0.0
    dhi = PHYS["diffuse_ratio"] * dni
    cos_inc = clamp(east * math.sin(rad(wall_az_deg)) + north * math.cos(rad(wall_az_deg)), 0.0, 1.0)
    sky = PHYS["sky_view_vertical"]
    direct = dni * cos_inc
    diffuse = dhi * sky
    reflected = dni * max(up, 0.0) * PHYS["ground_reflectance"] * (1.0 - sky)
    return direct + diffuse + reflected, cos_inc, dni, dhi


def geometric_shade(altitude_deg, sun_az_deg, wall_az_deg, overhang_m, fin_m):
    """水平挑檐与竖向鳍片的组合遮挡系数；1 表示无遮挡。"""
    if altitude_deg <= 0:
        return 1.0, 0.0, 0.0
    gap = angular_gap(sun_az_deg, wall_az_deg)
    if abs(gap) >= 90.0:
        return 1.0, 0.0, 0.0
    rel = abs(gap)
    projected = overhang_m * math.tan(rad(clamp(altitude_deg, 0.0, 85.0))) / max(math.cos(rad(rel)), 0.25)
    shade_h = clamp(projected / BUILDING["window_height_m"], 0.0, 0.95)
    shade_v = clamp(fin_m * math.tan(rad(min(rel, 80.0))) / BUILDING["window_width_m"], 0.0, 0.85)
    shade_union = 1.0 - (1.0 - shade_h) * (1.0 - shade_v)
    return 1.0 - shade_union, shade_h, shade_v


def louver_factor(tilt_deg):
    """百叶透过率：全开为 1，全关为下限。"""
    tilt = clamp(tilt_deg, 0.0, 90.0)
    return 0.12 + 0.88 * math.cos(rad(tilt)) ** 2


def effective_shgc(geo_factor, transmittance, tilt_deg):
    return clamp(geo_factor * transmittance * louver_factor(tilt_deg), 0.0, 1.0)


def daylight_lux(irradiance, shgc):
    return irradiance * PHYS["luminous_efficacy_lm_w"] * PHYS["interior_daylight_factor"] * shgc


def ugr_proxy(irradiance, shgc):
    """眩光代理指标：仅作方案相对比较，不替代逐点 UGR 实测模型。"""
    source_lum = max(30.0, irradiance * shgc * 2.5)
    background_lum = 120.0
    return clamp(8.0 * math.log10(0.25 * source_lum ** 2 / background_lum), 8.0, 30.0)


def representative_days():
    return [(month, 15, DAYS_IN_MONTH[month - 1]) for month in range(1, 13)]


def hourly_samples(site, warming=0.0, heatwave=False):
    """12 个代表日 × 24 小时；未给实测气象，按月均温加正弦日变化构造。"""
    cfg_site = SITES[site]
    rows = []
    for month, day, weight in representative_days():
        seasonal = cfg_site["mean_c"] + cfg_site["annual_amp_c"] * math.cos(2 * math.pi * (month - 6.5) / 12.0)
        for hour in range(24):
            temp = seasonal + cfg_site["diurnal_amp_c"] * math.cos(2 * math.pi * (hour - 15) / 24.0) + warming
            if heatwave and month in (6, 7, 8):
                temp += PHYS["heatwave_extra_c"]
            n = day_of_year(month, day)
            rows.append({
                "month": month, "day": day, "hour": hour, "n": n,
                "weight_hours": float(weight),
                "lat": cfg_site["latitude_deg"], "outdoor_c": temp,
            })
    return rows


def constant_temp_samples(temp_c, latitude, days=12):
    rows = []
    for month, day, weight in representative_days():
        for hour in range(24):
            rows.append({
                "month": month, "day": day, "hour": hour, "n": day_of_year(month, day),
                "weight_hours": float(weight),
                "lat": latitude, "outdoor_c": temp_c,
            })
    return rows


def window_area(orientation):
    wall = BUILDING["wall_area_m2"][orientation]
    wwr = BUILDING["wwr"][orientation]
    return wall * wwr


def wall_u_value(shgc=None):
    """透光率越低，窗 U 值越低；墙体 U 值固定。"""
    if shgc is None:
        return PHYS["u_window_base_w_m2k"]
    frac = clamp((shgc - 0.2) / 0.45, 0.0, 1.0)
    return PHYS["u_window_low_w_m2k"] + frac * (PHYS["u_window_base_w_m2k"] - PHYS["u_window_low_w_m2k"])


def envelope_ua(orientation, shgc=None):
    wall_area = BUILDING["wall_area_m2"][orientation] - window_area(orientation)
    u_window = wall_u_value(shgc)
    return wall_area * PHYS["u_wall_w_m2k"] + window_area(orientation) * u_window


def comfort_band(month):
    if month in (12, 1, 2):
        return PHYS["comfort_winter_c"]
    if month in (6, 7, 8):
        return PHYS["comfort_summer_c"]
    return PHYS["comfort_mid_c"]


def cooling_electric_kwh(thermal_kwh):
    return thermal_kwh / PHYS["cop_cooling"]


def heating_fuel_kwh(thermal_kwh):
    return thermal_kwh / PHYS["eff_heating"]


def annual_simple_load(samples, orientation, design, conduction_scale=1.0, solar_scale=1.0):
    """稳态热平衡近似：返回制冷电、供暖燃气与采光小时。"""
    cooling = heating = daylight = 0.0
    az = BUILDING["facade_azimuth_deg"][orientation]
    area = window_area(orientation)
    shgc_ref = design.get("transmittance", 0.45)
    ua = envelope_ua(orientation, shgc_ref) * conduction_scale
    # 通风热损失按建筑体积算：ACH × V × ρc_p / 3600；四面分摊，故除以朝向数
    vent_ua = (PHYS["ventilation_ach"] * BUILDING_VOLUME_M3
               * PHYS["air_heat_capacity_j_m3k"] / 3600.0 / len(ORIENTATIONS))
    for row in samples:
        irradiance, _, _, _ = surface_irradiance(row["lat"], row["n"], row["hour"], az)
        if irradiance > 0:
            altitude, sun_az, _, _, _ = solar_angles(row["lat"], row["n"], row["hour"])
            geo, _, _ = geometric_shade(altitude, sun_az, az, design.get("overhang", 0.0), design.get("fin", 0.0))
            tilt = design.get("tilt_winter" if row["outdoor_c"] < 18 else "tilt_summer", design.get("tilt", 0.0))
            shgc = effective_shgc(geo, design.get("transmittance", 0.45), tilt)
            solar_gain = irradiance * shgc * area * solar_scale
        else:
            # 夜间/无日照：太阳得热为零，但导热与通风损失照算（原实现直接跳过，导致供暖严重低估）
            shgc, solar_gain = 0.0, 0.0
        # 内部得热按有效可释放比例折算：0.25 = 四面分摊且仅四分之一计入该立面对应的空气节点
        internal = PHYS["internal_gain_w_m2"] * BUILDING["floor_area_m2"] * 0.25
        conduction = (ua + vent_ua) * (row["outdoor_c"] - 22.0)
        net = solar_gain + internal + conduction
        hours = row["weight_hours"]
        if row["outdoor_c"] >= 22.0 and net > 0:
            cooling += net * hours / 1000.0
        elif row["outdoor_c"] < 18.0 and net < 0:
            heating += -net * hours / 1000.0
        lux = daylight_lux(irradiance, shgc)
        low, high = PHYS["daylight_lux_range"]
        if low <= lux <= high:
            daylight += hours
    return {
        "cooling_kwh": cooling,
        "cooling_electric_kwh": cooling_electric_kwh(cooling),
        "heating_thermal_kwh": heating,
        "heating_fuel_kwh": heating_fuel_kwh(heating),
        "daylight_hours": daylight,
    }


def pareto_front(points):
    """points 为 (min1, min2, ...) 元组；返回非支配项下标。"""
    keep = []
    for i, p in enumerate(points):
        dominated = False
        for j, q in enumerate(points):
            if i == j:
                continue
            if all(q[k] <= p[k] for k in range(len(p))) and any(q[k] < p[k] for k in range(len(p))):
                dominated = True
                break
        if not dominated:
            keep.append(i)
    return keep


def normalize(values):
    low, high = min(values), max(values)
    if abs(high - low) < 1e-12:
        return [0.5 for _ in values]
    return [(v - low) / (high - low) for v in values]


def knee_index(points, front):
    """在前沿上取到理想点归一化距离最小的点。"""
    cols = list(zip(*[points[i] for i in front]))
    norms = [normalize(list(col)) for col in cols]
    best, best_d = front[0], float("inf")
    for pos, idx in enumerate(front):
        d = math.sqrt(sum(norms[k][pos] ** 2 for k in range(len(norms))))
        if d < best_d:
            best, best_d = idx, d
    return best


def shape_coefficient_rect(length, width, height):
    volume = length * width * height
    envelope = 2 * (length + width) * height + length * width
    return envelope / volume, envelope, volume


def shape_coefficient_cylinder(radius, height):
    volume = math.pi * radius ** 2 * height
    envelope = 2 * math.pi * radius * height + math.pi * radius ** 2
    return envelope / volume, envelope, volume


def format_pct(new, base):
    if base == 0:
        return 0.0
    return (base - new) / base * 100.0
