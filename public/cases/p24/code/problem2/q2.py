"""问题二：技术难度模型。

题面明确「不考虑实际得分率」，因此难度只从题干可复算特征出发：
运算步数、未知量个数、数值复杂度、隐蔽关系、情景切换、题型基础难度、多问。
权重经题库 min-max 标尺归一化，输出 0-100 分与 L1-L5 五级。
"""

from __future__ import annotations

import copy

import common as C

# 教学锚点：依据题型结构与所需运算步骤人工判定，作为合理性对照而非外部真值
EASY = ("P050", "P010", "P013", "P028", "P032")
HARD = ("P003", "P049", "P054", "P071", "P082")


def perturb(weights, key, factor):
    out = dict(weights)
    out[key] = out[key] * factor
    total = sum(out.values())
    return {k: v / total for k, v in out.items()}


def analyse(bank):
    topics = [C.topic_scores(r["text"]) for r in bank]
    feats = [C.difficulty_features(r["text"], topics[i]) for i, r in enumerate(bank)]
    scale = C.difficulty_scale(feats)
    results = [C.difficulty_score(f, scale) for f in feats]

    for i, record in enumerate(bank):
        record["difficulty"] = results[i]["score"]
        record["level"] = C.difficulty_level(results[i]["score"])
        record["topic"] = C.primary_topic(topics[i])

    # 基线：只用题型基础难度，检验多特征是否带来区分度
    base_scores = []
    base_scale = C.difficulty_scale(feats)
    lo, span = base_scale["topic_base"]
    for f in feats:
        base_scores.append(100 * (f["topic_base"] - lo) / span)

    idx = {r["id"]: i for i, r in enumerate(bank)}
    easy_scores = [results[idx[k]]["score"] for k in EASY]
    hard_scores = [results[idx[k]]["score"] for k in HARD]
    anchor = {
        "easy": [{"id": k, "score": results[idx[k]]["score"],
                  "level": C.difficulty_level(results[idx[k]]["score"])} for k in EASY],
        "hard": [{"id": k, "score": results[idx[k]]["score"],
                  "level": C.difficulty_level(results[idx[k]]["score"])} for k in HARD],
        "easy_mean": round(C.mean(easy_scores), 2),
        "hard_mean": round(C.mean(hard_scores), 2),
        "gap": round(C.mean(hard_scores) - C.mean(easy_scores), 2),
        "baseline_gap": round(C.mean([base_scores[idx[k]] for k in HARD])
                              - C.mean([base_scores[idx[k]] for k in EASY]), 2),
    }

    # 权重敏感性：三个关键权重各放大 20% 后重新归一，统计等级变化
    sensitivity = []
    for key in ("steps", "topic_base", "hidden_rel"):
        w = perturb(C.DIFF_WEIGHTS, key, 1.2)
        changed = 0
        max_shift = 0.0
        for i, f in enumerate(feats):
            alt = C.difficulty_score(f, scale, weights=w)["score"]
            if C.difficulty_level(alt) != C.difficulty_level(results[i]["score"]):
                changed += 1
            max_shift = max(max_shift, abs(alt - results[i]["score"]))
        sensitivity.append({"factor": key + " +20%", "changed": changed,
                            "changed_pct": round(100 * changed / len(bank), 2),
                            "max_shift": round(max_shift, 2)})

    # 题型内相对位置：同一题型下的分位，避免题型基础分垄断排序
    by_topic = {}
    for i, r in enumerate(bank):
        by_topic.setdefault(r["topic"], []).append(i)
    percentile_in_topic = {}
    for topic, members in by_topic.items():
        ordered = sorted(members, key=lambda i: results[i]["score"])
        for rank, i in enumerate(ordered):
            percentile_in_topic[bank[i]["id"]] = round(
                100 * rank / max(1, len(ordered) - 1), 1)

    header = ["编号", "主题型", "运算步数", "未知量", "数值复杂度", "隐蔽关系",
              "情景切换", "题型基础", "多问", "难度分", "难度等级", "题型内百分位", "题干"]
    rows = []
    for i, r in enumerate(bank):
        f, s = feats[i], results[i]
        rows.append([r["id"], r["topic"], round(f["steps"], 2),
                     round(f["unknowns"], 2), round(f["num_complex"], 2),
                     round(f["hidden_rel"], 2), round(f["scenes"], 2),
                     round(f["topic_base"], 2), round(f["multi_goal"], 2),
                     s["score"], r["level"], percentile_in_topic[r["id"]],
                     r["text"][:80]])
    C.write_csv(C.CFG.RESULT_DIR / "result2.csv", header, rows)

    dist = {}
    for level in ("L1 基础", "L2 简单", "L3 中等", "L4 较难", "L5 困难"):
        dist[level] = sum(1 for r in bank if r["level"] == level)

    return {"weights": C.DIFF_WEIGHTS, "score_stats": C.stats([r["difficulty"] for r in bank]),
            "levels": dist, "anchor": anchor, "sensitivity": sensitivity,
            "topic_percentile": percentile_in_topic,
            "baseline_note": "基线只用题型基础难度，与全特征模型在同组锚点上比较"}


if __name__ == "__main__":
    bank, _ = C.load_all()
    r = analyse(bank)
    print("gap", r["anchor"]["gap"], "levels", r["levels"])
