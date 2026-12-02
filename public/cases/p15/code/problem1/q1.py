# -*- coding: utf-8 -*-
"""问题一：单车总量与 15 个点位 7 个时刻的分布估计。

附件1是抽样调查表：每个观测日每个时刻只调查了部分点位，且 '200+' 是删失值。
做法：按作息表把题面时刻映射到最近实测时刻，用加权中位数整合 5 天观测；
缺失格用「点位基线 × 时刻活跃度」补值；删失值以 200 计入并单独标注。
"""
import statistics

import common as cm


def collect_observations(records):
    """把原始表整理为 {(点位, 题面时刻): [(计数, 时间偏差分钟)]}。"""
    samples = {(point, target): [] for point in cm.POINTS for target in cm.TARGET_TIMES}
    for day, by_minute in records.items():
        for target in cm.TARGET_TIMES:
            slot = cm.nearest_slot(day, target)
            gap = abs(slot - cm.to_minutes(target))
            bucket = by_minute.get(slot, {})
            for point, value in bucket.items():
                samples[(point, target)].append((value, gap))
    return samples


def point_baselines(records):
    """每个点位的全样本中位数，用于缺失值补全的基线。"""
    pooled = {point: [] for point in cm.POINTS}
    for by_minute in records.values():
        for bucket in by_minute.values():
            for point, value in bucket.items():
                pooled[point].append(value)
    return {p: statistics.median(v) if v else 0.0 for p, v in pooled.items()}


def time_activity(records):
    """每个题面时刻的平均活跃度，由该时刻实测点位数均摊后估计。"""
    totals = {}
    for target in cm.TARGET_TIMES:
        per_day = []
        for day in cm.DAY_NAMES:
            slot = cm.nearest_slot(day, target)
            bucket = records.get(day, {}).get(slot, {})
            if bucket:
                per_day.append(sum(bucket.values()) / len(bucket) * len(cm.POINTS))
        totals[target] = statistics.mean(per_day) if per_day else 0.0
    return totals


def estimate_matrix(records):
    """估计 15×7 的分布矩阵，返回 (矩阵, 观测覆盖数, 删失计数)。"""
    samples = collect_observations(records)
    baseline = point_baselines(records)
    activity = time_activity(records)
    grand = statistics.mean(activity.values()) if activity else 1.0
    matrix, coverage, censored = {}, {}, {}
    for point in cm.POINTS:
        matrix[point] = {}
        coverage[point] = {}
        censored[point] = {}
        for target in cm.TARGET_TIMES:
            values = samples[(point, target)]
            if values:
                estimate = cm.weighted_median([(v, 1.0 / (1.0 + gap / 60.0))
                                               for v, gap in values])
                coverage[point][target] = len(values)
                censored[point][target] = sum(1 for v, _ in values if v >= 200)
            else:
                ratio = activity[target] / grand if grand else 1.0
                estimate = baseline[point] * ratio
                coverage[point][target] = 0
                censored[point][target] = 0
            matrix[point][target] = max(0.0, round(estimate, 1))
    return matrix, coverage, censored


def fleet_estimate(matrix):
    """总量按 7 个时刻估计值取中位数，附均值与极差。"""
    totals = {t: sum(matrix[p][t] for p in cm.POINTS) for t in cm.TARGET_TIMES}
    values = list(totals.values())
    return {
        "by_time": {t: round(v, 1) for t, v in totals.items()},
        "point": round(statistics.median(values), 1),
        "mean": round(statistics.mean(values), 1),
        "min": round(min(values), 1),
        "max": round(max(values), 1),
        "range": round(max(values) - min(values), 1),
    }


def peak_profile(matrix):
    """按时刻给出最大点位及其数量，供后续高峰期定位。"""
    profile = {}
    for target in cm.TARGET_TIMES:
        rank = sorted(((matrix[p][target], p) for p in cm.POINTS), reverse=True)
        profile[target] = {
            "top_point": rank[0][1], "top_value": round(rank[0][0], 1),
            "bottom_point": rank[-1][1], "bottom_value": round(rank[-1][0], 1),
        }
    return profile


def write_table1(matrix, fleet):
    """按题面表1格式输出：行=点位，列=7 个时刻。"""
    rows = []
    for point in cm.POINTS:
        rows.append([point] + [matrix[point][t] for t in cm.TARGET_TIMES])
    rows.append(["合计"] + [fleet["by_time"][t] for t in cm.TARGET_TIMES])
    cm.save_csv("result1.csv", ["停车点"] + cm.TARGET_TIMES, rows)


def sensitivity(records):
    """灵敏度：删失值改为 210 / 250 后总量变化。"""
    original = fleet_estimate(estimate_matrix(records)[0])["point"]
    variants = {}
    for cap in (210, 250):
        adjusted = {day: {m: {p: (cap if v >= 200 else v) for p, v in bucket.items()}
                          for m, bucket in by_minute.items()}
                    for day, by_minute in records.items()}
        variants[str(cap)] = round(
            fleet_estimate(estimate_matrix(adjusted)[0])["point"] - original, 1)
    return {"base": original, "delta_when_censored_at": variants}


def run():
    """执行问题一全部计算。"""
    records = cm.load_observations()
    matrix, coverage, censored = estimate_matrix(records)
    fleet = fleet_estimate(matrix)
    write_table1(matrix, fleet)
    return {
        "matrix": cm.round_matrix(matrix, 1),
        "coverage": coverage,
        "censored": censored,
        "fleet": fleet,
        "peak_profile": peak_profile(matrix),
        "sensitivity": sensitivity(records),
        "method": "最近时刻匹配 + 加权中位数 + 基线活跃度补值，200+ 按 200 计入",
    }


if __name__ == "__main__":
    import json
    print(json.dumps(run(), ensure_ascii=False, indent=2)[:2000])
