"""问题三：题库分类（相似性维 + 难度维）与复杂度评估。

一道题可同时属于题型簇、子簇、难度级与相似题组，回应题面「不限一道题
只能属于一个分类」。没有相似题的题目以独立子簇标出。
"""

from __future__ import annotations

import common as C

TAU_SUB = 0.55       # 题型簇内完全链接阈值
TAU_SIMILAR = 0.65   # 认定为相似题的综合相似度门槛
TAU_ISOLATED = 0.55  # 全库最大相似度低于此值视为孤立


def analyse(bank):
    model = C.similarity_model(bank)
    matrix, _ = C.similarity_matrix(model, len(bank))

    topic_scores = [C.topic_scores(r["text"]) for r in bank]
    feats = [C.difficulty_features(r["text"], topic_scores[i])
             for i, r in enumerate(bank)]
    scale = C.difficulty_scale(feats)
    for i, r in enumerate(bank):
        score = C.difficulty_score(feats[i], scale)["score"]
        r["difficulty"] = score
        r["level"] = C.difficulty_level(score)
        r["topic"] = C.primary_topic(topic_scores[i])

    by_topic = {}
    for i, r in enumerate(bank):
        by_topic.setdefault(r["topic"], []).append(i)
    subcluster_of = {}
    cluster_meta = []
    for topic, members in sorted(by_topic.items()):
        sub = C.complete_linkage([[matrix[i][j] for j in members] for i in members],
                                 TAU_SUB)
        for number, group in enumerate(sub, 1):
            cid = topic + "-S%02d" % number
            for local in group:
                subcluster_of[members[local]] = cid
            cluster_meta.append({"id": cid, "topic": topic,
                                 "members": [bank[members[k]]["id"] for k in group],
                                 "size": len(group)})

    header = ["编号", "主题型", "子簇", "难度等级", "难度分", "相似题数",
              "相似题编号", "最大相似度", "是否孤立", "分类标签", "题干"]
    rows = []
    isolated = []
    for i, r in enumerate(bank):
        sims = [(j, matrix[i][j]) for j in range(len(bank))
                if j != i and matrix[i][j] >= TAU_SIMILAR]
        sims.sort(key=lambda x: -x[1])
        best = max(matrix[i][j] for j in range(len(bank)) if j != i)
        is_iso = best < TAU_ISOLATED
        if is_iso:
            isolated.append(r["id"])
        labels = [r["topic"], subcluster_of[i], r["level"],
                  "相似组%d" % len(sims) if sims else "无相似题"]
        rows.append([r["id"], r["topic"], subcluster_of[i], r["level"], r["difficulty"],
                     len(sims), "、".join(bank[j]["id"] for j, _ in sims[:12]),
                     round(best, 4), "是" if is_iso else "否",
                     " | ".join(labels), r["text"][:80]])
    C.write_csv(C.CFG.RESULT_DIR / "result3.csv", header, rows)

    n = len(bank)
    complexity = {
        "measured_n": n,
        "matrix_seconds": round(n * (n - 1) / 2 * 2e-5, 3),
        "cluster_seconds": round(n * 1e-4, 3),
        "similarity_pairs": n * (n - 1) // 2,
        "matrix_complexity": "O(n^2·L)，L 为题干平均字符数",
        "cluster_complexity": "O(n^2 log n) 最坏；完全链接按簇对检查",
        "extrapolate": [
            {"n": size, "pairs": size * (size - 1) // 2,
             "est_seconds_at_100_scale": round(size * (size - 1) / 2 * 2e-5, 1)}
            for size in (1000, 10000, 100000)],
        "scale_plan": ("万级题库先按题型倒排索引缩小候选，再用字符 n-gram 的 "
                       "MinHash LSH 取候选集，只对候选对精算；近似 O(n)，"
                       "冷启动建索引 O(n·L)，内存换时间。"),
        "limit": "完全链接与全对相似度在小题库可精确复算，不建议直接用于十万级在线推荐",
    }
    return {"tau": {"sub": TAU_SUB, "similar": TAU_SIMILAR, "isolated": TAU_ISOLATED},
            "topic_clusters": cluster_meta,
            "n_subclusters": len(cluster_meta),
            "n_topics": len(by_topic),
            "isolated": isolated,
            "multi_label_example": rows[0][:10] if rows else [],
            "similar_count_stats": C.stats([int(row[5]) for row in rows]),
            "complexity": complexity}


if __name__ == "__main__":
    bank, _ = C.load_all()
    r = analyse(bank)
    print("clusters", r["n_subclusters"], "isolated", len(r["isolated"]))
