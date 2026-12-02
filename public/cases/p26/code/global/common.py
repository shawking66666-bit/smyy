#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""公共层：题面口径、步态-磨损正演核、栅格几何、Archard 反演与统计工具。

路径集中在 case_config.py。五问共用这一份公共层，纯标准库实现。
所有物理量一律用 SI（m、N、Pa、m^3），只在展示层换算成 mm 与年。
"""
import csv
import json
import math
import random

import case_config as cfg

with open(cfg.attachment_path("site_records.json"), encoding="utf-8") as _f:
    RECORDS = json.load(_f)

GEOM = RECORDS["geometry"]
SITE = RECORDS["site"]
BUILD = RECORDS["construction_estimate"]
POP = RECORDS["daily_population_estimate"]
HYP = RECORDS["material_hypothesis"]
PROTO = RECORDS["measurement_protocol"]

CELL_AREA = GEOM["grid_dx_m"] * GEOM["grid_dy_m"]


def age_low():
    """历史记录给出的年代区间折算成年龄（自调查年向前）。"""
    return BUILD["survey_year"] - BUILD["high_year"]


def age_high():
    return BUILD["survey_year"] - BUILD["low_year"]


def age_mid():
    return BUILD["survey_year"] - BUILD["mid_year"]
RESULT_DIR = str(cfg.RESULT_DIR)

# 体重与荷重、上下行的垂直力系数与鞋底滑移距离：取自步态生物力学的常用区间，
# 属于显式教学假设，五问共用并在指导书与论文中逐项披露。
BIOMECH = {
    "mass_kg": 68.0,
    "carried_kg": 5.0,
    "g": 9.80665,
    "force_factor_down": 1.25,
    "force_factor_up": 1.10,
    "slide_down_m": 0.030,
    "slide_up_m": 0.020,
}
BODY_WEIGHT_N = (BIOMECH["mass_kg"] + BIOMECH["carried_kg"]) * BIOMECH["g"]

# 材料库：H 为压痕硬度（Pa），K 为 Archard 无量纲磨损系数，rel 为文献离散的相对标准差。
# 只有硬度可由回弹仪现场实测，K 必须靠材料库给出区间——这正是问题五的耦合点。
MATERIALS = {
    "A": {"name": "细粒石英砂岩（采石场 A）", "H_pa": 45.0e6, "K": 4.6e-5, "rel_K": 0.25, "rel_H": 0.12},
    "B": {"name": "铁质胶结砂岩（采石场 B）", "H_pa": 70.0e6, "K": 1.9e-5, "rel_K": 0.28, "rel_H": 0.12},
    "L": {"name": "生物碎屑石灰岩", "H_pa": 25.0e6, "K": 11.0e-5, "rel_K": 0.30, "rel_H": 0.15},
    "M": {"name": "细晶大理石", "H_pa": 90.0e6, "K": 1.2e-5, "rel_K": 0.25, "rel_H": 0.10},
    "O": {"name": "白橡木（端面纹理）", "H_pa": 8.0e6, "K": 26.0e-5, "rel_K": 0.35, "rel_H": 0.18},
}

# 上下行接触核：落脚点散布（center/sigma）与足底接触长度 box 的卷积，再加一段前滑分量。
# 下行脚跟先落在靠近鼻端处并向前滑，上行脚掌落在踏面中部再蹬离，两者的 y 向重心相差约 11 cm，
# 这个差值就是问题二识别方向偏好的物理依据。
KERNEL = {
    "down": {"center": 0.062, "sigma": 0.040, "box": 0.140, "slide_shift": -0.030,
             "slide_w": 0.25, "slide_sigma": 0.020},
    "up": {"center": 0.170, "sigma": 0.048, "box": 0.170, "slide_shift": -0.040,
           "slide_w": 0.25, "slide_sigma": 0.026},
}
KERNEL_REL_SD = 0.18  # 核参数不确定度，用于方向比的敏感性


# ---------------------------------------------------------------- 数据读取

def read_csv(name_path):
    with open(name_path, encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def load_meta():
    """逐级几何与现场目视记录。返回 {step: {...}}，step 从 1 开始。"""
    out = {}
    for row in read_csv(cfg.attachment_path("stairs_meta.csv")):
        step = int(row["step"])
        out[step] = {
            "step": step,
            "tread_m": float(row["tread_m"]),
            "width_m": float(row["width_m"]),
            "rise_m": float(row["rise_m"]),
            "zone": row["zone"],
            "visual": row["visual"],
        }
    return out


def load_grid():
    """三维扫描降采样磨损深度。返回 {step: {(x,y): depth_m}}，深度已扣除原始曲面以外的倾斜。"""
    grid = {}
    for row in read_csv(cfg.attachment_path("wear_grid.csv")):
        step = int(row["step"])
        key = (float(row["x_m"]), float(row["y_m"]))
        grid.setdefault(step, {})[key] = float(row["depth_mm"]) / 1000.0
    return grid


def load_hardness():
    """回弹仪实测：每级 5 个测点，含换算后的压痕硬度。返回 {step: [点...]}。"""
    out = {}
    for row in read_csv(cfg.attachment_path("hardness.csv")):
        step = int(row["step"])
        out.setdefault(step, []).append({
            "point": int(row["point"]),
            "x_m": float(row["x_m"]),
            "y_m": float(row["y_m"]),
            "rebound": float(row["rebound_R"]),
            "H_pa": float(row["H_MPa"]) * 1e6,
        })
    for step in out:
        out[step].sort(key=lambda p: p["point"])
    return out


def hardness_by_step():
    """{step: [H_pa, ...]}，供逐级统计使用。"""
    return {step: [p["H_pa"] for p in points] for step, points in load_hardness().items()}


def as_matrix(step_map):
    """把 {(x,y): depth} 转成 (ys, xs, mat)。y 自踏步鼻端向后递增。"""
    xs = sorted({key[0] for key in step_map})
    ys = sorted({key[1] for key in step_map})
    ix = {x: i for i, x in enumerate(xs)}
    iy = {y: j for j, y in enumerate(ys)}
    mat = [[0.0] * len(xs) for _ in ys]
    for (x, y), value in step_map.items():
        mat[iy[y]][ix[x]] = value
    return ys, xs, mat


def grid_axes():
    """按题面几何给出栅格中心坐标，供正演与展示共用。"""
    dx, dy = GEOM["grid_dx_m"], GEOM["grid_dy_m"]
    nx = int(round(GEOM["width_m"] / dx))
    ny = int(round(GEOM["tread_m"] / dy))
    xs = [(i + 0.5) * dx for i in range(nx)]
    ys = [(j + 0.5) * dy for j in range(ny)]
    return ys, xs


# ---------------------------------------------------------------- 栅格处理

def solve_linear(a, b):
    """高斯消元，带部分主元。矩阵很小（6x6），不必引第三方库。"""
    n = len(a)
    m = [row[:] + [b[i]] for i, row in enumerate(a)]
    for col in range(n):
        piv = max(range(col, n), key=lambda r: abs(m[r][col]))
        if abs(m[piv][col]) < 1e-18:
            raise ValueError("奇异矩阵：参考面拟合失败")
        m[col], m[piv] = m[piv], m[col]
        for r in range(col + 1, n):
            factor = m[r][col] / m[col][col]
            if factor:
                for c in range(col, n + 1):
                    m[r][c] -= factor * m[col][c]
    x = [0.0] * n
    for r in range(n - 1, -1, -1):
        acc = m[r][n] - sum(m[r][c] * x[c] for c in range(r + 1, n))
        x[r] = acc / m[r][r]
    return x


def _basis(x, y):
    return [1.0, x, y]


def reference_plane(ys, xs, mat, edge_x=0.55):
    """只用两侧外缘带拟合未磨损参考平面（倾斜 + 零点偏移），返回系数、残差与样本数。

    后缘带故意不参与拟合：靠立板处同样被踩到，把它当参考会把真实磨损按零处理，
    使 y 向剖面整体前移（本案例的问题一用两套参考带做过对照）。
    """
    ata = [[0.0] * 3 for _ in range(3)]
    atb = [0.0] * 3
    cx = 0.5 * (xs[0] + xs[-1])
    used = 0
    for j, y in enumerate(ys):
        for i, x in enumerate(xs):
            if abs(x - cx) <= edge_x:
                continue
            b = _basis(x - cx, y)
            value = mat[j][i]
            for r in range(3):
                atb[r] += b[r] * value
                for c in range(3):
                    ata[r][c] += b[r] * b[c]
            used += 1
    if used < 12:
        raise ValueError("边缘参考带样本不足，检查栅格尺寸")
    coef = solve_linear(ata, atb)
    resid = 0.0
    for j, y in enumerate(ys):
        for i, x in enumerate(xs):
            if abs(x - cx) <= edge_x:
                continue
            r = mat[j][i] - sum(c * b for c, b in zip(coef, _basis(x - cx, y)))
            resid += r * r
    return coef, math.sqrt(resid / used), used


def detrend(ys, xs, mat, edge_x=0.55):
    """扣除参考平面。返回 (corrected, rms_resid_m, coef)。

    不做负值裁剪：裁剪会把噪声的半边切掉，使前缘高磨损区相对抬升，质心系统性前移
    （本案例实测：裁剪使 p_down 高估约 0.05）。
    """
    coef, rms, _ = reference_plane(ys, xs, mat, edge_x)
    cx = 0.5 * (xs[0] + xs[-1])
    out = [[0.0] * len(xs) for _ in ys]
    for j, y in enumerate(ys):
        for i, x in enumerate(xs):
            base = sum(c * b for c, b in zip(coef, _basis(x - cx, y)))
            out[j][i] = mat[j][i] - base
    return out, rms, coef


def volume_m3(mat):
    return sum(sum(row) for row in mat) * CELL_AREA


def mean_depth_m(mat):
    rows = len(mat)
    cols = len(mat[0])
    return sum(sum(row) for row in mat) / (rows * cols)


def peak_depth_m(mat):
    return max(max(row) for row in mat)


def lateral_profile(xs, mat):
    """x 向剖面：每列对 y 求和再乘格宽，得到沿踏面宽度的"磨损深度-宽度"密度。"""
    rows = len(mat)
    prof = []
    for i, x in enumerate(xs):
        col = sum(mat[j][i] for j in range(rows))
        prof.append(col / rows)
    return prof


def depth_profile(ys, mat):
    """y 向剖面：每行对 x 求均值，得到自鼻端向内的平均磨损深度。"""
    cols = len(mat[0])
    return [sum(row) / cols for row in mat]


def forward_kernel(ys, xs, lanes, p_down, material, passages, kernel=KERNEL, biomech=BIOMECH):
    """正演：把通行次数、方向配比、车道分布与材料参数折算成磨损深度栅格。

    局部 Archard 形式 dh = K * phi(x,y) * F * L / H，phi 为归一化的接触压力分布，
    因此 ∫dh dA 恰好等于 K F L N / H。正演与反演共用这一口径，两者的一致性由独立
    验算脚本按体积守恒另行核对。
    """
    K = material["K"]
    H = material["H_pa"]
    ky = {name: _y_kernel(ys, kernel[name]) for name in ("down", "up")}
    kx = _x_kernel(xs, lanes)
    a = biomech["force_factor_down"] * BIOMECH_N(biomech) * biomech["slide_down_m"]
    b = biomech["force_factor_up"] * BIOMECH_N(biomech) * biomech["slide_up_m"]
    depth = [[0.0] * len(xs) for _ in ys]
    for j in range(len(ys)):
        for i in range(len(xs)):
            pressure = ky["down"][j] * kx[i] * p_down + ky["up"][j] * kx[i] * (1.0 - p_down)
            depth[j][i] = passages * K / H * pressure * (p_down * a + (1.0 - p_down) * b)
    return depth


def BIOMECH_N(biomech=None):
    """体重 × 重力。允许传入改写后的步态参数字典，敏感性分析才不会读到旧值。"""
    bio = biomech or BIOMECH
    return (bio["mass_kg"] + bio["carried_kg"]) * bio["g"]


def _y_kernel(ys, spec):
    """落脚散布与足底接触长度卷积，再按 slide_w 混入一段前滑分量。返回 1/m 的密度。"""
    dy = GEOM["grid_dy_m"]
    half = max(1, int(round(spec["box"] / dy)))
    main = []
    for y in ys:
        acc = 0.0
        for k in range(half):
            offset = (k - (half - 1) / 2.0) * dy
            acc += math.exp(-0.5 * ((y - offset - spec["center"]) / spec["sigma"]) ** 2)
        main.append(acc)
    scale = max(main) or 1.0
    slide = [math.exp(-0.5 * ((y - spec["center"] - spec["slide_shift"]) / spec["slide_sigma"]) ** 2)
             for y in ys]
    slide_scale = max(slide) or 1.0
    raw = [(1.0 - spec["slide_w"]) * m / scale + spec["slide_w"] * sl / slide_scale
           for m, sl in zip(main, slide)]
    total = sum(raw) * dy
    return [v / total for v in raw]


def _x_kernel(xs, lanes):
    raw = []
    for x in xs:
        acc = 0.0
        for lane in lanes:
            acc += lane["w"] * math.exp(-0.5 * ((x - lane["mu"]) / lane["sigma"]) ** 2) \
                / (lane["sigma"] * math.sqrt(2 * math.pi))
        raw.append(acc)
    total = sum(raw) * GEOM["grid_dx_m"]
    return [v / total for v in raw]


def analyze_steps(edge_x=0.55):
    """逐级完成栅格读取、参考面扣除与指标汇总。五问共用这一份中间结果。"""
    grid = load_grid()
    meta = load_meta()
    out = []
    for step in sorted(grid):
        ys, xs, mat = as_matrix(grid[step])
        corr, rms, coef = detrend(ys, xs, mat, edge_x)
        prof = depth_profile(ys, corr)
        out.append({
            "step": step,
            "ys": ys,
            "xs": xs,
            "raw": mat,
            "corr": corr,
            "ref_rms_m": rms,
            "ref_coef": coef,
            "volume_m3": volume_m3(corr),
            "mean_m": mean_depth_m(corr),
            "peak_m": peak_depth_m(corr),
            "profile": prof,
            "centroid": profile_centroid(ys, prof),
            "meta": meta[step],
        })
    return out


# ---------------------------------------------------------------- Archard 反演

def passage_volume_m3(material, p_down, biomech=BIOMECH):
    """单次通行的磨损体积（m^3）。上下行的力与滑移不同，按方向配比加权。"""
    force = BIOMECH_N(biomech)
    vol_down = material["K"] * biomech["force_factor_down"] * force * biomech["slide_down_m"] / material["H_pa"]
    vol_up = material["K"] * biomech["force_factor_up"] * force * biomech["slide_up_m"] / material["H_pa"]
    return p_down * vol_down + (1.0 - p_down) * vol_up


def passages_from_volume(volume_m3, material, p_down, exposure_sum, biomech=BIOMECH):
    """累计通行次数。exposure_sum 为各级相对暴露系数之和（首末级略高）。"""
    return volume_m3 / (passage_volume_m3(material, p_down, biomech) * exposure_sum)


def bowl_mismatch(ys, xs, corr, bowl):
    """把实测场与正演碗形按核心区总量对齐后相减，返回 (残差阵, 峰值, 核心掩码)。

    残差就是"模型解释不了的表面形貌"，包括砂粒凹坑、硬底鞋跟砸痕与扫描噪声。
    """
    peak = max(max(row) for row in bowl) or 1e-12
    floor = 0.25 * peak
    num = den = 0.0
    mask = [[False] * len(xs) for _ in ys]
    for j in range(len(ys)):
        for i in range(len(xs)):
            if bowl[j][i] >= floor:
                mask[j][i] = True
                num += corr[j][i]
                den += bowl[j][i]
    scale = num / den if den else 1.0
    resid = [[corr[j][i] - bowl[j][i] * scale for i in range(len(xs))] for j in range(len(ys))]
    return resid, peak * scale, mask


def texture_stats(resid, mask, peak):
    """核心区残差的相对 RMS 与峰度。值大、峰高说明凹坑密而深。"""
    values = [resid[j][i] / peak for j in range(len(resid)) for i in range(len(resid[0])) if mask[j][i]]
    mean = sum(values) / len(values)
    var = sum((v - mean) ** 2 for v in values) / len(values)
    m4 = sum((v - mean) ** 4 for v in values) / len(values)
    return {
        "rms_ratio": math.sqrt(var),
        "kurtosis": m4 / var ** 2 if var > 0 else 0.0,
        "cells": len(values),
    }


# ---------------------------------------------------------------- 方向偏好

def profile_centroid(ys, prof):
    """剖面的磨损加权质心（自鼻端起算，m）。位置越靠前说明下行占比越高。"""
    total = sum(prof)
    if total <= 0:
        raise ValueError("剖面无磨损")
    return sum(y * v for y, v in zip(ys, prof)) / total


def model_centroid(ys, p_down, kernel=KERNEL):
    """正演模型给出的剖面质心。与材料无关：体积比例在归一化中消掉。"""
    xs = [(i + 0.5) * GEOM["grid_dx_m"] for i in range(int(round(GEOM["width_m"] / GEOM["grid_dx_m"])))]
    lanes = [{"mu": GEOM["width_m"] / 2.0, "sigma": 0.09, "w": 1.0}]
    mat = forward_kernel(ys, xs, lanes, p_down, MATERIALS["A"], 1.0, kernel=kernel)
    return profile_centroid(ys, depth_profile(ys, mat))


def estimate_direction_share(ys, prof, kernel=KERNEL, tol=1e-4):
    """由剖面质心反解下行占比：质心随 p_down 单调下降，用二分法求解。"""
    target = profile_centroid(ys, prof)
    lo, hi = 0.02, 0.98
    if model_centroid(ys, lo, kernel) < model_centroid(ys, hi, kernel):
        raise ValueError("质心与方向的关系不是单调下降，检查核参数")
    for _ in range(60):
        mid = 0.5 * (lo + hi)
        value = model_centroid(ys, mid, kernel)
        if abs(value - target) < tol:
            return mid
        if value > target:
            lo = mid
        else:
            hi = mid
    return 0.5 * (lo + hi)


def band_ratio(ys, prof, front=0.075, rear_from=0.200):
    """前缘带与后缘带的平均磨损比。作为方向偏好的第二判据，与质心互为对照。"""
    front_vals = [v for y, v in zip(ys, prof) if y <= front]
    rear_vals = [v for y, v in zip(ys, prof) if y >= rear_from]
    if not front_vals or not rear_vals:
        raise ValueError("前后带划分超出栅格范围")
    return (sum(front_vals) / len(front_vals)) / (sum(rear_vals) / len(rear_vals))


# ---------------------------------------------------------------- 统计工具

def weighted_quantile(values, weights, q):
    pairs = sorted(zip(values, weights))
    total = sum(w for _, w in pairs)
    acc = 0.0
    for v, w in pairs:
        acc += w
        if acc >= q * total:
            return v
    return pairs[-1][0]


def gmm_fit(centers, weights, k, inits, iters=400, sigma_init=None, sigma_range=(0.03, 0.20)):
    """一维高斯混合的 EM 拟合。centers 为分箱中心，weights 为分箱计数。

    返回 (components, loglik)。分箱计数作为权重，等价于对原始格点做极大似然，
    因此 BIC 的样本量取总格点数。
    """
    n = sum(weights)
    if n <= 0:
        raise ValueError("空剖面")
    mu = list(inits)
    sigma = list(sigma_init) if sigma_init else [max(sigma_range[0], 0.06)] * k
    pi = [1.0 / k] * k
    for _ in range(iters):
        resp = []
        for c in range(k):
            resp.append([pi[c] * _gauss(centers[i], mu[c], sigma[c]) for i in range(len(centers))])
        loglik = 0.0
        for i in range(len(centers)):
            s = sum(resp[c][i] for c in range(k))
            s = max(s, 1e-300)
            loglik += weights[i] * math.log(s)
            for c in range(k):
                resp[c][i] = resp[c][i] / s
        new_mu, new_sigma, new_pi = [], [], []
        for c in range(k):
            wsum = sum(resp[c][i] * weights[i] for i in range(len(centers)))
            if wsum < 1e-9:
                new_mu.append(mu[c])
                new_sigma.append(sigma[c])
                new_pi.append(1e-6)
                continue
            m = sum(resp[c][i] * weights[i] * centers[i] for i in range(len(centers))) / wsum
            v = sum(resp[c][i] * weights[i] * (centers[i] - m) ** 2 for i in range(len(centers))) / wsum
            new_mu.append(m)
            new_sigma.append(min(sigma_range[1], max(math.sqrt(max(v, 1e-10)), sigma_range[0])))
            new_pi.append(wsum / n)
        shift = max(abs(new_mu[c] - mu[c]) for c in range(k))
        mu, sigma, pi = new_mu, new_sigma, new_pi
        if shift < 1e-7:
            break
    comps = [{"mu": mu[c], "sigma": sigma[c], "w": pi[c]} for c in range(k)]
    comps.sort(key=lambda d: d["mu"])
    return comps, loglik


def _gauss(x, mu, sigma):
    return math.exp(-0.5 * ((x - mu) / sigma) ** 2) / (sigma * math.sqrt(2 * math.pi))


def find_peaks(xs, prof, height_ratio=0.25, min_sep=0.25, smooth=3):
    """在剖面上找局部峰作为车道中心。相邻峰距小于 min_sep 视为同一车道。"""
    n = len(prof)
    half = smooth // 2
    sm = []
    for i in range(n):
        window = prof[max(0, i - half):min(n, i + half + 1)]
        sm.append(sum(window) / len(window))
    top = max(sm)
    peaks = []
    for i in range(1, n - 1):
        if sm[i] >= sm[i - 1] and sm[i] > sm[i + 1] and sm[i] >= height_ratio * top:
            peaks.append(i)
    merged = []
    for i in peaks:
        if merged and xs[i] - xs[merged[-1]] < min_sep:
            if sm[i] > sm[merged[-1]]:
                merged[-1] = i
        else:
            merged.append(i)
    return [{"x_m": xs[i], "height": sm[i]} for i in merged]


def bic(loglik, k, n):
    """每个分量 3 个自由参数（权重受和为一约束，按 3k-1 计）。"""
    return -2.0 * loglik + (3 * k - 1) * math.log(max(n, 2))


def theil_sen(xs, ys):
    slopes = []
    for i in range(len(xs)):
        for j in range(i + 1, len(xs)):
            if xs[j] != xs[i]:
                slopes.append((ys[j] - ys[i]) / (xs[j] - xs[i]))
    slopes.sort()
    n = len(slopes)
    slope = slopes[n // 2] if n % 2 else 0.5 * (slopes[n // 2 - 1] + slopes[n // 2])
    intercepts = sorted(y - slope * x for x, y in zip(xs, ys))
    m = len(intercepts)
    intercept = intercepts[m // 2] if m % 2 else 0.5 * (intercepts[m // 2 - 1] + intercepts[m // 2])
    return slope, intercept


def median(values):
    return sorted(values)[len(values) // 2] if len(values) % 2 else \
        0.5 * (sorted(values)[len(values) // 2 - 1] + sorted(values)[len(values) // 2])


def mad(values):
    m = median(values)
    return 1.4826 * median([abs(v - m) for v in values])


def rng(seed):
    return random.Random(seed)


def lognorm(rng_obj, median_value, rel_sd):
    """对数正态抽样：用于硬度、磨损系数这类乘法型不确定度。"""
    sigma = math.sqrt(math.log(1.0 + rel_sd ** 2))
    mu = math.log(median_value)
    return math.exp(rng_obj.gauss(mu, sigma))


def percentile(values, q):
    data = sorted(values)
    if not data:
        raise ValueError("空样本")
    pos = q * (len(data) - 1)
    lo = int(math.floor(pos))
    hi = min(lo + 1, len(data) - 1)
    frac = pos - lo
    return data[lo] * (1 - frac) + data[hi] * frac


# ---------------------------------------------------------------- 输出

def write_csv(name, header, rows):
    import os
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


def trim(value, digits=10):
    """结果 JSON 只保留 10 位有效数字。

    不按小数位截断：单次通行体积在 1e-11 m³ 量级，按小数位截断会直接归零。
    """
    if isinstance(value, float):
        return float("%.*g" % (digits, value))
    if isinstance(value, dict):
        return {k: trim(v, digits) for k, v in value.items()}
    if isinstance(value, list):
        return [trim(v, digits) for v in value]
    return value
