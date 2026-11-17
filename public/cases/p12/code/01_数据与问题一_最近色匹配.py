# -*- coding: utf-8 -*-
"""马赛克瓷砖选色 · 第 1 份（数据核对 + 问题一）。

本文件做两件事：
  (1) 数据核对：读附件 2 / 附件 3，检查行数（216 / 200）与取值范围，
      把异常行打印出来，不静默跳过。
  (2) 问题一：每个图像颜色按 CIE76 色差取最近瓷砖编号，输出逐色明细、
      编号序列，以及平均 / 最大色差与命中分布。

输出（加 --write-results 时）：
  result1.txt / result2.txt   两列「序号,瓷砖颜色编号」，与附件行序一一对应
  problem1_detail.csv         逐色明细：图像、序号、RGB、编号、色差

运行环境：Python 标准库，无需 numpy / pandas。
用法：
    python 01_数据与问题一_最近色匹配.py --data-dir <附件目录> [--write-results]
"""
from __future__ import annotations

import argparse
import csv
from pathlib import Path

from color_common import TILE_COLORS, error_profile, load_both, summarize, write_result


def check_data(image1, image2):
    """行数与取值范围核对；有问题直接报出来，不掩盖。"""
    print("== 数据核对 ==")
    problems = []
    for label, colors, expected in (
        ("附件2 / 图像1", image1, 216),
        ("附件3 / 图像2", image2, 200),
    ):
        bad = [rgb for rgb in colors if any(v < 0 or v > 255 for v in rgb)]
        print("%s: %d 色（期望 %d）%s" % (label, len(colors), expected, "  ⚠ 行数不符" if len(colors) != expected else ""))
        if len(colors) != expected:
            problems.append("%s 行数 %d≠%d" % (label, len(colors), expected))
        if bad:
            problems.append("%s 有 %d 个颜色越界" % (label, len(bad)))
            print("  越界样例: %s" % bad[:3])
    print("瓷砖表: %d 色" % len(TILE_COLORS))
    if problems:
        raise SystemExit("数据核对未通过：" + "；".join(problems))


def run_problem1(image1, image2):
    print("\n== 问题一 最近色匹配（CIE76 / Lab D65）==")
    results = []
    for label, colors in (("图像1", image1), ("图像2", image2)):
        rows = error_profile(colors)
        stats = summarize(rows)
        results.append((label, rows, stats))
        print(
            "%s: 平均 dE=%.2f, 最大 dE=%.2f (RGB=%s), 最常选编号=%s"
            % (label, stats["mean"], stats["max"], stats["worst_rgb"], stats["top"])
        )
        print("%s 前12条编号: %s" % (label, stats["ids"][:12]))
    return results


def write_detail(path, results):
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle)
        writer.writerow(["图像", "序号", "R", "G", "B", "瓷砖编号", "色差dE"])
        for label, rows, _ in results:
            for index, (rgb, tile_id, de) in enumerate(rows, 1):
                writer.writerow([label, index, rgb[0], rgb[1], rgb[2], tile_id, "%.4f" % de])
    print("已写出逐色明细：%s" % path)


def main():
    parser = argparse.ArgumentParser(description="马赛克瓷砖选色 · 数据核对 + 问题一")
    parser.add_argument("--data-dir", required=True, help="赛题附件目录（含附件2/附件3 的 txt）")
    parser.add_argument("--out-dir", default=".", help="--write-results 时的输出目录")
    parser.add_argument("--write-results", action="store_true", help="写出 result1.txt / result2.txt / problem1_detail.csv")
    args = parser.parse_args()

    image1, image2 = load_both(args.data_dir)
    check_data(image1, image2)
    results = run_problem1(image1, image2)

    if args.write_results:
        out = Path(args.out_dir)
        out.mkdir(parents=True, exist_ok=True)
        write_result(out / "result1.txt", results[0][2]["ids"])
        write_result(out / "result2.txt", results[1][2]["ids"])
        write_detail(out / "problem1_detail.csv", results)
        print("已写出 result1.txt / result2.txt 到 %s" % out)


if __name__ == "__main__":
    main()
