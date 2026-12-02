# -*- coding: utf-8 -*-
"""公共层：参数表 / 附件读取 / 成本引擎 / 通用算子 / 输出。

三问共用这一层，q1.py、q2.py、q3.py 都从这里 import。
全项目只此一份——复制成多份就会出现「改一处漏两处」，成本口径一旦分叉，
三问之间的 Δ 就不再可比。

分节
  0.1 路径与参数    题面给定的全部参数，改参数只改这一段
  0.2 数据层        附件四件套读取 + 缺失值补全 + 绿色配送区实算
  0.3 成本引擎      时间相关行驶 + U 型能耗 + 单条车次成本核算
  0.4 通用算子      任务块切分 / 最近邻排序 / 2-opt 精修
  0.5 输出层        方案汇总 / 车次明细 CSV / 动画用轻量 JSON

附件和结果路径统一在同目录 case_config.py 的「路径设置｜只改这里」修改。
"""

import os
import re
import csv
import math
import zipfile
from xml.etree import ElementTree as ET


# ------------------------------------------------------------
# 0.1 路径与参数
# ------------------------------------------------------------

import case_config as cfg

OUT_DIR = cfg.RESULT_DIR

# ---- 时间与成本（题面给定，改参数只改这一段）----
DEPART_OPTIONS = [8.0, 8.5, 9.0, 9.5, 10.0, 10.5, 11.0, 11.5, 12.0,
                  12.5, 13.0, 13.5, 14.0, 14.5, 15.0, 15.5, 16.0,
                  16.5, 17.0, 17.5, 18.0, 18.5]
SERVICE_H = 20 / 60.0         # 每客户服务 20 分钟
WAIT_COST = 20.0              # 早到等待 元/h
LATE_COST = 50.0              # 晚到惩罚 元/h
FUEL_PRICE = 7.61             # 元/L
ELEC_PRICE = 1.64             # 元/kWh
CARBON_PRICE = 0.65           # 元/kg CO2
ETA = 2.547                   # kg CO2 / L（柴油）
GAMMA = 0.501                 # kg CO2 / kWh（电力）
STARTUP = 400.0               # 元/辆·日

# ---- 政策 ----
ZONE_R = 10.0                 # 绿色配送区半径 km（圆心 = 市中心 = 坐标原点）
ZONE_BAN_END = 16.0           # 8:00-16:00 燃油车禁入

# ---- 车队：(名称, 载重kg, 容积m³, 可用数, 动力) ----
FLEET = [
    ('新能源大型', 3000.0, 15.0, 10, 'electric'),
    ('新能源小型', 1250.0,  8.5, 15, 'electric'),
    ('燃油大型', 3000.0, 13.5, 60, 'fuel'),
    ('燃油中型', 1500.0, 10.8, 50, 'fuel'),
    ('燃油小型', 1250.0,  6.5, 50, 'fuel'),
]
FULL_INCREASE = {'fuel': 0.40, 'electric': 0.35}   # 满载能耗增幅

# ---- 速度时段：(起, 止, 均值 km/h) ----
SPEED_PERIODS = [
    (8.0, 9.0, 9.8),      # 拥堵
    (9.0, 10.0, 55.3),    # 顺畅
    (10.0, 11.5, 35.4),   # 一般
    (11.5, 13.0, 9.8),    # 拥堵
    (13.0, 15.0, 55.3),   # 顺畅
    (15.0, 17.0, 35.4),   # 一般
]
SPEED_AFTER = 55.3            # 17:00 后视为顺畅（假设）
# 速度方差（题面 v~N(μ, σ²)）：按均值反查，避免与 SPEED_PERIODS 顺序错位
SPEED_SIGMA2 = {9.8: 4.72, 35.4: 5.22, 55.3: 0.12}

# ---- 分批与装箱 ----
BLOCK_W = 3000.0              # 任务块重量上限 = 最大车型载重
BLOCK_V = 15.0                # 任务块容积上限 = 最大车型容积
MERGE_WIN_GAP = 2.5           # 并路要求时间窗起点差 ≤ 2.5 h（保回链能力）

HEAVY_W = 1500.0 + 1e-3       # 重载阈值：只能上 3 吨级
MID_W = 1250.0 + 1e-3         # 中载阈值：可加燃油中型


# ------------------------------------------------------------
# 0.2 数据层：附件读取与预处理（纯标准库，xlsx 用 zip + XML 直接解析）
#
# 四张表
#   客户坐标信息.xlsx  A=序号 B=客户编号 C=X 坐标 D=Y 坐标
#   时间窗.xlsx        A=客户编号 B=最早 C=最晚
#   订单信息.xlsx      A=订单号 B=重量kg C=体积m³ D=客户编号
#   距离矩阵.xlsx      表头行 B 列起点号，数据行首列为行号
#
# 预处理两件事
#   1. 缺失值补全：订单表 14 条缺重量、16 条缺体积。
#      按「客户内中位数 → 全局中位数兜底」补，不删行、不填 0。
#   2. 绿色配送区：以市中心（坐标原点）为圆心、半径 10 km 实算，
#      得 15 家（编号 1–15），不采信题面正文写的「约 30 家」
#      —— 官方补充说明要求「根据具体计算确定」。
# ------------------------------------------------------------

NSM = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
ATTACH_FILES = ('订单信息.xlsx', '距离矩阵.xlsx', '客户坐标信息.xlsx', '时间窗.xlsx')


def read_xlsx(path):
    """读单表 xlsx → [{列字母: 值}]，首行为表头。"""
    z = zipfile.ZipFile(path)
    shared = []
    if 'xl/sharedStrings.xml' in z.namelist():
        root = ET.fromstring(z.read('xl/sharedStrings.xml'))
        for si in root.iter(NSM + 'si'):
            shared.append(''.join(t.text or '' for t in si.iter(NSM + 't')))
    sheet = [n for n in z.namelist()
             if n.startswith('xl/worksheets/sheet') and n.endswith('.xml')][0]
    root = ET.fromstring(z.read(sheet))
    rows = []
    for row in root.iter(NSM + 'row'):
        vals = {}
        for c in row.iter(NSM + 'c'):
            col = re.match(r'[A-Z]+', c.get('r')).group()
            v = c.find(NSM + 'v')
            if v is None:
                continue
            val = v.text
            if c.get('t') == 's':
                val = shared[int(val)]
            else:
                try:
                    val = float(val)
                except (TypeError, ValueError):
                    pass
            vals[col] = val
        rows.append(vals)
    z.close()
    return rows


def find_attach():
    return {name: cfg.attachment_path(name) for name in ATTACH_FILES}


def hh_to_h(s):
    h, m = str(s).split(':')
    return int(h) + int(m) / 60.0


def _impute(raw):
    """缺一侧字段时按「平均货物密度」补：w 缺 → ρ̄·v，v 缺 → w/ρ̄。

    ρ̄ 只用重量体积双全的订单估计。比「客户内中位数」更贴合物理含义：
    缺失的往往是同一行为的另一侧字段，密度守恒比均值守恒更合理。
    """
    dens = [w / v for lst in raw.values() for w, v in lst
            if w is not None and v is not None and v > 1e-9]
    rho = sum(dens) / len(dens)
    demand, n_impute = {}, 0
    for c, lst in raw.items():
        acc = demand.setdefault(c, [0.0, 0.0])
        for w, v in lst:
            if w is None and v is None:
                n_impute += 1
                continue
            if w is None:
                w = rho * v
                n_impute += 1
            elif v is None:
                v = w / rho
                n_impute += 1
            acc[0] += w
            acc[1] += v
    return demand, n_impute, rho


def load_problem():
    """读附件 → 问题实例 dict（三问共用的输入）。"""
    att = find_attach()
    coord = read_xlsx(att['客户坐标信息.xlsx'])
    twtb = read_xlsx(att['时间窗.xlsx'])
    orders = read_xlsx(att['订单信息.xlsx'])
    dist = read_xlsx(att['距离矩阵.xlsx'])

    pts = {}
    for r in coord[1:]:
        if r.get('B') is None:
            continue
        pts[int(r['B'])] = (r.get('C') or 0.0, r.get('D') or 0.0)
    customers = [i for i in sorted(pts) if i != 0]

    tws = {}
    for r in twtb[1:]:
        if r.get('A') is None:
            continue
        tws[int(r['A'])] = (hh_to_h(r['B']), hh_to_h(r['C']))

    raw, n_orders = {}, 0
    for r in orders[1:]:
        if r.get('D') is None:
            continue
        raw.setdefault(int(r['D']), []).append((r.get('B'), r.get('C')))
        n_orders += 1
    demand, n_impute, rho = _impute(raw)

    # 距离矩阵：表头行 B 列起为点编号，数据行首列为行编号
    colmap = {letter: int(val) for letter, val in list(dist[0].items())[1:]}
    D = {}
    for r in dist[1:]:
        it = list(r.items())
        i = int(it[0][1])
        D[i] = {colmap[letter]: val for letter, val in it[1:] if letter in colmap}

    zone = [i for i in customers if math.hypot(pts[i][0], pts[i][1]) <= ZONE_R]
    served = [i for i in customers if demand.get(i, [0, 0])[0] > 0]

    return dict(att=att, pts=pts, depot=pts[0], customers=customers, tws=tws,
                demand=demand, D=D, zone=zone, zone_set=set(zone), served=served,
                n_orders=n_orders, ban=False, n_impute=n_impute,
                impute_w=rho, impute_v=rho)


def describe(P):
    """打印数据体检结果（每个入口都先打这一段）。"""
    W = sum(P['demand'][c][0] for c in P['served'])
    V = sum(P['demand'][c][1] for c in P['served'])
    zW = sum(P['demand'][c][0] for c in P['zone'] if c in P['demand'])
    zV = sum(P['demand'][c][1] for c in P['zone'] if c in P['demand'])
    print('  配送中心 %s · 客户 %d 个（有需求 %d 个）· 订单 %d 条'
          % (P['depot'], len(P['customers']), len(P['served']), P['n_orders']))
    print('  绿色配送区（半径 10km 实算）内客户 %d 个：%s'
          % (len(P['zone']), P['zone']))
    print('  缺失值补全 %d 条（密度一致性 ρ̄=%.2f kg/m³）'
          % (P['n_impute'], P['impute_w']))
    print('  总需求 %.0f kg / %.1f m³（区内 %.0f kg / %.1f m³）' % (W, V, zW, zV))
    return dict(total_w=W, total_v=V, zone_w=zW, zone_v=zV)


# ------------------------------------------------------------
# 0.3 成本引擎：时间相关行驶 + U 型能耗 + 单条车次成本核算
#
# 一条车次的成本
#   Z_k = 400·启动 + 能耗 + 0.65·碳排放 + 20·等待h + 50·晚到h
#
# 到达时刻按分段常速积分：一段路被时段边界切开后，每段用该时段均值速度走
#   t_{i+1} = t_i + 等待 + 20min + Σ_k d_k / v(t_k)
# 因此到达时刻依赖发车时刻，发车时刻本身是决策变量。
#
# 能耗是车速的 U 型函数，再按载重率线性上浮（燃油 +40%、新能源 +35%）
#   FPK(v) = 0.0025v² − 0.2554v + 31.75   （L/100km）
#   EPK(v) = 0.0014v² − 0.12v + 36.19     （kWh/100km）
# ------------------------------------------------------------

def fpk(v, s2=0.0):
    return 0.0025 * (v * v + s2) - 0.2554 * v + 31.75


def epk(v, s2=0.0):
    return 0.0014 * (v * v + s2) - 0.12 * v + 36.19


def speed_at(t):
    for s, e, v in SPEED_PERIODS:
        if s <= t < e:
            return v
    return SPEED_AFTER


def speed_var(t):
    """该时刻速度方差 σ²；E(v²)=μ²+σ² 修正用。"""
    return SPEED_SIGMA2.get(speed_at(t), 0.0)


def travel(d, t0):
    """距离 d km、t0(h) 出发 → 到达时刻（分段常速积分）。"""
    t, left, guard = t0, d, 0
    while left > 1e-9 and guard < 300:
        guard += 1
        v = speed_at(t)
        end = next((e for s, e, _ in SPEED_PERIODS if s <= t < e), None)
        if end is None:
            return t + left / v
        reach = v * (end - t)
        if reach >= left:
            return t + left / v
        left -= reach
        t = end
    return t


def leg_energy(d, t0, base, load_ratio, increase, use_var=False):
    """一段行驶能耗（L 或 kWh）：按当时速度取单位能耗 × 满载内插系数。

    use_var=True 时按 E(v²)=μ²+σ² 代入 U 型函数（数值影响 <0.02%）。
    """
    t, left, energy, guard = t0, d, 0.0, 0
    while left > 1e-9 and guard < 300:
        guard += 1
        v = speed_at(t)
        end = next((e for s, e, _ in SPEED_PERIODS if s <= t < e), None)
        seg = left if end is None else min(left, v * (end - t))
        if use_var:
            unit = base(v, speed_var(t))
        else:
            unit = base(v)
        energy += seg * (unit / 100.0) * (1.0 + increase * load_ratio)
        if end is None or seg >= left - 1e-9:
            break
        left -= seg
        t = end
    return energy


def hms(t):
    h = int(math.floor(t + 1e-6))
    m = int(round((t - h) * 60))
    if m == 60:
        h, m = h + 1, 0
    return '%02d:%02d' % (h, m)


def eval_route(seq, vt, t_dep, P):
    """评估一条车次的成本构成。

    seq 条目为 (客户, 本车次重量kg, 本车次体积m³) —— 同一客户可被多车分批送达。
    载重/容积超限、或违反禁行政策返回 None。
    """
    D, tws = P['D'], P['tws']
    name, cap_w, cap_v, _n, power = vt
    load_w0 = sum(e[1] for e in seq)
    load_v0 = sum(e[2] for e in seq)
    if load_w0 > cap_w + 1e-3 or load_v0 > cap_v + 1e-3:
        return None
    t, pos = t_dep, 0
    dist_sum = energy = 0.0
    load_w = load_w0
    inc = FULL_INCREASE[power]
    base = fpk if power == 'fuel' else epk
    use_var = bool(P.get('e_v2'))
    events, wait_h, late_h = [], 0.0, 0.0
    for c, dw, dv in seq:
        d = D[pos][c]
        t_arr = travel(d, t)
        dist_sum += d
        energy += leg_energy(d, t, base, load_w / cap_w, inc, use_var)
        # 禁行：燃油车在 16:00 前到达区内客户即违规
        if P['ban'] and power == 'fuel' and c in P['zone_set'] and t_arr < 16.0:
            return None
        s, e = tws[c]
        w = max(0.0, s - t_arr)
        l = max(0.0, t_arr - e)
        wait_h += w
        late_h += l
        events.append(dict(c=c, arr=t_arr, wait=w, late=l))
        t = t_arr + w + SERVICE_H
        load_w -= dw
        pos = c
    d = D[pos][0]
    t_arr = travel(d, t)
    dist_sum += d
    energy += leg_energy(d, t, base, 0.0, inc, use_var)
    t = t_arr
    if power == 'fuel':
        energy_cost = energy * FUEL_PRICE
        carbon = energy * ETA
    else:
        energy_cost = energy * ELEC_PRICE
        carbon = energy * GAMMA
    carbon_cost = carbon * CARBON_PRICE
    total = (STARTUP + energy_cost + carbon_cost
             + wait_h * WAIT_COST + late_h * LATE_COST)
    return dict(vt=name, power=power, seq=list(seq), dep=t_dep, ret=t,
                load_w=load_w0, load_v=load_v0,
                dist=dist_sum, energy=energy, energy_cost=energy_cost,
                carbon=carbon, carbon_cost=carbon_cost,
                wait_h=wait_h, late_h=late_h, wait_cost=wait_h * WAIT_COST,
                late_cost=late_h * LATE_COST, startup=STARTUP, total=total,
                events=events)


def eval_best(seq, vt, P):
    """候选发车时刻中取总成本最低的可行方案。"""
    best = None
    for t0 in DEPART_OPTIONS:
        r = eval_route(seq, vt, t0, P)
        if r and (best is None or r['total'] < best['total']):
            best = r
    return best


def eval_after(seq, vt, P, t_min):
    """发车时刻不早于 t_min 的最优方案（一车多趟回链用）。"""
    best = None
    for t0 in DEPART_OPTIONS:
        if t0 < t_min - 1e-6:
            continue
        r = eval_route(seq, vt, t0, P)
        if r and (best is None or r['total'] < best['total']):
            best = r
    return best


# ------------------------------------------------------------
# ------------------------------------------------------------
# 0.4 通用算子：任务块切分 / 最近邻排序 / 2-opt 精修
#
# 三问共用的搜索原语：不含题目语义，只负责在成本引擎上做邻域搜索。
# 问题一的装箱与指派见 q1.py；问题二复用同一套，问题三只用到 two_opt。
# ------------------------------------------------------------

def make_tasks(P):
    """每个有需求客户切分成容量内任务块（上限 = 最大车型 3000kg / 15m³）。

    单客户最大 12.2 t 超过最大车型 3 t，必须分批配送；
    切块后同一客户会出现在多个任务块里，由不同车次分别送达。
    """
    tasks = []
    for c in P['served']:
        w, v = P['demand'][c]
        while w > BLOCK_W + 1e-6 or v > BLOCK_V + 1e-6:
            ratio = max(w / BLOCK_W, v / BLOCK_V)
            tw, tv = w / ratio, v / ratio
            tasks.append((c, tw, tv))
            w, v = w - tw, v - tv
        if w > 1e-6 or v > 1e-6:
            tasks.append((c, w, v))
    return tasks


def nn_order(P, seq, t_start=9.5):
    """最近邻排序（以时间相关到达时刻 + 窗口贴合度引导）。条目为 (c, w, v)。"""
    if len(seq) <= 2:
        return list(seq)
    order, rest, cur, t = [], list(seq), 0, t_start
    while rest:
        best_i, bs = None, 1e18
        for i, e in enumerate(rest):
            c = e[0]
            a = travel(P['D'][cur][c], t)
            s, ee = P['tws'][c]
            score = a + 0.3 * max(0.0, s - a) + 3.0 * max(0.0, a - ee)
            if score < bs:
                bs, best_i = score, i
        entry = rest.pop(best_i)
        order.append(entry)
        c = entry[0]
        s, ee = P['tws'][c]
        t = max(t + (P['D'][cur][c] / speed_at(t)), s) + SERVICE_H
        cur = c
    return order


def two_opt(P, seq, vt, rounds=3):
    """2-opt + 单点重定位，用真实时间相关成本逐邻域评估。"""
    cur = list(seq)
    best = eval_best(cur, vt, P)
    if best is None:
        return cur, None
    for _ in range(rounds):
        improved = False
        n = len(cur)
        for i in range(n):
            for j in range(i + 1, n):
                new = cur[:i] + cur[i:j + 1][::-1] + cur[j + 1:]
                r = eval_best(new, vt, P)
                if r and r['total'] < best['total'] - 1e-6:
                    cur, best, improved = new, r, True
        for i in range(n):
            moved = False
            for j in range(n + 1):
                if j == i or j == i + 1:
                    continue
                rest = cur[:i] + cur[i + 1:]
                new = rest[:j] + [cur[i]] + rest[j:]
                r = eval_best(new, vt, P)
                if r and r['total'] < best['total'] - 1e-6:
                    cur, best, moved, improved = new, r, True, True
                    break
            if moved:
                break
        if not improved:
            break
    return cur, best


# 0.5 输出层：方案汇总、车次明细 CSV / 动画用轻量路径 JSON
# ------------------------------------------------------------

def summarize(vehicles, label, log=print):
    """汇总一个方案的成本构成与车队结构。"""
    tot = dict(n_veh=len(vehicles), n_trips=0, startup=0.0, energy_cost=0.0,
               carbon=0.0, carbon_cost=0.0, wait=0.0, late=0.0, total=0.0,
               dist=0.0, by_type={}, by_power={'fuel': 0, 'electric': 0})
    for veh in vehicles:
        tot['by_power'][veh['vt'][4]] += 1
        bt = tot['by_type'].setdefault(veh['vt'][0], dict(n=0, trips=0, total=0.0))
        bt['n'] += 1
        for g in veh['trips']:
            tot['n_trips'] += 1
            bt['trips'] += 1
            bt['total'] += g['total']
            tot['startup'] += g['startup']
            tot['energy_cost'] += g['energy_cost']
            tot['carbon'] += g['carbon']
            tot['carbon_cost'] += g['carbon_cost']
            tot['wait'] += g['wait_cost']
            tot['late'] += g['late_cost']
            tot['total'] += g['total']
            tot['dist'] += g['dist']
    log('[%s] 车辆 %d 辆 / 车次 %d（新能源 %d · 燃油 %d）· 行驶 %.0f km · 总成本 %.0f 元'
        % (label, tot['n_veh'], tot['n_trips'], tot['by_power']['electric'],
           tot['by_power']['fuel'], tot['dist'], tot['total']))
    log('      启动 %.0f + 能耗 %.0f + 碳 %.0f + 等待 %.0f + 惩罚 %.0f'
        % (tot['startup'], tot['energy_cost'], tot['carbon_cost'],
           tot['wait'], tot['late']))
    return tot


def route_rows(vehicles):
    """车次明细行（写 resultN.csv）。"""
    rows = []
    for vi, veh in enumerate(vehicles, 1):
        for ti, g in enumerate(veh['trips'], 1):
            rows.append(dict(
                车辆编号='V%03d' % vi, 车次=ti, 车型=g['vt'],
                动力='新能源' if g['power'] == 'electric' else '燃油',
                路线='->'.join(['0'] + [str(e[0]) for e in g['seq']] + ['0']),
                载重kg=round(g['load_w'], 1), 体积m3=round(g['load_v'], 2),
                出发=hms(g['dep']), 返回=hms(g['ret']),
                行驶km=round(g['dist'], 2),
                能耗量=round(g['energy'], 2),
                碳排放kg=round(g['carbon'], 2),
                启动成本=round(g['startup'], 0), 能耗成本=round(g['energy_cost'], 1),
                碳成本=round(g['carbon_cost'], 1),
                等待成本=round(g['wait_cost'], 1), 惩罚成本=round(g['late_cost'], 1),
                车次成本=round(g['total'], 1)))
    return rows


def timetable_rows(vehicles, tag):
    """逐客户到达时刻（写 timetable.csv）。评分要求「预计到达时间」，车次表只有出发/返回不够。"""
    rows = []
    for vi, veh in enumerate(vehicles, 1):
        for ti, g in enumerate(veh['trips'], 1):
            for e in g['events']:
                rows.append(dict(
                    问题=tag, 车辆编号='V%03d' % vi, 车次=ti, 车型=g['vt'],
                    客户=e['c'], 到达=hms(e['arr']),
                    等待min=int(round(e['wait'] * 60)),
                    迟到min=int(round(e['late'] * 60))))
    return rows


def write_csv(path, rows):
    if not rows:
        return
    with open(cfg.result_path(path), 'w', newline='', encoding='utf-8-sig') as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        w.writeheader()
        w.writerows(rows)


def timeline_json(vehicles, P):
    """动画页用的轻量数据：每车次的路线坐标序列与成本。"""
    out = []
    for vi, veh in enumerate(vehicles, 1):
        for ti, g in enumerate(veh['trips'], 1):
            out.append(dict(
                vid='V%03d' % vi, trip=ti, vt=g['vt'], power=g['power'],
                pts=[[P['pts'][0][0], P['pts'][0][1]]]
                    + [[P['pts'][e[0]][0], P['pts'][e[0]][1]] for e in g['seq']]
                    + [[P['pts'][0][0], P['pts'][0][1]]],
                seq=[int(e[0]) for e in g['seq']],
                dep=round(g['dep'], 3), ret=round(g['ret'], 3),
                dist=round(g['dist'], 1), total=round(g['total'], 1)))
    return out
