# -*- coding: utf-8 -*-
"""问题三：运营效率评价、点位合理性判断与布局调整再评价。

指标：需求满足率、库存稳定度、服务可达性、车辆利用率。
用熵权法确定权重、TOPSIS 给每个点位打分；对服务薄弱区增设 3 个点位后重算。
"""
import math
import statistics

import common as cm
import q1
import q2

COVER_RADIUS_M = 300.0

# 校区需求中心（宿舍/教学楼，PDF 定位来自附件2文字标注），权重按学生活动强度估计
DEMAND_CENTERS = {
    "东门": (1120.0, 820.0, 0.5), "南门": (850.0, 1530.0, 0.6), "北门": (752.0, 280.0, 0.5),
    "一食堂": (445.0, 950.0, 1.0), "二食堂": (450.0, 1170.0, 1.0), "三食堂": (530.0, 1340.0, 0.9),
    "梅苑1栋": (700.0, 1260.0, 1.0), "梅苑南": (750.0, 1420.0, 0.9),
    "菊苑1栋": (470.0, 760.0, 1.0), "竹苑": (450.0, 1080.0, 0.9), "兰苑": (600.0, 1250.0, 0.9),
    "教学2楼": (730.0, 900.0, 1.0), "教学4楼": (860.0, 1100.0, 1.0), "教学3楼": (800.0, 1000.0, 0.8),
    "计算机学院": (715.0, 580.0, 0.8), "工程中心": (1085.0, 530.0, 0.7),
    "网球场": (530.0, 625.0, 0.6), "体育馆": (365.0, 550.0, 0.6), "校医院": (350.0, 1300.0, 0.5),
    "杏苑": (365.0, 1180.0, 0.8), "彩虹球场": (340.0, 920.0, 0.6),
}
NEW_SITES = ["梅苑南", "竹苑", "兰苑"]


def normalize(matrix):
    """熵权法的正向归一化。"""
    columns = list(next(iter(matrix.values())))
    result = {row: {} for row in matrix}
    for column in columns:
        values = [matrix[row][column] for row in matrix]
        low, high = min(values), max(values)
        spread = high - low
        for row in matrix:
            result[row][column] = (matrix[row][column] - low) / spread if spread else 1.0
    return result


def entropy_weights(normalized):
    """按熵值越小权重越大的原则计算权重。"""
    columns = list(next(iter(normalized.values())))
    count = len(normalized)
    weights = {}
    for column in columns:
        values = [normalized[row][column] for row in normalized]
        total = sum(values)
        entropy = -sum((v / total) * math.log(v / total)
                       for v in values if v > 1e-12) / math.log(count)
        weights[column] = 1.0 - entropy
    norm = sum(weights.values())
    return {k: v / norm for k, v in weights.items()}


def topsis(normalized, weights):
    """TOPSIS 贴近度，越接近 1 越好。"""
    columns = list(weights)
    ideal = {c: max(normalized[r][c] for r in normalized) for c in columns}
    nadir = {c: min(normalized[r][c] for r in normalized) for c in columns}
    scores = {}
    for row in normalized:
        d_pos = math.sqrt(sum(weights[c] * (normalized[row][c] - ideal[c]) ** 2 for c in columns))
        d_neg = math.sqrt(sum(weights[c] * (normalized[row][c] - nadir[c]) ** 2 for c in columns))
        scores[row] = d_neg / (d_pos + d_neg) if d_pos + d_neg else 0.5
    return scores


def nearest_distance(point, centers, distances):
    """点位到需求中心的加权最近距离。"""
    weighted = 0.0
    total = 0.0
    for name, (_, _, weight) in centers.items():
        if name == point or name not in distances:
            continue
        weighted += distances[point][name] * weight
        total += weight
    return weighted / total if total else 0.0


def build_indicators(matrix, peak_demand, unmet_after, open_points, distances):
    """为开放点位构造 4 项指标。"""
    centers = {k: v for k, v in DEMAND_CENTERS.items() if k in open_points}
    values = {}
    for point in open_points:
        start = matrix[point]["7:00"]
        end = matrix[point]["9:00"]
        demand = peak_demand.get(point, 0.0)
        satisfy = min(start, demand) / demand if demand else 1.0
        stability = 1.0 - abs(start - end) / max(start, 1.0)
        stability = max(0.0, min(1.0, stability))
        access = 1.0 / (1.0 + nearest_distance(point, centers, distances) / 300.0)
        util = demand / max(start, 1.0)
        util = min(1.0, util)
        values[point] = {
            "需求满足率": satisfy, "库存稳定度": stability,
            "服务可达性": access, "车辆利用率": util,
        }
    return values


def coverage_ratio(open_points, distances):
    """需求中心 300 米内被覆盖的需求权重占比。"""
    total, covered = 0.0, 0.0
    for name, (_, _, weight) in DEMAND_CENTERS.items():
        total += weight
        if any(distances.get(p, {}).get(name, math.inf) <= COVER_RADIUS_M for p in open_points):
            covered += weight
    return covered / total if total else 0.0


def gini(values):
    """供需比的基尼系数，越小越均衡。"""
    ordered = sorted(values)
    n = len(ordered)
    total = sum(ordered)
    if n == 0 or total <= 0:
        return 0.0
    cumulative = sum((i + 1) * v for i, v in enumerate(ordered))
    return (2.0 * cumulative) / (n * total) - (n + 1.0) / n


def evaluate(matrix, peak_demand, unmet_after, open_points, distances):
    """评价一组点位，返回逐点得分、权重与系统级指标。"""
    raw = build_indicators(matrix, peak_demand, unmet_after, open_points, distances)
    normalized = normalize(raw)
    weights = entropy_weights(normalized)
    scores = topsis(normalized, weights)
    cover = coverage_ratio(open_points, distances)
    equity = 1.0 - gini([v["需求满足率"] for v in raw.values()])
    overall = 0.35 * statistics.mean(scores.values()) + 0.35 * cover + 0.30 * equity
    return {
        "point_scores": {p: round(s, 4) for p, s in scores.items()},
        "indicators": {p: {k: round(v, 4) for k, v in d.items()} for p, d in raw.items()},
        "weights": {k: round(v, 4) for k, v in weights.items()},
        "coverage": round(cover, 4), "equity": round(equity, 4),
        "overall": round(overall, 4),
        "reasonable": overall >= 0.65 and cover >= 0.70,
    }


def adjust_layout(q1_result, q2_result):
    """在三个服务薄弱区新增点位， bikes 从高峰余点转移。"""
    matrix = {p: dict(v) for p, v in q1_result["matrix"].items()}
    distances = cm.shortest_distances()
    for site in NEW_SITES:
        x, y, _ = DEMAND_CENTERS[site]
        nearest = min(cm.POINTS, key=lambda p: math.hypot(
            cm.pdf_to_meter(cm.POINT_PDF[p])[0] - cm.pdf_to_meter((x, y))[0],
            cm.pdf_to_meter(cm.POINT_PDF[p])[1] - cm.pdf_to_meter((x, y))[1]))
        matrix[site] = {t: round(0.35 * matrix[nearest][t], 1) for t in cm.TARGET_TIMES}
        distances[site] = {node: math.hypot(
            cm.pdf_to_meter((x, y))[0] - cm.pdf_to_meter(
                cm.DEPOT_PDF if node == "运维处" else
                cm.POINT_PDF.get(node, cm.JUNCTIONS.get(node, (700, 900))))[0],
            cm.pdf_to_meter((x, y))[1] - cm.pdf_to_meter(
                cm.DEPOT_PDF if node == "运维处" else
                cm.POINT_PDF.get(node, cm.JUNCTIONS.get(node, (700, 900))))[1]) * 1.08
            for node in distances}
        for node in list(distances):
            if node == site:
                continue
            distances[node][site] = distances[site][node]
    return matrix, distances


def write_result3(before, after):
    """输出评价对照表。"""
    rows = []
    for key, label in (("overall", "综合得分"), ("coverage", "300米覆盖率"), ("equity", "供需均衡度")):
        rows.append([label, before[key], after[key], round(after[key] - before[key], 4)])
    cm.save_csv("result3.csv", ["指标", "调整前", "调整后", "变化"], rows)


def run(q1_result, q2_result):
    """执行问题三全部计算。"""
    distances = cm.shortest_distances()
    current = evaluate(q1_result["matrix"], q2_result["peak_demand"],
                       q2_result["unmet_after"], cm.POINTS, distances)
    adjusted_matrix, adjusted_distances = adjust_layout(q1_result, q2_result)
    revised = evaluate(adjusted_matrix, q2_result["peak_demand"],
                       q2_result["unmet_after"], cm.POINTS + NEW_SITES, adjusted_distances)
    write_result3(current, revised)
    return {
        "before": current, "after": revised,
        "new_sites": NEW_SITES,
        "weakest_points": sorted(current["point_scores"], key=current["point_scores"].get)[:4],
        "delta_overall": round(revised["overall"] - current["overall"], 4),
        "delta_coverage": round(revised["coverage"] - current["coverage"], 4),
    }


if __name__ == "__main__":
    import json
    a, b = q1.run(), q2.run(a)
    print(json.dumps(run(a, b), ensure_ascii=False, indent=2)[:2000])
