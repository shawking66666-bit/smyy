"""问题二：只考虑表现力，优先增加哪些瓷砖颜色。

把 416 种原图颜色当作需求点、22 色现有瓷砖当作已有设施，新增 k 种颜色
等价于在色空间里增加 k 个设施，使所有需求点到最近设施的平均 CIE76 色差最小。
做法：先按最大边际收益贪心选种子，再用 Lloyd 迭代把中心精修到需求质心，
得到 k=1..10 的嵌套新增序列。路径统一在同目录 case_config.py 修改。
"""

import math
import sys

import case_config as cfg
import common as cm

K_MAX = 10
LLOYD_ROUNDS = 40


def load_demand():
    """合并附件2与附件3的 416 种颜色作为需求点，返回 RGB 列表。"""
    one = cm.load_image_colors("附件2：图像1颜色列表.txt", ("附件2",))
    two = cm.load_image_colors("附件3：图像2颜色列表.txt", ("附件3",))
    return [rgb for _, rgb in one + two]


def lab_points(rgb_list):
    return [cm.rgb_to_lab(rgb) for rgb in rgb_list]


def min_distance_table(centers_lab, points_lab):
    """返回每个需求点到最近中心的距离，以及最近中心下标（Lab 坐标需预先算好）。"""
    dists = []
    assign = []
    for plab in points_lab:
        best_d = float("inf")
        best_j = -1
        for j, clab in enumerate(centers_lab):
            dr = plab[0] - clab[0]
            dg = plab[1] - clab[1]
            db = plab[2] - clab[2]
            d = dr * dr + dg * dg + db * db
            if d < best_d:
                best_d, best_j = d, j
        dists.append(math.sqrt(best_d))
        assign.append(best_j)
    return dists, assign


def objective_from_lab(centers_lab, points_lab):
    """表现力目标：平均最小 CIE76 色差，越小越好（Lab 已预转换）。"""
    dists, _ = min_distance_table(centers_lab, points_lab)
    return sum(dists) / len(dists)


def objective(centers_rgb, points_lab):
    return objective_from_lab([cm.rgb_to_lab(c) for c in centers_rgb], points_lab)


def greedy_seed(existing_lab, new_rgb, candidates, candidate_lab, points_lab):
    """在候选集中选使目标下降最多的颜色作为新增种子。"""
    base_lab = list(existing_lab) + [cm.rgb_to_lab(color) for color in new_rgb]
    base_value = objective_from_lab(base_lab, points_lab)
    seen = set(new_rgb) | set(cm.TILE_RGB)
    best_color, best_gain = None, -1.0
    for color, clab in zip(candidates, candidate_lab):
        if color in seen:
            continue
        value = objective_from_lab(base_lab + [clab], points_lab)
        gain = base_value - value
        if gain > best_gain + 1e-12:
            best_color, best_gain = color, gain
    return best_color, best_gain, None


def lloyd_refine(existing_rgb, new_rgb, points_rgb, points_lab, rounds=LLOYD_ROUNDS):
    """固定已有瓷砖，把新增中心迭代到其服务需求的 RGB 质心。"""
    centers = list(existing_rgb) + list(new_rgb)
    n_existing = len(existing_rgb)
    for _ in range(rounds):
        centers_lab = [cm.rgb_to_lab(c) for c in centers]
        _, assign = min_distance_table(centers_lab, points_lab)
        buckets = [[] for _ in centers]
        for idx, center_idx in enumerate(assign):
            buckets[center_idx].append(points_rgb[idx])
        changed = False
        for j in range(n_existing, len(centers)):
            if not buckets[j]:
                continue
            mean = tuple(sum(channel) / len(buckets[j]) for channel in zip(*buckets[j]))
            refined = cm.round_rgb(mean)
            if refined != centers[j]:
                centers[j] = refined
                changed = True
        if not changed:
            break
    return centers[n_existing:]


def sanitize(colors, existing_rgb):
    """保证新增色是合法 0-255 整数 RGB，且不与现有瓷砖重复。"""
    seen = list(existing_rgb)
    result = []
    for color in colors:
        fixed = cm.round_rgb(color)
        while fixed in seen:
            fixed = tuple((channel + 1) % 256 for channel in fixed)
        result.append(fixed)
        seen.append(fixed)
    return result


def coverage_ratio(centers_rgb, points_lab, threshold=5.0):
    """表现力辅助指标：色差不超过阈值的颜色占比。"""
    centers_lab = [cm.rgb_to_lab(c) for c in centers_rgb]
    dists, _ = min_distance_table(centers_lab, points_lab)
    return sum(1 for d in dists if d <= threshold) / len(dists)


def worst_distance(centers_rgb, points_lab):
    centers_lab = [cm.rgb_to_lab(c) for c in centers_rgb]
    dists, _ = min_distance_table(centers_lab, points_lab)
    return max(dists)


def solve_sequence(K=K_MAX):
    """求解 k=0..K 的嵌套新增序列及表现力指标。"""
    points_rgb = load_demand()
    points_lab = lab_points(points_rgb)
    existing = list(cm.TILE_RGB)
    existing_lab = [cm.rgb_to_lab(c) for c in existing]
    candidates = sorted(set(points_rgb))
    candidate_lab = [cm.rgb_to_lab(c) for c in candidates]

    base_value = objective_from_lab(existing_lab, points_lab)
    sequence = [{
        "k": 0,
        "new_colors": [],
        "objective": base_value,
        "marginal": 0.0,
        "coverage5": coverage_ratio(existing, points_lab),
        "worst": worst_distance(existing, points_lab),
    }]

    new_rgb = []
    for k in range(1, K + 1):
        color, _, _ = greedy_seed(existing_lab, new_rgb, candidates, candidate_lab, points_lab)
        new_rgb = sanitize(new_rgb + [color], existing)
        new_rgb = lloyd_refine(existing, new_rgb, points_rgb, points_lab)
        new_rgb = sanitize(new_rgb, existing)
        centers = existing + new_rgb
        value = objective(centers, points_lab)
        prev = sequence[-1]["objective"]
        sequence.append({
            "k": k,
            "new_colors": [cm.fmt_rgb(color) for color in new_rgb],
            "new_rgb": new_rgb,
            "objective": value,
            "marginal": prev - value,
            "coverage5": coverage_ratio(centers, points_lab),
            "worst": worst_distance(centers, points_lab),
        })
    return sequence, len(points_rgb)


def rgb_metric_comparison(sequence, points_rgb):
    """对照口径：用 sRGB 欧氏距离重算新增序列的目标值。"""
    output = []
    for step in sequence:
        centers = list(cm.TILE_RGB) + step.get("new_rgb", [])
        clab = [cm.rgb_to_lab(c) for c in centers]
        # 对照口径直接用 RGB 欧氏
        dists = []
        for point in points_rgb:
            dists.append(min(cm.rgb_euclid(point, center) for center in centers))
        output.append({"k": step["k"], "rgb_mean": sum(dists) / len(dists)})
    return output


def write_colors_csv(sequence):
    """写新增颜色结果表：k、新增颜色编号（在本序列内的序号）、RGB。"""
    rows = []
    for step in sequence[1:]:
        for idx, color in enumerate(step["new_rgb"], 1):
            rows.append([step["k"], idx, color[0], color[1], color[2],
                         cm.fmt_rgb(color)])
    cm.write_csv(cfg.RESULT_DIR / "new_colors.csv",
                 ["新增数量k", "该批序号", "R", "G", "B", "RGB编码"], rows)


def write_metrics_csv(sequence):
    """写每个 k 的表现力指标表。"""
    rows = []
    for step in sequence:
        rows.append([
            step["k"], cm.fmt_rgb(step["new_colors"][-1]) if step["new_colors"] else "",
            round(step["objective"], 4), round(step["marginal"], 4),
            round(step["coverage5"], 6), round(step["worst"], 4),
        ])
    cm.write_csv(cfg.RESULT_DIR / "new_colors_metrics.csv",
                 ["新增数量k", "本轮新增RGB", "平均CIE76色差", "边际下降", "覆盖率(d<=5)", "最大色差"], rows)


def build_answer():
    sequence, n_points = solve_sequence()
    comparison = rgb_metric_comparison(sequence, load_demand())
    write_colors_csv(sequence)
    write_metrics_csv(sequence)
    payload = {
        "n_demand": n_points,
        "metric": "CIE76 Lab 平均最小色差",
        "baseline": sequence[0]["objective"],
        "sequence": [
            {key: value for key, value in step.items() if key != "new_rgb"}
            for step in sequence
        ],
        "rgb_metric_comparison": comparison,
    }
    return payload


if __name__ == "__main__":
    cm.ensure_dirs()
    payload = build_answer()
    cm.write_json(cfg.RESULT_DIR / "problem2.json", payload)
    print("问题二完成：k=0..10 平均色差 %.3f -> %.3f" % (
        payload["baseline"], payload["sequence"][-1]["objective"]))
    sys.stdout.flush()
