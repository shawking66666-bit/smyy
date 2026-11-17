# -*- coding: utf-8 -*-
"""
code4_p4.py —— 问题4：含定向干扰源的机器狗自动定位清除策略
============================================================================
题目：目标区域中既有全向源又有定向源，总数 10–16（具体未知）；定向源个数与定向方向
也未知。其余条件同问题3。要求在所有源被清除前提下时间越短越好，并演练检验。

与问题3 的差异（guide c4）
-----------------------------------------------------------------
定向源只朝 ±90°（共 180°）扇区辐射，因此多了一条“方向约束”：检测点 S 要听到源 G，
必须同时满足
      距离：|SG| ≤ 有效接收半径(1000~1500m)
      方向：|angle(从 S 指向 G) − θ| ≤ 90°      （θ 为源定向方向，对机器狗未知）
由于 θ 未知，仅按距离布点的圆形覆盖会被“朝向”击穿——某检测点虽在距离内，但若落在源
辐射扇区之外，返回 no_signal。判据升级为“方向鲁棒覆盖”：

      方向鲁棒覆盖 ⇔ 对区域内任意点 p、任意辐射方向 θ，都存在检测点 S 同时满足
                      距离 ≤ R_max 且 方向约束成立
                   等价于：从 p 望出去能覆盖完整的 360° 方位。

最省构造：成对镜像测点 + 网格。本文件用“网格 + 边界外扩”得到方向鲁棒网络，并对
网格采样验证覆盖（bc.direction_robust_cover_ok）。

策略（复用问题3 的发现—定位—清除骨架，guide c4）
-----------------------------------------------------------------
1) 检测：用方向鲁棒网络（网格点）逐频道扫描。定向源只在其扇区内的检测点返回 direction，
   扇区外返回 no_signal（仍为有效信息，跳过即可）；全向源与问题3 相同。
2) 定位：对每个拿到 ≥2 条 direction 读数的频道，用误差楔形交集求 MEC 圆心(估计)与
   半径 R（与问题3 完全相同，因示向度本身与源是否定向无关）。R≤20m 即清除。
3) 清除 / 核销 / 时间预算：同问题3。
4) 由于定向源可能被较少检测点听到，网络需更密；本文件在 capability 模式下放宽时限以
   观察算法上限，并报告真实 1200s 时限下的表现（同问题3 的覆盖—时限权衡）。

说明：用 code3.robot_run 复用同一套定位清除引擎，仅更换为方向鲁棒网络；离线演练用
code1.LocalArena（directional_ratio>0）。正式测试改 HttpClient 对接官方模拟器。

运行：python code4_p4.py
"""

import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import code1_data_clean as bc
import code3_p3 as p3  # 复用 localize / refine_point / tsp_order / robot_run 引擎


# ---------------------------------------------------------------------------
# 方向鲁棒检测网络：网格 + 边界外扩（成对镜像 + 网格的等价格式）
# ---------------------------------------------------------------------------
def direction_robust_network(spacing=1000.0, half_range=1500.0, arena_radius=None):
    """
    在 [-half_range, half_range] 的网格上布置检测点（间距 spacing）。
    对区域内任意 p，其 4 个最近网格点分处四象限 → 各自能覆盖的 180° 弧并集为整圆
    （方向鲁棒）；同时网格覆盖半径 spacing/√2 保证距离可达（≤1000）。
    half_range 取 1500（>arena_radius）以覆盖区域边缘源的象限邻居。
    """
    arena_radius = arena_radius or bc.PARAMS["arena_radius"]
    n = int(round(half_range / spacing))
    pts = []
    for i in range(-n, n + 1):
        for j in range(-n, n + 1):
            pts.append((i * spacing, j * spacing))
    return pts


def verify_direction_robust(network, arena_radius=None, R_max=1500.0, dir_half=90.0):
    """采样验证方向鲁棒覆盖（code1.direction_robust_cover_ok）。"""
    arena_radius = arena_radius or bc.PARAMS["arena_radius"]
    ok, fails = bc.direction_robust_cover_ok(network, arena_radius, R_max, dir_half)
    return ok, fails


# ---------------------------------------------------------------------------
# 演练与统计
# ---------------------------------------------------------------------------
def _demo(n_runs=8, seed_base=300, spacing=1000.0, half_range=1500.0,
          directional_ratio=0.5, time_budget=6000.0, mode="capability"):
    print("=" * 70)
    print(f"问题4 离线演练（{n_runs} 局，混向源，定向占比≈{directional_ratio}，"
          f"方向鲁棒网格 spacing={spacing}m）")
    print(f"  模式={mode}  时间预算={time_budget:.0f}s")
    print("=" * 70)
    net = direction_robust_network(spacing=spacing, half_range=half_range)
    print(f"检测网络点数 = {len(net)}")
    ok, fails = verify_direction_robust(net, R_max=bc.PARAMS["src_eff_radius_max"])
    print(f"方向鲁棒覆盖校验：ok={ok}（失败采样点 {fails}）")
    # 同时报告距离覆盖
    gap, _ = bc.coverage_max_gap(net, bc.PARAMS["arena_radius"],
                                 bc.PARAMS["src_eff_radius_min"])
    print(f"距离覆盖最大间隙 = {gap:.1f}m ≤ 1000m? {gap <= 1000.0 + 1e-6}")

    ratios, avgs, vts = [], [], []
    for i in range(n_runs):
        seed = seed_base + i
        arena = bc.LocalArena(seed=seed, n_sources=None,
                             directional_ratio=directional_ratio)
        client = bc.LocalClient(arena)
        st = p3.robot_run(arena, client, network=net, time_budget=time_budget)
        ratios.append(st["ratio"])
        avgs.append(st["avg_clear_time"])
        vts.append(st["total_virtual_time"])
        print(f"  局{i + 1} (真值{st['total']}源, 定向{arena.true_dir}/全向{arena.true_omni}): "
              f"清除 {st['cleared']}  比例 {st['ratio'] * 100:5.1f}%  "
              f"平均清除 {st['avg_clear_time']:6.1f}s  总虚拟 {st['total_virtual_time']:7.0f}s")
    print("-" * 70)
    print(f"平均清除比例 = {sum(ratios) / len(ratios) * 100:.1f}%")
    print(f"平均定位清除时间（均值） = {sum(avgs) / len(avgs):.1f}s")
    print(f"平均总虚拟时间 = {sum(vts) / len(vts):.0f}s")
    print("注：capability 模式放宽时限观察算法上限；真实 1200s 时限下表现受覆盖—时限权衡限制"
          "（同问题3，路径优化可进一步提升，见 guide c6 局限）。")


if __name__ == "__main__":
    _demo(n_runs=8, seed_base=300, spacing=1000.0, half_range=1500.0,
          directional_ratio=0.5, time_budget=20000.0, mode="capability")
