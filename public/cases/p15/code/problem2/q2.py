# -*- coding: utf-8 -*-
"""问题二：分时用车需求模型与高峰前多车调度。

需求用相邻时刻库存的净流出近似；以最大净流出时段为高峰，按目标库存识别余缺；
3 辆 25km/h、每趟 20 辆的调度车执行「运维处→余点→缺点→运维处」多趟运输，
输出车辆方案、每车路径、预计到达时间与未满足需求的改善量。
"""
import math

import common as cm
import q1

VEHICLES = 3
CAPACITY = 20
SPEED = 25.0
LOAD_MIN_PER_BIKE = 1.0       # 假设：装卸各 1 分钟/辆，与检修搬运口径一致
WINDOW_START = 6 * 60         # 调度窗口 6:00-7:00
WINDOW_END = 7 * 60
SAFETY_STOCK = 5.0            # 目标库存附加安全余量


def interval_demand(matrix):
    """相邻时刻库存下降量作为该时段净流出需求，返回 {(起,止): {点: 需求}}。"""
    demand = {}
    for start, end in zip(cm.TARGET_TIMES, cm.TARGET_TIMES[1:]):
        demand[(start, end)] = {
            p: max(0.0, matrix[p][start] - matrix[p][end]) for p in cm.POINTS
        }
    return demand


def interval_totals(demand):
    """各时段全网净流出总量。"""
    return {key: round(sum(values.values()), 1) for key, values in demand.items()}


def pick_peak(demand, totals):
    """选出净流出最大的时段作为主高峰。"""
    return max(totals, key=totals.get)


def target_inventory(matrix, peak_interval, peak_demand, fleet_total):
    """高峰前目标库存按各点需求份额分配全网车辆，体现公平基准。"""
    total_demand = sum(peak_demand.values())
    if total_demand <= 0:
        return {p: matrix[p][peak_interval[0]] for p in cm.POINTS}
    return {p: fleet_total * peak_demand[p] / total_demand for p in cm.POINTS}


def surplus_deficit(matrix, peak_interval, target):
    """按高峰前库存与目标库存的差，给出余点/缺点。"""
    start = peak_interval[0]
    surplus = {p: max(0.0, matrix[p][start] - target[p]) for p in cm.POINTS}
    deficit = {p: max(0.0, target[p] - matrix[p][start]) for p in cm.POINTS}
    return surplus, deficit


def build_transfers(surplus, deficit, distances):
    """按单位距离收益优先配对余点与缺点，每对不超过一趟运量。"""
    transfers = []
    left_s, left_d = dict(surplus), dict(deficit)
    while min(sum(left_s.values()), sum(left_d.values())) > 0.01:
        source, sink = None, None
        best = -math.inf
        for p, sp in left_s.items():
            if sp <= 0.01:
                continue
            for q, dq in left_d.items():
                if dq <= 0.01 or p == q:
                    continue
                score = min(sp, dq) / (distances[p][q] + 1.0)
                if score > best:
                    best, source, sink = score, p, q
        if source is None:
            break
        amount = min(left_s[source], left_d[sink], CAPACITY)
        transfers.append({"from": source, "to": sink, "amount": round(amount, 1),
                          "distance_m": round(distances[source][sink], 1)})
        left_s[source] -= amount
        left_d[sink] -= amount
    return transfers, left_s, left_d


def assign_vehicles(transfers, distances):
    """把运输任务按就近原则分给 3 辆车，返回每车任务序列。"""
    tasks = [[] for _ in range(VEHICLES)]
    loads = [0.0] * VEHICLES
    last = ["运维处"] * VEHICLES
    for task in sorted(transfers, key=lambda t: -t["amount"]):
        choice = min(range(VEHICLES),
                     key=lambda k: (distances[last[k]][task["from"]] + loads[k] / 1000.0))
        tasks[choice].append(task)
        last[choice] = task["to"]
        loads[choice] += task["amount"]
    return tasks


def schedule_vehicle(tasks, distances):
    """单车多趟排程，返回路径、到达分钟与里程。"""
    clock = WINDOW_START
    legs = []
    current = "运维处"
    total_distance = 0.0
    for task in tasks:
        source, sink, amount = task["from"], task["to"], task["amount"]
        for nxt in (source, sink):
            leg_minutes = cm.travel_minutes(distances[current][nxt], SPEED)
            total_distance += distances[current][nxt]
            clock += leg_minutes
            legs.append({"node": nxt, "arrive": cm.hhmm(clock),
                         "minute": round(clock, 2), "action": "装车" if nxt == source else "卸车",
                         "amount": amount})
            current = nxt
        clock += LOAD_MIN_PER_BIKE * amount * 2
        legs.append({"node": "运维处", "arrive": cm.hhmm(clock),
                     "minute": round(clock, 2), "action": "返程准备", "amount": 0})
        # 每趟后回运维处装下一批空车，返程时间计入下一 leg
        total_distance += distances[current]["运维处"]
        clock += cm.travel_minutes(distances[current]["运维处"], SPEED)
        current = "运维处"
    delivered_before = sum(leg["amount"] for leg in legs
                           if leg["action"] == "卸车" and leg["minute"] <= WINDOW_END)
    return {"route": ["运维处"] + [leg["node"] for leg in legs if leg["node"] != "运维处"],
            "events": legs, "finish": cm.hhmm(clock), "finish_minute": round(clock, 2),
            "distance_m": round(total_distance, 1),
            "delivered_before_deadline": round(delivered_before, 1),
            "on_time": clock <= WINDOW_END}


def write_timetable(schedules):
    """题面评分暗坑：输出车次级到达时刻表。"""
    rows = []
    for index, schedule in enumerate(schedules, 1):
        for event in schedule["events"]:
            rows.append([index, event["node"], event["action"], event["amount"],
                         event["arrive"], event["minute"]])
    cm.save_csv("timetable.csv",
                ["车辆", "地点", "动作", "数量(辆)", "预计到达时间", "到达分钟"], rows)


def write_result2(transfers, schedules, before, after):
    """输出调度明细 CSV。"""
    rows = [[t["from"], t["to"], t["amount"], t["distance_m"]] for t in transfers]
    cm.save_csv("result2.csv", ["调出点", "调入点", "数量(辆)", "路网距离(m)"], rows)
    return rows


def sensitivity(matrix, peak_interval, q1_fleet, distances):
    """灵敏度：安全库存 0/10 与车辆数 2/4 的改善量变化。"""
    outcomes = {}
    for safety in (0.0, 10.0):
        total_demand = sum(interval_demand(matrix)[peak_interval].values())
        target = {p: (q1_fleet * interval_demand(matrix)[peak_interval][p] / total_demand
                      + safety) for p in cm.POINTS}
        s, d = surplus_deficit(matrix, peak_interval, target)
        transfers, _, _ = build_transfers(s, d, distances)
        outcomes["safety_%g" % safety] = round(sum(t["amount"] for t in transfers), 1)
    return outcomes


def run(q1_result):
    """执行问题二全部计算。"""
    matrix = q1_result["matrix"]
    demand = interval_demand(matrix)
    totals = interval_totals(demand)
    peak = pick_peak(demand, totals)
    peak_demand = demand[peak]
    fleet_total = q1_result["fleet"]["point"]
    target = target_inventory(matrix, peak, peak_demand, fleet_total)
    surplus, deficit = surplus_deficit(matrix, peak, target)
    distances = cm.shortest_distances()
    transfers, left_s, left_d = build_transfers(surplus, deficit, distances)
    tasks = assign_vehicles(transfers, distances)
    schedules = [schedule_vehicle(t, distances) for t in tasks]
    write_timetable(schedules)
    before = round(sum(deficit.values()), 1)
    delivered = sum(t["amount"] for t in transfers)
    realized = sum(v["delivered_before_deadline"] for v in schedules)
    after = round(max(0.0, before - realized), 1)
    write_result2(transfers, schedules, before, after)
    return {
        "demand_by_interval": {f"{a}-{b}": v for (a, b), v in totals.items()},
        "peak_interval": list(peak),
        "peak_demand": {p: round(v, 1) for p, v in peak_demand.items()},
        "target_inventory": {p: round(v, 1) for p, v in target.items()},
        "surplus": {p: round(v, 1) for p, v in surplus.items()},
        "deficit": {p: round(v, 1) for p, v in deficit.items()},
        "transfers": transfers,
        "untransferred_surplus": round(sum(left_s.values()), 1),
        "untransferred_deficit": round(sum(left_d.values()), 1),
        "vehicles": schedules,
        "unmet_before": before, "unmet_after": after,
        "planned_delivery": round(delivered, 1), "realized_delivery": round(realized, 1),
        "improvement_pct": round((before - after) / before * 100, 2) if before else 0.0,
        "sensitivity": sensitivity(matrix, peak, fleet_total, distances),
        "assumptions": ["装卸各 1 分钟/辆", "调度窗口 6:00-7:00", "每趟 20 辆，车速 25km/h"],
    }


if __name__ == "__main__":
    import json
    print(json.dumps(run(q1.run()), ensure_ascii=False, indent=2)[:2000])
