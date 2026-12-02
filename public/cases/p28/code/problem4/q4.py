"""问题四：附件4全方向样本进口的公共周期与分方向配时。"""
from __future__ import annotations

import csv
import math
from collections import defaultdict

import common

DIRECTIONS = ("E", "W", "N", "S")
NAME = {"E": "东进口", "W": "西进口", "N": "北进口", "S": "南进口"}


def load_grouped():
    path = common.cfg.attachment_path("附件4/D.csv")
    data = defaultdict(list)
    with path.open(encoding="utf-8-sig", newline="") as handle:
        for row in csv.DictReader(handle):
            data[row["vehicle_id"]].append(
                (int(row["time"]), float(row["x"]), float(row["y"]))
            )
    for values in data.values():
        values.sort()
    groups = defaultdict(list)
    for vid, values in data.items():
        if len(values) < 3:
            continue
        x, y = values[0][1], values[0][2]
        dr = ("E" if x > 0 else "W") if abs(x) > abs(y) else ("N" if y > 0 else "S")
        groups[dr].append((vid, values))
    return groups


def radial(dr, x, y):
    return {"E": x, "W": -x, "N": y, "S": -y}[dr]


def stop_distances(groups):
    out = {}
    for dr, vehicles in groups.items():
        pts = []
        for _, values in vehicles:
            run = []
            for i in range(1, len(values)):
                x0, y0 = values[i - 1][1], values[i - 1][2]
                x1, y1 = values[i][1], values[i][2]
                if math.hypot(x1 - x0, y1 - y0) < 0.5:
                    run.append(radial(dr, x1, y1))
                else:
                    pts.extend(run)
                    run = []
            pts.extend(run)
        pts.sort()
        out[dr] = pts[max(0, int(0.02 * len(pts)) - 1)]
    return out


def events_for(vehicles, dr, stop):
    events = []
    for vid, values in vehicles:
        proj = [(t, radial(dr, x, y), x, y) for t, x, y in values]
        reach = None
        idx = None
        for i, row in enumerate(proj):
            if row[1] <= stop + 1.5:
                reach, idx = row[0], i
                break
        if reach is None:
            continue
        stopped = False
        for i in range(idx, len(proj)):
            window = proj[i : i + 4]
            if len(window) < 3 or window[-1][0] - window[0][0] < 2:
                continue
            if all(abs(w[1] - stop) < 2.5 for w in window) and max(
                math.hypot(w[2] - window[0][2], w[3] - window[0][3]) for w in window
            ) < 1.8:
                stopped = True
                break
        cross = None
        for row in proj[idx:]:
            if row[1] <= stop - 0.6:
                cross = row[0]
                break
        events.append({"vehicle_id": vid, "reach": reach, "stopped": stopped, "cross": cross})
    return events


def main():
    groups = load_grouped()
    stops = stop_distances(groups)
    events = {dr: events_for(groups[dr], dr, stops[dr]) for dr in DIRECTIONS}

    candidates = []
    for cycle in range(40, 151):
        fits = {dr: common.fit_fixed_cycle(events[dr], cycle) for dr in DIRECTIONS}
        candidates.append((sum(f["errors"] for f in fits.values()), cycle, fits))
    candidates.sort(key=lambda item: (item[0], item[1]))
    total_errors, cycle, fits = candidates[0]

    rows = []
    payload = {
        "question": 4,
        "method": "按进口方向分组 + 分方向停止线 + 公共周期联合搜索",
        "common_cycle": cycle,
        "total_errors": total_errors,
        "intersections": {},
        "cycle_candidates": [
            {"cycle": c, "errors": e} for e, c, _ in candidates[:8]
        ],
    }
    for dr in DIRECTIONS:
        fit = fits[dr]
        rows.append([
            NAME[dr], round(stops[dr], 2), cycle, fit["red"], fit["green"],
            fit["phase"], fit["errors"], fit["n_events"],
        ])
        payload["intersections"][dr] = {
            "name": NAME[dr], "stop_distance": round(stops[dr], 3),
            "red": fit["red"], "green": fit["green"], "phase": fit["phase"],
            "errors": fit["errors"], "n_events": fit["n_events"],
        }
    common.write_csv(
        "result4.csv",
        ["进口方向", "停止线距路口(米)", "公共周期(秒)", "红灯时长(秒)",
         "绿灯时长(秒)", "绿灯相位(秒)", "错分事件数", "事件数"],
        rows,
    )
    common.write_json("q4.json", payload)
    print(f"公共周期 {cycle}s，总错分 {total_errors}")
    for dr in DIRECTIONS:
        fit = fits[dr]
        print(f"{NAME[dr]}: R={fit['red']}s G={fit['green']}s phi={fit['phase']}s "
              f"err={fit['errors']}/{fit['n_events']}")
    return payload


if __name__ == "__main__":
    main()
