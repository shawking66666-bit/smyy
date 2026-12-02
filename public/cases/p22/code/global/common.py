#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""公共数据层：附件读取、脉冲剖面、噪声门限、缺陷区间与跨趟融合。

题源：第十四届华中杯 C 题《矿井提升机钢丝绳的缺陷分析》题面第 1-2 页、
附件 2《数据说明》。所有口径集中在本文件，q1.py 与 q2.py 只调用这里的结果。
"""

import csv
import json
import math
import statistics
import time
from pathlib import Path

import case_config as cfg

# 题面与附件给出的硬参数
ROPE_LENGTH_M = 960.0          # 题面：钢丝绳长 960 米
PULSE_STEP_M = 0.4             # 附件 2：脉冲每增加 1，距离增加 0.4 米
MAX_PULSE = 1816               # 附件 1 实测：每趟记录 1..1816 号脉冲
N_ROPES = 6                    # 附件 2：六根钢丝绳

# 算法参数（教学口径，改动后需重跑全部结果并同步各页）
EDGE_PULSES = 25               # 剔除起停端的瞬态，约 10 米
ROLL_HALF = 25                 # 基线滑动中位窗口半宽，共 51 个脉冲
ENV_HALF = 7                   # 异常包络窗口半宽，共 15 个脉冲
GAP_PULSES = 20                # 相邻异常段合并的最大间隔，共 8 米
MAD_MULTIPLIER = 3.0           # 噪声门限 = 3 × 稳健噪声尺度
MIN_REL_THRESHOLD = 2.0        # 最低相对偏差门限，单位 %
MIN_PEAK = 2.0                 # 融合后缺陷区间的最低代表幅值，单位 %
MIN_RUNS = 2                   # 至少两次往返复现才记为缺陷
MERGE_GAP_M = 10.0             # 跨趟区间融合的最大空隙，单位米

# 图 3 的五级量化定义：|电压 - 平均值| / 平均值 × 100%
LEVELS = [
    (14.0, 1, "内部断股级"),
    (5.0, 2, "中度断丝级"),
    (2.0, 3, "轻度断丝级"),
    (1.0, 4, "变形/轻微磨损级"),
]


def now_s():
    return time.perf_counter()


def prepare():
    cfg.prepare_outputs()
    return cfg.RESULT_DIR


def raw_files():
    """按文件名排序返回 10 个 .kwd；每个文件记录一次单程运行。"""
    attach = cfg.ATTACH_DIRS[0] / "附件1"
    files = sorted(attach.glob("*.kwd"))
    if len(files) != 10:
        raise ValueError("附件1 应有 10 个 .kwd 文件，实际 %d 个" % len(files))
    return files


def parse_run(path):
    """一次单程运行 -> 逐脉冲的六绳电压中位数与方向。纯标准库实现。"""
    buckets = [[[] for _ in range(MAX_PULSE + 1)] for _ in range(N_ROPES)]
    direction = None
    rows = 0
    with path.open("r", encoding="utf-8", errors="replace") as stream:
        for line in stream:
            parts = line.rstrip("\r\n").split(",")
            if len(parts) < 9:
                continue
            pulse = int(parts[7])
            if not (1 <= pulse <= MAX_PULSE):
                continue
            if direction is None:
                direction = int(parts[6])
            rows += 1
            for rope in range(N_ROPES):
                buckets[rope][pulse].append(float(parts[rope]))
    if direction not in (0, 1):
        raise ValueError("%s 方向字段异常：%r" % (path.name, direction))
    medians = []
    for rope in range(N_ROPES):
        series = []
        for pulse in range(1, MAX_PULSE + 1):
            values = buckets[rope][pulse]
            series.append(statistics.median(values) if values else 0.0)
        medians.append(series)
    return {"name": path.name, "direction": direction, "rows": rows,
            "medians": medians}


def rolling_median(series, half):
    n = len(series)
    out = []
    for i in range(n):
        lo = max(0, i - half)
        hi = min(n, i + half + 1)
        window = series[lo:i] + series[i + 1:hi]
        out.append(statistics.median(window) if window else series[i])
    return out


def robust_sigma(values):
    """1.4826 × MAD，正态一致尺度估计。"""
    med = statistics.median(values)
    return 1.4826 * statistics.median([abs(v - med) for v in values])


def profile_run(run):
    """计算每根绳的相对偏差、噪声门限与单趟异常区间。"""
    profiles = []
    for rope in range(N_ROPES):
        med = run["medians"][rope]
        base = rolling_median(med, ROLL_HALF)
        rel = [(med[i] - base[i]) / base[i] * 100.0 if base[i] > 0 else 0.0
               for i in range(MAX_PULSE)]
        usable = rel[EDGE_PULSES:MAX_PULSE - EDGE_PULSES]
        sigma = robust_sigma(usable)
        gate = max(MIN_REL_THRESHOLD, MAD_MULTIPLIER * sigma)
        absolute = [abs(v) for v in rel]
        envelope = []
        for i in range(MAX_PULSE):
            lo = max(0, i - ENV_HALF)
            hi = min(MAX_PULSE, i + ENV_HALF + 1)
            envelope.append(max(absolute[lo:hi]))
        flag = [(i >= EDGE_PULSES and i < MAX_PULSE - EDGE_PULSES
                 and envelope[i] > gate) for i in range(MAX_PULSE)]
        regions = contiguous_regions(flag, absolute, rel, run)
        profiles.append({"rope": rope + 1, "rel": rel, "sigma": sigma,
                         "gate": gate, "regions": regions})
    return profiles


def contiguous_regions(flag, absolute, rel, run):
    """把连续超门限脉冲合并成区间，并记录区间峰值脉冲。"""
    spans = []
    start = None
    last = None
    for i, hit in enumerate(flag):
        if hit:
            if start is None:
                start = last = i
            elif i - last <= GAP_PULSES:
                last = i
            else:
                spans.append((start, last))
                start = last = i
    if start is not None:
        spans.append((start, last))
    out = []
    for first, end in spans:
        peak_index = max(range(first, end + 1), key=lambda i: absolute[i])
        x0 = (first + 1) * PULSE_STEP_M
        x1 = (end + 1) * PULSE_STEP_M
        if run["direction"] == 1:
            x0, x1 = ROPE_LENGTH_M - x1, ROPE_LENGTH_M - x0
        out.append({
            "file": run["name"], "direction": run["direction"],
            "start_pulse": first + 1, "end_pulse": end + 1,
            "peak_pulse": peak_index + 1, "peak_dir": run["direction"],
            "start_m": round(x0, 2), "end_m": round(x1, 2),
            "peak": round(absolute[peak_index], 4),
            "signed_peak": round(rel[peak_index], 4),
        })
    return out


def level_of(amplitude):
    for bound, code, name in LEVELS:
        if amplitude >= bound:
            return code, name
    return 4, "变形/轻微磨损级"


def fuse_regions(region_rows):
    """跨 10 趟融合：按物理坐标区间重叠或相近者归为一处缺陷。"""
    region_rows.sort(key=lambda r: (r["rope"], r["start_m"]))
    events = []
    by_rope = {}
    for row in region_rows:
        by_rope.setdefault(row["rope"], []).append(row)
    event_id = 0
    for rope in sorted(by_rope):
        rows = by_rope[rope]
        parent = list(range(len(rows)))

        def find(a):
            while parent[a] != a:
                parent[a] = parent[parent[a]]
                a = parent[a]
            return a

        for i in range(len(rows)):
            for j in range(i + 1, len(rows)):
                if rows[j]["start_m"] - rows[i]["end_m"] > MERGE_GAP_M:
                    break
                ri, rj = find(i), find(j)
                if ri != rj:
                    parent[rj] = ri
        groups = {}
        for i, row in enumerate(rows):
            groups.setdefault(find(i), []).append(row)
        for group in groups.values():
            runs = sorted({r["file"] for r in group})
            if len(runs) < MIN_RUNS:
                continue
            representative = round(statistics.median([r["peak"] for r in group]), 4)
            if representative < MIN_PEAK:
                continue
            peak_row = max(group, key=lambda r: r["peak"])
            level, level_name = level_of(representative)
            event_id += 1
            events.append({
                "rope": rope, "defect_id": event_id,
                "center_m": round(statistics.mean([(r["start_m"] + r["end_m"]) / 2 for r in group]), 2),
                "start_m": round(min(r["start_m"] for r in group), 2),
                "end_m": round(max(r["end_m"] for r in group), 2),
                "width_m": round(max(r["end_m"] for r in group) - min(r["start_m"] for r in group), 2),
                "representative_amp_pct": representative,
                "max_amp_pct": round(peak_row["peak"], 4),
                "level": level, "level_name": level_name,
                "runs": len(runs),
                "directions": sorted({int(r["direction"]) for r in group}),
                "peak_file": peak_row["file"],
                "peak_pulse": peak_row["peak_pulse"],
                "peak_dir": peak_row["peak_dir"],
            })
    events.sort(key=lambda e: (e["rope"], e["center_m"]))
    for i, event in enumerate(events, 1):
        event["defect_id"] = i
    return events


def write_csv(path, fieldnames, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=fieldnames)
        writer.writeheader()
        for row in rows:
            writer.writerow(row)


def write_json(path, document):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(document, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def count_raw_rows(files):
    total = 0
    for path in files:
        with path.open("r", encoding="utf-8", errors="replace") as stream:
            total += sum(1 for line in stream if line.count(",") >= 8)
    return total
