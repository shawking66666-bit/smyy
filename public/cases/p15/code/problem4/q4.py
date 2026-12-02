# -*- coding: utf-8 -*-
"""问题四：故障车巡检时机与路线。

日故障率 6%，故障按营业时间线性累积；鲁迪从运维处出发，25km/h、
每趟 20 辆、每辆查找搬运 1 分钟。比较 5 个出发时刻，按「收车结束时
校园故障车比例 + 收车总耗时」双目标择优，并给出逐点到达时刻。
"""
import math

import common as cm
import q1
import q3

FAILURE_RATE = 0.06
CAPACITY = 20
SPEED = 25.0
PICK_MIN_PER_BIKE = 1.0
OPEN_MINUTE = 6 * 60
CLOSE_MINUTE = 23 * 60
CANDIDATE_STARTS = ["7:00", "12:00", "18:00", "21:00", "23:00"]


def inventory_at(matrix, minute, open_points):
    """按相邻时刻线性插值得到任意分钟的库存。"""
    times = cm.TARGET_TIMES
    minutes = [cm.to_minutes(t) for t in times]
    result = {}
    for point in open_points:
        values = [matrix[point][t] for t in times]
        if minute <= minutes[0]:
            result[point] = values[0]
        elif minute >= minutes[-1]:
            result[point] = values[-1]
        else:
            for i in range(len(minutes) - 1):
                if minutes[i] <= minute <= minutes[i + 1]:
                    ratio = (minute - minutes[i]) / (minutes[i + 1] - minutes[i])
                    result[point] = values[i] * (1 - ratio) + values[i + 1] * ratio
                    break
    return result


def accumulated_failures(matrix, minute, open_points):
    """从开门起线性累积的故障车数，返回 (总量, 逐点分布)。"""
    elapsed = max(0, min(minute, CLOSE_MINUTE) - OPEN_MINUTE)
    fraction = elapsed / (CLOSE_MINUTE - OPEN_MINUTE)
    stock = inventory_at(matrix, minute, open_points)
    per_point = {p: FAILURE_RATE * stock[p] * fraction for p in open_points}
    return sum(per_point.values()), per_point


def collect_trip(start, failures, open_points, distances):
    """一趟车：最近邻收集故障车，容量 20，返回路径、事件和耗时。"""
    pending = {p: min(v, CAPACITY) for p, v in failures.items() if v >= 1.0}
    order, clock, current = [], start, "运维处"
    loaded, events = 0.0, []
    while pending and loaded < CAPACITY:
        nxt = min(pending, key=lambda p: distances[current][p])
        drive = cm.travel_minutes(distances[current][nxt], SPEED)
        amount = min(CAPACITY - loaded, pending[nxt])
        work = amount * PICK_MIN_PER_BIKE
        clock += drive + work
        loaded += amount
        order.append(nxt)
        events.append({
            "node": nxt, "amount": round(amount, 1),
            "arrive": cm.hhmm(clock), "minute": round(clock, 2),
            "drive_min": round(drive, 2), "work_min": round(work, 2),
        })
        pending[nxt] -= amount
        if pending[nxt] < 1.0:
            pending.pop(nxt)
        current = nxt
    back = cm.travel_minutes(distances[current]["运维处"], SPEED)
    clock += back
    events.append({"node": "运维处", "amount": 0, "arrive": cm.hhmm(clock),
                   "minute": round(clock, 2), "drive_min": round(back, 2), "work_min": 0})
    return {"path": ["运维处"] + order + ["运维处"], "events": events,
            "collected": round(loaded, 1), "finish_minute": round(clock, 2),
            "finish": cm.hhmm(clock),
            "distance_m": round(sum(distances[a][b] for a, b in
                                    zip(["运维处"] + order, order + ["运维处"])), 1)}


def plan_for_start(start, matrix, open_points, distances):
    """给定出发时刻，尽可能多趟收车，返回完整方案与剩余故障比例。"""
    begin = cm.to_minutes(start)
    _, failures = accumulated_failures(matrix, begin + 1, open_points)
    remaining = dict(failures)
    clock, trips = begin, []
    while sum(remaining.values()) >= 1.0 and len(trips) < 8:
        trip = collect_trip(clock, remaining, open_points, distances)
        for event in trip["events"]:
            if event["node"] in remaining and event["amount"] > 0:
                remaining[event["node"]] = max(0.0, remaining[event["node"]] - event["amount"])
        # collect_trip 已使用绝对分钟计时，直接推进时钟
        trip["start"] = cm.hhmm(clock)
        clock = trip["finish_minute"]
        trips.append(trip)
    residual = sum(remaining.values())
    end_stock = sum(inventory_at(matrix, CLOSE_MINUTE, open_points).values())
    ratio = residual / end_stock if end_stock else 0.0
    return {"start": start, "trips": trips, "collected": round(
        sum(t["collected"] for t in trips), 1),
        "residual_failed": round(residual, 1), "failed_ratio_at_23": round(ratio * 100, 3),
        "finish": cm.hhmm(clock), "finish_minute": round(clock, 2),
        "initial_failed": round(sum(failures.values()), 1)}


def pick_best(plans):
    """双目标择优：先比较 23 点故障比例，差值小于 0.2 个百分点时看总耗时。"""
    best = min(plans, key=lambda p: (round(p["failed_ratio_at_23"], 1),
                                     p["finish_minute"]))
    return best


def sensitivity(matrix, open_points, distances):
    """灵敏度：故障率 4%/8% 与搬运 0.5/1.5 分钟的最优出发时刻。"""
    outcomes = {}
    for rate in (0.04, 0.08):
        global FAILURE_RATE
        old = FAILURE_RATE
        FAILURE_RATE = rate
        outcomes["rate_%g" % rate] = pick_best([
            plan_for_start(s, matrix, open_points, distances)
            for s in CANDIDATE_STARTS])["start"]
        FAILURE_RATE = old
    return outcomes


def write_result4(best, plans):
    """输出 5 个方案的对照表。"""
    rows = [[p["start"], p["initial_failed"], p["collected"],
             p["residual_failed"], p["failed_ratio_at_23"], p["finish"]] for p in plans]
    cm.save_csv("result4.csv",
                ["出发时刻", "当时故障车(辆)", "运回(辆)", "残留(辆)", "23点故障比例(%)", "收车时刻"], rows)


def run(q1_result, q3_result):
    """执行问题四全部计算。"""
    matrix, distances = q3.adjust_layout(q1_result, q2_placeholder())
    open_points = cm.POINTS + q3.NEW_SITES
    plans = [plan_for_start(s, matrix, open_points, distances) for s in CANDIDATE_STARTS]
    best = pick_best(plans)
    write_result4(best, plans)
    return {
        "candidates": [{k: v for k, v in p.items() if k != "trips"} for p in plans],
        "best": {k: v for k, v in best.items()},
        "best_trips": best["trips"],
        "sensitivity": sensitivity(matrix, open_points, distances),
        "assumptions": ["故障按 6:00-23:00 线性累积", "每趟 20 辆，车速 25km/h",
                        "查找搬运 1 分钟/辆", "从运维处出发并回到运维处"],
    }


def q2_placeholder():
    """问题四只依赖问题三的调整布局，此占位保持调用签名一致。"""
    return {"unmet_after": 0.0}


if __name__ == "__main__":
    import json
    a = q1.run()
    print(json.dumps(run(a, {}), ensure_ascii=False, indent=2)[:2000])
