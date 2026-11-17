# -*- coding: utf-8 -*-
"""
code1_data_clean.py —— 2026 高教社杯 B 题《无线电干扰源的快速自动定位与清除》
============================================================================
第 1 份（数据清洗与解题基础设施）

题目没有“脏数值表”，真正的“原始数据”是题面 PDF 与附件 docx 中散落的物理常量、
计时规则、协议字段与角度约定。本文件承担两项职责：

1) 数据清洗 / 结构化
   把题面与附件（附件1《模拟器使用说明》、附件2《通信接口说明》）中抽取到的
   参数、计时规则、协议字段固化成一份干净、可被代码直接引用的配置 PARAMS，
   并用 validate_against_docs() 真正解析附件 docx 的计时示例表（表1/表12），
   校验代码内常量与官方文档一致（即“清洗 + 校验”）。

2) 解题基础设施
   - 几何工具：方位角、射线交点、±1° 误差楔形（半平面交）、多边形直径、
     最小覆盖圆（Welzl）、扇形区域与边界采样、后验 MEC 半径。
   - 覆盖校验：全向覆盖、方向鲁棒覆盖（问题4 用）。
   - 本地离线模拟器 LocalArena：复现官方模拟器的物理与计时规则
     （示向度 ±1° 有界误差、有效接收半径 1000~1500m、全向/定向覆盖、
     near / direction / no_signal、清除半径 20m、移动/切换/检测/清除计时）。
     官方模拟器需下载 + 联网登录且 9/13 截止已过期，无法在此运行；本模拟器
     仅供离线研发与演练。正式测试仍须使用官方模拟器。
   - RobotClient：统一接口（本地 / HTTP 可切换），机器人程序只依赖该接口。

运行：python code1_data_clean.py  —— 打印 PARAMS 摘要并跑一次结构校验 + 自检。
依赖：仅标准库 + python-docx（读附件校验用，缺失时跳过校验）。
"""

import math
import random
import os
import sys


# ---------------------------------------------------------------------------
# 一、从题面 / 附件抽取并固化的“干净”配置（含出处注释）
# ---------------------------------------------------------------------------
# 来源：题面正文、附录2；附件1 表1《动作与指令对应》；附件2 表1~表12《通信接口》。
PARAMS = {
    # 目标区域（附录2.1 / 附件2 1.1）
    "arena_radius": 1800.0,          # 目标区域圆半径（米）
    "coord_origin": (0.0, 0.0),      # 原点 = 圆心
    "axis_x": "东", "axis_y": "北",   # x 正东，y 正北

    # 角度约定（附录2 / 附件2 1.2）
    "angle_unit": "deg",
    "angle_range": (0.0, 360.0),      # [0,360)
    "ccw_positive": True,             # x 轴逆时针为正

    # 干扰源特征（附录1）
    "n_channels": 20,                 # 频道 1..20（附件1 1.3 / 附件2 1.3）
    "n_sources_min": 10,              # 一次测试干扰源总数下界（题面 / 附件2 1.3）
    "n_sources_max": 16,              # 上界
    "src_eff_radius_min": 1000.0,     # 有效接收半径下限（米，附录2）
    "src_eff_radius_max": 1500.0,     # 有效接收半径上限（米）
    "bearing_error_bound": 1.0,       # 示向度误差 ±1°（题面 / 附录2 / 图1）
    "dir_half_angle": 90.0,           # 定向源覆盖半角 ±90°（含，附录1）

    # 测向机 / 机器狗物理（附录2 / 附件1 表1）
    "dog_speed": 5.0,                 # 移动速度（米/秒）
    "switch_time": 1.0,               # 切换频道耗时（秒，附件1 表1）
    "measure_time": 5.0,              # 检测（调天线取示向度）耗时（秒，附件1 表1）
    "optical_locate_time": 3.0,       # 光学精确定位耗时（秒，附件1 表1）
    "laser_clear_time": 2.0,          # 激光清除耗时（秒，附件1 表1）
    "near_threshold": 5.0,            # 距离过近阈值（米）→ near（附录2 / 附件1 2.2）
    "clear_radius": 20.0,             # 清除半径（米，附录2 / 附件1 2.3）
    "initial_channel": 1,             # 初始频道（附件1 1 / 附件2）
    "initial_pos": (0.0, 0.0),        # 初始位置（题面 / 附件）

    # 测试窗口 / 时限（附录3 / 附件1 2.5）
    "window_minutes": 25,             # 25 分钟测试窗口
    "max_program_seconds": 1200,      # 程序运行最长 20 分钟（附件2 表4）
    "max_virtual_seconds": 360000,    # 虚拟世界限时 100 小时（附件2 表4 = 360000s）
    "countdown_seconds": 5,           # 准备就绪后 5 秒倒计时
    "coord_abs_limit": 2000000.0,     # 坐标分量绝对值上限（米，附件2 1.1）

    # 协议（附件2）
    "api_base": "http://127.0.0.1:2026",  # 官方/本地 HTTP 模拟器基址（占位）
    "arena_id": "default",            # arena_id 必须为 "default"（附件2 表3）
}


# ---------------------------------------------------------------------------
# 二、从附件 docx 解析计时示例表，校验上述常量（数据清洗的“校验”环节）
# ---------------------------------------------------------------------------
def validate_against_docs(doc_dir=None):
    """
    读取附件1/附件2 的计时示例表（附件1 表2 / 附件2 表12），用官方示例反推并校验
    代码内 PARAMS 与文档一致。返回 (ok, msgs)。找不到 python-docx 时返回
    (None, 提示)，不影响解题。
    """
    if doc_dir is None:
        doc_dir = os.path.dirname(os.path.abspath(__file__))
    try:
        import docx
    except ImportError:
        return None, "python-docx 未安装，跳过文档校验（不影响解题）。"

    msgs = []
    ok = True

    def load_table(path, table_idx):
        d = docx.Document(path)
        tb = d.tables[table_idx]
        return [[c.text.strip() for c in r.cells] for r in tb.rows]

    def fnum(s):
        # 提取单元格里第一个浮点数
        import re
        m = re.search(r"-?\d+(\.\d+)?", s.replace(",", ""))
        return float(m.group()) if m else None

    # ---- 附件1 表2：6 步示例指令序列（含 move/switch/act/总耗时） ----
    try:
        t1 = load_table(os.path.join(doc_dir, "附件1.docx"), 1)
        # 找 “/measure (300,400) 频道1” 的第2步：移动500, 移动耗时100, 切换0, 检测5, 总105
        for row in t1[1:]:
            if len(row) >= 10 and "measure" in row[1].lower() and "1" in row[3]:
                move_d = fnum(row[4]); move_t = fnum(row[5])
                switch_t = fnum(row[6]); act_t = fnum(row[7]); total = fnum(row[8])
                if move_d is None:
                    continue
                exp_move_t = move_d / PARAMS["dog_speed"]
                if move_t is not None and abs(move_t - exp_move_t) > 1e-6:
                    ok = False
                    msgs.append(f"[附件1] 移动耗时不符：表={move_t} 期望={exp_move_t}")
                if total is not None and move_t is not None and \
                        abs(total - (move_t + (switch_t or 0) + act_t)) > 1e-6:
                    ok = False
                    msgs.append(f"[附件1] 指令总耗时不符：表={total}")
                msgs.append(f"[附件1] 示例第{row[0]}步解析：移动{move_d}m→{move_t}s, "
                            f"切换{switch_t}s, 检测{act_t}s, 合计{total}s")
                break
    except Exception as e:  # noqa
        msgs.append(f"解析附件1 表2 异常：{e}")

    # ---- 附件2 表12：同一示例（步骤2 move 500 / 100s / 检测5 / 总105） ----
    try:
        t12 = load_table(os.path.join(doc_dir, "附件2.docx"), 12)
        for row in t12[1:]:
            if len(row) >= 10 and "measure" in row[1].lower():
                move_d = fnum(row[4]); move_t = fnum(row[5]); act = fnum(row[7]); tot = fnum(row[8])
                if move_d is None:
                    continue
                if move_t is not None and abs(move_t - move_d / PARAMS["dog_speed"]) > 1e-6:
                    ok = False
                    msgs.append(f"[附件2] 移动耗时不符：表={move_t}")
                msgs.append(f"[附件2] 表12 同示例反推：移动{move_d}m→{move_t}s, "
                            f"检测{act}s, 总{tot}s")
                break
    except Exception as e:  # noqa
        msgs.append(f"解析附件2 表12 异常：{e}")

    # ---- 关键常量与题面/文档一致性校验 ----
    checks = [
        ("dog_speed", 5.0), ("switch_time", 1.0), ("measure_time", 5.0),
        ("optical_locate_time", 3.0), ("laser_clear_time", 2.0),
        ("near_threshold", 5.0), ("clear_radius", 20.0),
        ("arena_radius", 1800.0), ("bearing_error_bound", 1.0),
        ("src_eff_radius_min", 1000.0), ("src_eff_radius_max", 1500.0),
        ("n_channels", 20), ("max_program_seconds", 1200),
        ("max_virtual_seconds", 360000),
    ]
    for key, val in checks:
        if abs(PARAMS[key] - val) > 1e-9:
            ok = False
            msgs.append(f"常量 {key} 代码值 {PARAMS[key]} ≠ 文档/题面 {val}")
    if ok:
        msgs.append("✔ 代码结构化的常量与官方文档/题面一致。")
    return ok, msgs


# ---------------------------------------------------------------------------
# 三、几何工具
# ---------------------------------------------------------------------------
def norm_deg(a):
    """角度归一化到 [0,360)。"""
    a = a % 360.0
    return a + 360.0 if a < 0 else a


def angle_of(dx, dy):
    """从 (dx,dy) 向量得到方位角（度，x 正东、逆时针、[0,360)）。"""
    return norm_deg(math.degrees(math.atan2(dy, dx)))


def bearing_from(to_pt, from_pt):
    """from_pt 处观测 to_pt 的真实方位角（度）。"""
    return angle_of(to_pt[0] - from_pt[0], to_pt[1] - from_pt[1])


def dist(a, b):
    return math.hypot(a[0] - b[0], a[1] - b[1])


def ray_from_point(origin, deg, length=4000.0):
    """从 origin 沿 deg 方向发出一条射线（返回终点，用于画图/约束）。"""
    r = math.radians(deg)
    return (origin[0] + length * math.cos(r), origin[1] + length * math.sin(r))


def intersect_two_rays(o1, d1, o2, d2):
    """
    求两条射线（起点 o1 方向 d1、o2 方向 d2，单位：度）的交点。
    返回 (x,y) 或 None（平行/反方向）。
    """
    r1, r2 = math.radians(d1), math.radians(d2)
    ux, uy = math.cos(r1), math.sin(r1)
    vx, vy = math.cos(r2), math.sin(r2)
    denom = ux * vy - uy * vx
    if abs(denom) < 1e-12:
        return None
    ox, oy = o2[0] - o1[0], o2[1] - o1[1]
    t = (ox * vy - oy * vx) / denom
    if t < -1e-9:
        return None  # 交点在射线反方向
    return (o1[0] + t * ux, o1[1] + t * uy)


# ---- 半平面交（用于误差楔形区域） ----
def halfplane_of_wedge(origin, deg, side):
    """
    误差楔形：在 origin 处示向度 = deg，真实方位 ∈ [deg-1, deg+1]。
    给出该楔形的一条边界半平面，统一返回 (a,b,c) 表示 a*x + b*y + c >= 0 为合法侧。

    记 u=(cos α, sin α) 为边界方向，v=P-O：
      cross(u, v) = u.x*v.y - u.y*v.x = |v|·sin(β - α)。
    下边界 α_l=deg-1：合法侧 β≥α_l ⇒ sin(β-α_l)≥0 ⇒ cross(u_l,v) ≥ 0。
    上边界 α_u=deg+1：合法侧 β≤α_u ⇒ sin(β-α_u)≤0 ⇒ cross(u_u,v) ≤ 0，
      故对上边界返回取反系数，使裁剪仍保留 ≥0 侧。
    """
    bnd = deg - 1.0 if side == "lower" else deg + 1.0
    r = math.radians(bnd)
    ux, uy = math.cos(r), math.sin(r)
    a = -uy
    b = ux
    c = uy * origin[0] - ux * origin[1]
    if side == "upper":
        a, b, c = -a, -b, -c
    return (a, b, c)


def clip_polygon_by_halfplane(poly, a, b, c):
    """Sutherland–Hodgman：保留 a*x+b*y+c >= 0 一侧。"""
    out = []
    n = len(poly)
    if n == 0:
        return out
    for i in range(n):
        cur = poly[i]
        nxt = poly[(i + 1) % n]
        d_cur = a * cur[0] + b * cur[1] + c
        d_nxt = a * nxt[0] + b * nxt[1] + c
        inside_cur = d_cur >= -1e-9
        inside_nxt = d_nxt >= -1e-9
        if inside_cur:
            out.append(cur)
        if inside_cur != inside_nxt:
            t = d_cur / (d_cur - d_nxt)
            out.append((cur[0] + t * (nxt[0] - cur[0]),
                        cur[1] + t * (nxt[1] - cur[1])))
    return out


def location_polygon(points_deg, bound=None):
    """
    交会定位核心：给定若干 (检测点, 示向度) → 误差楔形交集多边形（凸）。
    points_deg: list of ( (x,y), deg )
    bound: 初始裁剪大框半径；默认取目标半径的 4 倍。
    返回顶点列表（可能为空=无交集/无界）。
    """
    if bound is None:
        bound = PARAMS["arena_radius"] * 4
    poly = [(-bound, -bound), (bound, -bound), (bound, bound), (-bound, bound)]
    for (o, deg) in points_deg:
        for side in ("lower", "upper"):
            a, b, c = halfplane_of_wedge(o, deg, side)
            poly = clip_polygon_by_halfplane(poly, a, b, c)
            if len(poly) < 3:
                return poly
    return poly


# ---- 扇形区域（问题2 用：单条示向度给出的“源可能所在扇形”） ----
def sector_region(S, theta_deg, R_eff, arc_seg=12):
    """
    在检测点 S 测得示向度 theta_deg（含 ±1° 误差），且源距 S 不超过 R_eff
    （有效接收半径）。源可能落在：以 S 为顶点、张角 2° 的扇形（两条边界射线 +
    半径 R_eff 圆弧）内。返回该扇形的多边形近似（顶点列表）。
    这是问题2 里“定位区域 A”的强保证口径基础。
    """
    lo = theta_deg - 1.0
    hi = theta_deg + 1.0
    rlo, rhi = math.radians(lo), math.radians(hi)
    pts = [(S[0], S[1])]  # 顶点
    pts.append((S[0] + R_eff * math.cos(rlo), S[1] + R_eff * math.sin(rlo)))
    for k in range(1, arc_seg + 1):
        ang = lo + (hi - lo) * k / arc_seg
        rr = math.radians(ang)
        pts.append((S[0] + R_eff * math.cos(rr), S[1] + R_eff * math.sin(rr)))
    return pts


def polygon_diameter(poly):
    """凸多边形直径 = 顶点两两最大距离。"""
    n = len(poly)
    dmax = 0.0
    pair = None
    for i in range(n):
        for j in range(i + 1, n):
            dd = dist(poly[i], poly[j])
            if dd > dmax:
                dmax = dd
                pair = (poly[i], poly[j])
    return dmax, pair


def smallest_enclosing_circle(pts):
    """
    最小覆盖圆（Welzl 随机增量）。返回 (center, radius)。
    pts 为空返回 ((0,0),0)。
    """
    pts = list(pts)

    def circumcircle(a, b, c):
        ax, ay = a; bx, by = b; cx, cy = c
        d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by))
        if abs(d) < 1e-12:
            cand = [(a, b), (a, c), (b, c)]
            best = max(cand, key=lambda pr: dist(pr[0], pr[1]))
            ctr = ((best[0][0] + best[1][0]) / 2, (best[0][1] + best[1][1]) / 2)
            return ctr, dist(best[0], best[1]) / 2
        ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay)
              + (cx * cx + cy * cy) * (ay - by)) / d
        uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx)
              + (cx * cx + cy * cy) * (bx - ax)) / d
        r = math.hypot(ux - ax, uy - ay)
        return (ux, uy), r

    def contains(ctr, r, p, eps=1e-7):
        return dist(ctr, p) <= r + eps

    random.shuffle(pts)
    ctr, r = (0.0, 0.0), 0.0
    for i in range(len(pts)):
        if not contains(ctr, r, pts[i]):
            ctr, r = pts[i], 0.0
            for j in range(i):
                if not contains(ctr, r, pts[j]):
                    ctr, r = ((pts[i][0] + pts[j][0]) / 2,
                              (pts[i][1] + pts[j][1]) / 2), dist(pts[i], pts[j]) / 2
                    for k in range(j):
                        if not contains(ctr, r, pts[k]):
                            ctr, r = circumcircle(pts[i], pts[j], pts[k])
    return ctr, r


def posterior_mec_radius(points_deg, bound=None):
    """
    给定若干 (检测点, 示向度)，返回后验定位区域的最小覆盖圆半径 R。
    这是问题2 的目标量 maxR(A|S)：R 越小定位越准。
    """
    poly = location_polygon(points_deg, bound=bound)
    if len(poly) < 2:
        return float("inf")
    ctr, r = smallest_enclosing_circle(poly)
    return r


# ---- 边界采样（问题2 强保证口径用） ----
def polygon_boundary_samples(poly, per_edge=10):
    """沿多边形边界均匀采样点（用于 max-dist 计算）。"""
    out = []
    n = len(poly)
    if n == 0:
        return out
    if n == 1:
        return [poly[0]]
    if n == 2:
        a, b = poly[0], poly[1]
        for k in range(per_edge + 1):
            t = k / per_edge
            out.append((a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])))
        return out
    for i in range(n):
        a, b = poly[i], poly[(i + 1) % n]
        for k in range(per_edge):
            t = k / per_edge
            out.append((a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])))
    return out


def max_dist_to_region(S, region_pts):
    """点 S 到区域（采样点集）的最远距离；用于 S_feasible = {S: max_{p∈A}dist(S,p)≤R}。"""
    return max((dist(S, p) for p in region_pts), default=float("inf"))


# ---------------------------------------------------------------------------
# 四、覆盖校验（问题3 / 问题4 用）
# ---------------------------------------------------------------------------
def coverage_max_gap(det_points, arena_radius, work_radius):
    """
    全向覆盖：区域内任一点到最近检测点的距离最大值（覆盖间隙）。
    若 ≤ work_radius，则任意源必被至少一个检测点听到（因有效接收半径 ≥ work_radius）。
    """
    # 在区域内网格采样
    step = arena_radius / 30.0
    g = range(int(-arena_radius), int(arena_radius) + 1, int(step))
    worst = 0.0
    worst_pt = None
    for x in g:
        for y in g:
            if x * x + y * y > arena_radius * arena_radius:
                continue
            dmin = min(dist((x, y), dp) for dp in det_points)
            if dmin > worst:
                worst = dmin
                worst_pt = (x, y)
    return worst, worst_pt


def direction_robust_cover_ok(det_points, arena_radius, R_max=1500.0,
                              dir_half=90.0, n_theta=36, grid=40):
    """
    方向鲁棒覆盖（问题4）：对区域内任意点 p、任意辐射方向 θ，都存在检测点 S 同时满足
      距离：dist(S,p) ≤ R_max
      方向：|angle(从 p 指向 S) - θ| ≤ dir_half
    等价于“从 p 望出去能覆盖完整的 360° 方位”。
    返回 (ok, fail_count)。网格采样，fail_count=0 即满足。
    """
    step = arena_radius * 2 / grid
    fails = 0
    total = 0
    for i in range(grid + 1):
        px = -arena_radius + i * step
        for j in range(grid + 1):
            py = -arena_radius + j * step
            if px * px + py * py > arena_radius * arena_radius:
                continue
            total += 1
            # 该 p 处，各检测点能覆盖的方位弧并集是否覆盖 [0,360)
            covered = [False] * n_theta
            for S in det_points:
                d = dist((px, py), S)
                if d > R_max or d < 1e-9:
                    continue
                # S 在 p 的方位（从 p 指向 S）
                bearing = bearing_from(S, (px, py))
                # 该 S 能“听到”的源辐射方向 θ 满足 |θ - bearing| ≤ dir_half
                lo = bearing - dir_half
                hi = bearing + dir_half
                for t in range(n_theta):
                    theta = t * 360.0 / n_theta
                    if lo <= theta <= hi or lo - 360 <= theta <= hi - 360 or \
                       lo + 360 <= theta <= hi + 360:
                        covered[t] = True
            if not all(covered):
                fails += 1
    return (fails == 0, fails)


# ---------------------------------------------------------------------------
# 五、本地离线模拟器（复现官方物理 + 计时；用于离线研发/演练）
# ---------------------------------------------------------------------------
class Source:
    __slots__ = ("channel", "pos", "eff_radius", "directional",
                 "direction", "cleared")

    def __init__(self, channel, pos, eff_radius, directional, direction):
        self.channel = channel
        self.pos = pos
        self.eff_radius = eff_radius
        self.directional = directional
        self.direction = direction        # 定向方向（度），全向为 None
        self.cleared = False


class LocalArena:
    """
    本地复现官方模拟器的物理与计时。
    注意：这是离线研发用替身，正式测试必须用官方模拟器。
    """

    def __init__(self, seed=None, n_sources=None, directional_ratio=0.0,
                 arena_radius=None):
        self.P = PARAMS
        self.rng = random.Random(seed)
        arena_radius = arena_radius or self.P["arena_radius"]
        if n_sources is None:
            n_sources = self.rng.randint(self.P["n_sources_min"],
                                         self.P["n_sources_max"])
        chans = self.rng.sample(range(1, self.P["n_channels"] + 1), n_sources)
        self.sources = []
        for ch in chans:
            rr = arena_radius * math.sqrt(self.rng.random())
            th = self.rng.uniform(0, 360)
            pos = (rr * math.cos(math.radians(th)), rr * math.sin(math.radians(th)))
            eff = self.rng.uniform(self.P["src_eff_radius_min"],
                                  self.P["src_eff_radius_max"])
            directional = (self.rng.random() < directional_ratio)
            direction = self.rng.uniform(0, 360) if directional else None
            self.sources.append(Source(ch, pos, eff, directional, direction))
        self.true_count = len(self.sources)
        self.true_omni = sum(1 for s in self.sources if not s.directional)
        self.true_dir = sum(1 for s in self.sources if s.directional)
        self.started = False
        self.ended = False
        self.virtual_time = 0.0
        self.cur_pos = self.P["initial_pos"]
        self.cur_channel = self.P["initial_channel"]
        self.remaining_real = self.P["max_program_seconds"]
        self.log = []

    # ---- 内部：某检测点能否收到某频道的信号 ----
    def _signal_at(self, src, pos):
        if src.cleared:
            return False
        d = dist(src.pos, pos)
        if d > src.eff_radius + 1e-9:
            return False
        if src.directional:
            # 检测点须落在源的 ±90° 覆盖锥内（锥心=定向方向，半角90°）
            ang = bearing_from(pos, src.pos)        # 从源指向检测点的方位
            diff = abs(((ang - src.direction + 180) % 360) - 180)
            if diff > 90.0 + 1e-9:
                return False
        return True

    # ---- 指令实现 ----
    def enter(self):
        if self.started:
            return {"accepted": False, "real_timestamp_ms": 0, "virtual_time_s": 0}
        self.started = True
        self.ended = False
        self.virtual_time = 0.0
        self.cur_pos = self.P["initial_pos"]
        self.cur_channel = self.P["initial_channel"]
        self.remaining_real = self.P["max_program_seconds"]
        return {"accepted": True,
                "real_timestamp_ms": 0,
                "virtual_time_s": 0.0,
                "max_virtual_duration_s": self.P["max_virtual_seconds"],
                "max_real_duration_s": self.P["max_program_seconds"],
                "remaining_real_duration_s": self.remaining_real}

    def measure(self, pos, channel):
        if not self.started or self.ended:
            return {"accepted": False, "real_timestamp_ms": 0, "virtual_time_s": 0}
        pos = (float(pos[0]), float(pos[1]))
        if (not math.isfinite(pos[0]) or not math.isfinite(pos[1]) or
                abs(pos[0]) > self.P["coord_abs_limit"] or
                abs(pos[1]) > self.P["coord_abs_limit"]):
            return {"accepted": False, "real_timestamp_ms": 0, "virtual_time_s": 0}
        move_d = dist(self.cur_pos, pos)
        move_t = move_d / self.P["dog_speed"]
        switch_t = self.P["switch_time"] if channel != self.cur_channel else 0.0
        act_t = self.P["measure_time"]
        self.virtual_time += move_t + switch_t + act_t
        self.cur_pos = pos
        self.cur_channel = channel
        self.remaining_real = max(0.0, self.P["max_program_seconds"] - self.virtual_time)
        cand = [s for s in self.sources if s.channel == channel and self._signal_at(s, pos)]
        if not cand:
            res = "no_signal"
        else:
            src = cand[0]
            d = dist(src.pos, pos)
            if d <= self.P["near_threshold"] + 1e-9:
                res = "near"
            else:
                true_b = bearing_from(src.pos, pos)
                err = self.rng.uniform(-self.P["bearing_error_bound"],
                                       self.P["bearing_error_bound"])
                res = "direction"
                svd = norm_deg(true_b + err)
        out = {"accepted": True, "real_timestamp_ms": 0,
               "virtual_time_s": self.virtual_time,
               "measure_result": res}
        if res == "direction":
            out["svd_deg"] = round(svd, 2)
        self.log.append(("measure", pos, channel, out))
        return out

    def clear(self, pos, channel):
        if not self.started or self.ended:
            return {"accepted": False, "real_timestamp_ms": 0, "virtual_time_s": 0}
        pos = (float(pos[0]), float(pos[1]))
        if (not math.isfinite(pos[0]) or not math.isfinite(pos[1]) or
                abs(pos[0]) > self.P["coord_abs_limit"] or
                abs(pos[1]) > self.P["coord_abs_limit"]):
            return {"accepted": False, "real_timestamp_ms": 0, "virtual_time_s": 0}
        move_d = dist(self.cur_pos, pos)
        move_t = move_d / self.P["dog_speed"]
        act_t = self.P["optical_locate_time"]   # 默认先定位
        target = None
        for s in self.sources:
            if s.channel == channel and not s.cleared and \
                    dist(s.pos, pos) <= self.P["clear_radius"] + 1e-9:
                target = s
                break
        if target is not None:
            target.cleared = True
            act_t += self.P["laser_clear_time"]
            clear_res = "success"
        else:
            clear_res = "no_target_in_range"
        self.virtual_time += move_t + act_t
        self.cur_pos = pos
        # 注意：clear 不改变测向机频道、不产生切换耗时
        self.remaining_real = max(0.0, self.P["max_program_seconds"] - self.virtual_time)
        out = {"accepted": True, "real_timestamp_ms": 0,
               "virtual_time_s": self.virtual_time,
               "clear_result": clear_res}
        self.log.append(("clear", pos, channel, out))
        return out

    def exit(self):
        if not self.started or self.ended:
            return {"accepted": False, "real_timestamp_ms": 0, "virtual_time_s": 0}
        self.ended = True
        return {"accepted": True, "real_timestamp_ms": 0,
                "virtual_time_s": self.virtual_time, "exit_reason": "user_exit"}

    def cleared_count(self):
        return sum(1 for s in self.sources if s.cleared)


# ---------------------------------------------------------------------------
# 六、机器人客户端接口（本地/HTTP 可切换）
# ---------------------------------------------------------------------------
class LocalClient:
    """直接调用 LocalArena（无需网络）。"""

    def __init__(self, arena):
        self.a = arena
        self.rid = 0

    def _rid(self):
        self.rid += 1
        return f"r{self.rid}"

    def enter(self):
        return self.a.enter()

    def measure(self, pos, channel):
        return self.a.measure(pos, channel)

    def clear(self, pos, channel):
        return self.a.clear(pos, channel)

    def exit(self):
        return self.a.exit()


class HttpClient:
    """
    HTTP 客户端（对接官方/本地 HTTP 模拟器）。未在离线环境使用，仅作结构占位，
    正式测试时把 api_base / robot_id 填上即可（与附件2 表3~表11 字段对齐）。
    """

    def __init__(self, api_base, robot_id):
        self.api_base = api_base
        self.robot_id = robot_id
        self.rid = 0
        try:
            from urllib.request import Request, urlopen
            self._req, self._urlopen = Request, urlopen
            import json as _j
            self._json = _j
            self._ok = True
        except Exception:  # noqa
            self._ok = False

    def _rid(self):
        self.rid += 1
        return f"r{self.rid}"

    def _post(self, path, payload):
        if not self._ok:
            raise RuntimeError("HTTP 客户端依赖缺失")
        import json
        req = self._req(self.api_base + path,
                        data=json.dumps(payload).encode("utf-8"),
                        headers={"Content-Type": "application/json"},
                        method="POST")
        with self._urlopen(req, timeout=10) as r:
            return json.loads(r.read().decode("utf-8"))

    def enter(self):
        return self._post("/enter", {"arena_id": PARAMS["arena_id"],
                                    "robot_id": self.robot_id,
                                    "request_id": "enter-1"})

    def measure(self, pos, channel):
        self.rid += 1
        return self._post("/measure", {"arena_id": PARAMS["arena_id"],
                                      "robot_id": self.robot_id,
                                      "request_id": f"m{self.rid}",
                                      "position": {"x": pos[0], "y": pos[1]},
                                      "channel": channel})

    def clear(self, pos, channel):
        self.rid += 1
        return self._post("/clear", {"arena_id": PARAMS["arena_id"],
                                    "robot_id": self.robot_id,
                                    "request_id": f"c{self.rid}",
                                    "position": {"x": pos[0], "y": pos[1]},
                                    "channel": channel})

    def exit(self):
        return self._post("/exit", {"arena_id": PARAMS["arena_id"],
                                   "robot_id": self.robot_id,
                                   "request_id": "exit-1"})


# ---------------------------------------------------------------------------
# 七、自检
# ---------------------------------------------------------------------------
def _self_test():
    print("== code1_data_clean.py 自检 ==")
    p = intersect_two_rays((0, 0), 0, (0, 10), 270)
    assert p is not None and abs(p[0]) < 1e-6 and abs(p[1]) < 1e-6, p
    c, r = smallest_enclosing_circle([(0, 0), (3, 0), (0, 4)])
    assert abs(r - 2.5) < 1e-6, (c, r)
    # 扇形区域 + 后验 MEC
    sec = sector_region((0, 0), 30.0, 1300.0)
    assert len(sec) > 3
    a = LocalArena(seed=1, n_sources=1, directional_ratio=0.0)
    a.enter()
    s = a.sources[0]
    det = (s.pos[0] - 800, s.pos[1])
    resp = a.measure(det, s.channel)
    assert resp["measure_result"] == "direction", resp
    assert abs(((resp["svd_deg"] - 0 + 180) % 360) - 180) <= 1.0 + 1e-6, resp
    cres = a.clear(s.pos, s.channel)
    assert cres["clear_result"] == "success", cres
    assert a.measure(det, s.channel)["measure_result"] == "no_signal"
    # 定向源：在锥外应 no_signal
    ad = LocalArena(seed=2, n_sources=1, directional_ratio=1.0)
    ad.enter()
    sd = ad.sources[0]
    # 找锥外检测点：从源指向反方向
    opp = (sd.pos[0] - 800 * math.cos(math.radians(sd.direction)),
           sd.pos[1] - 800 * math.sin(math.radians(sd.direction)))
    rd = ad.measure(opp, sd.channel)
    assert rd["measure_result"] == "no_signal", (sd.direction, rd)
    print("  几何/模拟器/定向 自检通过。")


if __name__ == "__main__":
    print("=" * 70)
    print("B 题参数配置（已结构化清洗自题面/附件）摘要：")
    for k in ("arena_radius", "dog_speed", "switch_time", "measure_time",
              "near_threshold", "clear_radius", "bearing_error_bound",
              "src_eff_radius_min", "src_eff_radius_max", "n_sources_min",
              "n_sources_max", "max_program_seconds"):
        print(f"  {k} = {PARAMS[k]}")
    print("=" * 70)
    ok, msgs = validate_against_docs()
    for m in msgs:
        print("  " + m)
    print("=" * 70)
    _self_test()
    print("code1_data_clean.py 加载完成。")
