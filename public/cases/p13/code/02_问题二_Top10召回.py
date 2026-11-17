# -*- coding: utf-8 -*-
"""技术问答社区重复问题识别 · 第 2 份（问题二：Top-10 召回 R）。

题目第二问：给出与目标问题重复概率最大的前 10 个问题编号，按
R = N_detected / N_total 评估（K=10，样本无重复问题不计分）。

排序口径：TF-IDF 余弦粗排前 200 → 逻辑回归重复概率重排 → 取前 10。
模型参数优先读 01 产出的 model.pkl（保证两问同一口径）；没有就按同一
口径现场重训（结果一致，耗时略长）。

用法：
    python 02_问题二_Top10召回.py --data-dir <附件目录> --model output/model.pkl --write-results --out-dir output
"""
from __future__ import annotations

import argparse
import csv
import random
from pathlib import Path

from qa_common import (
    SEED,
    TRAIN_RATIO,
    build_model,
    build_pairs,
    feature_row,
    find_csv,
    load_model,
    load_pairs,
    load_questions,
    rerank_top10,
    standardize,
    train_logistic,
)


def retrain_fallback(data_dir):
    print("未找到 model.pkl，按 01 的同一口径现场重训……")
    docs = load_questions(find_csv(data_dir, ["id", "text", "translated"]))
    pairs = load_pairs(find_csv(data_dir, ["questionID", "duplicates", "label"]))
    model = build_model(docs)
    usable = build_pairs(docs, pairs)
    random.Random(SEED).shuffle(usable)
    split = int(len(usable) * TRAIN_RATIO)
    train = usable[:split]
    train_rows, mean, std = standardize(
        [feature_row(p["qid"], other, docs, model) for p, other in train])
    weights, bias = train_logistic(train_rows, [p["label"] for p, _ in train])
    return docs, pairs, model, weights, bias, mean, std


def run_top10(docs, model, weights, bias, mean, std, pairs, top_samples):
    print("\n== 问题2 Top-10 召回 R ==")
    print("排序口径：余弦粗排 200 → 逻辑回归重复概率重排 → 取前 10")
    # 与 01 完全一致的确定性划分：build_pairs 固定种子 + 同一 SEED shuffle + 同一比例切分
    usable = build_pairs(docs, pairs)
    random.Random(SEED).shuffle(usable)
    split = int(len(usable) * TRAIN_RATIO)
    test = usable[split:]
    targets = [(p, other) for p, other in test if p["label"] == 1][:top_samples]
    detected, total, cand_sizes, rows = 0, 0, [], []
    for pair, _ in targets:
        dups = [d for d in pair["dups"] if d in docs]
        got, cand_size = rerank_top10(pair["qid"], docs, model, weights, bias, mean, std)
        cand_sizes.append(cand_size)
        total += len(dups)
        hits = [d for d in dups if d in got]
        detected += len(hits)
        rows.append((pair["qid"], "|".join(dups), "|".join(got), len(hits)))
    print("参与评估的正例目标 %d 个，共 %d 个真实重复编号，Top-10 命中 %d 个"
          % (len(targets), total, detected))
    recall = detected / total if total else 0.0
    print("召回 R = %.4f" % recall)
    print("平均候选规模（有共同词）: %.0f"
          % (sum(cand_sizes) / len(cand_sizes) if cand_sizes else 0))
    for row in rows[:3]:
        print("  样例 目标 %s 真实重复 %s | 命中 %s" % (row[0], row[1], row[3]))
    return recall, rows


def write_result(path, rows):
    with Path(path).open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(["questionID", "真实重复编号", "Top10", "命中数"])
        for row in rows:
            writer.writerow(row)
    print("\n已写出 top10_result.csv：%s" % path)


def main():
    parser = argparse.ArgumentParser(description="技术问答社区重复问题识别 · 问题二 Top-10 召回")
    parser.add_argument("--data-dir", required=True, help="赛题附件目录（含两个 CSV）")
    parser.add_argument("--model", help="01 产出的 model.pkl；不给则按同一口径现场重训")
    parser.add_argument("--top-samples", type=int, default=30, help="参与评估的正例目标数")
    parser.add_argument("--out-dir", default=".", help="--write-results 时的输出目录")
    parser.add_argument("--write-results", action="store_true", help="写出 top10_result.csv")
    args = parser.parse_args()

    if args.model and Path(args.model).exists():
        weights, bias, mean, std = load_model(args.model)
        print("已加载 01 训练的模型：%s" % args.model)
        docs = load_questions(find_csv(args.data_dir, ["id", "text", "translated"]))
        pairs = load_pairs(find_csv(args.data_dir, ["questionID", "duplicates", "label"]))
        model = build_model(docs)
    else:
        docs, pairs, model, weights, bias, mean, std = retrain_fallback(args.data_dir)

    recall, rows = run_top10(docs, model, weights, bias, mean, std, pairs, args.top_samples)

    if args.write_results:
        out = Path(args.out_dir)
        out.mkdir(parents=True, exist_ok=True)
        write_result(out / "top10_result.csv", rows)


if __name__ == "__main__":
    main()
