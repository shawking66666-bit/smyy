# -*- coding: utf-8 -*-
"""公共层：附件解析、校区路网、时间换算与统一输出。

所有题目共用的数据和口径只在本文件实现一次。
坐标来自附件2校园地图 PDF 的文字/图标定位，按比例尺 2000m 对应 1473pt 换算。
"""
import csv
import heapq
import json
import math
import re
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

import case_config as cfg

RESULT_DIR = cfg.RESULT_DIR
DATA_DIR = cfg.DATA_DIR
NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
BRAND = "数模演易 · 华中杯十七届 B 题"

# 附件2中 15 个红色 P 点的 PDF 定位（点坐标），与附件1列顺序一致
POINT_PDF = {
    "东门": (1099.4, 791.0), "南门": (846.3, 1519.7), "北门": (751.6, 266.5),
    "一食堂": (542.8, 933.8), "二食堂": (404.5, 1125.3), "三食堂": (527.2, 1323.7),
    "梅苑1栋": (699.1, 1238.0), "菊苑1栋": (418.5, 682.3), "教学2楼": (735.9, 877.2),
    "教学4楼": (858.8, 1080.5), "计算机学院": (771.6, 554.2), "工程中心": (1007.3, 504.5),
    "网球场": (588.9, 635.2), "体育馆": (414.5, 420.4), "校医院": (391.8, 1292.1),
}
DEPOT_PDF = (1111.2, 296.0)          # 共享单车运维处，校园东北角
PDF_ORIGIN = (200.0, 1700.0)         # 换算原点：西南角
METERS_PER_PT = 2000.0 / 1473.0      # 地图右侧 2000m 双向箭头≈1473pt
POINTS = list(POINT_PDF)

TARGET_TIMES = ["7:00", "9:00", "12:00", "14:00", "18:00", "21:00", "23:00"]
WEEKDAY_SLOTS = [0.3125, 0.368055555555556, 0.465277777777778, 0.513888888888889,
                 0.576388888888889, 0.75, 0.888888888888889, 0.958333333333333]
WEEKEND_SLOTS = [0.375, 0.5, 0.625, 0.75, 0.875]
DAY_NAMES = ["周三", "周四", "周五", "周六", "周日"]


def to_minutes(value):
    """Excel 小数时间或 'H:MM' 字符串统一转成分钟。"""
    if isinstance(value, (int, float)):
        return int(round(float(value) * 1440))
    hours, minutes = str(value).split(":")
    return int(hours) * 60 + int(minutes)


def hhmm(minutes):
    """分钟转 H:MM。"""
    minutes = int(round(minutes))
    if minutes >= 1440:
        minutes -= 1440
        return "次日%d:%02d" % (minutes // 60, minutes % 60)
    return "%d:%02d" % (minutes // 60, minutes % 60)


def pdf_to_meter(point):
    """PDF 坐标转校区平面米坐标（x 向东、y 向北）。"""
    x, y = point
    return ((x - PDF_ORIGIN[0]) * METERS_PER_PT,
            (PDF_ORIGIN[1] - y) * METERS_PER_PT)


def node_coordinates():
    """返回全部节点（停车点+运维处+路网交叉口）的米坐标。"""
    coords = {name: pdf_to_meter(pos) for name, pos in POINT_PDF.items()}
    coords["运维处"] = pdf_to_meter(DEPOT_PDF)
    for name, pos in JUNCTIONS.items():
        coords[name] = pdf_to_meter(pos)
    return coords


# 黄色道路上的辅助交叉口（PDF 坐标），用于把 15 个点连成可行驶路网
JUNCTIONS = {
    "J1_田北": (560.0, 520.0), "J2_文院": (760.0, 320.0), "J3_北环": (900.0, 420.0),
    "J4_东环": (1007.0, 620.0), "J5_校主楼": (1007.0, 900.0), "J6_东环南": (1000.0, 1150.0),
    "J7_湖东": (700.0, 1000.0), "J8_教中": (620.0, 1010.0), "J9_菊东": (540.0, 830.0),
    "J10_竹西": (300.0, 950.0), "J11_兰西": (350.0, 1200.0), "J12_梅东": (800.0, 1330.0),
    "J13_计算机": (660.0, 620.0), "J14_院区": (770.0, 700.0), "J15_操场南": (415.0, 780.0),
}

# 黄色可行驶道路（无向边）。权值为道路折线长度×1.08 弯曲系数。
ROAD_EDGES = [
    ("体育馆", "J1_田北"), ("J1_田北", "J2_文院"), ("J2_文院", "北门"),
    ("J2_文院", "J3_北环"), ("J3_北环", "运维处"), ("J3_北环", "工程中心"),
    ("工程中心", "J4_东环"), ("J4_东环", "东门"), ("东门", "J5_校主楼"),
    ("J5_校主楼", "教学4楼"), ("教学4楼", "J6_东环南"), ("J6_东环南", "南门"),
    ("南门", "J12_梅东"), ("J12_梅东", "梅苑1栋"), ("梅苑1栋", "三食堂"),
    ("三食堂", "J11_兰西"), ("J11_兰西", "校医院"), ("校医院", "二食堂"),
    ("二食堂", "J10_竹西"), ("J10_竹西", "菊苑1栋"), ("菊苑1栋", "J15_操场南"),
    ("J15_操场南", "体育馆"), ("体育馆", "网球场"), ("网球场", "J13_计算机"),
    ("J13_计算机", "计算机学院"), ("计算机学院", "J14_院区"), ("J14_院区", "J7_湖东"),
    ("J7_湖东", "教学2楼"), ("教学2楼", "J8_教中"), ("J8_教中", "一食堂"),
    ("一食堂", "J9_菊东"), ("J9_菊东", "菊苑1栋"), ("J9_菊东", "J15_操场南"),
    ("一食堂", "J11_兰西"), ("J8_教中", "J6_东环南"), ("J14_院区", "计算机学院"),
    ("J13_计算机", "J3_北环"), ("教学4楼", "J7_湖东"), ("三食堂", "J11_兰西"),
]


def build_graph():
    """构造路网邻接表，返回 {节点: [(邻点, 米距离), ...]}。"""
    coords = node_coordinates()
    graph = {name: [] for name in coords}
    for a, b in ROAD_EDGES:
        if a not in graph or b not in graph:
            raise KeyError("路网节点未定义: %s / %s" % (a, b))
        xa, ya = coords[a]
        xb, yb = coords[b]
        length = math.hypot(xa - xb, ya - yb) * 1.08
        graph[a].append((b, length))
        graph[b].append((a, length))
    return graph


def shortest_distances(source=None):
    """Dijkstra 全源/单源最短路，返回米制距离矩阵。"""
    graph = build_graph()
    nodes = list(graph)
    if source is not None:
        dist = {n: math.inf for n in nodes}
        dist[source] = 0.0
        queue = [(0.0, source)]
        while queue:
            d, u = heapq.heappop(queue)
            if d > dist[u]:
                continue
            for v, w in graph[u]:
                if d + w < dist[v]:
                    dist[v] = d + w
                    heapq.heappush(queue, (dist[v], v))
        return dist
    matrix = {}
    for node in nodes:
        matrix[node] = shortest_distances(node)
    return matrix


def travel_minutes(distance_m, speed_kmh=25.0):
    """给定米距离与车速，返回行驶分钟。"""
    return distance_m / 1000.0 / speed_kmh * 60.0


def parse_xlsx(path):
    """纯标准库解析附件1，返回 {日期: {分钟: {点: 整数计数}}}。"""
    with zipfile.ZipFile(path) as archive:
        root = ET.fromstring(archive.read("xl/sharedStrings.xml"))
        shared = ["".join(t.text or "" for t in si.iter(NS + "t"))
                  for si in root.findall(NS + "si")]
        sheet = ET.fromstring(archive.read("xl/worksheets/sheet1.xml"))
    records = {}
    current_day = None
    for row in sheet.iter(NS + "row"):
        cells = {}
        for cell in row.findall(NS + "c"):
            ref = re.match(r"([A-Z]+)", cell.get("r")).group(1)
            value = cell.find(NS + "v")
            inline = cell.find(NS + "is")
            if cell.get("t") == "s" and value is not None:
                text = shared[int(value.text)]
            elif cell.get("t") == "inlineStr" and inline is not None:
                text = "".join(t.text or "" for t in inline.iter(NS + "t"))
            else:
                text = value.text if value is not None else ""
            cells[ref] = text
        if not cells.get("B"):
            continue
        if cells.get("A"):
            current_day = cells["A"]
        minute = to_minutes(float(cells["B"]))
        bucket = records.setdefault(current_day, {}).setdefault(minute, {})
        for column, name in zip("CDEFGHIJKLMNOPQ", POINTS):
            raw = cells.get(column, "")
            if raw == "":
                continue
            bucket[name] = 200 if "200" in raw else int(float(raw))
    return records


def nearest_slot(day, target):
    """按作息表把题面时刻映射到当天最接近的实测时刻（分钟）。"""
    slots = WEEKEND_SLOTS if day in ("周六", "周日") else WEEKDAY_SLOTS
    target_min = to_minutes(target)
    return min((to_minutes(slot) for slot in slots),
               key=lambda m: (abs(m - target_min), m))


def weighted_median(values):
    """values 为 (数值, 权重) 列表，返回加权中位数。"""
    ordered = sorted(values)
    total = sum(w for _, w in ordered)
    cumulative = 0.0
    for value, weight in ordered:
        cumulative += weight
        if cumulative >= total / 2:
            return float(value)
    return float(ordered[-1][0])


def is_weekend(day):
    """判断是否为周末。"""
    return day in ("周六", "周日")


def load_observations():
    """读取全部原始观测，失败时给出明确提示。"""
    source = cfg.attachment_path("附件1-共享单车分布统计表.xlsx", "附件1.xlsx")
    return parse_xlsx(source)


def save_json(name, payload):
    """把结果 JSON 写入统一输出目录。"""
    cfg.prepare_outputs()
    target = RESULT_DIR / name
    target.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return target


def save_csv(name, header, rows):
    """把结果 CSV 写入统一输出目录。"""
    cfg.prepare_outputs()
    target = RESULT_DIR / name
    with target.open("w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.writer(stream)
        writer.writerow(header)
        writer.writerows(rows)
    return target


def round_matrix(matrix, digits=2):
    """递归四舍五入嵌套字典，供 JSON 展示使用。"""
    if isinstance(matrix, dict):
        return {k: round_matrix(v, digits) for k, v in matrix.items()}
    if isinstance(matrix, list):
        return [round_matrix(v, digits) for v in matrix]
    if isinstance(matrix, float):
        return round(matrix, digits)
    return matrix


def summarize(values):
    """返回数量、均值、最小值和最大值。"""
    return {
        "count": len(values),
        "mean": round(sum(values) / len(values), 3) if values else 0.0,
        "min": round(min(values), 3) if values else 0.0,
        "max": round(max(values), 3) if values else 0.0,
    }


def route_distance(path, distances):
    """按路网最短路求一条点序列的总里程（米）。"""
    total = 0.0
    for a, b in zip(path, path[1:]):
        total += distances[a][b]
    return total


def greedy_order(start, targets, distances):
    """最近邻访问顺序，返回 (顺序, 各段里程)。"""
    order = [start]
    remaining = list(targets)
    legs = []
    current = start
    while remaining:
        nxt = min(remaining, key=lambda node: distances[current][node])
        legs.append(distances[current][nxt])
        order.append(nxt)
        remaining.remove(nxt)
        current = nxt
    return order, legs


def two_opt(order, distances):
    """2-opt 改进固定起点的访问顺序，只交换内部节点。"""
    if len(order) < 4:
        return list(order)
    best = list(order)
    best_length = route_distance(best, distances)
    improved = True
    while improved:
        improved = False
        for i in range(1, len(best) - 2):
            for j in range(i + 1, len(best) - 1):
                candidate = best[:i] + best[i:j + 1][::-1] + best[j + 1:]
                length = route_distance(candidate, distances)
                if length + 1e-9 < best_length:
                    best, best_length = candidate, length
                    improved = True
    return best
