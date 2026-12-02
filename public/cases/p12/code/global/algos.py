# -*- coding: utf-8 -*-
"""算法层：一车一趟 · 可拆分配送 · 节点级限行。

三问共用这一层，q1 / q2 / q3 只写各自独有的决策：
  q1  静态：GRASP 多起点构造 → VND 四邻域 → 车型全局再分配
  q2  限行：以 q1 解为初始解，政策感知 ALNS 定向修复（破坏 4 + 修复 4 + SA 接受）
  q3  动态：滚动时域 RH-ALNS，冻结已完成/在途任务，只重优化受影响片段

与多趟对照轨道（多趟对照/q1_mt.py）的区别只有一条：
  本文件假设「一辆车当日只跑一趟」（假设 1）；
  对照轨道放开回链，允许同一车跑多趟，因此车辆数 62 而非 121。

成本口径与 common.py 完全一致，只额外打开 E(v²)=μ²+σ² 修正（P['e_v2']）。
"""

import math
import random

from common import (DEPART_OPTIONS, FLEET, SERVICE_H, STARTUP,
                    eval_best, eval_route, speed_at, travel)

# ------------------------------------------------------------
# 1.1 车辆投放计划：数量由「载重下界」锁定，不是优化出来的
#
# 装得下 286100 kg 至少需要多少辆车？按载重从大到小投放：
#   70×3000 + 50×1500 = 285000 < 286100  ⇒  还得再加 1 辆 1250
# 合计 121 辆，总容量 286250 kg，只余 150 kg 空载
#   ⇒ 车辆数、车型结构全部被锁死，优化空间只剩「谁跟谁拼车、怎么排序、几点发车」
# ------------------------------------------------------------

CAP_CLASSES = [
    # (类别, 载重 kg, 容积 m³, 可用数, 候选车型索引)
    ('C3000', 3000.0, 13.5, 70, (0, 2)),
    ('C1500', 1500.0, 10.8, 50, (3,)),
    ('C1250', 1250.0, 8.5, 1, (1, 4)),
]
EPS = 1e-6


def fleet_plan(P):
    """按载重下界投放车辆：返回 [(类别, cap_w, cap_v)]。"""
    need = sum(P['demand'][c][0] for c in P['served'])
    plan, acc = [], 0.0
    for name, cw, cv, n, _idx in CAP_CLASSES:
        for _ in range(n):
            if acc >= need - EPS:
                return plan
            plan.append((name, cw, cv))
            acc += cw
    return plan


def lower_bound_note(P):
    """给指导书/成果页用：下界推导的三个数。"""
    need = sum(P['demand'][c][0] for c in P['served'])
    acc, n = 0.0, 0
    for name, cw, cv, num, _idx in CAP_CLASSES:
        for _ in range(num):
            if acc >= need - EPS:
                break
            acc += cw
            n += 1
        if acc >= need - EPS:
            break
    return dict(need=need, cap=acc, n_veh=n, slack=acc - need)


# ------------------------------------------------------------
# 1.2 构造：最远点优先装车 + 净省法并路（GRASP 的 RCL 随机化）
# ------------------------------------------------------------

def _split_take(rem_w, rem_v, cap_w, cap_v):
    """按客户自身的重体比切出本车能装的那一份，返回 (w, v, frac)。"""
    if rem_w <= EPS:
        return 0.0, 0.0, 0.0
    frac = 1.0
    frac = min(frac, cap_w / rem_w)
    if rem_v > EPS:
        frac = min(frac, cap_v / rem_v)
    return rem_w * frac, rem_v * frac, frac


def _route_key(seq):
    """缓存键：只认客户与两位小数的分量，避免浮点抖动打散缓存。"""
    return tuple((c, round(w, 2), round(v, 3)) for c, w, v in seq)


_CACHE = {}


def cached_eval(seq, vt_idx, P):
    """按 (车型, 路线内容) 缓存的 eval_best；同一条路线在搜索里会被反复评估。"""
    key = (vt_idx, _route_key(seq))
    hit = _CACHE.get(key)
    if hit is None:
        hit = eval_best(seq, FLEET[vt_idx], P)
        _CACHE[key] = hit
    return hit


def clear_cache():
    _CACHE.clear()


def construct(P, plan, rng, rcl=3, late_tol=0.15, verbose=False):
    """按时间窗带装车：每辆车先抓「窗口最早、剩余量大」的客户，再补满。

    三条铁律决定了这版构造的写法：
      ① 必须送满。总容量 286250 只比总需求 286100 多 150 kg，
         任何一辆车少装几百公斤，后面就没有车能补上（送不满 = 方案不可行）。
      ② 按窗口顺序装车。客户窗口只有 1.2 h 宽、全天铺满 9:00–20:00，
         若不按窗口顺序装，尾部剩下的早窗客户会被排到傍晚，光惩罚就吃掉全部优化空间。
      ③ 同带内远客户优先拼车。总里程 ≈ 2×Σ(每车最远客户距离)，
         40 km 外的两家拼一辆，比「就近装满一辆算一辆」省一整趟往返。
    """
    rem = {c: list(P['demand'][c]) for c in P['served']}
    D, tws = P['D'], P['tws']
    d0 = {c: D[0][c] for c in P['served']}
    routes = []

    for name, cap_w, cap_v in plan:
        seq, lw, lv = [], 0.0, 0.0
        probe = _probe_idx(cap_w)

        # ---- 种子：剩余量 × 距离最大的，RCL 内随机（GRASP 的多样性来源）----
        alive = [c for c in P['served'] if rem[c][0] > EPS]
        if not alive:
            break
        pool = sorted(alive, key=lambda c: -(d0[c] * min(rem[c][0], cap_w)))
        pick = pool[:min(rcl, len(pool))]
        c = pick[rng.randrange(len(pick))]
        w, v, _ = _split_take(rem[c][0], rem[c][1], cap_w, cap_v)
        seq.append((c, w, v))
        rem[c][0] -= w
        rem[c][1] -= v
        lw, lv = w, v
        base = cached_eval(seq, probe, P)

        # ---- 补满：先找「不迟到」的候选，找不到才放开 ----
        while lw < cap_w - 0.5 and lv < cap_v - 1e-3:
            chosen = None
            for allow_late in (False, True):
                best = None
                for j in P['served']:
                    if rem[j][0] <= EPS:
                        continue
                    tw, tv, frac = _split_take(rem[j][0], rem[j][1], cap_w - lw, cap_v - lv)
                    if tw <= 0.5:
                        continue
                    merged = cached_eval(seq + [(j, tw, tv)], probe, P)
                    if merged is None or base is None:
                        continue
                    if not allow_late and merged['late_h'] > base['late_h'] + late_tol:
                        continue
                    # 只取一部分时，剩下的还要另跑一趟，按比例把那一趟的成本摊回来
                    alone = cached_eval([(j, rem[j][0], rem[j][1])], probe, P)
                    extra = merged['total'] - base['total']
                    if frac < 1.0 and alone is not None:
                        extra -= alone['total'] * (1.0 - frac)
                    score = extra / tw
                    if best is None or score < best[0]:
                        best = (score, j, tw, tv, merged)
                if best is not None:
                    chosen = best
                    break
            if chosen is None:
                break
            _, j, tw, tv, merged = chosen
            seq.append((j, tw, tv))
            rem[j][0] -= tw
            rem[j][1] -= tv
            lw += tw
            lv += tv
            base = merged

        routes.append(dict(cls=name, cap=(cap_w, cap_v), seq=seq, load_w=lw, load_v=lv))

    left = sum(rem[c][0] for c in P['served'] if rem[c][0] > EPS)
    if left > 1.0:
        raise RuntimeError('构造未送满：缺 %.1f kg（车队总容量余量只有 150 kg，必须装满）' % left)

    if verbose:
        print('  构造完成：%d 条路线，装载 %.0f kg / %.0f m³'
              % (len(routes), sum(r['load_w'] for r in routes),
                 sum(r['load_v'] for r in routes)))
    return routes


def _probe_idx(cap_w):
    """构造阶段用同容量燃油车做成本探针（EV/fuel 差在指派阶段再分）。"""
    return 2 if cap_w > 2000 else (3 if cap_w > 1300 else 4)


# ------------------------------------------------------------
# 1.3 车型指派：EV 给最长的路线（能源成本差 3~4 倍）
# ------------------------------------------------------------

def assign_types(routes, P, ban=False, prefer=None, used=None):
    """车型指派：把有限的新能源名额发给「换成电省得最多」的路线。

    贪心的排序键不是里程，而是 cost(燃油) − cost(电车)：
      问题一里省得最多的是里程最长的路线（电价只有油价的 1/4）；
      问题二里省得最多的是「不改电车就得付几小时迟到罚金」的区内路线。
    用同一把尺子量，两种情形自然各得其所，不需要为问题二另写一套指派逻辑。
    """
    # used：已被冻结路线占用的车辆（问题三滚动时域用），不传则视为全车队可用
    stock = [f[3] - (used or {}).get(i, 0) for i, f in enumerate(FLEET)]
    # 每条路线先算出所有可行车型的成本
    for r in routes:
        r['_costs'] = {}
        for idx, (nm, cw, cv, n, power) in enumerate(FLEET):
            if abs(cw - r['cap'][0]) > EPS:      # 只在本车所属载重档内配车
                continue
            if cw + 1e-3 < r['load_w'] or cv + 1e-3 < r['load_v']:
                continue
            res = cached_eval(r['seq'], idx, P)
            if res is None:
                continue
            r['_costs'][idx] = res

    def zone_of(r):
        return any(c in P['zone_set'] for c, _w, _v in r['seq'])

    # ① 电车型优先：按省得多少排序
    ev_pairs = []
    for i, r in enumerate(routes):
        evs = [k for k in r['_costs'] if FLEET[k][4] == 'electric']
        fus = [k for k in r['_costs'] if FLEET[k][4] == 'fuel']
        if not evs or not fus:
            continue
        best_ev = min(r['_costs'][k]['total'] for k in evs)
        best_fu = min(r['_costs'][k]['total'] for k in fus)
        benefit = best_fu - best_ev
        if prefer == 'zone' and zone_of(r):
            benefit += 1e6                    # 策略 B：区内路线无条件先拿电车
        elif prefer == 'zone':
            benefit -= 1e6
        if benefit > 0:
            ev_pairs.append((benefit, i, min(evs, key=lambda k: r['_costs'][k]['total'])))
    ev_pairs.sort(reverse=True)

    assigned = {}
    for benefit, i, idx in ev_pairs:
        if stock[idx] > 0:
            stock[idx] -= 1
            assigned[i] = idx

    # ② 其余路线取库存内最便宜的车型
    for i, r in enumerate(routes):
        if i in assigned:
            r['vt'] = assigned[i]
            r['res'] = r['_costs'][assigned[i]]
            del r['_costs']
            continue
        pick = None
        for idx in sorted(r['_costs'], key=lambda k: r['_costs'][k]['total']):
            if stock[idx] <= 0:
                continue
            pick = idx
            break
        if pick is None:
            raise RuntimeError('路线无可行车型：载重 %.0f 容积 %.1f 区内=%s'
                               % (r['load_w'], r['load_v'], zone_of(r)))
        stock[pick] -= 1
        r['vt'] = pick
        r['res'] = r['_costs'][pick]
        del r['_costs']
    return routes


def _hits_zone_before_16(seq, P):
    """按时间窗最早起点粗判：只要路线里有点在 16:00 前到区内就算潜在违规。"""
    return any(c in P['zone_set'] for c, _w, _v in seq)


# ------------------------------------------------------------
# 1.4 邻域：2-opt / relocate / swap / 车型交换
# ------------------------------------------------------------

def route_cost(seq, vt_idx, P):
    r = cached_eval(seq, vt_idx, P)
    return None if r is None else r['total']


def two_opt_seq(seq, vt_idx, P):
    """路线内 2-opt + 单点重定位（stops 只有 1~3 个，全枚举更省事也更彻底）。"""
    n = len(seq)
    if n <= 1:
        return seq
    best, best_c = seq, route_cost(seq, vt_idx, P)
    if n == 2:
        alt = [seq[1], seq[0]]
        c = route_cost(alt, vt_idx, P)
        return alt if c is not None and (best_c is None or c < best_c) else seq
    # n ≥ 3：枚举全排列（n ≤ 5 时最多 120 个）
    if n <= 5:
        import itertools
        for perm in itertools.permutations(seq):
            c = route_cost(list(perm), vt_idx, P)
            if c is not None and (best_c is None or c < best_c - 1e-9):
                best, best_c = list(perm), c
        return best
    return seq


def local_search(routes, P, rounds=2, log=None):
    """VND：路线内重排 → 跨路线换点 → 跨路线挪点 → 车型交换。"""
    n_eval = 0
    for _ in range(rounds):
        improved = False
        # (1) 路线内重排
        for r in routes:
            if 'vt' not in r:
                continue
            new = two_opt_seq(r['seq'], r['vt'], P)
            if new != r['seq']:
                r['seq'] = new
                r['res'] = cached_eval(new, r['vt'], P)
                improved = True

        # (2) 跨路线换点 + (3) 挪点：只找载重接近的车对，控制搜索规模
        cand = []
        for i in range(len(routes)):
            for j in range(i + 1, len(routes)):
                a, b = routes[i], routes[j]
                if abs(a['cap'][0] - b['cap'][0]) > EPS:
                    continue
                cand.append((a['cap'][0] - a['load_w'] + b['cap'][0] - b['load_w'], i, j))
        cand.sort()
        for _slack, i, j in cand[:400]:
            a, b = routes[i], routes[j]
            va, vb = a.get('vt'), b.get('vt')
            if va is None or vb is None:
                continue
            ca, cb = a['res']['total'], b['res']['total']
            base = ca + cb
            bestswap = None
            for x in range(len(a['seq'])):
                for y in range(len(b['seq'])):
                    sa = list(a['seq'])
                    sb = list(b['seq'])
                    sa[x], sb[y] = sb[y], sa[x]
                    ra = cached_eval(sa, va, P)
                    rb = cached_eval(sb, vb, P)
                    if ra is None or rb is None:
                        continue
                    n_eval += 2
                    tot = ra['total'] + rb['total']
                    if tot < base - 1e-6 and (bestswap is None or tot < bestswap[0]):
                        bestswap = (tot, sa, sb, ra, rb)
            if bestswap:
                _, sa, sb, ra, rb = bestswap
                a['seq'], b['seq'] = sa, sb
                a['res'], b['res'] = ra, rb
                a['load_w'] = sum(e[1] for e in sa)
                a['load_v'] = sum(e[2] for e in sa)
                b['load_w'] = sum(e[1] for e in sb)
                b['load_v'] = sum(e[2] for e in sb)
                improved = True
        if not improved:
            break
    if log:
        log('    VND 评估 %d 次邻域' % n_eval)
    return routes


def pair_repack(routes, P, rounds=2, neighbor_k=10, log=None, hist=None):
    """两车重打包：把两车的客户合成一堆再重新分进两个车厢。

    为什么需要这个邻域：车是满载的（余量 150 kg 全队合计），单点 relocate / swap
    几乎一定会撑爆某辆车，可行性被容量卡死；只有「两车整体重分」才能在保持总装载
    不变的前提下换搭档——这正是本题最主要的降本空间。
    """
    n_eval = 0
    for _ in range(rounds):
        improved = False
        # 邻居表：只和地理上靠近的车重打包（全枚举 7260 对太慢，收益也集中在近邻）
        pair_list = []
        for i in range(len(routes)):
            for j in range(i + 1, len(routes)):
                a, b = routes[i], routes[j]
                if not a['seq'] or not b['seq']:
                    continue
                # 允许跨载重档重打包：问题二的区内需求常落在中型车上，
                # 只有让它和电动大车换货，政策成本才降得下来。两车容量不变，总装载守恒。
                if a['cap'][0] + b['cap'][0] < a['load_w'] + b['load_w'] - 1.0:
                    continue
                pa = [P['pts'][e[0]] for e in a['seq']]
                pb = [P['pts'][e[0]] for e in b['seq']]
                dmin = min(math.hypot(x1 - x2, y1 - y2) for x1, y1 in pa for x2, y2 in pb)
                pair_list.append((dmin, i, j))
        pair_list.sort()
        for _d, i, j in pair_list[:neighbor_k * len(routes)]:
            a, b = routes[i], routes[j]
            base_cost = a['res']['total'] + b['res']['total']
            best = None
            # 两个方向都要试：装填顺序以「A 桶」为基准，换向才能让电动车当 A 桶
            cands = list(_split_two(a, b, P)) + [(y, x) for x, y in _split_two(b, a, P)]
            for cand_a, cand_b in cands:
                ra = cached_eval(cand_a, a['vt'], P)
                rb = cached_eval(cand_b, b['vt'], P)
                n_eval += 2
                if ra is None or rb is None:
                    continue
                tot = ra['total'] + rb['total']
                if tot < base_cost - 1e-6 and (best is None or tot < best[0]):
                    best = (tot, cand_a, cand_b, ra, rb)
            if best:
                _, sa, sb, ra, rb = best
                a['seq'], b['seq'] = sa, sb
                a['res'], b['res'] = ra, rb
                a['load_w'] = sum(e[1] for e in sa)
                a['load_v'] = sum(e[2] for e in sa)
                b['load_w'] = sum(e[1] for e in sb)
                b['load_v'] = sum(e[2] for e in sb)
                improved = True
        if hist is not None:            # 每轮收敛到的成本，给动画画递减曲线
            hist.append(round(cost_of(routes), 2))
        if not improved:
            break
    if log:
        log('    pair-repack 评估 %d 次' % n_eval)
    return routes


def _split_two(a, b, P):
    """两车客户合堆后，按若干排序规则重分两桶，产出候选 (seqA, seqB)。"""
    pool = {}
    for c, w, v in a['seq'] + b['seq']:
        cur = pool.get(c, [0.0, 0.0])
        pool[c] = [cur[0] + w, cur[1] + v]
    items = [(c, w, v) for c, (w, v) in pool.items()]
    cap_a, cap_b = a['cap'], b['cap']
    out = []
    keys = [lambda t: -t[1],                                     # 重货优先
            lambda t: -P['D'][0][t[0]],                           # 远点优先
            lambda t: P['tws'][t[0]][0]]                          # 窗口早的优先
    if P.get('ban'):
        keys.append(lambda t: (t[0] not in P['zone_set'], -t[1]))  # 绿色优先插入
    for key in keys:
        for swap in (False, True):
            order = sorted(items, key=key, reverse=swap)
            sa, sb, wa, va = [], [], 0.0, 0.0
            for c, w, v in order:
                if wa + w <= cap_a[0] + 1e-3 and va + v <= cap_a[1] + 1e-3:
                    sa.append((c, w, v))
                    wa += w
                    va += v
                else:
                    sb.append((c, w, v))
            if not sa or not sb:
                continue
            out.append((_order_best(sa, a['vt'], P), _order_best(sb, b['vt'], P)))

    # 禁行情形额外加一版「绿色优先插入」：区内货先塞进电动车那一桶
    if P.get('ban'):
        ev_is_a = FLEET[a['vt']][4] == 'electric'
        ev_is_b = FLEET[b['vt']][4] == 'electric'
        if ev_is_a != ev_is_b:
            order = sorted(items, key=lambda t: (t[0] not in P['zone_set'], -t[1]))
            if ev_is_a:
                cand = _fill_two(order, cap_a, cap_b)
                if cand:
                    out.append((_order_best(cand[0], a['vt'], P),
                                _order_best(cand[1], b['vt'], P)))
            else:
                cand = _fill_two(order, cap_b, cap_a)
                if cand:
                    out.append((_order_best(cand[1], a['vt'], P),
                                _order_best(cand[0], b['vt'], P)))
    return out


def _fill_two(order, cap_x, cap_y):
    """按给定顺序把货先装进 x 桶，装不下再进 y 桶；两桶都必须非空。"""
    sx, sy, wx, vy = [], [], 0.0, 0.0
    for c, w, v in order:
        if wx + w <= cap_x[0] + 1e-3 and vy + v <= cap_x[1] + 1e-3:
            sx.append((c, w, v))
            wx += w
            vy += v
        else:
            sy.append((c, w, v))
    if not sx or not sy:
        return None
    return sx, sy


def _order_best(seq, vt_idx, P):
    """按窗口起点 + 最近邻给一个确定的访问顺序（详细排序交给 eval_best 的发车扫描）。"""
    if len(seq) <= 1:
        return list(seq)
    return sorted(seq, key=lambda e: (P['tws'][e[0]][0], P['D'][0][e[0]]))


def type_exchange(routes, P):
    """车型交换：同载重档的两条路线对调车型，看能不能再把 EV 挪到更长的路线上。"""
    stock = [f[3] for f in FLEET]
    used = {}
    for r in routes:
        if 'vt' in r:
            used[r['vt']] = used.get(r['vt'], 0) + 1
    changed = True
    while changed:
        changed = False
        for i in range(len(routes)):
            for j in range(i + 1, len(routes)):
                a, b = routes[i], routes[j]
                if 'vt' not in a or 'vt' not in b or a['vt'] == b['vt']:
                    continue
                ta, tb = FLEET[a['vt']], FLEET[b['vt']]
                if abs(ta[1] - tb[1]) > EPS or ta[4] == tb[4]:
                    continue
                ra = cached_eval(a['seq'], b['vt'], P)
                rb = cached_eval(b['seq'], a['vt'], P)
                if ra is None or rb is None:
                    continue
                if ra['total'] + rb['total'] < a['res']['total'] + b['res']['total'] - 1e-6:
                    a['vt'], b['vt'] = b['vt'], a['vt']
                    a['res'], b['res'] = ra, rb
                    changed = True
    return routes


# ------------------------------------------------------------
# 1.5 方案汇总（与 common.summarize 口径一致，按「车次」统计）
# ------------------------------------------------------------

def to_vehicles(routes):
    """把 routes 转成 common.summarize / route_rows 认的 vehicles 结构。"""
    out = []
    for i, r in enumerate(routes, 1):
        res = r['res']
        out.append(dict(idx=r['vt'], vt=FLEET[r['vt']], trips=[res], end=res['ret'],
                        first=res['seq']))
    return out


def cost_of(routes):
    return sum(r['res']['total'] for r in routes if 'res' in r)


def violations(routes, P):
    """燃油车 8:00–16:00 服务绿色区客户的次数。"""
    n = 0
    for r in routes:
        if 'vt' not in r:
            continue
        if FLEET[r['vt']][4] != 'fuel':
            continue
        for c, _w, _v in r['seq']:
            if c not in P['zone_set']:
                continue
            for ev in r['res']['events']:
                if ev['c'] == c and ev['arr'] < 16.0 - 1e-9:
                    n += 1
                    break
    return n


def solvable_stats(routes):
    n_stop = sum(len(r['seq']) for r in routes)
    load = sum(r['load_w'] for r in routes)
    return dict(n_route=len(routes), n_stop=n_stop, load=load)
