# -*- coding: utf-8 -*-
"""马赛克瓷砖选色 · 三问共享层。

只放三处都要用的东西：
  - 22 色瓷砖表（附件 1 转录）
  - sRGB -> CIELAB(D65)、CIE76 色差
  - 附件读取（从文件名或行数定位 216 / 200 色）
  - 最近色匹配 + 误差统计

01/02/03 三个脚本都 import 本模块，保证三问用的是同一套口径，
不会出现「问题一用 Lab、问题二用 RGB」这种前后不一致。
"""
from __future__ import annotations

import math
import re
from collections import Counter
from pathlib import Path

# 附件 1：现有 22 种瓷砖颜色（编号 -> RGB）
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
    """CIE76 色差。"""
    return math.sqrt(sum((a - b) ** 2 for a, b in zip(lab_a, lab_b)))


TILE_LAB = {key: srgb_to_lab(rgb) for key, rgb in TILE_COLORS.items()}


def parse_rgb(line):
    matched = re.search(r"\((\d+)\s*,\s*(\d+)\s*,\s*(\d+)\)", line)
    if not matched:
        return None
    return tuple(int(matched.group(i)) for i in (1, 2, 3))


def load_colors(path):
    colors = []
    for line in Path(path).read_text(encoding="utf-8-sig").splitlines():
        rgb = parse_rgb(line)
        if rgb is not None:
            colors.append(rgb)
    return colors


def find_input(data_dir, keyword, expected_count):
    """先按文件名找，再按行数兜底，避免附件改了名就跑不起来。"""
    data_dir = Path(data_dir)
    hits = [p for p in sorted(data_dir.glob("*.txt")) if keyword in p.name]
    if hits:
        return hits[0]
    for path in sorted(data_dir.glob("*.txt")):
        if len(load_colors(path)) == expected_count:
            return path
    raise FileNotFoundError(
        "在 %s 中找不到 %s（应有 %d 行颜色）" % (data_dir, keyword, expected_count)
    )


def error_profile(colors, palette_lab=None):
    """每个目标色 -> (RGB, 最近瓷砖编号, 色差)；并列时取小编号。"""
    palette = palette_lab or TILE_LAB
    rows = []
    for rgb in colors:
        lab = srgb_to_lab(rgb)
        best_id, best_lab = min(
            palette.items(), key=lambda kv: (delta_e(lab, kv[1]), kv[0])
        )
        rows.append((rgb, best_id, delta_e(lab, best_lab)))
    return rows


def summarize(rows):
    values = [row[2] for row in rows]
    worst = max(rows, key=lambda row: row[2])
    return {
        "count": len(rows),
        "mean": sum(values) / len(values),
        "max": worst[2],
        "worst_rgb": worst[0],
        "top": Counter(row[1] for row in rows).most_common(5),
        "ids": [row[1] for row in rows],
    }


def write_result(path, ids):
    lines = ["序号,瓷砖颜色编号"]
    lines.extend("%d,%d" % (index, value) for index, value in enumerate(ids, 1))
    Path(path).write_text("\n".join(lines) + "\n", encoding="utf-8")


def load_both(data_dir):
    """按附件 2 / 附件 3 读入两幅图的颜色。"""
    image1 = load_colors(find_input(data_dir, "附件2", 216))
    image2 = load_colors(find_input(data_dir, "附件3", 200))
    return image1, image2
