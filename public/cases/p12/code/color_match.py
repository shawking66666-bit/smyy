# -*- coding: utf-8 -*-
"""第十三届华中杯 A 题「马赛克瓷砖选色问题」案例复现脚本。

数据来源：赛题附件1（22 种现有瓷砖颜色，转录为 TILE_COLORS）、
附件2（图像1 的 216 种颜色）、附件3（图像2 的 200 种颜色）。
颜色相似度用 sRGB -> CIELAB(D65) -> CIE76 色差，纯标准库实现。

本脚本默认只读输入文件、只向标准输出打印结果，不写回任何原始附件。
需要生成结果文件时显式加 --write-results，并可用 --out-dir 指定输出目录。

用法：
    python color_match.py --data-dir <赛题附件目录>
"""
from __future__ import annotations

import argparse
import math
import re
from collections import Counter
from pathlib import Path

# 附件1：现有 22 种瓷砖颜色（编号 -> RGB）
TILE_COLORS = {
    1: (0, 0, 0),
    2: (255, 255, 255),
    3: (255, 0, 0),
    4: (246, 232, 9),
    5: (72, 176, 64),
    6: (27, 115, 186),
    7: (53, 118, 84),
    8: (244, 181, 208),
    9: (255, 145, 0),
    10: (177, 125, 85),
    11: (92, 59, 144),
    12: (11, 222, 222),
    13: (228, 0, 130),
    14: (255, 218, 32),
    15: (118, 238, 0),
    16: (17, 168, 226),
    17: (255, 110, 0),
    18: (201, 202, 202),
    19: (255, 249, 177),
    20: (179, 226, 242),
    21: (249, 225, 214),
    22: (186, 149, 195),
}

_WHITE = (0.95047, 1.0, 1.08883)


def srgb_to_lab(rgb):
    """sRGB(0-255) -> CIELAB，D65 白点。"""
    def linear(channel):
        c = channel / 255.0
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    r, g, b = (linear(v) for v in rgb)
    x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / _WHITE[0]
    y = (0.2126729 * r + 0.7151522 * g + 0.0721750 * b) / _WHITE[1]
    z = (0.0193339 * r + 0.1191920 * g + 0.9503041 * b) / _WHITE[2]

    def f(t):
        delta = 6 / 29
        return t ** (1 / 3) if t > delta ** 3 else t / (3 * delta ** 2) + 4 / 29

    fx, fy, fz = f(x), f(y), f(z)
    return (116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz))


def delta_e(lab_a, lab_b):
    return math.sqrt(sum((a - b) ** 2 for a, b in zip(lab_a, lab_b)))


TILE_LAB = {key: srgb_to_lab(rgb) for key, rgb in TILE_COLORS.items()}


def parse_rgb(line):
    matched = re.search(r"\((\d+)\s*,\s*(\d+)\s*,\s*(\d+)\)", line)
    if not matched:
        return None
    return tuple(int(matched.group(i)) for i in (1, 2, 3))


def load_colors(path):
    colors = []
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        rgb = parse_rgb(line)
        if rgb is not None:
            colors.append(rgb)
    return colors


def find_input(data_dir, keyword, expected_count):
    hits = [p for p in sorted(data_dir.glob("*.txt")) if keyword in p.name]
    if hits:
        return hits[0]
    for path in sorted(data_dir.glob("*.txt")):
        if len(load_colors(path)) == expected_count:
            return path
    raise FileNotFoundError("在 %s 中找不到 %s（应有 %d 行颜色）" % (data_dir, keyword, expected_count))


def error_profile(colors, palette_lab):
    """每个目标颜色 -> (RGB, 最近瓷砖编号, 色差)。"""
    rows = []
    for rgb in colors:
        lab = srgb_to_lab(rgb)
        best_id, best_lab = min(palette_lab.items(), key=lambda kv: (delta_e(lab, kv[1]), kv[0]))
        rows.append((rgb, best_id, delta_e(lab, best_lab)))
    return rows


def summarize(rows):
    values = [row[2] for row in rows]
    top = Counter(row[1] for row in rows).most_common(5)
    worst = max(rows, key=lambda row: row[2])
    return {
        "count": len(rows),
        "mean": sum(values) / len(values),
        "max": worst[2],
        "worst_rgb": worst[0],
        "top": top,
        "ids": [row[1] for row in rows],
    }


def greedy_new_colors(colors, max_new=10):
    """以两幅图的颜色为需求分布，逐次把当前色差最大的颜色作为新增瓷砖色。

    候选色取自图像中真实出现过的 RGB，因此每个新增颜色都可追溯到原始数据。
    """
    palette = dict(TILE_LAB)
    profile = error_profile(colors, palette)
    history = [(None, summarize(profile))]
    next_id = max(TILE_COLORS) + 1
    for _ in range(1, max_new + 1):
        worst_rgb = max(profile, key=lambda row: (row[2], row[0]))[0]
        palette[next_id] = srgb_to_lab(worst_rgb)
        profile = error_profile(colors, palette)
        history.append((worst_rgb, summarize(profile)))
        next_id += 1
    return history


def write_result(path, ids):
    lines = ["序号,瓷砖颜色编号"]
    lines.extend("%d,%d" % (index, value) for index, value in enumerate(ids, 1))
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description="马赛克瓷砖选色：最近色匹配 + 新增颜色方案")
    parser.add_argument("--data-dir", required=True, help="赛题附件目录（含附件2/附件3 的 txt）")
    parser.add_argument("--out-dir", default=".", help="--write-results 时的输出目录")
    parser.add_argument("--write-results", action="store_true", help="写出 result1.txt / result2.txt（不覆盖原始附件）")
    args = parser.parse_args()

    data_dir = Path(args.data_dir)
    image1 = load_colors(find_input(data_dir, "附件2", 216))
    image2 = load_colors(find_input(data_dir, "附件3", 200))
    print("== 数据 ==")
    print("图像1: %d 色, 图像2: %d 色, 瓷砖: %d 色" % (len(image1), len(image2), len(TILE_COLORS)))

    print("\n== 问题1 最近色匹配（CIE76 / Lab D65）==")
    stats = []
    for label, colors in (("图像1", image1), ("图像2", image2)):
        rows = error_profile(colors, TILE_LAB)
        s = summarize(rows)
        stats.append(s)
        print("%s: 平均 dE=%.2f, 最大 dE=%.2f (RGB=%s), 最常选编号=%s" %
              (label, s["mean"], s["max"], s["worst_rgb"], s["top"]))
        print("%s 前12条结果编号: %s" % (label, s["ids"][:12]))

    print("\n== 问题2 贪心新增 1-10 种颜色 ==")
    all_colors = image1 + image2
    history = greedy_new_colors(all_colors, 10)
    base_max = history[0][1]["max"]
    print("step 0: 最大 dE=%.2f, 平均 dE=%.2f" %
          (base_max, history[0][1]["mean"]))
    for step, (rgb, s) in enumerate(history[1:], 1):
        print("step %2d: 新增 RGB=%s, 最大 dE=%.2f, 平均 dE=%.2f" %
              (step, rgb, s["max"], s["mean"]))

    gains = [history[i - 1][1]["max"] - history[i][1]["max"] for i in range(1, len(history))]
    print("\n== 问题3 成本权衡 ==")
    print("各步最大色差下降: %s" % [round(g, 2) for g in gains])
    print("累计最大色差下降: %.2f -> %.2f" % (base_max, history[-1][1]["max"]))

    if args.write_results:
        out = Path(args.out_dir)
        out.mkdir(parents=True, exist_ok=True)
        write_result(out / "result1.txt", stats[0]["ids"])
        write_result(out / "result2.txt", stats[1]["ids"])
        print("已写出结果文件到 %s" % out)


if __name__ == "__main__":
    main()
