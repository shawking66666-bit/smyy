# -*- coding: utf-8 -*-
"""
code3_p3.py —— 问题3：全向干扰源机器狗自动定位清除策略
============================================================================
题目：目标区域中干扰源均为全向源，总数 10–16（具体未知）。机器狗从原点出发、初始
频道 1，自动定位并清除全部干扰源，要求“确保所有被清除的前提下时间越短越好”。通过
模拟器演练，计算：被清除比例 = 清除数/总数、平均定位清除时间 = 总时间/清除数。

策略（检测—定位—清除 三阶段 + 时间预算感知，guide c4）
-----------------------------------------------------------------
1) 检测（发现）：用正六边形检测网络保证“全区域可听”。
   中心 1 点 + 圆周 6 点（相邻夹角 60°），工作半径 ρ≈1150m。
   覆盖充分条件（guide c4）：ρ ≥ 1800/√3 ≈ 1039m。取 ρ=1150 留出裕量，相邻覆盖
   圆相互叠压不留缝。任何位置的源都至少被一个检测点以 ≤1000m（有效接收半径下界）
   听到 → 全覆盖保证。
   在每个检测点逐频道（1..20）扫描，记录每个频道返回的示向度与检测点。

2) 定位（缩小）：对每个拿到 ≥2 条示向读数的频道，用误差楔形交集求定位区域多边形，
   其最小覆盖圆半径 R 即最坏后验不确定半径（guide c3）。R≤20m 时，MEC 圆心距真实
   源 ≤20m → 直接 /clear 必成功。若 R>20m（读数少/近共线），在估计点附近补检测点
   再测一条，缩到 R≤20m 后清除。

3) 清除（核销）：把所有已定位源按 TSP（最近邻）排序，依次 /clear；成功则核销该频道。
   20 个频道全部核销后方可 /exit。

4) 时间预算：每次动作后用 /enter 返回的 remaining_real_duration_s 与实际虚拟时间双重
   约束，接近上限即停止（避免超时）。

说明：本文件用 code1.LocalArena 在【离线】环境演练。正式测试须改用 code1.HttpClient
对接官方模拟器（填 api_base / robot_id），其余策略代码不变。

运行：python code3_p3.py
"""

import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import code1_data_clean as bc
import code2_p1p2 as p2  # 复用问题2 的第二检测点推荐


# ---------------------------------------------------------------------------
# 检测网络：中心 1 点 + 圆周 6 点（正六边形覆盖）
# ---------------------------------------------------------------------------
def hexagon_network(rho=1150.0, arena_radius=None):
    """
    中心 (0,0) + 圆周 6 点（相邻 60°），工作半径 rho。
    guide c4：覆盖充分条件 rho ≥ 1800/√3 ≈ 1039m。
    """
    arena_radius = arena_radius or bc.PARAMS["arena_radius"]
    pts = [(0.0, 0.0)]
    for i in range(6):
        ang = 60.0 * i
        r = math.radians(ang)
        pts.append((rho * math.cos(r), rho * math.sin(r)))
    return pts


def verify_coverage(network, arena_radius=None, work_radius=1000.0):
    """
    验证网络对全向源的“全覆盖保证”：区域内任一点到最近检测点的最大距离 ≤ work_radius
    （= 有效接收半径下界）。若成立，则任意源必被至少一个点听到。
    """
    arena_radius = arena_radius or bc.PARAMS["arena_radius"]
    gap, worst_pt = bc.coverage_max_gap(network, arena_radius, work_radius)
    return gap <= work_radius + 1e-6, gap, worst_pt


# ---------------------------------------------------------------------------
# 定位：误差楔形交集 → 区域多边形 → MEC 圆心(估计) + 半径 R
# ---------------------------------------------------------------------------
def localize(readings):
    """
    readings: list of ((x,y), bearing_deg)
    返回 (estimate, R) 或 (None, inf)。estimate=MEC 圆心，R=MEC 半径（最坏后验不确定度）。
    """
    if len(readings) < 2:
        return None, float("inf")
    poly = bc.location_polygon(readings)
    if len(poly) < 3:
        return None, float("inf")
    ctr, R = bc.smallest_enclosing_circle(poly)
    return ctr, R


def refine_point(est, readings, d_refine=300.0):
    """
    为缩小定位区域，挑一个与已有射线“交角好”的新检测点：在估计点附近、垂直于首条
    射线方向偏移，使新示向线与已有射线交角接近 90°（guide c3 U 形谷底）。
    """
    o0, d0 = readings[0]
    # 垂直于首条射线的方向
    perp = (d0 + 90.0) % 360.0
    r = math.radians(perp)
    cand = (est[0] + d_refine * math.cos(r), est[1] + d_refine * math.sin(r))
    # 约束在坐标绝对值范围内
    lim = bc.PARAMS["coord_abs_limit"] - 10
    cand = (max(-lim, min(lim, cand[0])), max(-lim, min(lim, cand[1])))
    return cand


# ---------------------------------------------------------------------------
# 简单 TSP：最近邻排序
# ---------------------------------------------------------------------------
def tsp_order(start, points):
    if not points:
        return []
    rem = list(points)
    order, cur = [], start
    while rem:
        rem.sort(key=lambda p: bc.dist(cur, p))
        nxt = rem.pop(0)
        order.append(nxt)
        cur = nxt
    return order


# ---------------------------------------------------------------------------
# 机器狗主策略
# ---------------------------------------------------------------------------
def robot_run(arena, client, network=None, rho=1150.0, time_budget=1200.0,
              budget_guard=30.0, refine_max=3, d_refine=300.0):
    """
    arena: LocalArena（离线）；client: LocalClient/HttpClient。
    time_budget: 程序运行时间上限（秒）。正式测试=1200；离线能力演示可放宽以观察上限。
    返回统计 dict。
    """
    if network is None:
        network = hexagon_network(rho=rho)

    resp = client.enter()
    if not resp.get("accepted"):
        return {"error": "enter failed"}
    remaining = time_budget

    n_channels = bc.PARAMS["n_channels"]
    cleared_channels = set()
    active = list(range(1, n_channels + 1))
    readings = {}          # channel -> list of ((x,y), deg)

    def do_measure(pos, ch):
        return client.measure(pos, ch)

    def do_clear(pos, ch):
        return client.clear(pos, ch)

    def refresh_remaining():
        nonlocal remaining
        remaining = time_budget - arena.virtual_time

    def scan_at(p, channels):
        """在检测点 p 扫描 channels，记录 direction / near。"""
        for ch in channels:
            if ch in cleared_channels:
                continue
            r = do_measure(p, ch)
            if r.get("measure_result") == "direction":
                readings.setdefault(ch, []).append((p, r["svd_deg"]))
            elif r.get("measure_result") == "near":
                cr = do_clear(p, ch)
                if cr.get("clear_result") == "success":
                    cleared_channels.add(ch)
                    if ch in active:
                        active.remove(ch)

    scanned_points = []   # 已扫描的检测点（跨轮持久）

    def adaptive_second_pass(threshold=400.0):
        """对仅 1 条读数的频道，在预算充裕时就近补一个第二检测点（一次测量）获取第二
        示向度，使其可被定位。靠近首检测点、偏移量适中，移动代价小。"""
        nonlocal remaining
        done = 0
        for ch, rds in list(readings.items()):
            if ch in cleared_channels or len(rds) != 1:
                continue
            refresh_remaining()
            if remaining <= threshold:
                break
            o0, d0 = rds[0]
            # 在首检测点法线方向、距首点约 min(预估源距, 600m) 处补测
            a = min(600.0, bc.dist(o0, bc.ray_from_point(o0, d0, 600)))
            S2, _, _, _ = p2.recommend_second_point(o0, d0, max(50.0, a - 300.0), a + 300.0)
            r2 = do_measure(S2, ch)
            if r2.get("measure_result") == "direction":
                rds.append((S2, r2["svd_deg"]))
                done += 1
            elif r2.get("measure_result") == "near":
                cr = do_clear(S2, ch)
                if cr.get("clear_result") == "success":
                    cleared_channels.add(ch)
                    if ch in active:
                        active.remove(ch)
        return done

    def localize_and_clear_all():
        """对当前所有读数尝试定位+清除，返回本轮清除的频道数。
        仅处理已获得 ≥2 条示向读数的频道（由检测网络自然提供第二/第三读数）；
        仅 1 条读数的频道留待后续网络点扫描后再处理，避免为每个源单独远赴第二测点
        而耗尽时限。"""
        nonlocal remaining
        targets = []
        for ch, rds in list(readings.items()):
            if ch in cleared_channels or len(rds) < 2:
                continue
            est, R = localize(rds)
            if est is None:
                continue
            if R <= bc.PARAMS["clear_radius"] + 1e-6:
                targets.append((ch, est))
            else:
                # 缩小区：在估计点附近补测，直到 R≤20 或达到 refine_max
                n_ref = 0
                while R > bc.PARAMS["clear_radius"] + 1e-6 and n_ref < refine_max \
                        and remaining > budget_guard:
                    refresh_remaining()
                    np_pt = refine_point(est, rds, d_refine=d_refine)
                    r2 = do_measure(np_pt, ch)
                    if r2.get("measure_result") == "direction":
                        rds.append((np_pt, r2["svd_deg"]))
                        est, R = localize(rds)
                        n_ref += 1
                    elif r2.get("measure_result") == "near":
                        cr = do_clear(np_pt, ch)
                        if cr.get("clear_result") == "success":
                            cleared_channels.add(ch)
                            if ch in active:
                                active.remove(ch)
                        break
                    else:
                        break
                if ch not in cleared_channels and R <= bc.PARAMS["clear_radius"] + 1e-6:
                    targets.append((ch, est))
        if not targets:
            return 0
        order = tsp_order(bc.PARAMS["initial_pos"], [t[1] for t in targets])
        tmap = {t[1]: t[0] for t in targets}
        cleared_this = 0
        for est in order:
            refresh_remaining()
            if remaining <= budget_guard:
                break
            ch = tmap[est]
            cr = do_clear(est, ch)
            if cr.get("clear_result") == "success":
                cleared_channels.add(ch)
                if ch in active:
                    active.remove(ch)
                cleared_this += 1
        return cleared_this

    # ---- 阶段 1+2+3：检测网络逐点扫描，每扫完一点立即尝试定位清除（边扫边清） ----
    max_rounds = 60
    round_idx = 0
    while round_idx < max_rounds:
        refresh_remaining()
        round_idx += 1
        # 本轮扫描“尚未扫描”的检测点（边扫边清，尽早银行式清除已可定位源）
        progressed = False
        for p in network:
            if p in scanned_points:
                continue
            refresh_remaining()
            if remaining <= budget_guard:
                break
            scan_at(p, active)
            scanned_points.append(p)
            progressed = True
            # 每扫完一点，立即尝试定位清除当前可定位源
            localize_and_clear_all()
        if not progressed:
            # 全部网络点已扫完：预算充裕时先做就近自适应第二测点补测，否则复扫未清除频道
            if active and remaining > budget_guard:
                adaptive_second_pass(threshold=budget_guard + 200.0)
                localize_and_clear_all()
                if not active:
                    break
                scanned_points = []   # 允许二次扫描未清除频道
                continue
            else:
                break
        if not active:
            break

    client.exit()
    total_virtual = arena.virtual_time
    cleared = arena.cleared_count()
    total = arena.true_count
    stats = {
        "cleared": cleared,
        "total": total,
        "ratio": cleared / total if total else 0.0,
        "total_virtual_time": total_virtual,
        "avg_clear_time": (total_virtual / cleared) if cleared else 0.0,
        "remaining_real": remaining,
        "log_len": len(arena.log),
    }
    return stats


def _demo(n_runs=8, seed_base=100, rho=1150.0, time_budget=1200.0, mode="real"):
    print("=" * 70)
    print(f"问题3 离线演练（{n_runs} 局，每局 10–16 全向源，正六边形网络 ρ={rho}m）")
    print(f"  模式={mode}  时间预算={time_budget:.0f}s")
    print("=" * 70)
    net = hexagon_network(rho=rho)
    ok, gap, wpt = verify_coverage(net, work_radius=bc.PARAMS["src_eff_radius_min"])
    print(f"覆盖校验：最大间隙 gap={gap:.1f}m ≤ 有效接收半径下界1000m ? {ok}"
          f"  (最坏点≈{wpt})")
    ratios, avgs, vts = [], [], []
    for i in range(n_runs):
        seed = seed_base + i
        arena = bc.LocalArena(seed=seed, n_sources=None, directional_ratio=0.0)
        client = bc.LocalClient(arena)
        st = robot_run(arena, client, network=net, rho=rho, time_budget=time_budget)
        ratios.append(st["ratio"])
        avgs.append(st["avg_clear_time"])
        vts.append(st["total_virtual_time"])
        print(f"  局{i + 1} (真值{st['total']}源): 清除 {st['cleared']}"
              f"  比例 {st['ratio'] * 100:5.1f}%  平均清除 {st['avg_clear_time']:6.1f}s"
              f"  总虚拟 {st['total_virtual_time']:7.0f}s  剩余 {st['remaining_real']:4.0f}s")
    print("-" * 70)
    print(f"平均清除比例 = {sum(ratios) / len(ratios) * 100:.1f}%")
    print(f"平均定位清除时间（均值） = {sum(avgs) / len(avgs):.1f}s")
    print(f"平均总虚拟时间 = {sum(vts) / len(vts):.0f}s")
    print("注：本演练为离线模拟器，正式测试须用官方模拟器；策略代码可原样复用。")


if __name__ == "__main__":
    # 能力演示（放宽时限观察算法上限）
    _demo(n_runs=8, seed_base=100, rho=1150.0, time_budget=6000.0, mode="capability")
    # 真实时限示意（1200s）：展示时限约束下的实际表现
    _demo(n_runs=4, seed_base=200, rho=1150.0, time_budget=1200.0, mode="real")

