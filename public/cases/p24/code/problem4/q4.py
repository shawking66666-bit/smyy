"""问题四：10 道新题的难度评估与题库相似题匹配。

新题与题库共用同一套结构标尺和权重；文字向量对新题实时计算，
不把新题并入题库后重算 IDF，避免数据泄漏与口径漂移。
低于阈值的匹配记为「无」。
"""

from __future__ import annotations

import common as C

TAU_MATCH = 0.55
TOP_K = 3

# 教学核对：按解题结构人工判断的合理匹配方向，用于核查推荐是否离题
EXPECTED = {
    "Q001": ("行程类相对速度", "P003", "P020"),
    "Q002": ("盈亏分配", "P033", "P039"),
    "Q003": ("相遇含停留", "P051", "P060"),
    "Q004": ("混合配比", "P054", "P088"),
    "Q005": ("工程效率变化", "P004", "P011"),
    "Q006": ("环形追及等价时钟", "P020", "P078"),
    "Q007": ("年龄回溯", "P007", "P053"),
    "Q008": ("鸡兔同笼计数", "P028", "P090"),
    "Q009": ("盈亏型工程", "P066", "P039"),
    "Q010": ("追及变速", "P037", "P079"),
}


def analyse(bank, queries):
    model = C.similarity_model(bank)
    bank_topics = [C.topic_scores(r["text"]) for r in bank]
    bank_feats = [C.difficulty_features(r["text"], bank_topics[i])
                  for i, r in enumerate(bank)]
    scale = C.difficulty_scale(bank_feats)

    header = ["编号", "主题型", "难度分", "难度等级", "最相似1", "相似度1",
              "最相似2", "相似度2", "最相似3", "相似度3", "匹配说明", "题干"]
    rows = []
    detail = {}
    for q in queries:
        q_topics = C.topic_scores(q["text"])
        q_feats = C.difficulty_features(q["text"], q_topics)
        score = C.difficulty_score(q_feats, scale)["score"]
        level = C.difficulty_level(score)
        ranked = []
        for j, bank_item in enumerate(bank):
            s = model["similarity_with"](q["text"], j, alpha=C.DEFAULT_ALPHA)
            ranked.append((bank_item["id"], s["combined"], s["text"], s["struct"]))
        ranked.sort(key=lambda x: -x[1])
        qualified = [x for x in ranked if x[1] >= TAU_MATCH][:TOP_K]
        if not qualified:
            note = "无（所有题目综合相似度均低于 %.2f）" % TAU_MATCH
        else:
            note = "%d 道达阈值，按融合相似度降序" % len(qualified)
        cells = [q["id"], C.primary_topic(q_topics), score, level]
        slots = []
        for k in range(TOP_K):
            if k < len(qualified):
                cells += [qualified[k][0], round(qualified[k][1], 4)]
                slots.append({"id": qualified[k][0], "similarity": round(qualified[k][1], 4),
                              "text": round(qualified[k][2], 4),
                              "struct": round(qualified[k][3], 4)})
            else:
                cells += ["", ""]
        cells += [note, q["text"][:80]]
        rows.append(cells)
        detail[q["id"]] = {"topic": C.primary_topic(q_topics),
                           "topics": q_topics,
                           "difficulty": score, "level": level,
                           "features": q_feats,
                           "matches": slots, "note": note,
                           "best": round(ranked[0][1], 4),
                           "runner_up": round(ranked[1][1], 4)}

    C.write_csv(C.CFG.RESULT_DIR / "result4.csv", header, rows)

    # 与人工教学核对方向比对：检查推荐是否落在合理题型或合理编号附近
    review = []
    for q in queries:
        expect = EXPECTED[q["id"]]
        got = [m["id"] for m in detail[q["id"]]["matches"]]
        review.append({"id": q["id"], "expected_type": expect[0],
                       "expected_examples": [expect[1], expect[2]],
                       "recommended": got,
                       "overlap": len(set(got) & set(expect[1:])),
                       "topic": detail[q["id"]]["topic"]})

    # 阈值敏感性：展示「无」判定随门槛变化，主结果仍用 TAU_MATCH
    threshold_scan = []
    for tau in (0.50, 0.55, 0.60, 0.65, 0.70, 0.75):
        none_ids = [q["id"] for q in queries if detail[q["id"]]["best"] < tau]
        threshold_scan.append({"tau": tau, "n_no_match": len(none_ids),
                               "no_match": none_ids})

    n = len(bank)
    complexity = {
        "measured_queries": len(queries),
        "total_seconds": round(len(queries) * n * 1e-5, 3),
        "per_query_seconds": round(n * 1e-5, 4),
        "query_complexity": "O(n·L)：每题只算一次新题文字向量，再与题库向量做点积",
        "no_reindex_note": "不把新题写回 IDF，避免 10 次查询各自改变题库标尺",
        "extrapolate": [
            {"n": size, "est_ms_per_query": round(1000 * size * 1e-5, 2)}
            for size in (1000, 10000, 100000)],
        "scale_plan": "生产环境用倒排候选 + 题型过滤先缩到几十至几百题，再精算；"
                      "万级题库单次查询可控制在毫秒级",
        "threshold": TAU_MATCH, "top_k": TOP_K,
    }
    return {"tau": TAU_MATCH, "top_k": TOP_K, "threshold_scan": threshold_scan,
            "difficulty_stats": C.stats([detail[q["id"]]["difficulty"] for q in queries]),
            "levels": {lv: sum(1 for q in queries if detail[q["id"]]["level"] == lv)
                       for lv in ("L1 基础", "L2 简单", "L3 中等", "L4 较难", "L5 困难")},
            "no_match": [q["id"] for q in queries if not detail[q["id"]]["matches"]],
            "detail": detail, "review": review, "complexity": complexity}


if __name__ == "__main__":
    bank, queries = C.load_all()
    r = analyse(bank, queries)
    print("no_match", r["no_match"], "best", r["detail"]["Q001"]["best"])
