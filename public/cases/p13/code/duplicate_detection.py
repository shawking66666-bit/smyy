# -*- coding: utf-8 -*-
"""第十三届华中杯 B 题：技术问答社区重复问题识别。

数据来源：赛题附件 1（问题编号 / 英文原文 / 中文译文）与附件 2
（questionID / duplicates / label）。全部统计在原始 CSV 上计算，无虚构数据。

方法：TF-IDF 余弦 + 词集合 Jaccard + 共词比例三特征，
逻辑回归（纯标准库梯度下降）输出重复概率；按题目口径评估宏平均 F1
与 Top-10 召回 R（K=10，样本无重复问题不计分）。

默认只读输入、只打印结果，不写回原始附件；显式加 --write-results
才把预测结果写到 --out-dir。

用法：
    python duplicate_detection.py --data-dir <赛题附件目录>
"""
from __future__ import annotations

import argparse
import ast
import csv
import math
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
    for path in sorted(data_dir.glob("*.csv")):
        with path.open(encoding="utf-8-sig", newline="") as handle:
            head = next(csv.reader(handle), [])
        if set(required_fields).issubset(set(head)):
            return path
    raise FileNotFoundError("在 %s 中找不到含 %s 的 CSV" % (data_dir, required_fields))


def load_questions(path):
    docs = {}
    with path.open(encoding="utf-8-sig", newline="") as handle:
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
    with path.open(encoding="utf-8-sig", newline="") as handle:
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


def top10(qid, docs, model):
    """在与目标有共同词的候选中按 TF-IDF 余弦取前 10。"""
    vec = model["vectors"].get(qid, {})
    candidates = Counter()
    for word in vec:
        for other in model["postings"].get(word, ()):
            if other != qid:
                candidates[other] += 1
    scored = []
    for other in candidates:
        scored.append((cosine(vec, model["vectors"].get(other, {})), other))
    scored.sort(key=lambda item: (-item[0], item[1]))
    return [other for _, other in scored[:10]], len(candidates)


def rerank_top10(qid, docs, model, weights, bias, mean, std, rerank=200):
    """两阶段：TF-IDF 余弦粗排前 200，再用分类模型概率重排出前 10。

    题目第二问要「重复概率最大的前 10 个」，直接按余弦排序与分类口径
    不一致；只对粗排候选算模型特征，可把全库比较的开销压到可控范围。
    """
    vec = model["vectors"].get(qid, {})
    candidates = Counter()
    for word in vec:
        for other in model["postings"].get(word, ()):
            if other != qid:
                candidates[other] += 1
    coarse = []
    for other in candidates:
        coarse.append((cosine(vec, model["vectors"].get(other, {})), other))
    coarse.sort(key=lambda item: (-item[0], item[1]))
    scored = []
    for other in [x for _, x in coarse[:rerank]]:
        row, _, _ = standardize([feature_row(qid, other, docs, model)], mean, std)
        scored.append((predict(row[0], weights, bias), other))
    scored.sort(key=lambda item: (-item[0], item[1]))
    return [other for _, other in scored[:10]], len(candidates)


def main():
    parser = argparse.ArgumentParser(description="技术问答社区重复问题识别")
    parser.add_argument("--data-dir", required=True, help="赛题附件目录（含两个 CSV）")
    parser.add_argument("--out-dir", default=".", help="--write-results 时的输出目录")
    parser.add_argument("--top-samples", type=int, default=30, help="参与 Top-10 评估的正例目标数")
    parser.add_argument("--write-results", action="store_true", help="写出 predictions.csv")
    args = parser.parse_args()

    data_dir = Path(args.data_dir)
    docs = load_questions(find_csv(data_dir, ["id", "text", "translated"]))
    pairs = load_pairs(find_csv(data_dir, ["questionID", "duplicates", "label"]))
    model = build_model(docs)

    # 附件 2 的 label=1 行给出真实重复编号；label=0 行的 duplicates 为空，
    # 表示「该问题没有重复问题」，并不自带配对编号。因此负样本用固定种子
    # 从题库随机配一个其它问题构造，属于建模假设，成果里必须说明。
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
    print("== 数据 ==")
    print("问题数 %d, 配对 %d（正例 %d / 负例 %d）, 词表 %d" %
          (len(docs), len(usable), sum(1 for p, _ in usable if p["label"] == 1),
           sum(1 for p, _ in usable if p["label"] == 0), len(model["keep"])))
    print("负样本由固定种子随机配对构造（附件 2 的 label=0 行不自带配对编号）")

    random.Random(SEED).shuffle(usable)
    split = int(len(usable) * TRAIN_RATIO)
    train, test = usable[:split], usable[split:]

    def make_rows(items):
        return [feature_row(p["qid"], other, docs, model) for p, other in items]

    train_rows, mean, std = standardize(make_rows(train))
    test_rows, _, _ = standardize(make_rows(test), mean, std)
    weights, bias = train_logistic(train_rows, [p["label"] for p, _ in train])
    probs = [predict(row, weights, bias) for row in test_rows]
    preds = [1 if p >= 0.5 else 0 for p in probs]
    labels = [p["label"] for p, _ in test]

    print("\n== 问题1 分类与宏平均 F1 ==")
    print("训练 %d 组 / 测试 %d 组（随机种子 %d，阈值 0.5）" % (len(train), len(test), SEED))
    avg_f1, detail = macro_f1(labels, preds)
    for cls, (precision, recall, f1) in detail.items():
        print("类 %d: P=%.4f, R=%.4f, F1=%.4f" % (cls, precision, recall, f1))
    print("宏平均 F1 = %.4f" % avg_f1)
    print("测试集正例预测正确的比例（正例召回）: %.4f" % detail[1][1])
    print("\n前 12 条测试样本（编号 / 配对编号 / 真实标签 / 重复概率 / 预测）:")
    for (pair, other), prob, pred in list(zip(test, probs, preds))[:12]:
        print("  %s / %s / %d / %.4f / %d" % (pair["qid"], other, pair["label"], prob, pred))

    print("\n== 问题2 Top-10 召回 R ==")
    print("排序口径：余弦粗排 200 → 逻辑回归重复概率重排 → 取前 10")
    targets = [(p, other) for p, other in test if p["label"] == 1]
    targets = targets[:args.top_samples]
    detected, total, cand_sizes, examples = 0, 0, [], []
    for pair, _ in targets:
        dups = [d for d in pair["dups"] if d in docs]
        got, cand_size = rerank_top10(pair["qid"], docs, model, weights, bias, mean, std)
        cand_sizes.append(cand_size)
        total += len(dups)
        detected += sum(1 for d in dups if d in got)
        if len(examples) < 3:
            examples.append((pair["qid"], dups, got))
    print("参与评估的正例目标 %d 个，共 %d 个真实重复编号，Top-10 命中 %d 个" %
          (len(targets), total, detected))
    print("召回 R = %.4f" % (detected / total if total else 0.0))
    print("平均候选规模（有共同词）: %.0f" % (sum(cand_sizes) / len(cand_sizes) if cand_sizes else 0))
    for qid, dups, got in examples:
        print("  样例 目标 %s 真实重复 %s | Top10 前 5 = %s | 命中 %s" %
              (qid, dups, got[:5], [d for d in dups if d in got]))

    if args.write_results:
        out = Path(args.out_dir)
        out.mkdir(parents=True, exist_ok=True)
        with (out / "predictions.csv").open("w", encoding="utf-8-sig", newline="") as handle:
            writer = csv.writer(handle)
            writer.writerow(["questionID", "pairedID", "label", "probability", "predict"])
            for (pair, other), prob, pred in zip(test, probs, preds):
                writer.writerow([pair["qid"], other, pair["label"], "%.6f" % prob, pred])
        print("已写出 predictions.csv 到 %s" % out)


if __name__ == "__main__":
    main()
