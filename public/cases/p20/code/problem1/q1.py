# -*- coding: utf-8 -*-
"""问题一：设计分批算法，把当日订单分成尽量少的批次。

    python q1.py         → result1.csv
    python q1.py all     → result1/2/3.csv + timetable.csv + results.json

——————————————————————————————————————————————
模型（题面第 2 页·问题一）
  决策：订单 o 到批次 g 的划分 π: O -> G。
  约束：∀g，|∪_{o∈π^-1(g)} items(o)| ≤ N = 200；每单恰属一批。
  目标：min |G|（批次数最少，转运次数随之最少）。

为什么不是简单装箱
  一个批次占的"槽位"是货品种类的并集，不是订单尺寸之和。两个订单若共用
  大量货品，放一起几乎不增加占用；因此 best-fit 用位集并集的 bit_count 度量，
  贪心按品类数降序（FFD 思想）能显著减少批次。

算法三段
  ① 多起点 GRASP：24 个扰动订单序列做 best-fit
  ② 局部回填：尝试把小批订单塞进其它批，整批清空即减一批
  ③ 严谨下界：冲突图贪心团（并集 > 200 的两单必不同批）

不宣称全局最优：给出可复核的上界解与下界，两者差即已知最优间隙。
——————————————————————————————————————————————
"""
import json
import os
import sys
import time

import common as C


def solve(P, log=print):
    """返回 (batches, history, lower_bound, clique)。"""
    lb, clique = C.lower_bound_clique(P)
    log("  冲突图贪心团下界 = %d 批（团内 %d 单两两不可同批）"
        % (lb, len(clique)))
    batches, history = C.build_batches(P, log=log)
    return batches, history, lb, clique


def main():
    print("读取附件数据 ...")
    P = C.load_problem()
    C.describe(P)
    print("\n===== 问题一 设计分批算法 =====")
    batches, history, lb, clique = solve(P)
    rows = [dict(OrderNo=o, GroupNo=b["gid"])
            for b in batches for o in b["orders"]]
    path = C.write_csv("result1.csv", ["OrderNo", "GroupNo"], rows)
    print("已写出 %s（%d 条订单，%d 批）" % (path, len(rows), len(batches)))
    return P, batches, history, lb, clique


def run_all():
    import q2
    import q3

    t0 = time.time()
    print("读取附件数据 ...")
    P = C.load_problem()
    basic = C.describe(P)

    print("\n===== 问题一 设计分批算法 =====")
    batches, history, lb, clique = solve(P)
    n_batch = len(batches)
    sizes = C.batch_sizes(batches)

    print("\n===== 问题二 优化货品摆放位置 =====")
    shelf_map, batch_dist, q2_lb = q2.solve(P, batches)

    print("\n===== 问题三 指派分拣任务 =====")
    scheds, q3_total_span, q3_spread = q3.solve(P, batches, shelf_map)

    # ---- result1.csv ----
    rows1 = [dict(OrderNo=o, GroupNo=b["gid"])
             for b in batches for o in b["orders"]]
    C.write_csv("result1.csv", ["OrderNo", "GroupNo"], rows1)
    # ---- result2.csv ----
    rows2 = []
    for b in batches:
        smap = shelf_map[b["gid"]]
        for it in sorted(smap):
            rows2.append(dict(ItemNo=it, GroupNo=b["gid"], ShelfNo=smap[it]))
    C.write_csv("result2.csv", ["ItemNo", "GroupNo", "ShelfNo"], rows2)
    # ---- result3.csv ----
    rows3 = []
    for gid in sorted(scheds):
        for d in scheds[gid]["detail"]:
            for ti, o in enumerate(d["seq"], 1):
                rows3.append(dict(OrderNo=o, GroupNo=gid,
                                  WorkerNo=d["worker"], TaskNo=ti))
    C.write_csv("result3.csv", ["OrderNo", "GroupNo", "WorkerNo", "TaskNo"], rows3)

    # ---- timetable.csv：每名分拣工的逐单路程时间线（速度=1，距离=时间）----
    rows_t = []
    for gid in sorted(scheds):
        for d in scheds[gid]["detail"]:
            cum = 0.0
            for leg in d["legs"]:
                cum += leg["step"]
                rows_t.append(dict(GroupNo=gid, WorkerNo=d["worker"],
                                   OrderNo=leg["order"],
                                   ShelfFrom=leg["a"], ShelfTo=leg["b"],
                                   LegDistance=leg["step"],
                                   CumDistance=round(cum, 2),
                                   ArriveTime=round(cum, 2)))
    C.write_csv("timetable.csv",
                ["GroupNo", "WorkerNo", "OrderNo", "ShelfFrom", "ShelfTo",
                 "LegDistance", "CumDistance", "ArriveTime"], rows_t)

    per_batch = []
    for b in batches:
        g = b["gid"]
        per_batch.append(dict(
            group=g, n_orders=len(b["orders"]),
            n_items=len(shelf_map[g]),
            pick_distance=batch_dist[g],
            makespan=round(scheds[g]["makespan"], 2),
            worker_spread=round(scheds[g]["spread"], 2),
        ))
    results = dict(
        problem1=dict(
            summary=dict(batches=n_batch, lower_bound=lb,
                         gap=n_batch - lb,
                         max_orders=max(sizes), min_orders=min(sizes),
                         mean_orders=round(sum(sizes) / len(sizes), 2)),
            stages=history,
            lower_bound_clique=clique,
            batch_sizes=[dict(group=p["group"], n_orders=p["n_orders"],
                              n_items=p["n_items"]) for p in per_batch],
        ),
        problem2=dict(
            summary=dict(total_pick_distance=round(sum(batch_dist.values()), 2),
                         lower_bound=q2_lb,
                         gap=round(sum(batch_dist.values()) - q2_lb, 2),
                         n_batches=len(batches)),
            per_batch=[dict(group=p["group"], pick_distance=p["pick_distance"],
                            n_items=p["n_items"]) for p in per_batch],
        ),
        problem3=dict(
            summary=dict(total_span=round(q3_total_span, 2),
                         mean_spread=round(q3_spread, 2),
                         workers=C.WORKERS,
                         n_assignments=len(rows3)),
            per_batch=[dict(group=p["group"], makespan=p["makespan"],
                            worker_spread=p["worker_spread"]) for p in per_batch],
        ),
        meta=dict(
            runtime_s=round(time.time() - t0, 1),
            n_orders=P["n_orders"], n_items=P["n_items"],
            n_incidences=basic["incidences"],
            shelf_n=C.SHELF_N, workers=C.WORKERS,
            seed=C.SEED, grasp_starts=C.GRASP_STARTS,
            criterion=("Q1 min 批次数（每批品类并集 ≤ 200）；"
                       "Q2 min Σ订单拣选距离；Q3 min 完工路程 + 0.6×工人路程极差"),
            assumption=("货架等距直线、相邻距 1；经过某货品货架至少一次即拣到；"
                        "同速、忽略取货/切换/休息时间；批次间顺序执行，批内工人并行"),
            method="GRASP best-fit + 局部回填；共现 BFS + 2-opt；LPT + relocate/swap",
        ),
    )
    C.write_json("results.json", results)
    print("\n完成：problem1 %d 批（下界 %d）· problem2 拣选距离 %d · "
          "problem3 总完工路程 %.1f" % (n_batch, lb, sum(batch_dist.values()), q3_total_span))
    print("结果目录 %s，总耗时 %.1f s" % (C.RESULT_DIR, time.time() - t0))
    return results


if __name__ == '__main__':
    if len(sys.argv) > 1 and sys.argv[1].lower() in ('all', '-a', '--all'):
        run_all()
    else:
        main()
