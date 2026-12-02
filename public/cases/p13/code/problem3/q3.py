"""问题三：研发成本相同，综合成本与表现效果给出新增颜色建议。

每种新增色成本相同，记为 1 个成本单位。表现效果取问题二的平均 CIE76 色差下降量。
用边际收益递减 + 最大垂距法（elbow）确定建议新增数量，并做成本权重与
收益口径两处灵敏度分析，确认建议数量是否稳健。路径统一在 case_config.py 修改。
"""

import sys

import case_config as cfg
import common as cm
import q2

COST_PER_COLOR = 1.0


def marginal_series(sequence):
    """从问题二序列抽取 k=1..10 的边际收益。"""
    return [step["marginal"] for step in sequence[1:]]


def elbow_by_perpendicular(marginals):
    """最大垂距法找边际曲线的拐点（返回建议新增数量 k）。

    把边际收益曲线首尾连成直线，找垂距最大的点作为收益明显变缓的位置。
    """
    n = len(marginals)
    x0, y0 = 0.0, marginals[0]
    x1, y1 = float(n - 1), marginals[-1]
    dx, dy = x1 - x0, y1 - y0
    denom = (dx * dx + dy * dy) ** 0.5
    best_k, best_d = 1, -1.0
    for i, value in enumerate(marginals):
        if denom == 0:
            distance = abs(value - y0)
        else:
            distance = abs(dy * i - dx * (value - y0) + x1 * y0 - x0 * y1) / denom
        if distance > best_d:
            best_k, best_d = i + 1, distance
    return best_k, best_d


def ratio_stop(marginals, keep=0.15):
    """备选规则：边际收益跌破首轮收益的 keep 倍时停止。"""
    threshold = marginals[0] * keep
    for i, value in enumerate(marginals):
        if value < threshold:
            return max(1, i)
    return len(marginals)


def cumulative_gain(sequence, k):
    return sequence[0]["objective"] - sequence[k]["objective"]


def cost_effect_table(sequence, cost=COST_PER_COLOR):
    """逐 k 计算累计成本、累计收益与性价比。"""
    rows = []
    for step in sequence[1:]:
        k = step["k"]
        gain = cumulative_gain(sequence, k)
        rows.append({
            "k": k,
            "cost": k * cost,
            "gain": gain,
            "efficiency": gain / (k * cost),
            "marginal": step["marginal"],
        })
    return rows


def sensitivity_cost_weight(sequence, weights=(0.5, 1.0, 2.0, 4.0)):
    """改变每色成本，看拐点建议是否变化。"""
    marginals = marginal_series(sequence)
    output = []
    for weight in weights:
        # 成本权重只影响等收益线的斜率判断，这里以归一化边际 / 成本重做垂距
        effective = [value / (COST_PER_COLOR * weight) for value in marginals]
        k, _ = elbow_by_perpendicular(effective)
        output.append({"cost_weight": weight, "suggest_k": k})
    return output


def sensitivity_gain_metric(sequence):
    """换收益口径：用覆盖率(d<=5)的提升重做拐点，检验方向是否一致。"""
    cover = [step["coverage5"] for step in sequence[1:]]
    gains = [cover[i] - (cover[i - 1] if i else sequence[0]["coverage5"])
             for i in range(len(cover))]
    k, d = elbow_by_perpendicular(gains)
    return {"suggest_k": k, "distance": d, "coverage_gains": gains}


def write_cost_table(rows):
    cm.write_csv(
        cfg.RESULT_DIR / "cost_effect.csv",
        ["新增数量k", "累计成本", "累计收益(色差下降)", "性价比(收益/成本)", "边际收益"],
        [[row["k"], round(row["cost"], 4), round(row["gain"], 4),
          round(row["efficiency"], 6), round(row["marginal"], 4)] for row in rows],
    )


def build_answer():
    sequence, n_points = q2.solve_sequence()
    marginals = marginal_series(sequence)
    elbow_k, elbow_d = elbow_by_perpendicular(marginals)
    ratio_k = ratio_stop(marginals)
    table = cost_effect_table(sequence)
    sens_cost = sensitivity_cost_weight(sequence)
    sens_gain = sensitivity_gain_metric(sequence)
    write_cost_table(table)

    recommended = min(elbow_k, ratio_k) if elbow_k and ratio_k else elbow_k
    payload = {
        "cost_per_color": COST_PER_COLOR,
        "elbow_k": elbow_k,
        "elbow_distance": elbow_d,
        "ratio_stop_k": ratio_k,
        "recommended_k": recommended,
        "recommended_colors": sequence[recommended]["new_colors"],
        "marginals": marginals,
        "cost_effect": table,
        "sensitivity_cost_weight": sens_cost,
        "sensitivity_gain_metric": sens_gain,
        "gain_at_recommend": cumulative_gain(sequence, recommended),
        "baseline": sequence[0]["objective"],
        "objective_at_recommend": sequence[recommended]["objective"],
    }
    return payload


if __name__ == "__main__":
    cm.ensure_dirs()
    payload = build_answer()
    cm.write_json(cfg.RESULT_DIR / "problem3.json", payload)
    print("问题三完成：建议新增 %d 色，边际拐点 k=%d，性价比停止 k=%d" % (
        payload["recommended_k"], payload["elbow_k"], payload["ratio_stop_k"]))
    sys.stdout.flush()
