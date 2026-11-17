# -*- coding: utf-8 -*-
"""马赛克瓷砖选色 · 第 3 份（问题三：成本相同，补几种最划算）。

题目只说「每种新颜色研发成本相同」，没给金额，所以不硬套货币化投入产出比，
改用边际收益：每多补一种，最大色差还能降多少；下降明显变小的地方就是拐点。

判定规则（写成显式阈值，方便改）：
  - 单轮下降 < 1.0 视为低收益
  - 从某轮起连续两轮低收益，则建议档位取该轮之前
  - 同时给出「达到 80% / 90% 累计降幅」所需的最少种数，做交叉对照

输入：优先读 02 产出的 problem2_rounds.csv；没有就按同一贪心重算。
输出：边际收益表、累计占比、建议档位。

用法：
    python 03_问题三_边际收益定档.py --data-dir <附件目录> [--rounds problem2_rounds.csv] [--write-results]
"""
from __future__ import annotations

import argparse
import csv
from pathlib import Path

from color_common import load_both
from importlib import import_module

# 02 的文件名以数字开头，不能直接 import，用 importlib 按路径加载同目录模块
_loader = import_module("importlib.util")
_spec = _loader.spec_from_file_location("problem2", Path(__file__).with_name("02_问题二_贪心新增.py"))
_problem2 = _loader.module_from_spec(_spec)
_spec.loader.exec_module(_problem2)
greedy = _problem2.greedy


def read_rounds(path):
    """读 02 的 CSV -> (轮次, 最大dE, 平均dE)。"""
    steps = []
    with Path(path).open(encoding="utf-8") as handle:
        reader = csv.DictReader(handle)
        for row in reader:
            steps.append((int(row["轮次"]), float(row["最大dE"]), float(row["平均dE"])))
    steps.sort(key=lambda item: item[0])
    return steps


def from_history(history):
    return [(step, stats["max"], stats["mean"]) for step, (_, stats) in enumerate(history)]


def analyze(steps, low_gain=1.0, target=0.8):
    base = steps[0][1]
    total = base - steps[-1][1]
    rows = []
    acc = 0.0
    for step, max_de, mean_de in steps[1:]:
        gain = (steps[step - 1][1] if step - 1 < len(steps) else base) - max_de
        acc += gain
        rows.append(
            {
                "step": step,
                "max": max_de,
                "mean": mean_de,
                "gain": gain,
                "acc": acc,
                "share": acc / total if total else 0.0,
            }
        )
    # 建议档位：从第一轮起，连续两轮 gain < low_gain 的前一轮
    suggest = len(rows)
    for index in range(len(rows) - 1):
        if rows[index]["gain"] < low_gain and rows[index + 1]["gain"] < low_gain:
            suggest = rows[index]["step"] - 1
            break
    # 达到目标占比的最少种数
    reach = None
    for row in rows:
        if row["share"] >= target:
            reach = row["step"]
            break
    return {"base": base, "total": total, "rows": rows, "suggest": suggest, "reach": reach}


def main():
    parser = argparse.ArgumentParser(description="马赛克瓷砖选色 · 问题三 边际收益定档")
    parser.add_argument("--data-dir", help="赛题附件目录；不传 --rounds 时必填")
    parser.add_argument("--rounds", help="02 产出的 problem2_rounds.csv，提供后不再重算")
    parser.add_argument("--low-gain", type=float, default=1.0, help="低收益阈值（默认 1.0）")
    parser.add_argument("--target", type=float, default=0.8, help="累计降幅占比目标（默认 0.8）")
    parser.add_argument("--out-dir", default=".", help="--write-results 时的输出目录")
    parser.add_argument("--write-results", action="store_true", help="写出 problem3_decision.csv")
    args = parser.parse_args()

    if args.rounds:
        steps = read_rounds(args.rounds)
        print("== 读取 02 结果：%s ==" % args.rounds)
    else:
        if not args.data_dir:
            raise SystemExit("没有 --rounds 时必须给 --data-dir")
        image1, image2 = load_both(args.data_dir)
        steps = from_history(greedy(image1 + image2, 10))
        print("== 按同一贪心口径重算（%d 色）==" % (len(image1) + len(image2)))

    result = analyze(steps, args.low_gain, args.target)
    print("baseline 最大 dE=%.2f，10 轮总降幅=%.2f" % (result["base"], result["total"]))
    print("\n轮次  新增后最大dE  本轮下降  累计下降  累计占比")
    for row in result["rows"]:
        print(
            "%4d  %11.2f  %8.2f  %8.2f  %7.1f%%"
            % (row["step"], row["max"], row["gain"], row["acc"], row["share"] * 100)
        )

    print("\n== 结论 ==")
    print("低收益阈值 %.2f：前 %d 轮为准高收益段" % (args.low_gain, result["suggest"]))
    print("建议新增 %d 种（累计降幅 %.2f，占 %.1f%%）"
          % (result["suggest"], sum(r["gain"] for r in result["rows"][: result["suggest"]]),
             result["rows"][result["suggest"] - 1]["share"] * 100 if result["suggest"] else 0.0))
    if result["reach"]:
        print("达到 %.0f%% 累计降幅至少要补 %d 种" % (args.target * 100, result["reach"]))

    if args.write_results:
        out = Path(args.out_dir)
        out.mkdir(parents=True, exist_ok=True)
        path = out / "problem3_decision.csv"
        with path.open("w", newline="", encoding="utf-8") as handle:
            writer = csv.writer(handle)
            writer.writerow(["轮次", "新增后最大dE", "本轮下降", "累计下降", "累计占比"])
            for row in result["rows"]:
                writer.writerow([row["step"], "%.4f" % row["max"], "%.4f" % row["gain"],
                                 "%.4f" % row["acc"], "%.4f" % row["share"]])
            writer.writerow(["建议", result["suggest"], "", "", ""])
        print("\n已写出决策表：%s" % path)


if __name__ == "__main__":
    main()
