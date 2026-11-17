# -*- coding: utf-8 -*-
"""马赛克瓷砖选色 · 第 2 份（问题二：贪心新增 1–10 种颜色）。

问题：min_{|S|=k} max_{x∈X} min_{s∈T∪S} dE(x,s)，S 只能从真实出现过的颜色里选。

算法：最远点贪心（k-center 的经典近似）。每轮把「当前色差最大的目标色」
加入瓷砖集合，再对全部目标色重算最近色——因为新增一种后，所有点的最近色
都会重排，不能一次排完。

输出：
  控制台逐轮表（新增 RGB、最大 dE、平均 dE、本轮下降）
  problem2_rounds.csv   逐轮明细，供 03 直接读取
  problem2_compare.csv  三种需求口径（图像1 / 图像2 / 合并）的对照

用法：
    python 02_问题二_贪心新增.py --data-dir <附件目录> [--write-results]
"""
from __future__ import annotations

import argparse
import csv
from pathlib import Path

from color_common import TILE_LAB, load_both, error_profile, srgb_to_lab, summarize


def greedy(colors, max_new=10, base=None):
    """返回 [(新增RGB 或 None, 统计)]，第 0 项是原始 22 色的基线。"""
    palette = dict(base or TILE_LAB)
    profile = error_profile(colors, palette)
    history = [(None, summarize(profile))]
    next_id = max(palette) + 1
    for _ in range(1, max_new + 1):
        worst_rgb = max(profile, key=lambda row: (row[2], row[0]))[0]
        palette[next_id] = srgb_to_lab(worst_rgb)
        profile = error_profile(colors, palette)
        history.append((worst_rgb, summarize(profile)))
        next_id += 1
    return history


def print_history(label, history):
    print("\n== %s ==" % label)
    print("step  0: 最大 dE=%.2f, 平均 dE=%.2f" % (history[0][1]["max"], history[0][1]["mean"]))
    for step, (rgb, stats) in enumerate(history[1:], 1):
        gain = history[step - 1][1]["max"] - stats["max"]
        print(
            "step %2d: 新增 RGB=%-16s 最大 dE=%.2f  平均 dE=%.2f  下降=%.2f"
            % (step, str(rgb), stats["max"], stats["mean"], gain)
        )


def write_rounds(path, history):
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle)
        writer.writerow(["轮次", "新增R", "新增G", "新增B", "最大dE", "平均dE", "本轮下降"])
        writer.writerow([0, "", "", "", "%.4f" % history[0][1]["max"], "%.4f" % history[0][1]["mean"], ""])
        for step, (rgb, stats) in enumerate(history[1:], 1):
            gain = history[step - 1][1]["max"] - stats["max"]
            writer.writerow([step, rgb[0], rgb[1], rgb[2], "%.4f" % stats["max"], "%.4f" % stats["mean"], "%.4f" % gain])
    print("\n已写出逐轮明细：%s" % path)


def write_compare(path, table):
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle)
        writer.writerow(["需求口径", "补几种", "最大dE", "平均dE"])
        for name, history in table:
            for step, (_, stats) in enumerate(history):
                writer.writerow([name, step, "%.4f" % stats["max"], "%.4f" % stats["mean"]])
    print("已写出对照表：%s" % path)


def main():
    parser = argparse.ArgumentParser(description="马赛克瓷砖选色 · 问题二 贪心新增")
    parser.add_argument("--data-dir", required=True, help="赛题附件目录")
    parser.add_argument("--max-new", type=int, default=10, help="最多新增几种（默认 10）")
    parser.add_argument("--out-dir", default=".", help="--write-results 时的输出目录")
    parser.add_argument("--write-results", action="store_true", help="写出 problem2_rounds.csv / problem2_compare.csv")
    args = parser.parse_args()

    image1, image2 = load_both(args.data_dir)
    merged = image1 + image2

    print("== 输入 ==")
    print("图像1 %d 色，图像2 %d 色，合并 %d 色" % (len(image1), len(image2), len(merged)))

    hist_merged = greedy(merged, args.max_new)
    print_history("问题二 主口径：两幅图合并", hist_merged)

    hist_1 = greedy(image1, args.max_new)
    hist_2 = greedy(image2, args.max_new)
    print("\n== 灵敏度：只按单幅图补色 ==")
    print("只按图像1：补 4 种后最大 dE=%.2f" % hist_1[4][1]["max"])
    print("只按图像2：补 4 种后最大 dE=%.2f" % hist_2[4][1]["max"])
    print("合并口径：补 4 种后最大 dE=%.2f" % hist_merged[4][1]["max"])

    if args.write_results:
        out = Path(args.out_dir)
        out.mkdir(parents=True, exist_ok=True)
        write_rounds(out / "problem2_rounds.csv", hist_merged)
        write_compare(out / "problem2_compare.csv", [("合并", hist_merged), ("图像1", hist_1), ("图像2", hist_2)])


if __name__ == "__main__":
    main()
