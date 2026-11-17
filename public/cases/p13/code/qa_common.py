# -*- coding: utf-8 -*-
"""技术问答社区重复问题识别 · 两问共享层。

只放两问都要用的东西：
  - 附件读取（按表头自动定位附件 1 / 附件 2）
  - 分词、TF-IDF 模型构建（含倒排索引）
  - 三特征（余弦 / Jaccard / 共词比例）、标准化、逻辑回归
  - 宏平均 F1、两阶段 Top-10（粗排 200 → 概率重排）
  - 模型参数的 pickle 存取（01 训练、02 复用，保证两问同一口径）

01 / 02 两个脚本都 import 本模块；duplicate_detection.py 是内联完整实现的
单文件一键版，逻辑与这里逐行一致。
"""
from __future__ import annotations

import ast
import csv
import math
import pickle
import random
import re
from collections import Counter
from pathlib import Path

TRAIN_RATIO = 0.8
SEED = 2021
ITERATIONS = 300
LEARN_RATE = 0.4
L2 = 1e-4


def tokenize(text):
    return re.findall(r"[a-z0-9]+", (text or "").lower())


def find_csv(data_dir, required_fields):
    for path in sorted(Path(data_dir).glob("*.csv")):
        with path.open(encoding="utf-8-sig", newline="") as handle:
            head = next(csv.reader(handle), [])
        if set(required_fields).issubset(set(head)):
            return path
    raise FileNotFoundError("在 %s 中找不到含 %s 的 CSV" % (data_dir, required_fields))


def load_questions(path):
    docs = {}
    with Path(path).open(encoding="utf-8-sig", newline="") as handle:
        for row in csv.DictReader(handle):
            qid = (row.get("id") or "").strip()
            if qid:
                docs[qid] = {
                    "tokens": tokenize(row.get("text")),
                    "translated": (row.get("translated") or "").strip(),
                }
    return docs


def load_pairs(path):
    pairs = []
    with Path(path).open(encoding="utf-8-sig", newline="") as handle:
        for row in csv.DictReader(handle):
            qid = (row.get("questionID") or "").strip()
            raw = row.get("duplicates") or "[]"
            try:
                dups = [str(x).strip() for x in ast.literal_eval(raw)]
            except (ValueError, SyntaxError):
                dups = []
            try:
                label = int(row.get("label"))
            except (TypeError, ValueError):
                continue
            if qid:
                pairs.append({"qid": qid, "dups": dups, "label": label})
    return pairs


def build_pairs(docs, pairs):
    """组装训练配对。附件 2 的 label=1 行自带真实重复编号；label=0 行
    不自带配对编号，用固定种子随机配一个其它问题构造负样本（建模假设，
    成果里必须说明）。"""
    rng = random.Random(SEED + 1)
    all_ids = sorted(docs)
    usable = []
    for pair in pairs:
        if pair["label"] == 1:
            other = next((d for d in pair["dups"] if d in docs), None)
            if other is None:
                continue
        else:
            other = pair["qid"]
            while other == pair["qid"]:
                other = rng.choice(all_ids)
        usable.append((pair, other))
    return usable


def build_model(docs):
    """过滤超高频/极低频词，构建 IDF、归一化 TF-IDF 向量与倒排索引。"""
    n_docs = len(docs)
    df = Counter()
    for item in docs.values():
        df.update(set(item["tokens"]))
    keep = {w for w, d in df.items() if 2 <= d <= n_docs * 0.5}
    idf = {w: math.log((n_docs + 1) / (df[w] + 1)) + 1 for w in keep}
    vectors, postings = {}, {}
    for qid, item in docs.items():
        tf = Counter(w for w in item["tokens"] if w in keep)
        vec = {w: (1 + math.log(c)) * idf[w] for w, c in tf.items()}
        norm = math.sqrt(sum(v * v for v in vec.values())) or 1.0
        vectors[qid] = {w: v / norm for w, v in vec.items()}
        for w in vec:
            postings.setdefault(w, []).append(qid)
    return {"idf": idf, "vectors": vectors, "postings": postings, "keep": keep}


def cosine(v1, v2):
    if len(v1) > len(v2):
        v1, v2 = v2, v1
    return sum(value * v2.get(word, 0.0) for word, value in v1.items())


def feature_row(qid, other, docs, model):
    v1, v2 = model["vectors"].get(qid, {}), model["vectors"].get(other, {})
    s1 = set(docs.get(qid, {}).get("tokens", [])) & model["keep"]
    s2 = set(docs.get(other, {}).get("tokens", [])) & model["keep"]
    common = s1 & s2
    union = s1 | s2
    jaccard = len(common) / len(union) if union else 0.0
    ratio = len(common) / min(len(s1), len(s2)) if s1 and s2 else 0.0
    return [cosine(v1, v2), jaccard, ratio]


def sigmoid(z):
    if z >= 0:
        return 1.0 / (1.0 + math.exp(-z))
    e = math.exp(z)
    return e / (1.0 + e)


def standardize(rows, mean=None, std=None):
    if mean is None:
        mean = [sum(r[i] for r in rows) / len(rows) for i in range(len(rows[0]))]
        std = []
        for i in range(len(rows[0])):
            var = sum((r[i] - mean[i]) ** 2 for r in rows) / len(rows)
            std.append(math.sqrt(var) or 1.0)
    scaled = [[(r[i] - mean[i]) / std[i] for i in range(len(r))] for r in rows]
    return scaled, mean, std


def train_logistic(rows, labels):
    dim = len(rows[0])
    weights = [0.0] * dim
    bias = 0.0
    n = len(rows)
    for _ in range(ITERATIONS):
        grad_w = [0.0] * dim
        grad_b = 0.0
        for row, label in zip(rows, labels):
            z = bias + sum(w * x for w, x in zip(weights, row))
            err = sigmoid(z) - label
            grad_b += err
            for i in range(dim):
                grad_w[i] += err * row[i]
        bias -= LEARN_RATE * grad_b / n
        for i in range(dim):
            weights[i] -= LEARN_RATE * (grad_w[i] / n + L2 * weights[i])
    return weights, bias


def predict(row, weights, bias):
    return sigmoid(bias + sum(w * x for w, x in zip(weights, row)))


def macro_f1(labels, preds):
    out = {}
    for cls in (0, 1):
        tp = sum(1 for y, p in zip(labels, preds) if y == cls and p == cls)
        fp = sum(1 for y, p in zip(labels, preds) if y != cls and p == cls)
        fn = sum(1 for y, p in zip(labels, preds) if y == cls and p != cls)
        precision = tp / (tp + fp) if tp + fp else 0.0
        recall = tp / (tp + fn) if tp + fn else 0.0
        f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
        out[cls] = (precision, recall, f1)
    return (out[0][2] + out[1][2]) / 2, out


def candidate_pool(qid, model):
    """与目标问题有共同词的候选池（含规模）。"""
    vec = model["vectors"].get(qid, {})
    candidates = Counter()
    for word in vec:
        for other in model["postings"].get(word, ()):
            if other != qid:
                candidates[other] += 1
    scored = [(cosine(vec, model["vectors"].get(other, {})), other) for other in candidates]
    scored.sort(key=lambda item: (-item[0], item[1]))
    return scored


def top10_by_cosine(qid, model):
    scored = candidate_pool(qid, model)
    return [other for _, other in scored[:10]], len(scored)


def rerank_top10(qid, docs, model, weights, bias, mean, std, rerank=200):
    """两阶段：TF-IDF 余弦粗排前 200，再用分类模型概率重排出前 10。

    题目第二问要「重复概率最大的前 10 个」，直接按余弦排序与分类口径
    不一致；只对粗排候选算模型特征，可把全库比较的开销压到可控范围。
    """
    scored = candidate_pool(qid, model)
    rescored = []
    for other in [x for _, x in scored[:rerank]]:
        row, _, _ = standardize([feature_row(qid, other, docs, model)], mean, std)
        rescored.append((predict(row[0], weights, bias), other))
    rescored.sort(key=lambda item: (-item[0], item[1]))
    return [other for _, other in rescored[:10]], len(scored)


def save_model(path, weights, bias, mean, std):
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    with Path(path).open("wb") as handle:
        pickle.dump({"weights": weights, "bias": bias, "mean": mean, "std": std}, handle)


def load_model(path):
    with Path(path).open("rb") as handle:
        state = pickle.load(handle)
    return state["weights"], state["bias"], state["mean"], state["std"]
