# -*- coding: utf-8 -*-
"""问题三：把每批订单指派给 5 名分拣工并排定各自任务顺序。

    python q3.py        → 在 q1/q2 结果上独立重算 result3.csv + timetable.csv
（主入口 q1.py all 会调用本模块的 solve，不重复写盘）

——————————————————————————————————————————————
模型（题面第 2-3 页·问题三，假设 1-8）
  每名工人从 1 号货架同时出发，按任务单顺序做自己那几个订单，做完回 1 号货架。
  一个订单的货品在货架 [a,b] 上，从当前位置 cur 出发一次走过区间即可全拣到：
    step = (b-a) + min(|cur-a|, |cur-b|)
  新位置是离 cur 更近的那一端（走过去再折回另一端），这是直线上的最短覆盖路径。
  工人路程 D_w 与时间成正比（同速）。目标：min 完工时间 = min_w max D_w，
  且 D_w 尽量均衡（题面原话「尽快完成，且运动距离尽可能均衡」）。

多目标处理
  用 J = max(D_w) + 0.6×(max D_w - min D_w) 作标量化，主项压完工时间，
  次项压不均衡。系数 0.6 体现「尽快」优先于「均衡」，是可解释的权衡。

算法
  ① LPT 思路：订单按区间跨度降序，插入当前路程增量最小的工人
  ② 邻域搜索：relocate（换工人）+ swap（交换两工人任务），直到 J 不降
  ③ 每批独立求解（批次间顺序执行，批内 5 人并行）

验算口径
  独立用 result2 的货架号 + result3 的指派，按同一距离公式重算 D_w，
  与 results.json 的 makespan 对照；并核对每单恰出现一次、任务序号连续。
——————————————————————————————————————————————
"""
import random

import common as C
import q1 as Q1
import q2 as Q2


def solve(P, batches, shelf_map, log=print):
    """返回 (scheds, total_span, mean_spread)。"""
    scheds = {}
    spans, spreads = [], []
    for b in batches:
        g = b["gid"]
        rnd = random.Random(C.SEED + g)
        r = C.schedule_batch(P, b, shelf_map[g], workers=C.WORKERS, rnd=rnd)
        scheds[g] = r
        spans.append(r["makespan"])
        spreads.append(r["spread"])
    total_span = sum(spans)
    mean_spread = sum(spreads) / len(spreads)
    log("  指派：%d 批 × %d 人，总完工路程 %.1f，平均工人路程极差 %.1f"
        % (len(batches), C.WORKERS, total_span, mean_spread))
    return scheds, total_span, mean_spread


def main():
    print("读取附件数据 ...")
    P = C.load_problem()
    C.describe(P)
    print("\n===== 问题一/二 前置结果 =====")
    batches, _, _, _ = Q1.solve(P)
    shelf_map, _, _ = Q2.solve(P, batches)
    print("\n===== 问题三 指派分拣任务 =====")
    scheds, span, spread = solve(P, batches, shelf_map)

    rows3 = []
    for gid in sorted(scheds):
        for d in scheds[gid]["detail"]:
            for ti, o in enumerate(d["seq"], 1):
                rows3.append(dict(OrderNo=o, GroupNo=gid,
                                  WorkerNo=d["worker"], TaskNo=ti))
    C.write_csv("result3.csv", ["OrderNo", "GroupNo", "WorkerNo", "TaskNo"], rows3)

    rows_t = []
    for gid in sorted(scheds):
        for d in scheds[gid]["detail"]:
            cum = 0.0
            for leg in d["legs"]:
                cum += leg["step"]
                rows_t.append(dict(GroupNo=gid, WorkerNo=d["worker"],
                                   OrderNo=leg["order"], ShelfFrom=leg["a"],
                                   ShelfTo=leg["b"], LegDistance=leg["step"],
                                   CumDistance=round(cum, 2), ArriveTime=round(cum, 2)))
    C.write_csv("timetable.csv",
                ["GroupNo", "WorkerNo", "OrderNo", "ShelfFrom", "ShelfTo",
                 "LegDistance", "CumDistance", "ArriveTime"], rows_t)
    print("已写出 result3.csv（%d 条指派）与 timetable.csv（%d 条时间线）"
          % (len(rows3), len(rows_t)))
    return scheds


if __name__ == '__main__':
    main()
