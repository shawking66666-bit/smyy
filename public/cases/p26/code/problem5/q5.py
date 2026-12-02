#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""问题五：材料来源鉴定与使用模式判别。

材料用两个互相独立的观测量：现场回弹硬度 H，以及"磨损阻抗" Θ = H/K。
Θ 由历史通行量、单次通行的力学量与磨损体积共同决定，因此材料鉴定与年代、
人次三条线是耦合的——这一点在正文里必须讲清，不能假装 Θ 是直接测出来的。

使用模式（长期少量 vs 短期集中）用表面纹理：低频的碗形凹陷被扣除之后，
长期低强度磨光留下的是低粗糙度，短期高强度冲击会留下离散凹坑与更高的峰度。
"""
import math

import common as C
import q3
import q4

REGIME_PITS = {"long": (26, 0.15, 0.55), "burst": (220, 0.80, 2.50)}
SCAN_NOISE_MM = 0.15
REGIME_YEARS = {"long": 426, "burst": 45}
LANES = [{"mu": 0.50, "sigma": 0.09, "w": 0.46}, {"mu": 1.10, "sigma": 0.09, "w": 0.54}]


def clean_steps(steps, flagged):
    return [item for item in steps if item["step"] not in flagged]


def weighted_force_length(p_down, biomech=C.BIOMECH):
    """单次通行的等效力 × 滑移（N·m）。Θ 的分母之一，缺了它量纲对不上。"""
    force = C.BIOMECH_N()
    a = biomech["force_factor_down"] * force * biomech["slide_down_m"]
    b = biomech["force_factor_up"] * force * biomech["slide_up_m"]
    return p_down * a + (1.0 - p_down) * b


def theta_observed(volume_median, passages, force_length):
    """Θ = N · F·L / V。纯由可观测量与历史锚点组成，不含任何材料参数。"""
    return passages * force_length / volume_median


def normal_logpdf(value, median_value, rel_sd):
    sigma = math.sqrt(math.log(1.0 + rel_sd ** 2))
    return -0.5 * ((math.log(value) - math.log(median_value)) / sigma) ** 2 - math.log(sigma)


def material_posterior(theta_hat, h_hat, rel_theta):
    """对候选材料做后验：同时用 Θ 与 H，两个判据各自给出 z 与对数似然。"""
    keys = C.HYP["candidates"]
    logs = {}
    rows = []
    for key in keys:
        spec = C.MATERIALS[key]
        theta_ref = spec["H_pa"] / spec["K"]
        ll_theta = normal_logpdf(theta_hat, theta_ref, rel_theta)
        ll_h = normal_logpdf(h_hat, spec["H_pa"], spec["rel_H"])
        logs[key] = ll_theta + ll_h
        rows.append({
            "key": key,
            "name": spec["name"],
            "H_MPa": spec["H_pa"] / 1e6,
            "K": spec["K"],
            "theta_1e11": theta_ref / 1e11,
            "z_H": math.log(h_hat / spec["H_pa"]) / spec["rel_H"],
            "z_theta": math.log(theta_hat / theta_ref) / rel_theta,
        })
    top = max(logs.values())
    norm = sum(math.exp(v - top) for v in logs.values())
    for row in rows:
        row["posterior"] = math.exp(logs[row["key"]] - top) / norm
    rows.sort(key=lambda r: -r["posterior"])
    return rows


def simulated_texture(regime, n_burst_pits, amp_low, amp_high, seed):
    """用正演模型造两个端元情景，标定纹理判别指标。

    两个情景的累计通行次数相同，只有凹坑的数量与幅度不同——这对应
    "同样多的踩踏，是分散在很多年里，还是集中在几十年内"。
    """
    ys, xs = C.grid_axes()
    years = REGIME_YEARS[regime]
    total = 8.09e7
    lanes = LANES
    bowl = C.forward_kernel(ys, xs, lanes, 0.62, C.MATERIALS["A"], total)
    mat = [row[:] for row in bowl]
    rng = C.rng(seed)
    for _ in range(n_burst_pits):
        cx = rng.uniform(0.0, xs[-1])
        cy = rng.uniform(0.0, ys[-1])
        sigma = rng.uniform(0.006, 0.014)
        depth = rng.uniform(amp_low, amp_high) / 1000.0
        for j, y in enumerate(ys):
            for i, x in enumerate(xs):
                if abs(x - cx) > 4 * sigma or abs(y - cy) > 4 * sigma:
                    continue
                mat[j][i] += depth * math.exp(-0.5 * (((x - cx) / sigma) ** 2 + ((y - cy) / sigma) ** 2))
    # 情景数据同样叠加 0.15 mm 的扫描噪声，否则噪声会冒充"纹理"
    rng2 = C.rng(seed + 1)
    for j in range(len(ys)):
        for i in range(len(xs)):
            mat[j][i] += rng2.gauss(0.0, SCAN_NOISE_MM) / 1000.0
    resid, peak, mask = C.bowl_mismatch(ys, xs, mat, bowl)
    return C.texture_stats(resid, mask, peak), years


def measured_texture(steps):
    """把干净级的纹理指标按体积加权汇总，得到整梯的代表值。

    每一级都用同一套正演碗形做参照，因此残差只反映该级自身的表面形貌。
    """
    acc = {"rms_ratio": 0.0, "kurtosis": 0.0}
    weight = 0.0
    for item in steps:
        bowl = C.forward_kernel(item["ys"], item["xs"], LANES, 0.62, C.MATERIALS["A"], 8.09e7)
        resid, peak, mask = C.bowl_mismatch(item["ys"], item["xs"], item["corr"], bowl)
        sig = C.texture_stats(resid, mask, peak)
        w = item["volume_m3"]
        acc["rms_ratio"] += sig["rms_ratio"] * w
        acc["kurtosis"] += sig["kurtosis"] * w
        weight += w
    return {k: v / weight for k, v in acc.items()}


def regime_verdict(measured, long_end, burst_end):
    """判别指数：实测落在两端元连线上的位置。0 端为长期少量，1 端为短期集中。"""
    span = burst_end["rms_ratio"] - long_end["rms_ratio"]
    if abs(span) < 1e-9:
        position = 0.5
    else:
        position = (measured["rms_ratio"] - long_end["rms_ratio"]) / span
    kurt_span = burst_end["kurtosis"] - long_end["kurtosis"]
    kurt_pos = (measured["kurtosis"] - long_end["kurtosis"]) / kurt_span if abs(kurt_span) > 1e-9 else 0.5
    verdict = "长期少量" if position < 0.5 else "短期集中"
    return {
        "position": position,
        "kurtosis_position": kurt_pos,
        "verdict": verdict,
        "agreement": (position < 0.5) == (kurt_pos < 0.5),
    }


def solve():
    steps = C.analyze_steps()
    q4_out = q4.solve()
    flagged = q4_out["flagged_steps"]
    clean = clean_steps(steps, flagged)

    q2_out = C_load_q2_direction()
    q3_out = q3.solve()
    force_length = weighted_force_length(q2_out)
    volume_median = C.median([item["volume_m3"] for item in clean])
    n_hist = q3_out["predicted_passages"]["mid"]
    theta_hat = theta_observed(volume_median, n_hist, force_length)

    hardness = C.hardness_by_step()
    h_clean = [h for step in clean for h in hardness[step["step"]]]
    h_hat = C.median(h_clean)
    rel_theta = math.sqrt(0.25 ** 2 + 0.12 ** 2 + 0.25 ** 2)
    rows = material_posterior(theta_hat, h_hat, rel_theta)

    tex_clean = measured_texture(clean)
    long_end, long_years = simulated_texture("long", *REGIME_PITS["long"], seed=771)
    burst_end, burst_years = simulated_texture("burst", *REGIME_PITS["burst"], seed=772)
    verdict = regime_verdict(tex_clean, long_end, burst_end)

    C.write_csv("result5_material.csv",
                ["候选材料", "代号", "硬度_MPa", "磨损系数K", "磨损阻抗_1e11Pa",
                 "硬度z", "阻抗z", "后验概率"],
                [[row["name"], row["key"], round(row["H_MPa"], 1), row["K"],
                  round(row["theta_1e11"], 3), round(row["z_H"], 2),
                  round(row["z_theta"], 2), round(row["posterior"], 4)] for row in rows])
    C.write_csv("result5_regime.csv",
                ["情景", "代表年限_年", "粗糙度指标", "峰度", "判别位置", "结论"],
                [["实测（干净级加权）", "—", round(tex_clean["rms_ratio"], 4),
                  round(tex_clean["kurtosis"], 3), round(verdict["position"], 3), verdict["verdict"]],
                 ["长期少量端元", long_years, round(long_end["rms_ratio"], 4),
                  round(long_end["kurtosis"], 3), 0.0, "标定基准"],
                 ["短期集中端元", burst_years, round(burst_end["rms_ratio"], 4),
                  round(burst_end["kurtosis"], 3), 1.0, "标定基准"]])

    # 第 7 级单独用硬度判断来源：它整级更换，磨损年限未知，不能并入整梯口径
    h_step7 = C.median(hardness[7]) if 7 in hardness else float("nan")
    nearest = min(C.MATERIALS.items(), key=lambda kv: abs(kv[1]["H_pa"] - h_step7))

    return {
        "volume_median_L": volume_median * 1000.0,
        "theta_1e11": theta_hat / 1e11,
        "theta_rel": rel_theta,
        "hardness_MPa": h_hat / 1e6,
        "n_hist_mid": n_hist,
        "force_length_Nm": force_length,
        "posterior": [{"key": r["key"], "posterior": r["posterior"], "z_theta": r["z_theta"],
                       "z_H": r["z_H"]} for r in rows],
        "best_key": rows[0]["key"],
        "best_prob_pct": rows[0]["posterior"] * 100.0,
        "margin_sigma": abs(rows[1]["z_theta"]) - abs(rows[0]["z_theta"]),
        "second_key": rows[1]["key"],
        "second_prob_pct": rows[1]["posterior"] * 100.0,
        "texture": tex_clean,
        "regime_long": long_end,
        "regime_burst": burst_end,
        "regime_position": verdict["position"],
        "regime_kurtosis_position": verdict["kurtosis_position"],
        "regime_verdict": verdict["verdict"],
        "regime_agreement": verdict["agreement"],
        "step7_hardness_MPa": h_step7 / 1e6,
        "step7_nearest": nearest[0],
        "step7_nearest_name": nearest[1]["name"],
        "excluded_steps": flagged,
    }


def C_load_q2_direction():
    """方向比来自问题二；这里只取它，避免在问题五里重做一遍剖面反演。"""
    import q2
    steps = C.analyze_steps()
    prof = q2.aggregate_profile(steps)
    return C.estimate_direction_share(steps[0]["ys"], prof)


if __name__ == "__main__":
    out = solve()
    print("Θ = %.3e Pa（相对离散 %.0f%%），硬度中位数 %.1f MPa"
          % (out["theta_1e11"] * 1e11, out["theta_rel"] * 100, out["hardness_MPa"]))
    print("材料后验首选 %s，概率 %.1f%%；次选 %s，%.1f%%"
          % (out["best_key"], out["best_prob_pct"], out["second_key"], out["second_prob_pct"]))
    print("使用模式 %s（判别位置 %.2f，峰度位置 %.2f）"
          % (out["regime_verdict"], out["regime_position"], out["regime_kurtosis_position"]))
    print("第 7 级硬度 %.1f MPa，最接近 %s" % (out["step7_hardness_MPa"], out["step7_nearest_name"]))
