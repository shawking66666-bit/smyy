"""公共层：行车轨迹读取、停止线识别、停车/通过事件与固定周期拟合。

路径统一由同目录 case_config.py 的「路径设置｜只改这里」维护。
只用 Python 标准库，Windows 本地与 SMYY 沙箱均可直接运行。
"""
from __future__ import annotations

import csv
import json
import math
import statistics
from collections import defaultdict
from pathlib import Path

import case_config as cfg

# 题面口径：采样间隔 1 秒，坐标单位米（题面.pdf 第 2 页）
SAMPLE_DT = 1
STOP_SPEED = 0.6          # 低速判定：m/s
STOP_RUN = 2              # 连续低速采样点
NEAR_STOP = 2.5           # 停止线邻域，米
CROSS_MARGIN = 0.6        # 越过停止线余量，米
REACH_MARGIN = 1.5        # 到达停止线邻域余量，米


def result_dir() -> Path:
    cfg.prepare_outputs()
    return Path(cfg.RESULT_DIR)


def write_json(name: str, payload) -> Path:
    path = result_dir() / name
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2, sort_keys=True) + "\n",
                    encoding="utf-8", newline="\n")
    return path


def write_csv(name: str, header, rows) -> Path:
    path = result_dir() / name
    with path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(header)
        writer.writerows(rows)
    return path


def load_trajectories(relname: str) -> dict[str, list[tuple[int, float, float]]]:
    """读取单个轨迹文件，按车辆 ID 分组并按时间排序。"""
    path = cfg.attachment_path(relname)
    data: dict[str, list[tuple[int, float, float]]] = defaultdict(list)
    with path.open(encoding="utf-8-sig", newline="") as handle:
        for row in csv.DictReader(handle):
            data[row["vehicle_id"]].append(
                (int(row["time"]), float(row["x"]), float(row["y"]))
            )
    for values in data.values():
        values.sort()
    return dict(data)


def _percentile(sorted_values: list[float], q: float) -> float:
    if not sorted_values:
        raise ValueError("空序列无法取分位数")
    idx = min(len(sorted_values) - 1, max(0, int(q * len(sorted_values)) - 1))
    return sorted_values[idx]


def low_speed_points(data):
    """返回连续低速段中的采样点，用于识别停止线与排队位置。"""
    points = []
    for values in data.values():
        run = []
        for i in range(1, len(values)):
            t0, x0, y0 = values[i - 1]
            t1, x1, y1 = values[i]
            dt = t1 - t0
            dist = math.hypot(x1 - x0, y1 - y0)
            if dt > 0 and dist / dt < STOP_SPEED:
                run.append((t1, x1, y1))
            else:
                if len(run) >= STOP_RUN:
                    points.extend(run)
                run = []
        if len(run) >= STOP_RUN:
            points.extend(run)
    return points


def infer_geometry(data):
    """估计来车方向、停止线位置与停止线沿行进方向的投影坐标。

    排队车辆从停止线向上游排列，因此低速点投影的 95% 分位数对应停止线；
    这比取中位数稳健，适用于存在排队车辆的附件 1-3。
    """
    low = low_speed_points(data)
    if not low:
        raise ValueError("没有低速点，无法识别停止线")
    low_center = (statistics.median(p[1] for p in low), statistics.median(p[2] for p in low))
    starts = [v[0] for v in data.values() if len(v) >= 2]
    start_center = (statistics.median(p[1] for p in starts), statistics.median(p[2] for p in starts))
    ux, uy = low_center[0] - start_center[0], low_center[1] - start_center[1]
    norm = math.hypot(ux, uy) or 1.0
    ux, uy = ux / norm, uy / norm

    def project(x, y):
        return (x - start_center[0]) * ux + (y - start_center[1]) * uy

    low_p = sorted(project(p[1], p[2]) for p in low)
    stop_p = _percentile(low_p, 0.95)
    return {
        "start_center": start_center,
        "u": (ux, uy),
        "stop_p": stop_p,
        "stop_point": (start_center[0] + ux * stop_p, start_center[1] + uy * stop_p),
        "project": project,
        "low_p": low_p,
    }


def extract_events(data, geom=None, include_geometry=False):
    """逐车提取到达停止线时刻、是否停车、通过停止线时刻。

    reach  : 首次进入停止线上游 1.5 m 邻域的时刻。
    stopped: 在停止线邻域内连续至少 3 秒位移小于 1.8 m，视为遇到红灯。
    cross  : 首次越过停止线 0.6 m 的时刻；停车车辆由此得到绿灯放行时刻。
    """
    geom = geom or infer_geometry(data)
    project = geom["project"]
    stop_p = geom["stop_p"]
    events = []
    for vid, values in data.items():
        if len(values) < 3:
            continue
        proj = [(t, project(x, y), x, y) for t, x, y in values]
        reach = None
        idx = None
        for i, row in enumerate(proj):
            if row[1] >= stop_p - REACH_MARGIN:
                reach, idx = row[0], i
                break
        if reach is None:
            continue
        stopped = False
        stop_start = None
        stop_end = None
        for i in range(idx, len(proj)):
            window = proj[i : i + 4]
            if len(window) < 3 or window[-1][0] - window[0][0] < 2:
                continue
            if all(abs(r[1] - stop_p) < NEAR_STOP for r in window) and max(
                math.hypot(r[2] - window[0][2], r[3] - window[0][3]) for r in window
            ) < 1.8:
                stopped = True
                stop_start = window[0][0]
                stop_end = window[-1][0]
                break
        cross = None
        for row in proj[idx:]:
            if row[1] >= stop_p + CROSS_MARGIN:
                cross = row[0]
                break
        event = {
            "vehicle_id": vid,
            "reach": reach,
            "stopped": stopped,
            "cross": cross,
            "stop_start": stop_start,
            "stop_end": stop_end,
        }
        if include_geometry:
            event["geometry"] = {
                "stop_point": [round(v, 3) for v in geom["stop_point"]],
                "u": [round(v, 4) for v in geom["u"]],
                "stop_p": round(stop_p, 3),
            }
        events.append(event)
    events.sort(key=lambda e: (e["reach"], e["vehicle_id"]))
    return events


def cross_period(events, gap_threshold: int = 15):
    """由穿越时刻簇起点间隔估计周期，用于打破零错分平局。"""
    times = sorted(e["cross"] for e in events if e["cross"] is not None)
    if len(times) < 3:
        return None
    starts = [times[0]]
    for i in range(len(times) - 1):
        if times[i + 1] - times[i] > gap_threshold:
            starts.append(times[i + 1])
    diffs = [starts[i + 1] - starts[i] for i in range(len(starts) - 1)]
    if not diffs:
        return None
    return statistics.median(diffs)


def fit_cycle(events, cmin: int = 30, cmax: int = 180):
    """在给定事件上穷举周期 C、绿灯起点相位 phi 与绿灯时长 G。

    目标函数：停车事件必须落在红灯区间，未停车事件必须落在绿灯区间。
    返回最优与次优（次优用于给出可辨识性证据）。
    """
    evidence = cross_period(events) or 105
    results = []
    for C in range(cmin, cmax + 1):
        stop_hist = [0] * C
        pass_hist = [0] * C
        for event in events:
            phase = event["reach"] % C
            if event["stopped"]:
                stop_hist[phase] += 1
            else:
                pass_hist[phase] += 1
        total_pass = sum(pass_hist)
        for phi in range(C):
            cum_stop = [0] * (C + 1)
            cum_pass = [0] * (C + 1)
            for q in range(C):
                cum_stop[q + 1] = cum_stop[q] + stop_hist[(q + phi) % C]
                cum_pass[q + 1] = cum_pass[q] + pass_hist[(q + phi) % C]
            for G in range(3, C - 2):
                err = cum_stop[G] + total_pass - cum_pass[G]
                results.append((err, C, phi, G))
    results.sort(key=lambda r: (r[0], abs(r[1] - evidence), abs(r[1] - 105), r[1], r[2], r[3]))
    best = results[0]
    second = next((r for r in results[1:] if r[1] != best[1]), results[1])
    n = len(events)
    return {
        "cycle": best[1],
        "green": best[3],
        "red": best[1] - best[3],
        "phase": best[2],
        "errors": best[0],
        "n_events": n,
        "error_rate": round(best[0] / n, 4) if n else None,
        "second_cycle": second[1],
        "second_errors": second[0],
        "second_error_rate": round(second[0] / n, 4) if n else None,
        "cross_period_evidence": evidence,
        "green_onsets": _green_onsets(events, best[1], best[2]),
    }


def _green_onsets(events, cycle, phase):
    """按拟合相位列出近似绿灯起点（用于展示，不作为拟合输入）。"""
    if not events:
        return []
    t0 = min(e["reach"] for e in events)
    t1 = max(e["reach"] for e in events)
    first = t0 + ((phase - t0) % cycle)
    out = []
    t = first
    while t <= t1:
        out.append(t)
        t += cycle
    return out


def classify(event, model):
    """把单个事件判为绿灯到达或红灯到达。"""
    phase = (event["reach"] - model["phase"]) % model["cycle"]
    return "green" if phase < model["green"] else "red"


def fit_fixed_cycle(events, cycle: int):
    """固定周期，穷举绿灯相位 phi 与绿灯时长 G。"""
    C = cycle
    stop_hist = [0] * C
    pass_hist = [0] * C
    for event in events:
        phase = event["reach"] % C
        (stop_hist if event["stopped"] else pass_hist)[phase] += 1
    total_pass = sum(pass_hist)
    best = None
    for phi in range(C):
        cs = [0] * (C + 1)
        cp = [0] * (C + 1)
        for q in range(C):
            cs[q + 1] = cs[q] + stop_hist[(q + phi) % C]
            cp[q + 1] = cp[q] + pass_hist[(q + phi) % C]
        for G in range(3, C - 2):
            err = cs[G] + total_pass - cp[G]
            if best is None or err < best[0]:
                best = (err, phi, G)
    err, phi, G = best
    return {"cycle": C, "phase": phi, "green": G, "red": C - G,
            "errors": err, "n_events": len(events)}


def fit_fixed_cycle_ll(events, cycle: int):
    """固定周期下的均匀相位似然拟合。

    绿灯到达相位服从 U[0,G)，红灯到达相位服从 U[G,C)；
    目标为最小化 n_pass*ln(G) + n_stop_red*ln(C-G)。
    """
    import math as _math

    C = cycle
    stop_hist = [0] * C
    pass_hist = [0] * C
    for event in events:
        phase = event["reach"] % C
        (stop_hist if event["stopped"] else pass_hist)[phase] += 1
    total_stop = sum(stop_hist)
    best = None
    for phi in range(C):
        cs = [0] * (C + 1)
        cp = [0] * (C + 1)
        for q in range(C):
            cs[q + 1] = cs[q] + stop_hist[(q + phi) % C]
            cp[q + 1] = cp[q] + pass_hist[(q + phi) % C]
        for G in range(3, C - 2):
            pass_in = cp[G]
            stop_red = total_stop - cs[G]
            score = pass_in * _math.log(G) + stop_red * _math.log(C - G)
            if best is None or score < best[0]:
                best = (score, phi, G)
    score, phi, G = best
    return {"cycle": C, "phase": phi, "green": G, "red": C - G,
            "score": score, "n_events": len(events)}


def detect_change(events, cycle: int, min_events: int = 12, step: int = 30):
    """固定周期下扫描一个切换点，用相位似然增益判断是否发生周期参数变化。"""
    import math as _math

    times = [e["reach"] for e in events]
    if not times:
        return None
    full = fit_fixed_cycle_ll(events, cycle)
    lo, hi = min(times) + 600, max(times) - 600
    candidates = []
    tau = lo
    while tau <= hi:
        left = [e for e in events if e["reach"] < tau]
        right = [e for e in events if e["reach"] >= tau]
        if len(left) >= min_events and len(right) >= min_events:
            m1 = fit_fixed_cycle_ll(left, cycle)
            m2 = fit_fixed_cycle_ll(right, cycle)
            gain = full["score"] - (m1["score"] + m2["score"])
            # BIC 复杂度惩罚：多出 phi、G 两个参数
            bic = gain - _math.log(len(events))
            candidates.append((bic, gain, tau, m1, m2))
        tau += step
    if not candidates:
        return None
    candidates.sort(key=lambda x: (-x[0], x[2]))
    bic, gain, tau, m1, m2 = candidates[0]
    return {
        "change_time": tau,
        "bic_gain": bic,
        "ll_gain": gain,
        "model1": m1,
        "model2": m2,
        "no_change_model": full,
        "detected": bic > 0,
        "alternatives": [
            {"tau": c[2], "bic_gain": c[0], "g1": c[3]["green"], "g2": c[4]["green"]}
            for c in candidates[1:4]
        ],
    }

