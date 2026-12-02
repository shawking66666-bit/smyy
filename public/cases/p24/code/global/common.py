"""公共层：附件读取、题干特征、相似性度量、难度模型与聚类工具。

所有数值口径集中在这里，分问脚本只调用本模块函数，不在脚本内重复实现。
依赖：Python 3.10+ 标准库。附件为 GB18030 编码的无表头两列 CSV。
"""

from __future__ import annotations

import csv
import json
import math
import re
import time
from collections import Counter, defaultdict
from pathlib import Path

import case_config as CFG

# ---------------- 基本工具 ----------------


def now_s():
    return time.strftime("%Y-%m-%d %H:%M:%S")


def mean(xs):
    xs = list(xs)
    return sum(xs) / len(xs) if xs else 0.0


def stdev(xs):
    xs = list(xs)
    if len(xs) < 2:
        return 0.0
    m = mean(xs)
    return math.sqrt(sum((x - m) ** 2 for x in xs) / len(xs))


def percentile(xs, q):
    xs = sorted(xs)
    if not xs:
        return 0.0
    pos = (len(xs) - 1) * q
    lo = int(math.floor(pos))
    hi = int(math.ceil(pos))
    if lo == hi:
        return xs[lo]
    return xs[lo] * (hi - pos) + xs[hi] * (pos - lo)


def clamp(v, lo, hi):
    return max(lo, min(hi, v))


def write_json(path, obj):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=2), encoding="utf-8")


def write_csv(path, header, rows):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(rows)


def read_csv(path):
    path = Path(path)
    with path.open("r", encoding="utf-8-sig", newline="") as f:
        return list(csv.reader(f))


# ---------------- 附件读取 ----------------


def read_bank(filename, prefix):
    """读取无表头两列 CSV，返回 [{id, text, index}]；按编号稳定排序。"""
    path = CFG.attachment_path(filename)
    records = []
    with path.open("r", encoding="gb18030", newline="") as f:
        for row in csv.reader(f):
            if len(row) < 2 or not row[0].strip():
                continue
            records.append({"id": row[0].strip(), "text": row[1].strip(),
                            "index": len(records)})
    bad = [r["id"] for r in records if not re.fullmatch(prefix + r"\d{3}", r["id"])]
    if bad:
        raise ValueError("附件编号格式异常：" + ",".join(bad[:5]))
    records.sort(key=lambda r: r["id"])
    for i, record in enumerate(records):
        record["index"] = i
    return records


def load_all():
    bank = read_bank("附件1.csv", "P")
    queries = read_bank("附件2.csv", "Q")
    if len(bank) != 100 or len(queries) != 10:
        raise ValueError("附件行数与题面不符：题库 %d，待评估 %d" % (len(bank), len(queries)))
    return bank, queries


# ---------------- 文字层：字符 n-gram TF-IDF ----------------

PUNCT = re.compile(r"[\s，。；：、？！“”‘’（）(),.;:?!\-\d]+")


def clean_text(text):
    """去掉标点与数字，保留汉字；英文缩写保留小写。"""
    return PUNCT.sub("", text).lower()


def ngrams(text, n=2):
    s = clean_text(text)
    if len(s) < n:
        return Counter([s]) if s else Counter()
    return Counter(s[i:i + n] for i in range(len(s) - n + 1))


def build_idf(docs, n=2):
    df = Counter()
    for doc in docs:
        for gram in ngrams(doc, n):
            df[gram] += 1
    total = len(docs)
    return {g: math.log((total + 1) / (c + 1)) + 1.0 for g, c in df.items()}


def tfidf_vector(text, idf, n=2):
    grams = ngrams(text, n)
    if not grams:
        return {}
    max_tf = max(grams.values())
    vec = {}
    for gram, count in grams.items():
        weight = idf.get(gram)
        if weight is None:
            continue
        vec[gram] = (0.5 + 0.5 * count / max_tf) * weight
    norm = math.sqrt(sum(v * v for v in vec.values()))
    if norm:
        vec = {g: v / norm for g, v in vec.items()}
    return vec


def cosine(a, b):
    if not a or not b:
        return 0.0
    if len(a) > len(b):
        a, b = b, a
    return sum(v * b.get(g, 0.0) for g, v in a.items())


# ---------------- 题型层：关键词规则 ----------------

TOPIC_RULES = {
    "盈亏分配": (("每人分", 2.5), ("余下", 1.5), ("还差", 2.0), ("每班发", 2.5),
               ("如果每", 1.5), ("则缺", 2.5), ("则少", 2.0), ("分给", 1.0),
               ("奖给", 1.5), ("刚好分完", 1.5)),
    "相遇追及": (("相向而行", 3.0), ("同向而行", 3.0), ("追上", 3.0), ("相遇", 2.5),
               ("两地相距", 2.0), ("每小时行", 1.5), ("每分钟走", 1.5),
               ("速度", 1.5), ("相背而行", 3.0), ("错车", 2.5),
               ("相对开出", 2.5), ("分针", 3.0), ("时针", 3.0), ("重合", 2.0),
               ("停留", 1.0), ("快车", 1.5), ("慢车", 1.5)),
    "工程效率": (("工程", 2.5), ("独做", 3.0), ("单独做", 3.0), ("单独完成", 3.0),
               ("合作", 2.0), ("工作效率", 3.0), ("修筑", 2.0), ("打一篇文稿", 3.0),
               ("完成这批零件", 2.0), ("天完成", 1.5), ("效率提高", 2.0),
               ("师徒", 1.5), ("工钱", 2.0)),
    "年龄问题": (("年龄", 2.0), ("岁", 1.2), ("今年", 1.5), ("年前", 2.5),
               ("年后", 2.5), ("妈妈", 1.0), ("爸爸", 1.0), ("姐姐", 1.0),
               ("妹妹", 1.0), ("舅舅", 1.0)),
    "消长牛吃草": (("牧草", 3.0), ("草地", 2.0), ("生长", 2.0), ("均匀", 1.5),
                ("排队", 2.0), ("检票", 3.0), ("淘", 2.5), ("漏洞", 3.0),
                ("捕捞", 2.0), ("鱼的数量", 2.0), ("入场口", 2.5), ("仓库", 1.0),
                ("水池", 2.5), ("进水管", 3.0), ("出水管", 3.0), ("水池空", 2.0)),
    "鸡兔同笼": (("脚", 2.0), ("翅膀", 2.5), ("倒扣", 2.5), ("中一次靶", 2.5),
               ("邮票", 2.0), ("犄角", 2.5), ("和尚", 2.0), ("馒头", 2.0),
               ("做对一道得", 2.5), ("各采到", 1.0)),
    "浓度配比": (("浓度", 3.0), ("含盐", 3.0), ("盐水", 3.0), ("酒精", 2.5),
               ("糖水", 2.0), ("含糖", 2.0), ("融入", 2.0), ("混合", 1.5),
               ("百分比", 1.5), ("含铜量", 2.5)),
    "还原倒推": (("一半", 2.0), ("剩下", 1.2), ("最后还剩", 2.5), ("第一次", 1.5),
               ("第二次", 1.5), ("原来", 1.0), ("又吃", 1.5), ("减去", 1.5),
               ("乘以", 1.5), ("除以", 1.5)),
    "集合容斥": (("既懂", 3.0), ("又懂", 2.0), ("都有错", 2.5), ("满分", 1.5),
               ("红颜色", 1.5), ("塑料花", 2.0), ("既", 0.8)),
    "错中求解": (("做一道加法题", 3.0), ("看作", 3.0), ("结果得出", 2.0),
               ("正确的答案", 2.5), ("正确的结果", 2.5)),
    "整除倍数": (("能被", 3.0), ("整除", 3.0), ("倍数", 2.0), ("编号", 1.5)),
}

TOPIC_BASE = {
    "盈亏分配": 5.5, "相遇追及": 6.0, "工程效率": 6.5, "年龄问题": 5.0,
    "消长牛吃草": 8.0, "鸡兔同笼": 6.0, "浓度配比": 5.5, "还原倒推": 6.5,
    "集合容斥": 6.0, "错中求解": 4.0, "整除倍数": 4.5, "综合应用": 6.0,
}


def topic_scores(text):
    """关键词命中加权得分，再归一到和为 1；无命中标记为综合应用。"""
    scores = {}
    for topic, rules in TOPIC_RULES.items():
        s = sum(w for kw, w in rules if kw in text)
        if s > 0:
            scores[topic] = s
    if not scores:
        return {"综合应用": 1.0}
    total = sum(scores.values())
    return {k: v / total for k, v in scores.items()}


def primary_topic(scores):
    return max(scores, key=lambda k: scores[k])


def topic_similarity(a, b):
    """加权 Jaccard：共有题型占比，兼顾多标签重叠。"""
    keys = set(a) | set(b)
    if not keys:
        return 0.0
    num = sum(min(a.get(k, 0.0), b.get(k, 0.0)) for k in keys)
    den = sum(max(a.get(k, 0.0), b.get(k, 0.0)) for k in keys)
    return num / den if den else 0.0


# ---------------- 结构层：可计算的题干特征 ----------------

NUM_RE = re.compile(r"\d+(?:\.\d+)?")
UNIT_RE = re.compile(r"人|米|千米|天|小时|分钟|克|千克|元|岁|本|只|棵|张|朵|头|条|辆|两|颗|个|组|袋|盒|面|枪|分")
COND_RE = re.compile(r"如果|若|假设|那么|则|已知")
REL_RE = re.compile(r"比|多|少|倍|一半|余|差|提前|相向|同向|相遇|追上|返回|增加|减少")
SCENE_RE = re.compile(r"先|再|然后|接着|最后|第一次|第二次|第三天|中途|后来")
FRAC_RE = re.compile(r"\d+/\d+|几分之|分之")

GOAL_KEYS = ("goal_conc", "goal_amount", "goal_people", "goal_time",
             "goal_speed", "goal_dist", "goal_original")

FEATURE_KEYS = ("n_nums", "n_q", "n_semi", "has_pct", "has_frac", "has_decimal",
                "n_cond", "n_relation", "n_units", "n_scenes", "len") + GOAL_KEYS

GOAL_RE = {
    "goal_conc": re.compile(r"浓度是多少|浓度为多少|含盐.*百分之|盐水的浓度|含盐的浓度|糖水的浓度"),
    "goal_amount": re.compile(r"多少克|多少千克|几粒|几个桃|多少个|几张|几本|几支|几朵|几颗"),
    "goal_people": re.compile(r"多少人|几人|几只|多少只|各几岁|多少岁|各多少人"),
    "goal_time": re.compile(r"多少天|几天|几小时|多少小时|几分钟|多少分钟|何时|几点|哪一年"),
    "goal_speed": re.compile(r"每小时行多少|每分钟走多少|速度是多少|每小时多少|各车的速度"),
    "goal_dist": re.compile(r"多远|多少千米|多少米|相距多少|距离是多少|离家多远"),
    "goal_original": re.compile(r"原来|原有|最初|总共有多少|一共有多少|共多少"),
}


def goal_flags(text):
    """求解目标独热：题面「关键字词不同、题意差异大」的可计算刻画。"""
    question = text[text.rfind("。"):] if "。" in text else text
    flags = {}
    for key, pattern in GOAL_RE.items():
        flags[key] = 1.0 if pattern.search(question) else 0.0
    if not any(flags.values()):
        for key, pattern in GOAL_RE.items():
            flags[key] = 1.0 if pattern.search(text) else 0.0
    return flags


def structural_features(text):
    nums = [float(x) for x in NUM_RE.findall(text)]
    units = set(UNIT_RE.findall(text))
    result = {
        "n_nums": len(nums),
        "n_q": text.count("？") + text.count("?"),
        "n_semi": text.count("；") + text.count(";"),
        "has_pct": 1.0 if "%" in text or "百分之" in text else 0.0,
        "has_frac": 1.0 if FRAC_RE.search(text) else 0.0,
        "has_decimal": 1.0 if any("." in x for x in NUM_RE.findall(text)) else 0.0,
        "n_cond": len(COND_RE.findall(text)),
        "n_relation": len(REL_RE.findall(text)),
        "n_units": len(units),
        "n_scenes": len(SCENE_RE.findall(text)),
        "len": len(clean_text(text)),
        "max_num": max(nums) if nums else 0.0,
        "nums": nums,
    }
    result.update(goal_flags(text))
    return result


def feature_scaler(features_list):
    """按题库做 min-max 标准化，返回每维的 (lo, span)。"""
    scaler = {}
    for key in FEATURE_KEYS:
        vals = [f[key] for f in features_list]
        lo, hi = min(vals), max(vals)
        scaler[key] = (lo, hi - lo if hi > lo else 1.0)
    return scaler


def feature_vector(features, scaler):
    return [(features[k] - scaler[k][0]) / scaler[k][1] for k in FEATURE_KEYS]


FEATURE_WEIGHTS = tuple(2.0 if k in GOAL_KEYS else 1.0 for k in FEATURE_KEYS)


def feature_similarity(a, b):
    """结构特征的加权平均绝对差经指数核映射；求解目标差异权重加倍。"""
    total = sum(FEATURE_WEIGHTS)
    dist = sum(abs(x - y) * w for x, y, w in zip(a, b, FEATURE_WEIGHTS)) / total
    return math.exp(-2.5 * dist)


# ---------------- 相似度综合 ----------------

DEFAULT_ALPHA = 0.25
DEFAULT_BETA = 0.3  # 结构层里题型占比；题型标签较粗，特征向量更能区分求解目标


def similarity_model(bank):
    """构建一次文字向量与结构标尺，返回可反复调用的 similarity 函数。"""
    texts = [r["text"] for r in bank]
    idf2 = build_idf(texts, 2)
    idf3 = build_idf(texts, 3)
    feats = [structural_features(t) for t in texts]
    scaler = feature_scaler(feats)
    topics = [topic_scores(t) for t in texts]
    vec2 = [tfidf_vector(t, idf2, 2) for t in texts]
    vec3 = [tfidf_vector(t, idf3, 3) for t in texts]
    fvec = [feature_vector(f, scaler) for f in feats]

    def text_sim(i, j, i_text=None, j_text=None, i_idx=None, j_idx=None):
        if i_idx is not None and j_idx is not None:
            a2, b2, a3, b3 = vec2[i_idx], vec2[j_idx], vec3[i_idx], vec3[j_idx]
        else:
            a2 = tfidf_vector(i_text, idf2, 2)
            b2 = tfidf_vector(j_text, idf2, 2)
            a3 = tfidf_vector(i_text, idf3, 3)
            b3 = tfidf_vector(j_text, idf3, 3)
        return 0.7 * cosine(a2, b2) + 0.3 * cosine(a3, b3)

    def struct_sim(i_idx, j_idx, i_topic=None, j_topic=None):
        ta = i_topic if i_topic is not None else topics[i_idx]
        tb = j_topic if j_topic is not None else topics[j_idx]
        return (DEFAULT_BETA * topic_similarity(ta, tb)
                + (1 - DEFAULT_BETA) * feature_similarity(fvec[i_idx], fvec[j_idx]))

    def similarity(i, j, alpha=DEFAULT_ALPHA):
        s_text = text_sim(i, j, i_idx=i, j_idx=j)
        s_struct = struct_sim(i, j)
        return {"text": s_text, "struct": s_struct,
                "combined": alpha * s_text + (1 - alpha) * s_struct,
                "topic": topic_similarity(topics[i], topics[j]),
                "feature": feature_similarity(fvec[i], fvec[j])}

    def similarity_with(text, idx, alpha=DEFAULT_ALPHA):
        """附件2 新题与题库题目比对：新题文字现算，结构特征现算。"""
        f = structural_features(text)
        fv = feature_vector(f, scaler)
        tp = topic_scores(text)
        s_text = (0.7 * cosine(tfidf_vector(text, idf2, 2), vec2[idx])
                  + 0.3 * cosine(tfidf_vector(text, idf3, 3), vec3[idx]))
        s_topic = topic_similarity(tp, topics[idx])
        s_feature = feature_similarity(fv, fvec[idx])
        s_struct = DEFAULT_BETA * s_topic + (1 - DEFAULT_BETA) * s_feature
        return {"text": s_text, "struct": s_struct, "topic": s_topic,
                "feature": s_feature,
                "combined": alpha * s_text + (1 - alpha) * s_struct,
                "topics": tp, "features": f}

    return {"similarity": similarity, "similarity_with": similarity_with,
            "text_sim": text_sim, "topics": topics, "features": feats,
            "fvec": fvec, "vec2": vec2, "vec3": vec3, "idf2": idf2, "idf3": idf3,
            "scaler": scaler}


def similarity_matrix(model, n):
    matrix = [[0.0] * n for _ in range(n)]
    detail = {}
    for i in range(n):
        for j in range(i + 1, n):
            s = model["similarity"](i, j)
            matrix[i][j] = matrix[j][i] = s["combined"]
            detail[(i, j)] = s
    for i in range(n):
        matrix[i][i] = 1.0
    return matrix, detail


# ---------------- 难度模型 ----------------

DIFF_WEIGHTS = {
    "steps": 0.20, "unknowns": 0.13, "num_complex": 0.10,
    "hidden_rel": 0.15, "scenes": 0.11, "topic_base": 0.21, "multi_goal": 0.10,
}


def difficulty_features(text, topics=None):
    """从题干抽取技术难度特征，全部可从字面复算，不依赖得分率。"""
    topics = topics or topic_scores(text)
    feats = structural_features(text)
    steps = (feats["n_cond"] + feats["n_semi"] + len(topics)
             + min(3, feats["n_nums"] // 3))
    unknowns = 1 + min(2, feats["n_q"]) + (1 if len(topics) > 1 else 0)
    num_complex = (feats["has_pct"] * 2 + feats["has_frac"] * 2
                   + feats["has_decimal"] * 1.5
                   + (1.0 if feats["max_num"] > 100 else 0.0))
    hidden_rel = feats["n_relation"]
    scenes = feats["n_scenes"]
    multi_goal = 1.0 if feats["n_q"] > 1 else 0.0
    base = sum(TOPIC_BASE[t] * w for t, w in topics.items())
    return {"steps": float(steps), "unknowns": float(unknowns),
            "num_complex": float(num_complex), "hidden_rel": float(hidden_rel),
            "scenes": float(scenes), "topic_base": float(base),
            "multi_goal": multi_goal, "raw_features": feats}


def difficulty_scale(features_list):
    """两级标尺：先对每个特征 min-max，再对加权总分二次归一到 5-95。

    题库里没有任何题目会让所有特征同时取极值，直接 100×Σwz 会把分数压在低段；
    二次归一让 L1-L5 五档都有实际样本，同时保持同一标尺供附件2 新题使用。
    """
    scale = {}
    for key in DIFF_WEIGHTS:
        vals = [f[key] for f in features_list]
        lo, hi = min(vals), max(vals)
        scale[key] = (lo, hi - lo if hi > lo else 1.0)
    raw = []
    for f in features_list:
        raw.append(sum(w * clamp((f[k] - scale[k][0]) / scale[k][1], 0.0, 1.0)
                       for k, w in DIFF_WEIGHTS.items()))
    lo, hi = min(raw), max(raw)
    scale["_raw"] = (lo, hi - lo if hi > lo else 1.0)
    return scale


def difficulty_score(features, scale, weights=None):
    weights = weights or DIFF_WEIGHTS
    parts = {}
    total = 0.0
    for key, w in weights.items():
        lo, span = scale[key]
        z = clamp((features[key] - lo) / span, 0.0, 1.0)
        parts[key] = z
        total += w * z
    base_lo, base_span = scale.get("_raw", (0.0, 1.0))
    normalized = clamp((total - base_lo) / base_span, 0.0, 1.0)
    return {"score": round(5 + 90 * normalized, 2), "parts": parts,
            "weighted": total, "normalized": normalized}


def difficulty_level(score):
    if score < 20:
        return "L1 基础"
    if score < 40:
        return "L2 简单"
    if score < 60:
        return "L3 中等"
    if score < 80:
        return "L4 较难"
    return "L5 困难"


# ---------------- 聚类：完全链接层次聚类 ----------------

def complete_linkage(matrix, threshold):
    """相似度矩阵上做完全链接聚类；只有两簇任意成员相似度都达标才合并。"""
    n = len(matrix)
    parent = list(range(n))

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    pairs = sorted(((matrix[i][j], i, j) for i in range(n) for j in range(i + 1, n)),
                   reverse=True)
    for sim, i, j in pairs:
        if sim < threshold:
            break
        a, b = find(i), find(j)
        if a == b:
            continue
        group_a = [k for k in range(n) if find(k) == a]
        group_b = [k for k in range(n) if find(k) == b]
        if all(matrix[x][y] >= threshold for x in group_a for y in group_b):
            parent[b] = a
    clusters = defaultdict(list)
    for i in range(n):
        clusters[find(i)].append(i)
    result = [sorted(v) for v in clusters.values()]
    result.sort(key=lambda c: c[0])
    return result


def stats(values):
    return {"min": round(min(values), 4), "max": round(max(values), 4),
            "mean": round(mean(values), 4), "median": round(percentile(values, 0.5), 4),
            "p90": round(percentile(values, 0.9), 4),
            "sd": round(stdev(values), 4)}
