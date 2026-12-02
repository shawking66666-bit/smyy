#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""问题二：由磨损剖面的形状反演方向偏好与同时通行人数。

方向偏好看 y 向剖面：下行脚跟落在鼻端附近并前滑，上行脚掌落在踏面中部，
两者重心相差约 0.11 m，因此剖面的磨损质心与前后缘比都随下行占比单调变化。
同时通行人数看 x 向剖面：并行的人各走一条"车道"，车道数就是并排人数。
"""
import math

import common as C

SEED = 20250214
MC_RUNS = 2000
KERNEL_REL_SD = 0.12
LANE_KMAX = 4


def aggregate_matrix(steps):
    """逐格相加各级校正后的磨损矩阵，得到整梯的代表性磨损场。"""
    ys = steps[0]["ys"]
    xs = steps[0]["xs"]
    out = [[0.0] * len(xs) for _ in ys]
    for item in steps:
        for j in range(len(ys)):
            for i in range(len(xs)):
                out[j][i] += item["corr"][j][i] / len(steps)
    return ys, xs, out


def aggregate_profile(steps):
    ys = steps[0]["ys"]
    prof = [0.0] * len(ys)
    for item in steps:
        for j, value in enumerate(item["profile"]):
            prof[j] += value
    return [v / len(steps) for v in prof]


def direction_point(ys, prof):
    """质心法与前后缘比法各给一个下行占比，互为独立判据。"""
    by_centroid = C.estimate_direction_share(ys, prof)
    target = C.band_ratio(ys, prof)
    lo, hi = 0.02, 0.98
    for _ in range(60):
        mid = 0.5 * (lo + hi)
        if model_band_ratio(ys, mid) < target:
            lo = mid
        else:
            hi = mid
    by_band = 0.5 * (lo + hi)
    return by_centroid, by_band


def model_band_ratio(ys, p_down, kernel=C.KERNEL):
    xs = [(i + 0.5) * C.GEOM["grid_dx_m"]
          for i in range(int(round(C.GEOM["width_m"] / C.GEOM["grid_dx_m"])))]
    lanes = [{"mu": C.GEOM["width_m"] / 2.0, "sigma": 0.09, "w": 1.0}]
    mat = C.forward_kernel(ys, xs, lanes, p_down, C.MATERIALS["A"], 1.0, kernel=kernel)
    return C.band_ratio(ys, C.depth_profile(ys, mat))


def perturbed_kernel(rng, rel_sd=KERNEL_REL_SD):
    """核参数抽样：落脚位置、散布与接触长度都存在生物力学上的个体差异。"""
    out = {}
    for name, spec in C.KERNEL.items():
        item = dict(spec)
        item["center"] = C.lognorm(rng, spec["center"], rel_sd)
        item["sigma"] = C.lognorm(rng, spec["sigma"], rel_sd)
        item["box"] = C.lognorm(rng, spec["box"], rel_sd)
        out[name] = item
    return out


def direction_interval(ys, prof, p_hat):
    """核参数扰动下的下行占比区间与"偏好方向"的可信度。

    区间宽说明绝对占比不稳；但若所有抽样都落在 50% 同一侧，
    "偏好下行"这个定性结论仍然成立——两件事分开报告。
    """
    rng = C.rng(SEED)
    draws = []
    for _ in range(MC_RUNS // 8):
        kernel = perturbed_kernel(rng)
        target = C.profile_centroid(ys, prof)
        lo, hi = 0.02, 0.98
        for _ in range(40):
            mid = 0.5 * (lo + hi)
            if C.model_centroid(ys, mid, kernel) > target:
                lo = mid
            else:
                hi = mid
        draws.append(0.5 * (lo + hi))
    like = sum(1 for v in draws if v > 0.5) / len(draws)
    return C.percentile(draws, 0.025), C.percentile(draws, 0.975), max(like, 1.0 - like)


def as_density(xs, prof):
    """把剖面除以积分变成概率密度，才符合高斯混合的似然口径。

    不归一化会让拟合用放大的 sigma 去压低峰高，车道数因此被高估。
    """
    dx = xs[1] - xs[0]
    total = sum(prof) * dx
    return [v / total for v in prof]


def lateral_bic_table(xs, prof, peaks, n_cells):
    """x 向剖面上一维高斯混合的 BIC 选择，返回每个 K 的拟合与 BIC。

    各 K 的初值取该 K 下的等距分位点，唯一的例外是 K 等于峰数时直接用峰位，
    因为这是本题最有物理意义的假设。
    """
    # 权重取每格承担的质量（密度×格宽），这才是直方图似然的正确口径；
    # 若把每个格都当成等权观测，拟合会为了覆盖零磨损区而把 sigma 顶到上界。
    weights = [v * (xs[1] - xs[0]) for v in prof]
    n = float(n_cells)
    table = []
    for k in range(1, LANE_KMAX + 1):
        if k == 1:
            inits = [C.GEOM["width_m"] / 2.0]
        elif k == len(peaks):
            inits = [p["x_m"] for p in peaks]
        else:
            lo, hi = xs[0], xs[-1]
            inits = [lo + (hi - lo) * (i + 0.5) / k for i in range(k)]
        comps, loglik = C.gmm_fit(xs, weights, k, inits)
        # 权重是质量份额，乘以格点数才回到"每个格一次观测"的似然量级，
        # 否则 BIC 的惩罚项会压过拟合改进，恒选 K=1。
        table.append({"k": k, "components": comps, "loglik": loglik * n,
                      "bic": C.bic(loglik * n, k, n)})
    return table


def lane_report(table, peaks):
    """车道数、中心、权重与间距。间距小于 0.28 m 视为单列而不是并排。

    中心取剖面的峰位（直接可读），权重与宽度取该 K 下的高斯混合拟合，
    这样"几条道"与"各道承担多少"分别是原始证据与模型估计，不混为一谈。
    """
    centers = [p["x_m"] for p in peaks]
    best = next((row for row in table if row["k"] == len(peaks)), table[0])
    comps = {round(c["mu"], 3): c for c in best["components"]}
    sigmas = []
    weights = []
    for center in centers:
        nearest = min(comps.values(), key=lambda c: abs(c["mu"] - center))
        sigmas.append(nearest["sigma"])
        weights.append(nearest["w"])
    spacings = [centers[i + 1] - centers[i] for i in range(len(centers) - 1)]
    spacing = min(spacings) if spacings else 0.0
    side_by_side = len(centers) >= 2 and spacing >= 0.28
    return {
        "lane_count": len(centers),
        "centers_m": centers,
        "weights": weights,
        "sigmas_m": sigmas,
        "min_spacing_m": spacing,
        "side_by_side": side_by_side,
        "persons_side_by_side": len(centers) if side_by_side else 1,
    }


def solve():
    steps = C.analyze_steps()
    ys, xs, mat = aggregate_matrix(steps)
    prof = C.depth_profile(ys, mat)
    p_centroid, p_band = direction_point(ys, prof)
    low, high, like = direction_interval(ys, prof, p_centroid)

    xprof = C.lateral_profile(xs, mat)
    peaks = C.find_peaks(xs, xprof)
    table = lateral_bic_table(xs, as_density(xs, xprof), peaks, len(ys) * len(xs))
    bics = {row["k"]: row["bic"] for row in table}
    k_best = min(bics, key=lambda k: bics[k])
    lanes = lane_report(table, peaks)

    # 方向偏好修正：深度的混合权重被上下行的力与滑移差异放大，这里只报告占比差异
    skew = p_centroid - 0.5

    C.write_csv("result2_profile.csv",
                ["y_m", "平均磨损_mm", "下行核贡献_mm", "上行核贡献_mm", "模型合计_mm"],
                profile_rows(ys, prof, p_centroid))
    C.write_csv("result2_xprofile.csv",
                ["x_m", "平均磨损_mm", "平滑后_mm"],
                xprofile_rows(xs, xprof))
    C.write_csv("result2_lanes.csv",
                ["车道数K", "BIC", "相对最优差值", "各分量中心_m", "各分量权重", "各分量宽度_m"],
                [[row["k"], round(row["bic"], 3),
                  round(row["bic"] - bics[k_best], 3),
                  " / ".join("%.3f" % c["mu"] for c in row["components"]),
                  " / ".join("%.3f" % c["w"] for c in row["components"]),
                  " / ".join("%.3f" % c["sigma"] for c in row["components"])] for row in table])

    return {
        "p_down_centroid": p_centroid,
        "p_down_band": p_band,
        "p_down_low": low,
        "p_down_high": high,
        "p_down_pct": p_centroid * 100.0,
        "direction_confidence_pct": like * 100.0,
        "peak_positions_m": [p["x_m"] for p in peaks],
        "lane_count_bic": k_best,
        "p_up_pct": (1.0 - p_centroid) * 100.0,
        "direction_skew": skew,
        "preferred_direction": "下行" if p_centroid > 0.5 else "上行",
        "centroid_mm": C.profile_centroid(ys, prof) * 1000.0,
        "band_ratio": C.band_ratio(ys, prof),
        "lane_count": lanes["lane_count"],
        "lane_centers_m": lanes["centers_m"],
        "lane_weights": lanes["weights"],
        "lane_spacing_m": lanes["min_spacing_m"],
        "side_by_side": lanes["side_by_side"],
        "persons_side_by_side": lanes["persons_side_by_side"],
        "bic": {str(row["k"]): row["bic"] for row in table},
        "bic_gap_2_3": bics.get(3, 0.0) - bics.get(2, 0.0),
        "method_gap": abs(p_band - p_centroid),
    }


def xprofile_rows(xs, prof):
    """横向剖面原始列和，配合峰位与高斯拟合一起展示。"""
    half = 2
    sm = []
    for i in range(len(prof)):
        window = prof[max(0, i - half):min(len(prof), i + half + 1)]
        sm.append(sum(window) / len(window))
    return [[round(x, 4), round(prof[i] * 1000.0, 4), round(sm[i] * 1000.0, 4)]
            for i, x in enumerate(xs)]


def profile_rows(ys, prof, p_down):
    """把实测剖面与模型两端核的贡献拆开，展示"前缘峰 + 后部肩"的来由。"""
    xs = [(i + 0.5) * C.GEOM["grid_dx_m"]
          for i in range(int(round(C.GEOM["width_m"] / C.GEOM["grid_dx_m"])))]
    lanes = [{"mu": C.GEOM["width_m"] / 2.0, "sigma": 0.09, "w": 1.0}]
    down = C.forward_kernel(ys, xs, lanes, 1.0, C.MATERIALS["A"], 1.0)
    up = C.forward_kernel(ys, xs, lanes, 0.0, C.MATERIALS["A"], 1.0)
    dprof = C.depth_profile(ys, down)
    uprof = C.depth_profile(ys, up)
    scale = sum(prof) / (sum(dprof) * p_down + sum(uprof) * (1.0 - p_down))
    rows = []
    for j, y in enumerate(ys):
        rows.append([round(y, 4),
                     round(prof[j] * 1000.0, 3),
                     round(dprof[j] * scale * p_down * 1000.0, 3),
                     round(uprof[j] * scale * (1.0 - p_down) * 1000.0, 3),
                     round((dprof[j] * p_down + uprof[j] * (1.0 - p_down)) * scale * 1000.0, 3)])
    return rows


if __name__ == "__main__":
    out = solve()
    print("下行占比 %.1f%%（区间 %.1f–%.1f%%），前后缘比 %.2f，质心 %.1f mm"
          % (out["p_down_pct"], out["p_down_low"] * 100, out["p_down_high"] * 100,
             out["band_ratio"], out["centroid_mm"]))
    print("车道数 %d，中心 %s，间距 %.2f m，并排 %s"
          % (out["lane_count"], ["%.2f" % c for c in out["lane_centers_m"]],
             out["lane_spacing_m"], out["side_by_side"]))
