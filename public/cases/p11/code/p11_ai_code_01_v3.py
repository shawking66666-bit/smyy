# -*- coding: utf-8 -*-
"""
p11 · 生成式 AI 的取舍（多目标优化 / Pareto 前沿）
--------------------------------------------------
纯标准库实现：成本 vs 等待 的「此消彼长」权衡问题。
两个目标都越小越好：
  ① 建设成本 f1(s)  站越多越贵（近似线性）
  ② 平均等待 f2(s)  站越多越短，但边际改善递减（指数衰减）
决策变量 s = 建站强度 ∈ [0,1]。
技术水平 T 提高时，整条 Pareto 前沿向原点平移（两个目标同时更优）。

运行：python p11_case-p11_code_v1.py
"""
import math

A = 100.0      # 成本轴上限（万元）
B = 80.0       # 等待轴上限（分钟）
TECH0 = 0.30   # 默认技术水平

def cost(s, tech=TECH0):
    """建设成本：随建站强度近似线性上升，T 提高整体下降。"""
    return A * (0.15 + 0.85 * s) * (1 - 0.55 * tech)

def wait(s, tech=TECH0):
    """平均等待：随建站强度指数衰减（边际递减），T 提高整体下降。"""
    return B * math.exp(-2.2 * s) * (1 - 0.55 * tech)

def pareto_front(n=200, tech=TECH0):
    """在连续 s 上采样，返回按 f1 升序的候选点。"""
    pts = []
    for k in range(n + 1):
        s = k / n
        pts.append((cost(s, tech), wait(s, tech), s))
    return pts

def non_dominated(pts):
    """非支配筛选：去掉被任意其它点支配的点（f1、f2 都更小或相等且其一更优）。"""
    front = []
    for i, (f1, f2, s) in enumerate(pts):
        dominated = False
        for j, (g1, g2, _) in enumerate(pts):
            if i == j:
                continue
            if g1 <= f1 + 1e-9 and g2 <= f2 + 1e-9 and (g1 < f1 - 1e-9 or g2 < f2 - 1e-9):
                dominated = True
                break
        if not dominated and f1 > 1e-6 and f2 > 1e-6:
            front.append((f1, f2, s))
    front.sort(key=lambda x: x[0])
    return front

def compromise(lam, tech=TECH0):
    """加权标量化 g = λ·f1 + (1-λ)·f2，在连续 s 上取最优妥协点。"""
    best, bg = None, float('inf')
    for k in range(201):
        s = k / 200.0
        g = lam * cost(s, tech) + (1 - lam) * wait(s, tech)
        if g < bg:
            bg, best = g, (cost(s, tech), wait(s, tech), s)
    return best, bg

def table(tech=TECH0):
    print(f"=== Pareto 妥协点扫描（技术水平 T={tech:.2f}）===")
    print(f"{'λ':>5} | {'s':>5} | {'成本 f1':>8} | {'等待 f2':>8} | {'g=λf1+(1-λ)f2':>16}")
    for lam in [1.0, 0.75, 0.5, 0.25, 0.0]:
        (f1, f2, s), g = compromise(lam, tech)
        print(f"{lam:5.2f} | {s:5.2f} | {f1:8.1f} | {f2:8.1f} | {g:16.1f}")

if __name__ == '__main__':
    print("题目：某城区布设新能源充电站，建站强度 s ∈ [0,1]。")
    print("目标：① 建设成本最小  ② 平均等待最短 —— 二者此消彼长。\n")

    table(TECH0)

    # 前沿点数
    pts = pareto_front(200, TECH0)
    front = non_dominated(pts)
    print(f"\n候选采样点 {len(pts)} 个，其中非支配（Pareto 前沿）点 {len(front)} 个。")
    print(f"理想点（min f1, min f2）= ({min(p[0] for p in pts):.1f}, {min(p[1] for p in pts):.1f})")

    # 前沿外移：提高 T 对整体目标之和的影响
    print("\n=== 前沿外移（创新/预算 T 提升）===")
    print("固定同等投入 s=0.5 处的两目标和 f1+f2（越小代表前沿越靠原点）：")
    for tech in [0.30, 0.55, 0.80]:
        f1m, f2m = cost(0.5, tech), wait(0.5, tech)
        print(f"T={tech:.2f}：f1+f2(s=0.5) = {f1m+f2m:.1f}（成本 {f1m:.1f} / 等待 {f2m:.1f}）")
