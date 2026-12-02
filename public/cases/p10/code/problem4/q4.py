#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""问题四：Sungrove 新学生 union 被动原型与 2040 情景。

比较同体积矩形与圆柱体形系数，叠加分层遮阳、绿环降温与烟囱效应，
在增温情景下复算制冷需求，并给出实施建议。
"""
import math

import common as C

SITE = "Sungrove"
GREEN_RING_COOLING_C = 2.0
STACK_VENT_SOLAR_SCALE = 0.86
FACADE_LAYER_SOLAR_SCALE = 0.92


def q1_designs():
    q1 = C.read_json("q1_out.json")
    return {f["orientation"]: f["chosen"] for f in q1["facades"]}


def wall_scale():
    q2 = C.read_json("q2_out.json")
    return 1.0 / q2["chosen"]["wall_r"]


def prototype_geometry():
    length = C.BUILDING["length_ew_m"]
    width = C.BUILDING["width_ns_m"]
    height = C.BUILDING["wall_height_m"]
    xi_rect, area_rect, volume_rect = C.shape_coefficient_rect(length, width, height)
    radius = math.sqrt(length * width / math.pi)
    xi_cyl, area_cyl, volume_cyl = C.shape_coefficient_cylinder(radius, height)
    return {
        "xi_rect": xi_rect, "area_rect": area_rect, "volume_rect": volume_rect,
        "xi_cyl": xi_cyl, "area_cyl": area_cyl, "volume_cyl": volume_cyl,
        "radius_m": radius,
        "shape_reduction_pct": C.format_pct(xi_cyl, xi_rect),
        "conduction_scale": area_cyl / area_rect,
    }


def design_for(chosen):
    return {
        "overhang": chosen["overhang"],
        "fin": chosen["fin"],
        "transmittance": chosen["transmittance"],
        "tilt": chosen["tilt"],
        "tilt_summer": chosen["tilt"],
        "tilt_winter": 0.0,
    }


def load_scenario(geoms, scale, warming, prototype=False):
    """年制冷电核算。prototype=True 时加入绿环降温与分层/烟囱效应。"""
    samples = C.hourly_samples(SITE, warming=warming, heatwave=True)
    cooling = 0.0
    for orientation in C.ORIENTATIONS:
        local = []
        for row in samples:
            copy = dict(row)
            if prototype and row["month"] in (6, 7, 8):
                copy["outdoor_c"] -= GREEN_RING_COOLING_C
            local.append(copy)
        solar_scale = FACADE_LAYER_SOLAR_SCALE * STACK_VENT_SOLAR_SCALE if prototype else 1.0
        result = C.annual_simple_load(
            local, orientation, design_for(geoms[orientation]),
            conduction_scale=scale * (0.909 if prototype else 1.0),
            solar_scale=solar_scale,
        )
        cooling += result["cooling_electric_kwh"]
    return cooling


def solve():
    geoms = q1_designs()
    scale = wall_scale()
    geometry = prototype_geometry()
    rows = []
    scenarios = {}
    for warming in (0.0, 1.5, 2.5, 3.5):
        base = load_scenario(geoms, scale, warming, prototype=False)
        proto = load_scenario(geoms, scale, warming, prototype=True)
        reduction = C.format_pct(proto, base)
        scenarios[str(warming)] = {
            "rectangle_cooling_electric_kwh": base,
            "prototype_cooling_electric_kwh": proto,
            "reduction_pct": reduction,
        }
        rows.append([
            "基准年" if warming == 0 else "2040 +%.1f C" % warming,
            round(base, 2), round(proto, 2), round(reduction, 2),
        ])
    C.write_csv(
        "result4_prototype.csv",
        ["情景", "矩形制冷电_kWh", "生态圆柱制冷电_kWh", "降幅_pct"],
        rows,
    )
    out = {
        "site": SITE,
        "geometry": geometry,
        "scenarios": scenarios,
        "baseline_2040_cooling_electric_kwh": scenarios["2.5"]["rectangle_cooling_electric_kwh"],
        "prototype_2040_cooling_electric_kwh": scenarios["2.5"]["prototype_cooling_electric_kwh"],
        "cooling_reduction_pct": scenarios["2.5"]["reduction_pct"],
        "green_ring_cooling_c": GREEN_RING_COOLING_C,
        "stack_vent_solar_scale": STACK_VENT_SOLAR_SCALE,
        "letter": "交付文档/致Sungrove大学的信.md",
        "method": "同体积形系数对照 + 分层遮阳/绿环/烟囱效应参数化；2040 为增温情景而非预测",
    }
    C.write_json("q4_out.json", out)
    return out


if __name__ == "__main__":
    answer = solve()
    print("Q4 形系数降 %.2f%%，2040 制冷降 %.2f%%" % (
        answer["geometry"]["shape_reduction_pct"], answer["cooling_reduction_pct"]))
