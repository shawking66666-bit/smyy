"""问题一：相似性度量方法设计与对照验证。

核心口径：S = α·S_text + (1-α)·[β·S_topic + (1-β)·S_feature]
文字层用字符 2/3-gram TF-IDF 余弦；结构层用题型加权 Jaccard 与
结构特征指数核。教学锚点用于检验「同解法不同背景」与「字面近但解法异」
两类题目的区分能力，不冒充外部金标准。
"""

from __future__ import annotations

import itertools
import math

import common as C

# 专家教学锚点：正例为解法同源、背景用词差异大；负例为字面接近、求解方向不同
ANCHORS = {
    "positive": [
        ("P008", "P063", "水池进出水管与船内漏水淘水：同为消长模型"),
        ("P001", "P039", "糖果与故事书分配：同为盈亏分配"),
        ("P020", "P078", "环形追及与直线追及：同为基础追及"),
        ("P023", "P084", "酒精加水与盐水加水：同为稀释求加入量"),
        ("P016", "P099", "吃果子与卖蛋：同为还原倒推"),
        ("P009", "P045", "牛吃草与排队入场：同为消长模型"),
    ],
    "negative": [
        ("P032", "P050", "同含糖水字样：求糖重与求浓度"),
        ("P088", "P084", "同含盐水字样：求混合浓度与求加水量"),
        ("P004", "P018", "同属工程：求完成天数与求工钱分配"),
        ("P011", "P082", "同属工程：求离开天数与求工钱分配"),
        ("P020", "P057", "同属行程：求追及时刻与求两家距离"),
        ("P076", "P003", "同属行程：求速度与求相遇点距离"),
    ],
}

ALPHA_GRID = (0.0, 0.2, 0.35, 0.45, 0.6, 0.8, 1.0)


def locate(bank):
    return {r["id"]: r["index"] for r in bank}


def anchor_rows(model, bank, alpha=C.DEFAULT_ALPHA):
    idx = locate(bank)
    rows = []
    for label, pairs in ANCHORS.items():
        for a, b, note in pairs:
            s = model["similarity"](idx[a], idx[b], alpha=alpha)
            rows.append({"kind": label, "a": a, "b": b, "note": note,
                         "text": s["text"], "topic": s["topic"],
                         "feature": s["feature"], "struct": s["struct"],
                         "combined": s["combined"]})
    return rows


def separation(rows, key):
    pos = [r[key] for r in rows if r["kind"] == "positive"]
    neg = [r[key] for r in rows if r["kind"] == "negative"]
    return {"positive_mean": round(C.mean(pos), 4),
            "negative_mean": round(C.mean(neg), 4),
            "gap": round(C.mean(pos) - C.mean(neg), 4),
            "pos_min": round(min(pos), 4), "neg_max": round(max(neg), 4)}


def analyse(bank):
    model = C.similarity_model(bank)
    matrix, detail = C.similarity_matrix(model, len(bank))
    anchors = anchor_rows(model, bank)
    by_method = {name: separation(anchors, name)
                 for name in ("text", "topic", "feature", "struct", "combined")}

    # 融合权重敏感性：检验结论是否只在单一 α 下成立
    scan = []
    for alpha in ALPHA_GRID:
        rows = anchor_rows(model, bank, alpha=alpha)
        scan.append({"alpha": alpha, **separation(rows, "combined")})

    # 逐题最大相似度：用于问题三判断孤立题
    maxima = []
    for i in range(len(bank)):
        others = [matrix[i][j] for j in range(len(bank)) if j != i]
        maxima.append(max(others))

    # 明细表：只写上三角，避免重复与自比
    header = ["题目A", "题目B", "主题型A", "主题型B", "文字相似度", "题型相似度",
              "结构特征相似度", "结构层综合", "融合相似度"]
    rows = []
    for (i, j), s in sorted(detail.items()):
        rows.append([bank[i]["id"], bank[j]["id"],
                     C.primary_topic(model["topics"][i]),
                     C.primary_topic(model["topics"][j]),
                     round(s["text"], 6), round(s["topic"], 6),
                     round(s["feature"], 6), round(s["struct"], 6),
                     round(s["combined"], 6)])
    C.write_csv(C.CFG.RESULT_DIR / "result1.csv", header, rows)

    all_sim = [v for row in matrix for v in row]
    offdiag = [matrix[i][j] for i in range(len(bank))
               for j in range(len(bank)) if i != j]
    return {
        "model": {"formula": "S=α·S_text+(1-α)·[β·S_topic+(1-β)·S_feature]",
                  "alpha": C.DEFAULT_ALPHA, "beta": C.DEFAULT_BETA,
                  "ng": "字符 2-gram 权重 0.7 + 3-gram 权重 0.3",
                  "ngram_texts": len(bank), "vocab2": len(model["idf2"]),
                  "vocab3": len(model["idf3"])},
        "matrix": {"n": len(bank), "pairs": len(rows),
                   "diagonal": 1.0, "stats": C.stats(offdiag),
                   "min": round(min(offdiag), 6), "max": round(max(offdiag), 6)},
        "anchors": anchors, "by_method": by_method, "alpha_scan": scan,
        "max_similarity": C.stats(maxima),
        "best_gap_method": max(by_method, key=lambda k: by_method[k]["gap"]),
        "topics": {name: sum(1 for t in model["topics"]
                             if C.primary_topic(t) == name)
                   for name in sorted(set(C.primary_topic(t) for t in model["topics"]))},
    }


if __name__ == "__main__":
    bank, _ = C.load_all()
    result = analyse(bank)
    print("pairs", result["matrix"]["pairs"], "gap",
          result["by_method"]["combined"]["gap"])
