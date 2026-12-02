#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""问题一：去噪、缺陷区间检测与跨往返融合。

一键入口：
    python q1.py          # 只跑问题一
    python q1.py all      # 依次跑问题一、问题二
"""

import statistics
import sys
from collections import Counter

import common as cm


def regions_for_gate(run, profile, gate):
    """给定噪声门限，从已算好的相对偏差序列重新截取异常区间。"""
    rel = profile["rel"]
    absolute = [abs(v) for v in rel]
    flags = []
    for i in range(cm.MAX_PULSE):
        lo = max(0, i - cm.ENV_HALF)
        hi = min(cm.MAX_PULSE, i + cm.ENV_HALF + 1)
        hit = (cm.EDGE_PULSES <= i < cm.MAX_PULSE - cm.EDGE_PULSES
               and max(absolute[lo:hi]) > gate)
        flags.append(hit)
    return cm.contiguous_regions(flags, absolute, rel, run)


def build_region_rows(runs, profiles):
    rows = []
    for run, per_rope in zip(runs, profiles):
        for profile in per_rope:
            for region in profile["regions"]:
                row = dict(region)
                row["rope"] = profile["rope"]
                row["gate_pct"] = round(profile["gate"], 4)
                row["noise_sigma_pct"] = round(profile["sigma"], 4)
                rows.append(row)
    return rows


def sensitivity(runs, profiles):
    """实跑两组扰动：噪声门限倍数与跨趟复现次数。"""
    out = []
    for multiplier in (2.5, 3.0, 3.5):
        rows = []
        for run, per_rope in zip(runs, profiles):
            for profile in per_rope:
                gate = max(cm.MIN_REL_THRESHOLD, multiplier * profile["sigma"])
                for region in regions_for_gate(run, profile, gate):
                    row = dict(region)
                    row["rope"] = profile["rope"]
                    rows.append(row)
        events = cm.fuse_regions(rows)
        out.append({"factor": "mad_multiplier", "value": multiplier,
                    "defect_count": len(events),
                    "by_rope": {str(r): sum(e["rope"] == r for e in events)
                                for r in range(1, cm.N_ROPES + 1)}})

    base_rows = build_region_rows(runs, profiles)
    for min_runs in (2, 3, 4):
        old = cm.MIN_RUNS
        cm.MIN_RUNS = min_runs
        try:
            events = cm.fuse_regions([dict(r) for r in base_rows])
        finally:
            cm.MIN_RUNS = old
        out.append({"factor": "min_runs", "value": min_runs,
                    "defect_count": len(events),
                    "by_rope": {str(r): sum(e["rope"] == r for e in events)
                                for r in range(1, cm.N_ROPES + 1)}})
    return out


def main():
    started = cm.now_s()
    result_dir = cm.prepare()
    files = cm.raw_files()

    runs = []
    profiles = []
    for path in files:
        run = cm.parse_run(path)
        runs.append(run)
        profiles.append(cm.profile_run(run))

    region_rows = build_region_rows(runs, profiles)
    events = cm.fuse_regions([dict(r) for r in region_rows])

    cm.write_csv(result_dir / "defect_regions.csv",
                 ["rope", "file", "direction", "start_pulse", "end_pulse",
                  "peak_pulse", "peak_dir", "start_m", "end_m", "peak",
                  "signed_peak", "gate_pct", "noise_sigma_pct"],
                 region_rows)

    result1 = []
    for event in events:
        result1.append({
            "绳索编号": event["rope"],
            "缺陷编号": event["defect_id"],
            "中心位置_m": "%.2f" % event["center_m"],
            "起点_m": "%.2f" % event["start_m"],
            "终点_m": "%.2f" % event["end_m"],
            "跨度_m": "%.2f" % event["width_m"],
            "代表偏差_pct": "%.2f" % event["representative_amp_pct"],
            "峰值偏差_pct": "%.2f" % event["max_amp_pct"],
            "程度代码": event["level"],
            "程度名称": event["level_name"],
            "复现趟数": event["runs"],
            "出现方向": "|".join(str(d) for d in event["directions"]),
            "峰值文件": event["peak_file"],
            "峰值脉冲": event["peak_pulse"],
        })
    cm.write_csv(result_dir / "result1.csv", list(result1[0]), result1)

    by_rope = {}
    for rope in range(1, cm.N_ROPES + 1):
        rope_events = [e for e in events if e["rope"] == rope]
        by_rope[str(rope)] = {
            "count": len(rope_events),
            "max_representative_pct": round(max([e["representative_amp_pct"] for e in rope_events], default=0.0), 4),
            "max_peak_pct": round(max([e["max_amp_pct"] for e in rope_events], default=0.0), 4),
            "level_counts": dict(sorted(Counter(e["level_name"] for e in rope_events).items())),
            "positions_m": [e["center_m"] for e in rope_events],
        }

    directions = Counter(run["direction"] for run in runs)
    gates = {
        "direction_0": round(statistics.mean([p["gate"] for run, per in zip(runs, profiles)
                                              for p in per if run["direction"] == 0]), 4),
        "direction_1": round(statistics.mean([p["gate"] for run, per in zip(runs, profiles)
                                              for p in per if run["direction"] == 1]), 4),
    }
    document = {
        "meta": {"case": "第十四届华中杯 C 题 矿井提升机钢丝绳的缺陷分析",
                 "generated_by": "q1.py", "runtime_s": round(cm.now_s() - started, 2)},
        "data": {"files": len(files), "rows": cm.count_raw_rows(files),
                 "rows_by_file": {run["name"]: run["rows"] for run in runs},
                 "directions": {str(k): v for k, v in sorted(directions.items())},
                 "pulses_per_run": cm.MAX_PULSE,
                 "pulse_step_m": cm.PULSE_STEP_M,
                 "monitored_span_m": round(cm.MAX_PULSE * cm.PULSE_STEP_M, 2),
                 "rope_length_m": cm.ROPE_LENGTH_M,
                 "files_note": "附件2 说明上行与下行不是从同一端记录；本案例按下行 x=0.4p、上行 x=960-0.4p 折算。"},
        "q1": {
            "defect_count": len(events),
            "by_rope": by_rope,
            "events": events,
            "levels_percent": {"internal_strand": 14.0, "moderate_break": 5.0,
                               "light_break": 2.0, "deform_or_wear": 1.0},
            "parameters": {"edge_pulses": cm.EDGE_PULSES, "roll_half": cm.ROLL_HALF,
                           "env_half": cm.ENV_HALF, "gap_pulses": cm.GAP_PULSES,
                           "mad_multiplier": cm.MAD_MULTIPLIER,
                           "min_rel_threshold_pct": cm.MIN_REL_THRESHOLD,
                           "min_peak_pct": cm.MIN_PEAK, "min_runs": cm.MIN_RUNS,
                           "merge_gap_m": cm.MERGE_GAP_M},
            "mean_gate_pct": gates,
            "raw_region_count": len(region_rows),
            "sensitivity": sensitivity(runs, profiles),
        },
    }
    cm.write_json(result_dir / "results.json", document)
    print("Q1 完成：%d 处缺陷，原始异常区间 %d 段，耗时 %.1fs"
          % (len(events), len(region_rows), document["meta"]["runtime_s"]))
    return document


if __name__ == "__main__":
    main()
    if len(sys.argv) > 1 and sys.argv[1] == "all":
        import q2
        q2.main()
