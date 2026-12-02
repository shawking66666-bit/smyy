#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""问题一：由磨损体积反演累计通行次数与日均使用频次。

口径：局部 Archard 磨损律 dh = K * phi * F * L / H。体积已知、材料库与步态参数
给出区间，先求单次通行的磨损体积，再由逐级中位数抵消暴露差异和个别修复级，
最后用建造年代估计把"累计次数"折算成"日均人次"。
"""
import common as C

MC_RUNS = 3000
SEED = 20250121
P_DOWN_PRIOR_SD = 0.05


def per_step_rows(steps):
    """逐级结果表：体积、均值、峰值、参考面残差与暴露归一后的累计次数。"""
    rows = []
    for item in steps:
        rows.append({
            "step": item["step"],
            "zone": item["meta"]["zone"],
            "volume_L": item["volume_m3"] * 1000.0,
            "mean_mm": item["mean_m"] * 1000.0,
            "peak_mm": item["peak_m"] * 1000.0,
            "ref_rms_mm": item["ref_rms_m"] * 1000.0,
            "centroid_mm": item["centroid"] * 1000.0,
            "visual": item["meta"]["visual"],
        })
    return rows


def measured_hardness(steps):
    """现场回弹实测的硬度中位数（MPa）。材料鉴定不靠它单独定案，但反演要用。"""
    table = C.hardness_by_step()
    values = [h for step in table for h in table[step]]
    return C.median(values)


def point_estimate(steps, p_down, material, h_pa):
    """逐级中位数法：V_s / (v_passage) 的中位数即该梯的累计通行次数。"""
    mat = dict(material)
    mat["H_pa"] = h_pa
    vp = C.passage_volume_m3(mat, p_down)
    per_step = sorted(item["volume_m3"] / vp for item in steps)
    n_median = C.median(per_step)
    n_sum = sum(item["volume_m3"] for item in steps) / (vp * len(steps))
    return {
        "v_passage_m3": vp,
        "passages_median": n_median,
        "passages_total_over_mean": n_sum,
        "per_step_passages": per_step,
        "volume_total_m3": sum(item["volume_m3"] for item in steps),
        "volume_median_m3": C.median([item["volume_m3"] for item in steps]),
    }


def monte_carlo(steps, p_down_hat, material, h_hat):
    """对磨损系数、硬度、体重、滑移、方向比与年代做联合抽样，给出区间。"""
    rng = C.rng(SEED)
    age_low = C.age_low()
    age_high = C.age_high()
    n_draws, f_draws = [], []
    volumes = [item["volume_m3"] for item in steps]
    for _ in range(MC_RUNS):
        mat = {
            "K": C.lognorm(rng, material["K"], material["rel_K"]),
            "H_pa": C.lognorm(rng, h_hat, 0.06),
        }
        p_down = min(0.95, max(0.05, rng.gauss(p_down_hat, P_DOWN_PRIOR_SD)))
        force_scale = max(0.6, rng.gauss(1.0, 0.08))
        slide_scale = max(0.5, rng.gauss(1.0, 0.15))
        biomech = dict(C.BIOMECH)
        biomech["force_factor_down"] *= force_scale
        biomech["force_factor_up"] *= force_scale
        biomech["slide_down_m"] *= slide_scale
        biomech["slide_up_m"] *= slide_scale
        vp = C.passage_volume_m3(mat, p_down, biomech)
        n_value = C.median([v / vp for v in volumes])
        age = rng.uniform(age_low, age_high)
        n_draws.append(n_value)
        f_draws.append(n_value / (365.0 * age))
    return {
        "passages_median": C.percentile(n_draws, 0.5),
        "passages_low": C.percentile(n_draws, 0.025),
        "passages_high": C.percentile(n_draws, 0.975),
        "daily_median": C.percentile(f_draws, 0.5),
        "daily_low": C.percentile(f_draws, 0.025),
        "daily_high": C.percentile(f_draws, 0.975),
    }


def sensitivity(steps, p_down, material, h_pa):
    """单因子扰动：看哪些假设真正决定结论，为局限一节提供实测依据。"""
    base = point_estimate(steps, p_down, material, h_pa)["passages_median"]
    out = {}
    for label, mutate in [
        ("硬度 +20%", lambda m, b: (dict(m, H_pa=m["H_pa"] * 1.2), b)),
        ("磨损系数 +25%", lambda m, b: (dict(m, K=m["K"] * 1.25), b)),
        ("体重 +10%", lambda m, b: (m, dict(b, mass_kg=b["mass_kg"] * 1.1))),
        ("滑移 +20%", lambda m, b: (m, dict(b, slide_down_m=b["slide_down_m"] * 1.2,
                                            slide_up_m=b["slide_up_m"] * 1.2))),
    ]:
        mat, biomech = mutate(dict(material, H_pa=h_pa), dict(C.BIOMECH))
        vp = C.passage_volume_m3(mat, p_down, biomech)
        value = C.median([item["volume_m3"] / vp for item in steps])
        out[label] = value / base - 1.0
    return out


def edge_band_check(steps):
    """参考带宽度对照：把外缘带从 25 cm 缩到 12 cm，看体积口径的稳定度。"""
    alt = C.analyze_steps(edge_x=0.66)
    base = sum(item["volume_m3"] for item in steps)
    other = sum(item["volume_m3"] for item in alt)
    return {"edge_55_volume_m3": base, "edge_34_volume_m3": other, "relative_diff": other / base - 1.0}


def solve():
    steps = C.analyze_steps()
    p_down = C.estimate_direction_share(steps[3]["ys"], aggregate_profile(steps))
    material = C.MATERIALS[C.HYP["preferred"]]
    h_hat = measured_hardness(steps)
    point = point_estimate(steps, p_down, material, h_hat)
    mc = monte_carlo(steps, p_down, material, h_hat)
    age_mid = C.age_mid()

    rows = per_step_rows(steps)
    C.write_csv("result1_step_volume.csv",
                ["级号", "分区", "磨损体积_L", "平均深度_mm", "峰值深度_mm",
                 "参考面残差_mm", "剖面质心_mm", "现场目视记录"],
                [[r["step"], r["zone"], round(r["volume_L"], 4), round(r["mean_mm"], 3),
                  round(r["peak_mm"], 3), round(r["ref_rms_mm"], 3),
                  round(r["centroid_mm"], 2), r["visual"]] for r in rows])

    return {
        "volume_total_L": point["volume_total_m3"] * 1000.0,
        "volume_mean_L": point["volume_total_m3"] / len(steps) * 1000.0,
        "volume_median_L": point["volume_median_m3"] * 1000.0,
        "mean_depth_mm": sum(r["mean_mm"] for r in rows) / len(rows),
        "peak_depth_mm": max(r["peak_mm"] for r in rows),
        "p_down_used": p_down,
        "hardness_measured_MPa": h_hat / 1e6,
        "v_passage_m3": point["v_passage_m3"],
        "passages": {
            "median": mc["passages_median"],
            "low": mc["passages_low"],
            "high": mc["passages_high"],
            "point": point["passages_median"],
            "sum_route": point["passages_total_over_mean"],
        },
        "daily": {
            "median": mc["daily_median"],
            "low": mc["daily_low"],
            "high": mc["daily_high"],
            "age_mid_years": age_mid,
        },
        "sensitivity": sensitivity(steps, p_down, material, h_hat),
        "edge_band": edge_band_check(steps),
        "per_step": [{"step": r["step"], "volume_L": r["volume_L"],
                      "passages": point["per_step_passages"][i]}
                     for i, r in enumerate(rows)],
    }


def aggregate_profile(steps):
    """把各级校正后的磨损矩阵逐格相加，得到整梯的平均剖面。

    相加而不是取平均：各级暴露不同，但方向偏好是同一批人造成的，
    求和等价于按通行次数加权，剖面形状不随暴露差异变形。
    """
    ys = steps[0]["ys"]
    xs = steps[0]["xs"]
    total = [0.0] * len(ys)
    for item in steps:
        for j, value in enumerate(item["profile"]):
            total[j] += value
    n = len(steps)
    return [v / n for v in total]


if __name__ == "__main__":
    out = solve()
    print("磨损体积合计 %.2f L，逐级均值 %.2f L" % (out["volume_total_L"], out["volume_mean_L"]))
    print("累计通行次数 %.3e（95%% 区间 %.3e–%.3e）"
          % (out["passages"]["median"], out["passages"]["low"], out["passages"]["high"]))
    print("日均人次 %.1f（95%% 区间 %.1f–%.1f）"
          % (out["daily"]["median"], out["daily"]["low"], out["daily"]["high"]))
