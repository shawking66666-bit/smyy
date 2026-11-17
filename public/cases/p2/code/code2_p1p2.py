# -*- coding: utf-8 -*-
"""
code2_p1p2.py —— 问题1 与 问题2
============================================================================
本文件实现题面“问题1 / 问题2”的算法，思路严格遵循实训指导书（guide）的三条主线：
  · ±1° 是“有界误差”而非随机误差 → 定位结果是确定性集合，判定用“必然/不可能”；
  · 能否一次清除取决于最小覆盖圆半径 R（≤20m）而非直径 D；
  · 问题2 用“强保证口径”选第二检测点：对定位区域 A 内任意真实位置都成立。

问题1：交会定位区域直径与覆盖判定
  · 每个检测点 Si 处示向度 θi 含 ±1° 误差 → 真实方位 ∈ [θi-1°, θi+1°]。
    该约束 = 点 G 落在以 Si 为顶点、张角 2° 的两条边界射线之间（两半平面交）。
    所有检测点半平面的交集 = 凸多边形“定位区域”。
  · 直径 D = 凸多边形顶点两两最大距离。
  · 覆盖判定（关键修正，guide c3）：
      最小覆盖圆（MEC）半径 R 才是“能否一次清除”的判据（R≤20m）。
      一般地“以 D 为直径的圆”（半径 D/2）【不一定】覆盖任意点集
      （Jung 定理只保证存在直径 2D/√3 的圆必覆盖；正三角形时 MEC 直径=2D/√3>D）。
      但本题的交会区域是细长楔形、形状退化，MEC≈直径圆（R≈D/2），故能覆盖。
      本脚本直接算出 MEC 并比较 R 与 D/2，给出数值判据与形状说明。

问题2：第二检测点选择策略（强保证口径，guide c4）
  · 已知第一检测点 S1 与示向度 θ1。源可能落在扇形 A = {以 S1 为顶点、张角 2°、
    半径截断在有效接收半径 R_eff 内的扇形}。这是“定位区域 A”的强保证基础。
  · 可行域（强保证口径）：S2 必须能听到 A 内“任意”真实位置 →
        S_feasible = { S2 : max_{p∈A} dist(S2, p) ≤ R_eff }
    （即在乐观圆基础上再减去 A 的尺寸 r_A，guide 原话。）
  · 目标函数（对 A 内最坏真实位置都成立）：
        J(S2) = maxR(A|S2) + λ · dist(S1, S2)
    其中 maxR(A|S2) = 在 A 内取最坏真实位置 p 时的后验 MEC 半径
    （两示向楔形交的最小覆盖圆半径）。λ 权衡“定位精度”与“移动耗时”。
  · 离散化：以 S1 为中心、步长 50m 网格遍历 S2，逐点算 J，取最小者。
  · 同时给出闭合式可解释结论（垂足取 d 区间中点、L=半区间·tanφ_min）与交会角 U 形曲线。

运行：python code2_p1p2.py  （输出 问题1 演示 + 问题2 策略/候选区域/CSV）
"""

import csv
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import code1_data_clean as bc


# ===========================================================================
# 问题1：定位区域直径与覆盖判定
# ===========================================================================
def analyze_problem1(points_deg, label="case"):
    """
    points_deg: list of ((x,y), deg)  检测点 + 示向度（可含误差）
    返回 dict：poly, diameter, diam_pair, mec(center,radius), coverable_by_Dcircle
    """
    poly = bc.location_polygon(points_deg)
    if len(poly) < 3:
        return {"label": label, "poly": poly, "diameter": None,
                "coverable": None, "note": "无有界交集（检测点过少或矛盾）"}
    D, pair = bc.polygon_diameter(poly)
    ctr, R = bc.smallest_enclosing_circle(poly)
    # 以 D 为直径的圆（半径 D/2）能否覆盖 = 是否 R ≤ D/2（细长楔形时成立）
    coverable_by_Dcircle = (R <= D / 2.0 * (1.0 + 5e-3))
    # 显式检验：以直径两端点中点为圆心、半径 D/2 的特定圆能否覆盖
    mid = ((pair[0][0] + pair[1][0]) / 2, (pair[0][1] + pair[1][1]) / 2)
    specific_cover = all(bc.dist(mid, v) <= D / 2.0 + 1e-9 for v in poly)
    return {"label": label, "poly": poly, "diameter": D, "diam_pair": pair,
            "mec": (ctr, R), "coverable": coverable_by_Dcircle,
            "specific_cover": specific_cover, "jung_bound": D / math.sqrt(3)}


def _demo_p1():
    print("=" * 70)
    print("问题1 演示：真实源 G=(400,300)，三检测点 (0,0)/(900,0)/(0,900)")
    print("=" * 70)
    G = (400.0, 300.0)
    dets = [(0.0, 0.0), (900.0, 0.0), (0.0, 900.0)]
    true_b = lambda p: bc.bearing_from(G, p)

    # (a) 无误差
    r_exact = analyze_problem1([(p, true_b(p)) for p in dets], "无误差(2°)")
    print(f"\n[{r_exact['label']}] 顶点数={len(r_exact['poly'])}")
    print(f"  定位区域直径 D = {r_exact['diameter']:.3f} m")
    print(f"  最小覆盖圆半径 R = {r_exact['mec'][1]:.3f} m  "
          f"(Jung 上界 D/√3 = {r_exact['jung_bound']:.3f})")
    print(f"  真实源 G 在区域内? {_inside_poly(r_exact['poly'], G)}")
    print(f"  ⇒ 以 D 为直径的圆能覆盖区域? {r_exact['coverable']}（细长楔形：R≈D/2→成立）")

    # (b) 含 ±1° 误差
    import random
    rng = random.Random(7)
    pts_err = [(p, true_b(p) + rng.uniform(-1, 1)) for p in dets]
    r_err = analyze_problem1(pts_err, "含±1°误差")
    print(f"\n[{r_err['label']}] 顶点数={len(r_err['poly'])}")
    print(f"  定位区域直径 D = {r_err['diameter']:.3f} m")
    print(f"  最小覆盖圆半径 R = {r_err['mec'][1]:.3f} m  "
          f"(Jung 上界 D/√3 = {r_err['jung_bound']:.3f})")
    print(f"  D/2 = {r_err['diameter']/2:.3f} m  ⇒ R≤D/2? {r_err['coverable']}")

    # (c) 仅两检测点（题面图2 情形）
    r2 = analyze_problem1([(dets[0], true_b(dets[0])), (dets[1], true_b(dets[1]))],
                          "两检测点(无误差)")
    print(f"\n[{r2['label']}] 顶点数={len(r2['poly'])}  直径 D = {r2['diameter']:.3f} m")
    print(f"  ⇒ 以 D 为直径的圆能覆盖区域? {r2['coverable']}")
    print(f"  注：以直径两端中点为圆心的特定圆覆盖? {r2['specific_cover']}")

    print("\n" + "=" * 70)
    print("问题1 结论：")
    print("  · 一般地，以定位区域直径 D 为直径的圆【不一定】覆盖该区域")
    print("    （Jung 定理只保证存在直径 2D/√3 的圆必覆盖；正三角形 MEC 直径=2D/√3>D）。")
    print("  · 但本题交会区域为细长楔形、形状退化，MEC≈直径圆（R≈D/2），故能覆盖。")
    print("  · 真正的“一次清除”判据是最小覆盖圆半径 R ≤ 20m，与 D 无直接关系。")
    print("=" * 70)


def _inside_poly(poly, pt, eps=1e-6):
    n = len(poly)
    if n < 3:
        return False
    x, y = pt
    inside = False
    for i in range(n):
        x1, y1 = poly[i]
        x2, y2 = poly[(i + 1) % n]
        if abs((y2 - y1) * x - (x2 - x1) * y + x2 * y1 - y2 * x1) <= \
                eps * max(1.0, abs(x1) + abs(y1) + abs(x2) + abs(y2)):
            return True
        if ((y1 > y) != (y2 > y)):
            xint = x1 + (y - y1) * (x2 - x1) / (y2 - y1)
            if xint > x:
                inside = not inside
    return inside


# ===========================================================================
# 问题2：第二检测点选择（强保证口径）
# ===========================================================================
PHI_MIN = 30.0          # 交会角下限（低于此定位质量差）
PHI_TARGET = 60.0       # 推荐目标交会角（落在 60°–120° 稳健区间，guide c3）


def source_on_ray(S1, theta1, d):
    r = math.radians(theta1)
    return (S1[0] + d * math.cos(r), S1[1] + d * math.sin(r))


def intersection_angle_deg(S1, theta1, S2, d):
    """源 G 在 S1 沿 θ1 方向距 d 处时，两示向线在 G 处的交会角 φ（度）。"""
    G = source_on_ray(S1, theta1, d)
    v1 = (S1[0] - G[0], S1[1] - G[1])
    v2 = (S2[0] - G[0], S2[1] - G[1])
    dot = v1[0] * v2[0] + v1[1] * v2[1]
    n1, n2 = math.hypot(*v1), math.hypot(*v2)
    if n1 < 1e-9 or n2 < 1e-9:
        return None
    c = max(-1.0, min(1.0, dot / (n1 * n2)))
    return math.degrees(math.acos(c))


def recommend_second_point(S1, theta1, d_min, d_max, phi_min=PHI_MIN):
    """
    闭合式可解释结论（d 完全未知时最优）：垂足取 d 区间中点 a=(d_min+d_max)/2，
    L=(d_max−a)·tanφ_min。返回 (S2, L, a, 预计φ区间)。
    """
    r = math.radians(theta1)
    ux, uy = math.cos(r), math.sin(r)
    px, py = -uy, ux
    a = (d_min + d_max) / 2.0
    L = (d_max - a) * math.tan(math.radians(phi_min))
    foot = (S1[0] + a * ux, S1[1] + a * uy)
    S2 = (foot[0] + L * px, foot[1] + L * py)
    phi_at_mid = intersection_angle_deg(S1, theta1, S2, a)
    return S2, L, a, (phi_min, 180.0 - phi_min, phi_at_mid)


def recommend_with_prior(S1, theta1, d_prior, phi_min=PHI_MIN, L_max_factor=1.0):
    """若对 d 有先验 d_prior：垂足取 a=d_prior，L 取使 φ 在 a 附近良好的小值。"""
    r = math.radians(theta1)
    ux, uy = math.cos(r), math.sin(r)
    px, py = -uy, ux
    L = L_max_factor * d_prior * math.tan(math.radians(phi_min))
    foot = (S1[0] + d_prior * ux, S1[1] + d_prior * uy)
    return (foot[0] + L * px, foot[1] + L * py), L


def _worst_posterior_R(S1, theta1, S2, A_samples):
    """
    对 A 内最坏真实位置 p，计算后验 MEC 半径 maxR(A|S2)。
    A_samples: 定位区域 A 的采样点（源可能位置）。
    """
    worst = 0.0
    for p in A_samples:
        theta2 = bc.bearing_from(p, S2)   # 从 S2 看向真实源 p 的示向度
        R = bc.posterior_mec_radius([(S1, theta1), (S2, theta2)])
        if R > worst:
            worst = R
    return worst


def optimize_second_point(S1, theta1, R_eff, d_min=0.0, d_max=None,
                          step=50.0, lam=0.05, arena_radius=None):
    """
    强保证口径下的网格优化（guide c4）：
      A = 扇形(以 S1 为顶点, θ1±1°, 截断于 R_eff)
      S_feasible = { S2 : max_{p∈A} dist(S2,p) ≤ R_eff }   # 能听到 A 内任意位置
      J(S2) = maxR(A|S2) + λ·dist(S1,S2)                    # 最坏后验半径 + 移动惩罚
    返回 (best_S2, best_J, feasible_points, all_scored)。
    """
    arena_radius = arena_radius or bc.PARAMS["arena_radius"]
    if d_max is None:
        d_max = R_eff
    A = bc.sector_region(S1, theta1, R_eff)
    A_samples = bc.polygon_boundary_samples(A, per_edge=20)

    span = R_eff + 200.0
    xs = [S1[0] + i * step for i in range(-int(span / step), int(span / step) + 1)]
    ys = [S1[1] + j * step for j in range(-int(span / step), int(span / step) + 1)]

    feasible = []
    scored = []
    best_S2, best_J = None, float("inf")
    for x in xs:
        for y in ys:
            S2 = (x, y)
            if bc.dist(S1, S2) < 1e-6:
                continue
            # 强保证：S2 须能听到 A 内任意真实位置
            if bc.max_dist_to_region(S2, A_samples) > R_eff + 1e-6:
                continue
            Rpost = _worst_posterior_R(S1, theta1, S2, A_samples)
            J = Rpost + lam * bc.dist(S1, S2)
            feasible.append(S2)
            scored.append((S2, Rpost, bc.dist(S1, S2), J))
            if J < best_J:
                best_J, best_S2 = J, S2
    return best_S2, best_J, feasible, scored


def candidate_region(S1, theta1, R_eff, step=50.0, out_csv=None):
    """
    候选区域（导出 CSV）：所有满足强保证口径的 S2 网格点。
    返回 feasible_points。
    """
    A = bc.sector_region(S1, theta1, R_eff)
    A_samples = bc.polygon_boundary_samples(A, per_edge=20)
    span = R_eff + 200.0
    xs = [S1[0] + i * step for i in range(-int(span / step), int(span / step) + 1)]
    ys = [S1[1] + j * step for j in range(-int(span / step), int(span / step) + 1)]
    feas = []
    for x in xs:
        for y in ys:
            S2 = (x, y)
            if bc.dist(S1, S2) < 1e-6:
                continue
            if bc.max_dist_to_region(S2, A_samples) <= R_eff + 1e-6:
                feas.append(S2)
    if out_csv:
        with open(out_csv, "w", newline="", encoding="utf-8-sig") as f:
            w = csv.writer(f)
            w.writerow(["S2_x", "S2_y"])
            for p in feas:
                w.writerow([round(p[0], 1), round(p[1], 1)])
        print(f"  候选区域已写出 → {out_csv}（合格点 {len(feas)} 个）")
    return feas


def _demo_p2():
    print("\n" + "=" * 70)
    print("问题2 演示：S1=(0,0), θ1=30°, 预计源距 d0=800m, R_eff=1300m")
    print("=" * 70)
    S1 = (0.0, 0.0)
    theta1 = 30.0
    R_eff = 1300.0
    d_min, d_max = 200.0, R_eff

    # 闭合式可解释结论
    S2c, Lc, ac, phir = recommend_second_point(S1, theta1, d_min, d_max, PHI_MIN)
    print(f"[闭合式] 推荐 S2=({S2c[0]:.1f},{S2c[1]:.1f})，垂足 a={ac:.0f}m，距射线 L={Lc:.1f}m")
    print(f"  预计交会角随真实 d：d={d_min:.0f}→{phir[0]:.0f}°, "
          f"d={ac:.0f}→{phir[2]:.1f}°, d={d_max:.0f}→{phir[1]:.0f}°")

    # 强保证网格优化
    best_S2, best_J, feas, scored = optimize_second_point(
        S1, theta1, R_eff, d_min, d_max, step=50.0, lam=0.05)
    print(f"[强保证] 可行 S2 点数={len(feas)}；最优 S2=({best_S2[0]:.1f},{best_S2[1]:.1f}) "
          f"J={best_J:.1f}（最坏后验R + 0.05·移动距离）")

    # 交会角 U 形曲线（固定基线，源沿中垂线移动，后验 R 随 φ 变化，guide c3）
    print("\n[U 形曲线] 固定基线 B=1000m（S1=(-500,0),S2=(500,0)），源沿中垂线移动：")
    B = 1000.0
    S1b, S2b = (-B / 2.0, 0.0), (B / 2.0, 0.0)
    rows = []
    for h in (50, 120, 250, 500, 866, 1500, 3000, 8000):
        Gp = (0.0, h)
        th1 = bc.bearing_from(Gp, S1b)
        th2 = bc.bearing_from(Gp, S2b)
        Rpost = bc.posterior_mec_radius([(S1b, th1), (S2b, th2)])
        v1 = (S1b[0] - Gp[0], S1b[1] - Gp[1])
        v2 = (S2b[0] - Gp[0], S2b[1] - Gp[1])
        dot = v1[0] * v2[0] + v1[1] * v2[1]
        c = max(-1.0, min(1.0, dot / (math.hypot(*v1) * math.hypot(*v2))))
        phi = math.degrees(math.acos(c))
        rows.append((phi, Rpost))
        print(f"  交会角 φ={phi:6.1f}°  源高 h={h:5d}m  最坏后验R≈{Rpost:7.2f}m")
    phis = [r[0] for r in rows]
    Rs = [r[1] for r in rows]
    i_min = Rs.index(min(Rs))
    print(f"  → 最坏后验 R 在 φ≈{phis[i_min]:.1f}° 处取最小（U 形谷底，验证 guide 结论）")

    # 候选区域导出
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                       "问题2_候选区域.csv")
    candidate_region(S1, theta1, R_eff, step=50.0, out_csv=out)

    print("\n问题2 策略小结：")
    print(" · 第二检测点应置于 S1 示向射线的垂线方向；d 未知时垂足取区间中点、")
    print("   L=半区间·tanφ_min，使 φ 在 plausible 区间内由 φ_min 扫到 180°−φ_min。")
    print(" · 强保证口径下，S2 还必须能听到定位区域 A 内『任意』位置（减去 A 的尺寸 r_A），")
    print("   故可行域为带状；优化目标 J=最坏后验R + λ·移动距离，取最小者。")
    print(" · 交会角落在 60°–120° 区间时后验 R 最稳（U 形曲线谷底在 90° 附近）。")
    print(" · S2 还须落在源的预计有效接收半径内以保证测得信号；候选区域为带状可行集。")


if __name__ == "__main__":
    _demo_p1()
    _demo_p2()
