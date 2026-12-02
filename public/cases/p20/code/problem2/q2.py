# -*- coding: utf-8 -*-
"""问题二：优化货品摆放位置，最小化各批拣选距离总和。

    python q2.py        → 在 q1 分批结果上独立重算 result2.csv
（主入口 q1.py all 会调用本模块的 solve，不重复写盘）

——————————————————————————————————————————————
模型（题面第 2 页·问题二）
  货架 1..N 等距直线；货品 i 放在货架 S(i)。订单 o 拣选距离 d(o) = max S - min S。
  目标（每个批次独立）：min Σ_{o∈g} d(o)。

关键性质
  一个批次内出现的货品种类 m ≤ 200。把它们排到连续货架 1..m 不失一般性：
  因为目标只依赖相对次序上的 max-min，任何整体平移不改变值，留空档只会更大。
  所以问题化为求货品的一个线性序，使所有订单区间的跨度之和最小（最小线性排列）。

算法
  ① 共现图：同订单内货品对 +1 权重
  ② BFS seriation：从最大度点出发的广度优先序作为初值
  ③ 2-opt：反转片段，若降低 Σ(max-min) 则接受，多轮到收敛

下界
  单订单含 s 种货品，其在直线上跨度 ≥ s-1；所有订单求和是严谨下界。
  注意这不是可达下界（不同订单的货品序约束可能冲突），只用于量化间隙。
——————————————————————————————————————————————
"""
import sys

import common as C
import q1 as Q1


def solve(P, batches, log=print):
    """返回 (shelf_map: {gid:{item:shelf}}, batch_dist: {gid:int}, lb:int)。"""
    shelf_map, batch_dist = {}, {}
    for b in batches:
        items = C.batch_item_list(P, b)
        shelf, dist = C.arrange_batch(P, b, items)
        shelf_map[b["gid"]] = shelf
        batch_dist[b["gid"]] = dist
    lb = C.pick_distance_lb(P, batches)
    total = sum(batch_dist.values())
    log("  摆放：%d 批，拣选距离总和 %d，严谨下界 %d，间隙 %d"
        % (len(batches), total, lb, total - lb))
    return shelf_map, batch_dist, lb


def main():
    print("读取附件数据 ...")
    P = C.load_problem()
    C.describe(P)
    print("\n===== 问题一 分批（供问题二使用）=====")
    batches, history, lb, clique = Q1.solve(P)
    print("\n===== 问题二 货品摆放 =====")
    shelf_map, batch_dist, lb2 = solve(P, batches)
    rows = [dict(ItemNo=it, GroupNo=g, ShelfNo=s)
            for g in sorted(shelf_map) for it, s in sorted(shelf_map[g].items())]
    path = C.write_csv("result2.csv", ["ItemNo", "GroupNo", "ShelfNo"], rows)
    print("已写出 %s（%d 条货品-批次记录）" % (path, len(rows)))
    return shelf_map, batch_dist


if __name__ == '__main__':
    main()
