# -*- coding: utf-8 -*-
"""技术问答社区重复问题识别 · 第 1 份（数据核对 + 问题一：重复概率分类）。

本文件做两件事：
  (1) 数据核对：附件 1 / 附件 2 的记录数、字段、正负例构成，异常直接报出。
      注意附件 1 的 CSV 是多行文本字段，物理行数远大于实际记录数，
      以解析后的记录数为准。
  (2) 问题一：三特征（TF-IDF 余弦 / Jaccard / 共词比例）+ 逻辑回归输出
      重复概率，按题目口径给宏平均 F1，并列前 12 条测试样例。

输出（加 --write-results 时）：
  predictions.csv   测试集逐条：questionID / pairedID / label / probability / predict
  model.pkl         训练好的权重、偏置、均值、方差，供 02 直接复用

用法：
    python 01_数据核对与问题一_重复概率.py --data-dir <赛题附件目录> --write-results --out-dir output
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
    load_pairs,
    load_questions,
    macro_f1,
    predict,
    save_model,
    standardize,
    train_logistic,
)


def check_data(docs, pairs):
    print("== 数据核对 ==")
    problems = []
    if not docs:
        problems.append("附件 1 没有解析出任何问题")
    if not pairs:
        problems.append("附件 2 没有解析出任何配对")
    missing = sum(1 for p in pairs if p["label"] == 1 and not any(d in docs for d in p["dups"]))
    print("附件 1 问题记录: %d 条" % len(docs))
    print("附件 2 配对记录: %d 条（label=1 共 %d，label=0 共 %d）"
          % (len(pairs), sum(1 for p in pairs if p["label"] == 1),
             sum(1 for p in pairs if p["label"] == 0)))
    if missing:
        print("label=1 中有 %d 条的重复编号不在附件 1 里，组装时跳过" % missing)
    if problems:
        raise SystemExit("数据核对未通过：" + "；".join(problems))


def run_problem1(docs, pairs):
    model = build_model(docs)
    usable = build_pairs(docs, pairs)
    print("\n== 组装 ==")
    print("可用配对 %d（正例 %d / 负例 %d）, 词表 %d"
          % (len(usable),
             sum(1 for p, _ in usable if p["label"] == 1),
             sum(1 for p, _ in usable if p["label"] == 0),
             len(model["keep"])))

    random.Random(SEED).shuffle(usable)
    split = int(len(usable) * TRAIN_RATIO)
    train, test = usable[:split], usable[split:]

    train_rows, mean, std = standardize(
        [feature_row(p["qid"], other, docs, model) for p, other in train])
    test_rows, _, _ = standardize(
        [feature_row(p["qid"], other, docs, model) for p, other in test], mean, std)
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

    print("\n前 12 条测试样本（编号 / 配对编号 / 真实标签 / 重复概率 / 预测）:")
    for (pair, other), prob, pred in list(zip(test, probs, preds))[:12]:
        print("  %s / %s / %d / %.4f / %d" % (pair["qid"], other, pair["label"], prob, pred))

    return {
        "docs": docs, "model": model, "train": train, "test": test,
        "probs": probs, "preds": preds, "mean": mean, "std": std,
        "weights": weights, "bias": bias, "avg_f1": avg_f1,
    }


def write_predictions(path, result):
    with Path(path).open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(["questionID", "pairedID", "label", "probability", "predict"])
        for (pair, other), prob, pred in zip(result["test"], result["probs"], result["preds"]):
            writer.writerow([pair["qid"], other, pair["label"], "%.6f" % prob, pred])
    print("\n已写出 predictions.csv：%s" % path)


def main():
    parser = argparse.ArgumentParser(description="技术问答社区重复问题识别 · 数据核对 + 问题一")
    parser.add_argument("--data-dir", required=True, help="赛题附件目录（含两个 CSV）")
    parser.add_argument("--out-dir", default=".", help="--write-results 时的输出目录")
    parser.add_argument("--write-results", action="store_true",
                        help="写出 predictions.csv 与 model.pkl（不覆盖原始附件）")
    args = parser.parse_args()

    docs = load_questions(find_csv(args.data_dir, ["id", "text", "translated"]))
    pairs = load_pairs(find_csv(args.data_dir, ["questionID", "duplicates", "label"]))
    check_data(docs, pairs)
    result = run_problem1(docs, pairs)

    if args.write_results:
        out = Path(args.out_dir)
        out.mkdir(parents=True, exist_ok=True)
        write_predictions(out / "predictions.csv", result)
        save_model(out / "model.pkl", result["weights"], result["bias"],
                   result["mean"], result["std"])
        print("已写出 model.pkl：%s" % (out / "model.pkl"))


if __name__ == "__main__":
    main()
