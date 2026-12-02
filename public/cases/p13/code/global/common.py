"""公共层：22 色现有瓷砖板、附件读取、色差引擎与通用算子。

路径统一在同目录 case_config.py 的「路径设置｜只改这里」修改。
主口径色差为 CIELAB 空间的 CIE76 欧氏色差（感知均匀），对照口径为 sRGB 欧氏距离。
"""

import csv
import json
import math
import re

import case_config as cfg

# 附件1：现有瓷砖颜色（题面「附 数据说明·附件1」）
TILE_RGB = [
    (0, 0,   0), (255, 255, 255), (255, 0,   0),   (246, 232, 9),
    (72, 176, 64), (27, 115, 186), (53, 118, 84),  (244, 181, 208),
    (255, 145, 0), (177, 125, 85), (92, 59, 144),  (11, 222, 222),
    (228, 0,  130), (255, 218, 32), (118, 238, 0), (17, 168, 226),
    (255, 110, 0), (201, 202, 202), (255, 249, 177), (179, 226, 242),
    (249, 225, 214), (186, 149, 195),
]
TILE_IDS = list(range(1, len(TILE_RGB) + 1))

_SRGB_M = (
    (0.4124564, 0.3575761, 0.1804375),
    (0.2126729, 0.7151522, 0.0721750),
    (0.0193339, 0.1191920, 0.9503041),
)
_WHITE = (95.047, 100.0, 108.883)
_EPS = 216 / 24389
_KAPPA = 24389 / 27


def srgb_to_linear(channel):
    value = channel / 255.0
    return value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4


def rgb_to_lab(rgb):
    r, g, b = (srgb_to_linear(channel) for channel in rgb)
    xyz = tuple(
        100.0 * (m[0] * r + m[1] * g + m[2] * b) for m in _SRGB_M
    )
    f = []
    for value, white in zip(xyz, _WHITE):
        ratio = value / white
        f.append(ratio ** (1.0 / 3.0) if ratio > _EPS else (_KAPPA * ratio + 16.0) / 116.0)
    return (116.0 * f[1] - 16.0, 500.0 * (f[0] - f[1]), 200.0 * (f[1] - f[2]))


def ciede76(lab_a, lab_b):
    return math.sqrt(sum((a - b) ** 2 for a, b in zip(lab_a, lab_b)))


def rgb_euclid(rgb_a, rgb_b):
    return math.sqrt(sum((a - b) ** 2 for a, b in zip(rgb_a, rgb_b)))


def distance(color_a, color_b, metric="lab"):
    """统一色差入口。color 为 RGB 三元组，metric 取 lab 或 rgb。"""
    if metric == "lab":
        return ciede76(rgb_to_lab(color_a), rgb_to_lab(color_b))
    if metric == "rgb":
        return rgb_euclid(color_a, color_b)
    raise ValueError(f"unknown metric: {metric}")


def nearest_tile(rgb, metric="lab"):
    """返回 (瓷砖编号, 色差, 瓷砖RGB)。并列时取编号最小者。"""
    best = None
    for tile_id, tile_rgb in zip(TILE_IDS, TILE_RGB):
        d = distance(rgb, tile_rgb, metric)
        if best is None or d < best[1] - 1e-12 or (abs(d - best[1]) <= 1e-12 and tile_id < best[0]):
            best = (tile_id, d, tile_rgb)
    return best


def parse_rgb(text):
    m = re.search(r"\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)", text)
    if not m:
        raise ValueError(f"无法解析 RGB: {text!r}")
    return tuple(int(m.group(i)) for i in (1, 2, 3))


def load_image_colors(filename, aliases=()):
    """读附件2/附件3的颜色列表，返回 [(序号, (r,g,b)), ...]。"""
    path = cfg.attachment_path(filename, *aliases)
    rows = []
    with path.open("r", encoding="utf-8-sig", newline="") as stream:
        reader = csv.reader(stream)
        header = next(reader)
        if [cell.strip() for cell in header[:2]] != ["序号", "RGB"]:
            raise ValueError(f"附件表头异常: {path.name} -> {header}")
        for row in reader:
            if not row or not row[0].strip():
                continue
            # RGB 字段形如 (0,20,39) 含逗号，被 csv 拆成多列，需重新拼接
            rgb_text = ",".join(cell.strip() for cell in row[1:])
            rows.append((int(row[0]), parse_rgb(rgb_text)))
    return rows


def load_submission_template(filename):
    """读附件4给出的空结果模板，返回序号列表。"""
    path = cfg.attachment_path(filename)
    with path.open("r", encoding="utf-8-sig", newline="") as stream:
        reader = csv.reader(stream)
        next(reader)
        return [int(row[0]) for row in reader if row and row[0].strip()]


def write_csv(path, header, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.writer(stream)
        writer.writerow(header)
        writer.writerows(rows)


def write_json(path, payload):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def round_rgb(color):
    return tuple(min(255, max(0, int(round(channel)))) for channel in color)


def fmt_rgb(rgb):
    return "(" + ",".join(str(channel) for channel in rgb) + ")"


def palette_distance_summary(colors, metric="lab"):
    """给定颜色集合，返回到现有 22 色的最小色差统计。"""
    values = [nearest_tile(color, metric)[1] for color in colors]
    values.sort()
    n = len(values)
    return {
        "n": n,
        "mean": sum(values) / n,
        "median": values[n // 2] if n % 2 else (values[n // 2 - 1] + values[n // 2]) / 2,
        "p90": values[min(n - 1, int(0.9 * n))],
        "max": values[-1],
        "cover_le_5": sum(1 for value in values if value <= 5.0) / n,
        "cover_le_10": sum(1 for value in values if value <= 10.0) / n,
    }


def ensure_dirs():
    cfg.prepare_outputs()
    return cfg.RESULT_DIR, cfg.DATA_DIR
