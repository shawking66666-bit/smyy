#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成"现场实测"数据集：磨损深度栅格、回弹仪硬度、几何与目视记录。

本案例没有官方附件，题面也未提供任何数据。这里用一个可复跑的正演模型合成一套
考古实测数据，并把生成参数固定下来，使反演结果可以被独立验算对照真值。
数据性质（模拟测量）在 支撑材料/02_数据与参考资料/数据附件/数据说明.md 中明示，
不冒充官方数据。

工作目录：本脚本所在目录。
"""
import csv
import json
import math
from pathlib import Path

import case_config as cfg
import common as C

SEED = 20250103
SURVEY_YEAR = 2026

# ---------------- 真值（只在本脚本与独立验算中可见） ----------------
TRUTH = {
    "construction_year": 1600,
    "passages_per_day": 520.0,
    "p_down": 0.62,
    "lanes": [
        {"mu": 0.50, "sigma": 0.090, "w": 0.46},
        {"mu": 1.10, "sigma": 0.090, "w": 0.54},
    ],
    "exposure": {1: 1.18, 2: 1.07, 3: 1.03, 4: 1.00, 5: 0.99, 6: 0.98,
                 7: 1.00, 8: 0.97, 9: 0.96, 10: 0.95, 11: 1.04, 12: 1.12},
    "repairs": {
        7: {"material": "B", "from_year": 1965, "patch": None,
            "note": "整级更换，接缝在两端，现代锯切面"},
        11: {"material": "A", "from_year": 1905, "patch": (0.15, 0.75),
             "H_pa": 58.0e6, "note": "局部嵌补，左右接缝可见"},
    },
}

NOISE_MM = 0.15          # 三维扫描单格重复性
TILT_MM_PER_M = 1.1      # 扫描对位残差造成的整体倾斜
PITS_PER_STEP = 26       # 砂粒与硬底鞋跟造成的局部凹坑
PIT_AMP_MM = (0.15, 0.55)


def base_field(step, truth, ys, xs):
    """按暴露系数、材料与修复年代合成该级的"真实磨损深度"栅格（m）。"""
    material = C.MATERIALS["A"]
    passages = truth["passages_per_day"] * (SURVEY_YEAR - truth["construction_year"]) * 365.0
    passages *= truth["exposure"][step]
    full = C.forward_kernel(ys, xs, truth["lanes"], truth["p_down"], material, passages)

    repair = truth["repairs"].get(step)
    if repair is None:
        return full

    mat = dict(C.MATERIALS[repair["material"]])
    if "H_pa" in repair:
        mat["H_pa"] = repair["H_pa"]
    since = SURVEY_YEAR - repair["from_year"]
    passages_new = truth["passages_per_day"] * since * 365.0 * truth["exposure"][step]
    new = C.forward_kernel(ys, xs, truth["lanes"], truth["p_down"], mat, passages_new)

    if repair["patch"] is None:
        return new
    lo, hi = repair["patch"]
    out = [[0.0] * len(xs) for _ in ys]
    for j in range(len(ys)):
        for i, x in enumerate(xs):
            out[j][i] = new[j][i] if lo <= x <= hi else full[j][i]
    return out


def add_pits(step, rng, ys, xs, field):
    """叠加局部凹坑：真实石面不会是一条光滑碗形。"""
    for _ in range(PITS_PER_STEP):
        cx = rng.uniform(0.0, xs[-1])
        cy = rng.uniform(0.0, ys[-1])
        sigma = rng.uniform(0.006, 0.012)
        depth = rng.uniform(PIT_AMP_MM[0], PIT_AMP_MM[1]) / 1000.0
        for j, y in enumerate(ys):
            for i, x in enumerate(xs):
                if abs(x - cx) > 4 * sigma or abs(y - cy) > 4 * sigma:
                    continue
                field[j][i] += depth * math.exp(-0.5 * (((x - cx) / sigma) ** 2 + ((y - cy) / sigma) ** 2))


def measured_field(step, rng, ys, xs):
    """真值 + 凹坑 + 倾斜 + 扫描噪声，返回以 mm 计的实测栅格。"""
    field = base_field(step, TRUTH, ys, xs)
    add_pits(step, rng, ys, xs, field)
    tilt_a = rng.uniform(-0.4, 0.4) / 1000.0
    tilt_b = rng.uniform(-TILT_MM_PER_M, TILT_MM_PER_M) / 1000.0
    tilt_c = rng.uniform(-TILT_MM_PER_M, TILT_MM_PER_M) / 1000.0
    mat = []
    for j, y in enumerate(ys):
        row = []
        for i, x in enumerate(xs):
            noise = rng.gauss(0.0, NOISE_MM) / 1000.0
            # 不裁剪到 0：裁剪会把倾斜一侧的边缘整片压平，参考面拟合随之失真，
            # 逐级体积会系统性偏低约 10%。扫描数据的负残差是合法观测。
            row.append((field[j][i] + tilt_a + tilt_b * x + tilt_c * y + noise) * 1000.0)
        mat.append(row)
    return mat


def write_grid(ys, xs, fields):
    path = cfg.attachment_out("wear_grid.csv")
    with open(path, "w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(["step", "x_m", "y_m", "depth_mm"])
        for step in sorted(fields):
            mat = fields[step]
            for j, y in enumerate(ys):
                for i, x in enumerate(xs):
                    writer.writerow([step, round(x, 4), round(y, 4), round(mat[j][i], 4)])
    return path


def write_hardness(fields):
    """回弹仪换算：R 值与压痕硬度按 H = 1.62 * R^1.18 的经验关系换算（教学标定式）。"""
    rng = C.rng(SEED + 7)
    path = cfg.attachment_out("hardness.csv")
    rows = []
    for step in sorted(fields):
        repair = TRUTH["repairs"].get(step)
        if repair is None:
            base_h = C.MATERIALS["A"]["H_pa"]
        else:
            base_h = dict(C.MATERIALS[repair["material"]])["H_pa"]
            if "H_pa" in repair:
                base_h = repair["H_pa"]
        for point in range(1, 6):
            x = 0.16 + 0.32 * (point - 1)
            y = 0.15
            h_base = base_h
            # 局部嵌补只换了中段石料：落在嵌补区内的测点硬度随新料，
            # 区外仍是老料，因此级内散差本身就是修复证据。
            patch = repair["patch"] if repair else None
            if patch and not (patch[0] <= x <= patch[1]):
                h_base = C.MATERIALS["A"]["H_pa"]
            h = h_base * math.exp(rng.gauss(0.0, 0.05))
            rebound = (h / 1.62e6) ** (1.0 / 1.18)
            rows.append([step, point, round(x, 3), round(y, 3), round(rebound, 2), round(h / 1e6, 2)])
    with open(path, "w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(["step", "point", "x_m", "y_m", "rebound_R", "H_MPa"])
        writer.writerows(rows)
    return path


def write_meta():
    path = cfg.attachment_out("stairs_meta.csv")
    zones = {1: "入口", 2: "入口", 3: "中段", 4: "中段", 5: "中段", 6: "中段",
             7: "中段", 8: "中段", 9: "中段", 10: "上部", 11: "上部", 12: "平台"}
    visual = {
        1: "踏面磨成明显凹槽，鼻端保留棱线",
        2: "凹槽居中，两侧边缘平滑",
        3: "中央凹陷，深度与相邻级接近",
        4: "中央凹陷，可见细密划痕",
        5: "凹槽略浅于相邻级",
        6: "凹槽居中，右半略深",
        7: "表面平整，颜色偏浅，两侧可见直缝",
        8: "凹槽居中，纹理与 6 级一致",
        9: "凹槽居中，边缘轻微剥落",
        10: "凹槽靠中后部，深度略浅",
        11: "中部偏左有矩形区块，颜色略深，边界清晰",
        12: "平台踏面，磨耗较均匀",
    }
    rows = []
    for step in range(1, 13):
        rows.append([step, 0.30, 1.60, 0.17, zones[step], visual[step]])
    with open(path, "w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f)
        writer.writerow(["step", "tread_m", "width_m", "rise_m", "zone", "visual"])
        writer.writerows(rows)
    return path


def main():
    ys, xs = C.grid_axes()
    rng = C.rng(SEED)
    fields = {}
    for step in range(1, GEOM_STEPS() + 1):
        fields[step] = measured_field(step, rng, ys, xs)
    print("栅格", len(ys), "行 x", len(xs), "列，共", len(ys) * len(xs), "格/级")
    write_grid(ys, xs, fields)
    write_hardness(fields)
    write_meta()

    # 真值留档：独立验算用它核对反演精度，求解脚本不得读取
    truth_path = cfg.CASE_ROOT / "支撑材料/03_补充结果与证明/模拟真值.json"
    truth_path.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "note": "gen_data.py 的生成参数。仅用于独立验算与教学对照，求解脚本不读取。",
        "seed": SEED,
        "survey_year": SURVEY_YEAR,
        "noise_mm": NOISE_MM,
        "tilt_mm_per_m": TILT_MM_PER_M,
        "pits_per_step": PITS_PER_STEP,
        "truth": TRUTH,
        "truth_age_years": SURVEY_YEAR - TRUTH["construction_year"],
        "truth_passages": TRUTH["passages_per_day"] * (SURVEY_YEAR - TRUTH["construction_year"]) * 365.0,
    }
    truth_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    (cfg.CASE_ROOT / "支撑材料/02_数据与参考资料/数据附件").mkdir(parents=True, exist_ok=True)
    print("真值", truth_path)

    peak = max(C.peak_depth_m(m) for m in fields.values())
    mean = sum(C.mean_depth_m(m) for m in fields.values()) / len(fields)
    litres = sum(C.mean_depth_m(m) * C.GEOM["tread_m"] * C.GEOM["width_m"] for m in fields.values()) / 1000.0
    print("实测峰值 %.2f mm，逐级均值 %.2f mm，12 级磨损体积合计 %.2f L" % (peak, mean, litres))


def GEOM_STEPS():
    return int(C.GEOM["steps"])


if __name__ == "__main__":
    main()
