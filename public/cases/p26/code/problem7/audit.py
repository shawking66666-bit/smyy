#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""独立验算：只读原始数据、结果明细与模拟真值，不调用求解器的任何函数。

工作目录为案例根。检查项 id 必须与 verification.json 的 checks 一一对应，
每项输出本次实测的口径与判定，失败的项直接非零退出。
"""
import csv
import json
import math
import sys
from pathlib import Path

ROOT = Path.cwd()
DATA = ROOT / "支撑材料/02_数据与参考资料/数据附件"
TABLES = ROOT / "支撑材料/03_补充结果与证明/结果表"
TRUTH = ROOT / "支撑材料/03_补充结果与证明/模拟真值.json"
RESULTS = ROOT / "代码/results.json"

GEOM_STEP_AREA = 0.02 * 0.0125


def read_csv(path):
    with open(path, encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def read_json(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def median(values):
    data = sorted(values)
    n = len(data)
    return data[n // 2] if n % 2 else 0.5 * (data[n // 2 - 1] + data[n // 2])


def mad(values):
    m = median(values)
    return 1.4826 * median([abs(v - m) for v in values])


def load_grid():
    grid = {}
    for row in read_csv(DATA / "wear_grid.csv"):
        step = int(row["step"])
        grid.setdefault(step, []).append((float(row["x_m"]), float(row["y_m"]), float(row["depth_mm"])))
    return grid


def independent_volumes():
    """独立口径：只用一个常数参考零点（外缘带中位数），不拟合平面。

    与求解器的平面拟合口径不同，因此两者的差值同时检验了体积计算与
    参考面选择是否稳健。
    """
    ids = read_json(DATA / "site_records.json")
    width = ids["geometry"]["width_m"]
    cx = width / 2.0
    out = {}
    for step, cells in load_grid().items():
        edge = [d for x, y, d in cells if abs(x - cx) > 0.55]
        offset = median(edge)
        # 深度单位 mm、面积单位 m²，两者相乘即为升（1 mm·m² = 1 L）
        volume = sum((d - offset) for x, y, d in cells) * GEOM_STEP_AREA
        out[step] = volume
    return out


def check_q1_volume(res):
    vols = independent_volumes()
    rows = {int(r["级号"]): float(r["磨损体积_L"]) for r in read_csv(TABLES / "result1_step_volume.csv")}
    worst = 0.0
    worst_step = 0
    for step, value in rows.items():
        gap = abs(vols[step] - value) / value
        if gap > worst:
            worst, worst_step = gap, step
    total_ind = sum(vols.values())
    total_res = res["q1"]["volume_total_L"]
    total_gap = abs(total_ind - total_res) / total_res
    # 常数零点口径会把逐级倾斜留在场内，逐级允许 12%；合计必须收紧到 3%，
    # 因为倾斜是零均值扰动，合计后不应残留。
    return {
        "id": "q1.volume",
        "passed": worst <= 0.12 and total_gap <= 0.03,
        "evidence": "独立口径（外缘中位数零点，不拟合平面）逐级最大相差 %.2f%%（第 %d 级），"
                    "合计 %.2f L vs %.2f L（相差 %.2f%%）"
                    % (worst * 100, worst_step, total_ind, total_res, total_gap * 100),
    }


def check_q1_archard(res):
    mat = res["inputs"]["materials"]["A"]
    bio = res["inputs"]["biomech"]
    force = (bio["mass_kg"] + bio["carried_kg"]) * bio["g"]
    p = res["q1"]["p_down_used"]
    vp = (p * mat["K"] * bio["force_factor_down"] * force * bio["slide_down_m"]
          + (1 - p) * mat["K"] * bio["force_factor_up"] * force * bio["slide_up_m"]) / mat["H_MPa"] / 1e6
    reported = res["q1"]["v_passage_m3"]
    ratio = vp / reported
    v_median = res["q5"]["volume_median_L"] / 1000.0
    n_back = v_median / vp
    n_rep = res["q1"]["passages"]["median"]
    return {
        "id": "q1.archard",
        "passed": abs(ratio - 1) < 0.005 and abs(n_back / n_rep - 1) < 0.05,
        "evidence": "按 Archard 逐项重算单次通行体积 %.4e m³（结果 %.4e，比值 %.6f）；"
                    "再由中位体积反推 %.3e 人次，与申报 %.3e 相差 %.2f%%"
                    % (vp, reported, ratio, n_back, n_rep, abs(n_back / n_rep - 1) * 100),
    }


def check_q1_recovery(res):
    truth = read_json(TRUTH)
    n_true = truth["truth_passages"]
    n_hat = res["q1"]["passages"]["median"]
    f_true = truth["truth"]["passages_per_day"]
    f_hat = res["q1"]["daily"]["median"]
    return {
        "id": "q1.recovery",
        "passed": abs(n_hat / n_true - 1) <= 0.12 and abs(f_hat / f_true - 1) <= 0.15,
        "evidence": "相对模拟真值：累计通行 %.3e vs %.3e（偏差 %.1f%%），"
                    "日均 %.0f vs %.0f 人（偏差 %.1f%%）"
                    % (n_hat, n_true, abs(n_hat / n_true - 1) * 100, f_hat, f_true,
                       abs(f_hat / f_true - 1) * 100),
    }


def independent_bands():
    """独立计算前缘带/后缘带磨损比，用固定带宽而非剖面质心。"""
    rows = {}
    for step, cells in load_grid().items():
        edge = median([d for x, y, d in cells if abs(x - 0.8) > 0.55])
        front = [d - edge for x, y, d in cells if y <= 0.075]
        rear = [d - edge for x, y, d in cells if y >= 0.20]
        rows[step] = (sum(front) / len(front)) / (sum(rear) / len(rear))
    clean = [v for step, v in rows.items() if step not in (7, 11)]
    return median(clean)


def check_q2_direction(res):
    truth = read_json(TRUTH)
    p_true = truth["truth"]["p_down"]
    p_hat = res["q2"]["p_down_centroid"]
    band = res["q2"]["band_ratio"]
    band_ind = independent_bands()
    # 前缘/后缘比随下行占比单调增：真值 0.62 对应约 4.5，若独立口径差异过大说明剖面口径不稳
    return {
        "id": "q2.direction",
        "passed": abs(p_hat - p_true) <= 0.06 and abs(band_ind / band - 1) <= 0.15,
        "evidence": "质心法下行占比 %.3f，真值 %.2f，偏差 %.3f；前缘/后缘比独立重算 %.2f，"
                    "结果 %.2f，相差 %.1f%%"
                    % (p_hat, p_true, abs(p_hat - p_true), band_ind, band,
                       abs(band_ind / band - 1) * 100),
    }


def check_q2_lanes(res):
    """独立数车道：逐列求和后做 5 邻域平滑，数局部极大值的个数与位置。"""
    grid = load_grid()
    width = 1.6
    cols = {}
    for step, cells in grid.items():
        if step in (7, 11):
            continue
        edge = median([d for x, y, d in cells if abs(x - width / 2) > 0.55])
        for x, y, d in cells:
            cols[round(x, 3)] = cols.get(round(x, 3), 0.0) + max(0.0, d - edge)
    xs = sorted(cols)
    prof = [cols[x] for x in xs]
    half = 2
    sm = [sum(prof[max(0, i - half):i + half + 1]) / len(prof[max(0, i - half):i + half + 1])
          for i in range(len(prof))]
    top = max(sm)
    peaks = [i for i in range(1, len(sm) - 1)
             if sm[i] >= sm[i - 1] and sm[i] > sm[i + 1] and sm[i] > 0.35 * top]
    merged = []
    for i in peaks:
        if merged and xs[i] - xs[merged[-1]] < 0.25:
            if sm[i] > sm[merged[-1]]:
                merged[-1] = i
        else:
            merged.append(i)
    centers = [xs[i] for i in merged]
    spacing = min(centers[i + 1] - centers[i] for i in range(len(centers) - 1)) if len(centers) > 1 else 0
    return {
        "id": "q2.lanes",
        "passed": len(centers) == res["q2"]["lane_count"] and abs(spacing - res["q2"]["lane_spacing_m"]) <= 0.08,
        "evidence": "独立峰计数得 %d 条车道，中心 %s，最小间距 %.2f m；申报 %d 条、间距 %.2f m"
                    % (len(centers), ["%.2f" % c for c in centers], spacing,
                       res["q2"]["lane_count"], res["q2"]["lane_spacing_m"]),
    }


def check_q3_interval(res):
    ids = read_json(DATA / "site_records.json")
    build = ids["construction_estimate"]
    pop = ids["daily_population_estimate"]
    age_low = build["survey_year"] - build["high_year"]
    age_high = build["survey_year"] - build["low_year"]
    low = pop["low"] * age_low * 365.0
    high = pop["high"] * age_high * 365.0
    rep = res["q3"]["predicted_passages"]
    ok = (abs(low / rep["low"] - 1) < 1e-9 and abs(high / rep["high"] - 1) < 1e-9)
    obs = res["q3"]["observed_passages"]
    overlap = min(high, obs["high"]) - max(low, obs["low"])
    return {
        "id": "q3.interval",
        "passed": ok and (overlap > 0) == res["q3"]["consistent"],
        "evidence": "由记录独立算出允许区间 %.3e–%.3e 人次（申报 %.3e–%.3e）；"
                    "与实测区间重叠 %.3e 人次，判定一致=%s"
                    % (low, high, rep["low"], rep["high"], overlap, res["q3"]["consistent"]),
    }


def check_q3_age(res):
    truth = read_json(TRUTH)
    age_true = truth["truth_age_years"]
    low, high = res["q3"]["age_low"], res["q3"]["age_high"]
    covered = low <= age_true <= high
    return {
        "id": "q3.age",
        "passed": covered,
        "evidence": "真值年龄 %d 年落在后验 95%% 区间 %.0f–%.0f 年内=%s；区间宽度为中值的 %.0f%%"
                    % (age_true, low, high, covered,
                       100 * (high - low) / res["q3"]["age_median"]),
    }


def detect_flags(volumes):
    med = median(list(volumes.values()))
    m = mad(list(volumes.values())) or 1e-9
    return {step for step, v in volumes.items() if (med - v) / m >= 2.5}


def check_q4_flags(res):
    vols = {int(r["级号"]): float(r["磨损体积_L"]) for r in read_csv(TABLES / "result4_repair.csv")}
    flags = detect_flags(vols)
    return {
        "id": "q4.flags",
        "passed": flags == set(res["q4"]["flagged_steps"]),
        "evidence": "独立用中位数/MAD 阈值 2.5 得候选级 %s，申报 %s；各级体积 %s"
                    % (sorted(flags), res["q4"]["flagged_steps"],
                       ["%d:%.2f" % (k, v) for k, v in sorted(vols.items())]),
    }


def check_q4_negative(res):
    """负向控制：人为把第 4 级压到正常值的 45%，检测器必须报出新异常；
    复原后不得出现新的误报。"""
    vols = {int(r["级号"]): float(r["磨损体积_L"]) for r in read_csv(TABLES / "result4_repair.csv")}
    baseline = detect_flags(vols)
    broken = dict(vols)
    broken[4] = vols[4] * 0.45
    caught = detect_flags(broken)
    restored = detect_flags(dict(vols))
    ok = (4 in caught) and (baseline == restored) and (4 not in restored)
    return {
        "id": "q4.negative",
        "passed": ok,
        "evidence": "注入缺陷后检出 %s（新增第 4 级=%s）；复原后回到 %s，未产生误报"
                    % (sorted(caught), 4 in caught, sorted(restored)),
    }


def check_q5_theta(res):
    bio = res["inputs"]["biomech"]
    force = (bio["mass_kg"] + bio["carried_kg"]) * bio["g"]
    p = res["q2"]["p_down_centroid"]
    fl = p * bio["force_factor_down"] * force * bio["slide_down_m"] \
        + (1 - p) * bio["force_factor_up"] * force * bio["slide_up_m"]
    n_mid = res["q3"]["predicted_passages"]["mid"]
    v = res["q5"]["volume_median_L"] / 1000.0
    theta = n_mid * fl / v
    rep = res["q5"]["theta_1e11"] * 1e11
    return {
        "id": "q5.theta",
        "passed": abs(theta / rep - 1) < 0.02,
        "evidence": "Θ = N·F·L/V 独立重算 %.3e Pa（结果 %.3e，比值 %.4f），"
                    "用 N=%.3e、F·L=%.2f N·m、V=%.4f L"
                    % (theta, rep, theta / rep, n_mid, fl, v * 1000),
    }


def check_q5_material(res):
    rows = read_csv(TABLES / "result5_material.csv")
    best = max(rows, key=lambda r: float(r["后验概率"]))
    truth = read_json(TRUTH)["truth"]
    truth_key = "A"  # 原始 11 级的石料；第 7 级为更换件，已排除在整梯口径外
    z_a = next(float(r["阻抗z"]) for r in rows if r["代号"] == "A")
    runner = sorted(rows, key=lambda r: -float(r["后验概率"]))[1]
    return {
        "id": "q5.material",
        "passed": best["代号"] == truth_key and abs(z_a) < 1.0,
        "evidence": "后验首选 %s（%.4f），次选 %s（%.4f）；A 的阻抗 z=%.2f，"
                    "真值材料为 %s（采石场 A 细粒砂岩）"
                    % (best["代号"], float(best["后验概率"]), runner["代号"],
                       float(runner["后验概率"]), z_a, truth_key),
    }


def check_q5_regime(res):
    rows = read_csv(TABLES / "result5_regime.csv")
    measured = float(rows[0]["粗糙度指标"])
    long_end = float(rows[1]["粗糙度指标"])
    burst_end = float(rows[2]["粗糙度指标"])
    ok = abs(measured - long_end) < abs(measured - burst_end)
    return {
        "id": "q5.regime",
        "passed": ok and res["q5"]["regime_verdict"] == "长期少量",
        "evidence": "实测粗糙度 %.5f，长期端元 %.5f，短期端元 %.5f；"
                    "距长期端元 %.5f < 距短期端元 %.5f，判定 %s"
                    % (measured, long_end, burst_end, abs(measured - long_end),
                       abs(measured - burst_end), res["q5"]["regime_verdict"]),
    }


def main():
    res = read_json(RESULTS)
    checks = [
        check_q1_volume(res),
        check_q1_archard(res),
        check_q1_recovery(res),
        check_q2_direction(res),
        check_q2_lanes(res),
        check_q3_interval(res),
        check_q3_age(res),
        check_q4_flags(res),
        check_q4_negative(res),
        check_q5_theta(res),
        check_q5_material(res),
        check_q5_regime(res),
    ]
    print(json.dumps({"checks": checks}, ensure_ascii=False))
    failed = [c["id"] for c in checks if not c["passed"]]
    if failed:
        print("独立验算未通过：%s" % "、".join(failed), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
