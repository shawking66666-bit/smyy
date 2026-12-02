#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""问题四：识别修复与翻新。

三条互不依赖的证据：
① 逐级磨损体积相对同梯中位数的稳健偏离（修复过的级磨损年限短，体积明显偏低）；
② 回弹硬度相对同梯中位数的比值（新补石料未风化，硬度偏高）；
③ 横向剖面的跳变（嵌补块与原件之间有清晰接缝，磨损深度在接缝处断裂）。

三项各自给出统计量，任一项越界即列为候选，并写明依据的是哪一项。
"""
import common as C

VOLUME_Z_LIMIT = 2.5
HARDNESS_RATIO_LIMIT = 1.25
SPREAD_RATIO_LIMIT = 2.5
JUMP_RATIO_LIMIT = 2.5


def step_statistics(steps):
    """逐级统计量。稳健 z 用中位数与 MAD，避免低磨损级本身把均值拉偏。"""
    volumes = [item["volume_m3"] * 1000.0 for item in steps]
    vol_median = C.median(volumes)
    vol_mad = C.mad(volumes) or 1e-9
    hardness = C.hardness_by_step()
    means = {step: sum(values) / len(values) for step, values in hardness.items()}
    spreads = {step: max(values) - min(values) for step, values in hardness.items()}
    h_median = C.median(list(means.values()))
    h_mad = C.mad(list(means.values())) or 1e-9
    spread_median = C.median(list(spreads.values())) or 1e-9

    rows = []
    for item, volume in zip(steps, volumes):
        step = item["step"]
        h = means.get(step, float("nan"))
        rows.append({
            "step": step,
            "volume_L": volume,
            "volume_z": (vol_median - volume) / vol_mad,
            "hardness_MPa": h / 1e6,
            "hardness_ratio": h / h_median,
            "hardness_z": (h - h_median) / h_mad,
            "hardness_spread": spreads.get(step, 0.0) / 1e6,
            "spread_ratio": (spreads.get(step, 0.0) / spread_median),
            "jump": lateral_jump(item["xs"], item["corr"]),
        })
    base = C.median([row["jump"] for row in rows]) or 1e-9
    for row in rows:
        row["jump_ratio"] = row["jump"] / base
    return rows, {"volume_median_L": vol_median, "volume_mad_L": vol_mad,
                  "hardness_median_MPa": h_median / 1e6,
                  "spread_median_MPa": spread_median / 1e6,
                  "jump_median": base}


def lateral_jump(xs, mat):
    """横向剖面的最大相对跳变：嵌补边界会在相邻两列之间造成突然的深度变化。"""
    rows = len(mat)
    prof = [sum(mat[j][i] for j in range(rows)) / rows for i in range(len(xs))]
    diffs = [abs(prof[i + 1] - prof[i]) for i in range(len(prof) - 1)]
    # 用中位数而不是均值做分母：正常磨损的逐列变化很小，接缝是少数异常点
    typical = C.median([d for d in diffs if d > 0]) or 1e-12
    return max(diffs) / typical


def classify(row):
    """按三条判据逐项标注，返回 (是否候选, 依据列表)。"""
    reasons = []
    if row["volume_z"] >= VOLUME_Z_LIMIT:
        reasons.append("体积偏离")
    if row["hardness_ratio"] >= HARDNESS_RATIO_LIMIT:
        reasons.append("硬度偏高")
    if row["spread_ratio"] >= SPREAD_RATIO_LIMIT:
        reasons.append("级内硬度散差")
    if row["jump_ratio"] >= JUMP_RATIO_LIMIT:
        reasons.append("横向跳变")
    return bool(reasons), reasons


def adjacent_profile(steps, step):
    """取出某级与相邻两级的 y 向剖面，用于判断"整级更换"还是"局部嵌补"。"""
    item = next(x for x in steps if x["step"] == step)
    return {
        "step": step,
        "profile_mm": [round(v * 1000.0, 3) for v in item["profile"]],
        "mean_mm": item["mean_m"] * 1000.0,
    }


def solve():
    steps = C.analyze_steps()
    rows, base = step_statistics(steps)
    flagged = []
    for row in rows:
        hit, reasons = classify(row)
        row["flag"] = hit
        row["reasons"] = reasons
        if hit:
            flagged.append(row)

    csv_rows = []
    for row in rows:
        csv_rows.append([
            row["step"], round(row["volume_L"], 4), round(row["volume_z"], 2),
            round(row["hardness_MPa"], 2), round(row["hardness_ratio"], 3),
            round(row["hardness_z"], 2), round(row["hardness_spread"], 2),
            round(row["spread_ratio"], 2), round(row["jump_ratio"], 2),
            "候选修复" if row["flag"] else "未见异常",
            "、".join(row["reasons"]) if row["reasons"] else "—",
        ])
    C.write_csv("result4_repair.csv",
                ["级号", "磨损体积_L", "体积稳健z", "硬度_MPa", "硬度比",
                 "硬度稳健z", "级内硬度散差_MPa", "散差倍数", "横向跳变倍数", "判定", "越界判据"],
                csv_rows)

    lateral = []
    for item in steps:
        cols = [sum(item["corr"][j][i] for j in range(len(item["ys"]))) / len(item["ys"]) * 1000.0
                for i in range(len(item["xs"]))]
        for i, x in enumerate(item["xs"]):
            lateral.append([item["step"], round(x, 4), round(cols[i], 4)])
    C.write_csv("result4_lateral.csv", ["级号", "x_m", "列均磨损_mm"], lateral)

    # 整级更换与局部嵌补的形态差别：前者整级剖面都浅，后者只在某段区间浅
    shape = {}
    for row in flagged:
        item = next(x for x in steps if x["step"] == row["step"])
        cols = [round(sum(item["corr"][j][i] for j in range(len(item["ys"]))) / len(item["ys"]) * 1000.0, 3)
                for i in range(len(item["xs"]))]
        half = len(cols) // 2
        left = sum(cols[:half]) / half
        right = sum(cols[half:]) / (len(cols) - half)
        shape[row["step"]] = {
            "left_mean_mm": left,
            "right_mean_mm": right,
            "asymmetry": abs(left - right) / max(left, right, 1e-9),
            "kind": "局部嵌补" if abs(left - right) / max(left, right, 1e-9) > 0.2 else "整级更换",
        }

    return {
        "thresholds": {"volume_z": VOLUME_Z_LIMIT,
                       "hardness_ratio": HARDNESS_RATIO_LIMIT,
                       "spread_ratio": SPREAD_RATIO_LIMIT,
                       "jump_ratio": JUMP_RATIO_LIMIT},
        "baseline": base,
        "n_flagged": len(flagged),
        "flagged_steps": [row["step"] for row in flagged],
        "max_volume_z": max(row["volume_z"] for row in rows),
        "max_jump_ratio": max(row["jump_ratio"] for row in rows),
        "hardness_max_ratio": max(row["hardness_ratio"] for row in rows),
        "spread_max_ratio": max(row["spread_ratio"] for row in rows),
        "shape": shape,
        "steps": [{"step": row["step"], "volume_L": row["volume_L"], "volume_z": row["volume_z"],
                   "hardness_ratio": row["hardness_ratio"],
                   "spread_ratio": row["spread_ratio"], "jump_ratio": row["jump_ratio"],
                   "flag": row["flag"], "reasons": row["reasons"]} for row in rows],
        "profiles": [adjacent_profile(steps, row["step"]) for row in flagged],
    }


if __name__ == "__main__":
    out = solve()
    print("候选修复级", out["flagged_steps"],
          "（体积 z 上限 %.1f，最大 %.2f；跳变倍数上限 %.1f，最大 %.2f）"
          % (out["thresholds"]["volume_z"], out["max_volume_z"],
             out["thresholds"]["jump_ratio"], out["max_jump_ratio"]))
    for step, info in out["shape"].items():
        print("第 %d 级形态：%s（左右均值 %.2f / %.2f mm）"
              % (step, info["kind"], info["left_mean_mm"], info["right_mean_mm"]))
