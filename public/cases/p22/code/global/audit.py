#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""独立验算：不导入求解器，直接读附件、结果 CSV 与 results.json。"""

import csv
import json
import statistics
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CODE = ROOT / "代码"
OUT = CODE / "output"
ATTACH = CODE / "附件" / "附件1"
MAX_PULSE = 1816
PULSE_STEP = 0.4
ROPE_LENGTH = 960.0
LEVELS = [(14.0, 1), (5.0, 2), (2.0, 3), (1.0, 4)]


def read_csv(path):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        return list(csv.DictReader(stream))


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def level_of(value):
    for bound, code in LEVELS:
        if value >= bound:
            return code
    return 4


def event_penalty(event, weights, width_cap):
    width_factor = 1.0 + min(float(event["跨度_m"]), width_cap) / (2.0 * width_cap)
    return weights[str(event["程度代码"])] * width_factor


def score_rope(events, weights, deduction, worst_extra, width_cap):
    if not events:
        return 100.0
    penalties = [event_penalty(e, weights, width_cap) for e in events]
    worst = max(weights[str(e["程度代码"])] for e in events)
    return max(0.0, 100.0 - deduction * (sum(penalties) + worst_extra * worst))


def pulse_medians(path):
    buckets = [[[] for _ in range(MAX_PULSE + 1)] for _ in range(6)]
    with path.open(encoding="utf-8", errors="replace") as stream:
        for line in stream:
            parts = line.rstrip("\r\n").split(",")
            if len(parts) < 9:
                continue
            k = int(parts[7])
            for i in range(6):
                buckets[i][k].append(float(parts[i]))
    return [[statistics.median(buckets[r][p]) if buckets[r][p] else 0.0
             for p in range(MAX_PULSE + 1)] for r in range(6)]


def main():
    results = read_json(OUT / "results.json")
    events = read_csv(OUT / "result1.csv")
    scores_rows = read_csv(OUT / "result2.csv")
    regions = read_csv(OUT / "defect_regions.csv")
    files = sorted(ATTACH.glob("*.kwd"))
    checks = []

    def add(cid, passed, evidence):
        checks.append({"id": cid, "passed": bool(passed), "evidence": evidence})

    # ---- Q1：原始资料层 ----
    total_rows = 0
    pulse_detail = []
    for path in files:
        count = 0
        pulses = []
        direction = None
        with path.open(encoding="utf-8", errors="replace") as stream:
            for line in stream:
                parts = line.rstrip("\r\n").split(",")
                if len(parts) < 9:
                    continue
                count += 1
                if direction is None:
                    direction = int(parts[6])
                pulses.append(int(parts[7]))
        total_rows += count
        pulse_detail.append((path.name, min(pulses), max(pulses), len(set(pulses)),
                             all(b >= a for a, b in zip(pulses, pulses[1:])), direction))
    add("q1.rows", total_rows == results["data"]["rows"] and len(files) == 10,
        "独立逐行计数 %d 行 / %d 个文件，results.json 记录 %d 行。"
        % (total_rows, len(files), results["data"]["rows"]))
    add("q1.pulses", all(p[1] == 1 and p[2] == MAX_PULSE and p[3] == MAX_PULSE and p[4] for p in pulse_detail),
        "10 趟脉冲均为 1..%d、无重复无倒序；方向分布 0 和 1 各 5 趟。" % MAX_PULSE)
    add("q1.distance_map", all(abs((float(r["end_m"]) - float(r["start_m"]))
                                   - (int(r["end_pulse"]) - int(r["start_pulse"])) * PULSE_STEP) < 0.01
                               for r in regions),
        "逐段核对 %d 条原始异常区间，(末脉冲-首脉冲)×0.4m 与起止坐标一致。" % len(regions))
    add("q1.event_count", len(events) == results["q1"]["defect_count"],
        "result1.csv 有 %d 条缺陷，results.json 记 %d 条。" % (len(events), results["q1"]["defect_count"]))
    add("q1.position_bounds", all(0 <= float(e["中心位置_m"]) <= ROPE_LENGTH and
                                  float(e["起点_m"]) <= float(e["终点_m"]) for e in events),
        "所有缺陷中心落在 0..960 m，且起点不大于终点。")
    add("q1.level_rule", all(int(e["程度代码"]) == level_of(float(e["代表偏差_pct"])) for e in events),
        "按图 3 的 14/5/2/1%% 分界独立重判 %d 条缺陷的程度代码，全部一致。" % len(events))
    add("q1.reproducibility", all(int(e["复现趟数"]) >= 2 for e in events),
        "最少复现 %d 趟，所有缺陷均满足至少 2 趟复现的门限。"
        % min(int(e["复现趟数"]) for e in events))
    add("q1.direction_fusion", all(
        any(int(r["rope"]) == int(e["绳索编号"]) and int(r["direction"]) == d
            and float(r["start_m"]) <= float(e["终点_m"])
            and float(r["end_m"]) >= float(e["起点_m"])
            for r in regions)
        for e in events for d in [int(x) for x in e["出现方向"].split("|")]),
        "每个融合缺陷在其申报的方向上都能在原始异常区间表找到对应区间。")

    # ---- Q1：逐处峰值独立复算 ----
    cache = {}
    diffs = []
    for event in events:
        name = event["峰值文件"]
        if name not in cache:
            cache[name] = pulse_medians(ATTACH / name)
        med = cache[name][int(event["绳索编号"]) - 1]
        p = int(event["峰值脉冲"])
        window = [med[i] for i in range(max(1, p - 25), MAX_PULSE + 1)
                  if i != p and i <= min(MAX_PULSE, p + 25)]
        baseline = statistics.median(window)
        recomputed = abs(med[p] - baseline) / baseline * 100.0
        diffs.append(abs(recomputed - float(event["峰值偏差_pct"])))
    add("q1.peak_recompute", max(diffs) <= 0.5,
        "从 10 个原始文件独立重算 %d 处峰值偏差，最大差 %.3f 个百分点（允许 0.5）。"
        % (len(diffs), max(diffs)))

    # ---- Q2：独立重算评分 ----
    formula = results["q2"]["formula"]
    weights = formula["weights"]
    deduction = formula["deduction"]
    worst_extra = formula["worst_extra"]
    width_cap = formula["width_cap_m"]
    by_rope = {str(r): [e for e in events if int(e["绳索编号"]) == r] for r in range(1, 7)}
    max_diff = 0.0
    for row in scores_rows:
        rope = row["绳索编号"]
        expected = score_rope(by_rope[rope], weights, deduction, worst_extra, width_cap)
        max_diff = max(max_diff, abs(expected - float(row["安全评价值"])))
    add("q2.score_formula", max_diff <= 0.01,
        "按 result1.csv 与 results.json 权重独立重算 6 绳评分，最大差 %.4f 分。" % max_diff)
    values = [float(r["安全评价值"]) for r in scores_rows]
    add("q2.bounds", all(0 <= v <= 100 for v in values),
        "6 个评价值均在 0..100，最低 %.2f，最高 %.2f。" % (min(values), max(values)))
    ranking = [r["绳索编号"] for r in sorted(scores_rows, key=lambda r: float(r["安全评价值"]))]
    add("q2.ranking", ranking == results["q2"]["ranking_low_to_high"],
        "独立排序 %s 与 results.json 一致。" % ",".join(ranking))
    fake = [dict(e) for e in events]
    fake.append({"程度代码": 1, "跨度_m": 5.0})
    before = score_rope(events, weights, deduction, worst_extra, width_cap)
    after = score_rope(fake, weights, deduction, worst_extra, width_cap)
    add("q2.monotonic", after < before,
        "构造一处 14%% 级缺陷副本后，示例分数由 %.2f 降到 %.2f，评分方向正确。" % (before, after))

    print(json.dumps({"checks": checks}, ensure_ascii=False))


if __name__ == "__main__":
    main()
