#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""问题二：由问题一缺陷明细计算六绳安全性能量化评价。

评分是教学口径，不是题面给定的行业标准；权重与扣分系数均可替换并做灵敏度实跑。
"""

import statistics

import common as cm

# 程度权重：与 q1 的四级量化定义对应
LEVEL_WEIGHT = {1: 1.0, 2: 0.6, 3: 0.3, 4: 0.1}
DEDUCTION = 4.0             # 每个加权缺陷单位的扣分
WORST_EXTRA = 0.5           # 最严重缺陷的额外权重
WIDTH_CAP_M = 20.0          # 跨度加权上限，防止长区间无限放大
GRADE_CUTS = [(85.0, "良好"), (70.0, "关注"), (0.0, "预警")]


def event_penalty(event, weights=None):
    """单处缺陷扣分：程度权重 × 跨度因子。"""
    weights = weights or LEVEL_WEIGHT
    w = weights[event["level"]]
    width_factor = 1.0 + min(event["width_m"], WIDTH_CAP_M) / (2.0 * WIDTH_CAP_M)
    return w * width_factor


def score_rope(events, deduction=DEDUCTION, weights=None, worst_extra=WORST_EXTRA):
    weights = weights or LEVEL_WEIGHT
    if not events:
        return {"penalty": 0.0, "worst_weight": 0.0, "score": 100.0}
    penalties = [event_penalty(e, weights) for e in events]
    worst_weight = max(weights[e["level"]] for e in events)
    total = sum(penalties) + worst_extra * worst_weight
    score = max(0.0, 100.0 - deduction * total)
    return {"penalty": round(total, 6), "worst_weight": worst_weight,
            "score": round(score, 2)}


def grade_of(score):
    for cut, name in GRADE_CUTS:
        if score >= cut:
            return name
    return "预警"


def sensitivity(events_by_rope):
    """实跑两组口径扰动：扣分系数与程度权重。"""
    rows = []
    for deduction in (3.0, 4.0, 5.0):
        values = {str(r): score_rope(events_by_rope[r], deduction=deduction)["score"]
                  for r in range(1, cm.N_ROPES + 1)}
        rows.append({"factor": "deduction", "value": deduction, "scores": values,
                     "ranking": sorted(values, key=values.get)})
    alt = {1: 1.0, 2: 0.5, 3: 0.25, 4: 0.1}
    values = {str(r): score_rope(events_by_rope[r], weights=alt)["score"]
              for r in range(1, cm.N_ROPES + 1)}
    rows.append({"factor": "weights", "value": "1.0/0.5/0.25/0.1", "scores": values,
                 "ranking": sorted(values, key=values.get)})
    return rows


def main():
    result_dir = cm.prepare()
    document = cm.read_json(result_dir / "results.json")

    events = document["q1"]["events"]
    events_by_rope = {r: [e for e in events if e["rope"] == r]
                      for r in range(1, cm.N_ROPES + 1)}

    scores = {}
    result2 = []
    for rope in range(1, cm.N_ROPES + 1):
        group = events_by_rope[rope]
        calc = score_rope(group)
        grade = grade_of(calc["score"])
        scores[str(rope)] = {"score": calc["score"], "grade": grade,
                             "penalty": calc["penalty"],
                             "worst_weight": calc["worst_weight"],
                             "defect_count": len(group),
                             "max_amp_pct": round(max([e["max_amp_pct"] for e in group], default=0.0), 2)}
        result2.append({
            "绳索编号": rope,
            "缺陷处数": len(group),
            "加权扣分": "%.4f" % calc["penalty"],
            "最重程度权重": "%.2f" % calc["worst_weight"],
            "安全评价值": "%.2f" % calc["score"],
            "等级_教学口径": grade,
        })

    cm.write_csv(result_dir / "result2.csv", list(result2[0]), result2)
    ranking = sorted(scores, key=lambda r: scores[r]["score"])
    document["q2"] = {
        "scores": scores,
        "ranking_low_to_high": ranking,
        "formula": {
            "event_penalty": "w(level) × (1 + min(width,20)/40)",
            "rope_penalty": "sum(event_penalty) + 0.5 × max(w(level))",
            "score": "max(0, 100 - 4.0 × rope_penalty)",
            "weights": {str(k): v for k, v in LEVEL_WEIGHT.items()},
            "deduction": DEDUCTION, "worst_extra": WORST_EXTRA,
            "width_cap_m": WIDTH_CAP_M,
            "grades": [{"min": c, "name": n} for c, n in GRADE_CUTS],
        },
        "sensitivity": sensitivity(events_by_rope),
        "caveat": "等级线、权重与扣分系数是教学设定；题面未给安全规程阈值，不能替代现场报废判定。",
    }
    cm.write_json(result_dir / "results.json", document)
    worst = ranking[0]
    print("Q2 完成：最低安全评价值为 %s 号绳 %.2f 分（%s）"
          % (worst, scores[worst]["score"], scores[worst]["grade"]))
    return document


if __name__ == "__main__":
    main()
