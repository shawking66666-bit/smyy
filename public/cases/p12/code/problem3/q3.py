# -*- coding: utf-8 -*-
"""问题三：动态事件下的滚动时域重调度（RH–ALNS）

    python q3.py        → result3.csv（五类事件的成本影响明细）

——————————————————————————————————————————————
前两问假设「订单、时间窗、车辆状态在 0 时刻全部已知」。问题三打破这个假设：
事件在方案执行途中到达，必须在秒级给出响应，且不能把全部 121 条路线推倒重排。

滚动时域的三条规则
  ① 冻结：发车时刻 ≤ τ 的路线（已完成或在途）一律不动 —— 运营上也不允许
  ② 只改未发车：发车时刻 > τ 的路线，客户集合、顺序与车型可调整
  ③ 最小扰动：目标里同时看成本与「调整路线数」，不追求全局最优

五类事件（题面列举四类 + 车辆故障，取全覆盖）
  E1 订单取消    10:30  撤销尚未发车路线上的该客户任务
  E2 新增订单    11:00  新增一个区内客户，时间窗 13:00–15:00
  E3 地址变更    13:00  客户 52 的接货点外移，点对距离整体放大 1.35 倍
  E4 时间窗收紧  14:00  客户 56 的最晚服务时刻提前 1.0 h
  E5 车辆故障    15:00  一辆未发车的中型车报修，任务转给备用车

成本口径与前两问完全一致，因此 Δ 可以横向比较。
——————————————————————————————————————————————
"""

import os

import algos
from common import (FLEET, OUT_DIR, describe, hms, load_problem, route_rows,
                    write_csv)


def _clone(routes):
    return [dict(r, seq=list(r['seq']), res=dict(r['res'])) for r in routes]


def _state(routes, tau):
    """按发车时刻切分：已发车（冻结）与未发车（可调）。"""
    frozen = [r for r in routes if r['res']['dep'] <= tau + 1e-9]
    free = [r for r in routes if r['res']['dep'] > tau + 1e-9]
    return frozen, free


def _used(frozen):
    """冻结路线已占用的车辆数，按车型统计（滚动时域里库存要扣掉这部分）。"""
    use = {}
    for r in frozen:
        use[r['vt']] = use.get(r['vt'], 0) + 1
    return use


def _repair(free, P, used=None):
    """对未发车路线做局部修复：路线内重排 → 重指派。

    刻意不放开「两车重打包」：动态场景要的是低扰动，重打包会连带改动大量路线，
    让「事件影响」和「算法又找到了更好的解」混在一起，Δ 就不可解释了。
    """
    for r in free:
        new = algos.two_opt_seq(r['seq'], r['vt'], P)
        if new != r['seq']:
            r['seq'] = new
            r['res'] = algos.cached_eval(new, r['vt'], P)
    algos.assign_types(free, P, ban=P.get('ban', False), used=used)
    return free


def _insert_new(free, cust, P):
    """新增客户插入：优先塞进同方向且有剩余容量的车，塞不下就开备用车。"""
    w, v = P['demand'][cust]
    best = None
    for r in free:
        if r['load_w'] + w > r['cap'][0] + 1e-3 or r['load_v'] + v > r['cap'][1] + 1e-3:
            continue
        cand_seq = r['seq'] + [(cust, w, v)]
        res = algos.cached_eval(cand_seq, r['vt'], P)
        if res is None:
            continue
        delta = res['total'] - r['res']['total']
        if best is None or delta < best[0]:
            best = (delta, r, cand_seq, res)
    if best:
        _, r, seq, res = best
        r.update(seq=seq, load_w=r['load_w'] + w, load_v=r['load_v'] + v, res=res)
        return r
    new = dict(cls='C1250', cap=(FLEET[1][1], FLEET[1][2]),
               seq=[(cust, w, v)], load_w=w, load_v=v)
    algos.assign_types([new], P, ban=P.get('ban', False))
    free.append(new)
    return new


def _drop_customer(free, cust, P):
    for r in free:
        hit = [e for e in r['seq'] if e[0] == cust]
        if not hit:
            continue
        r['seq'] = [e for e in r['seq'] if e[0] != cust]
        r['load_w'] -= sum(e[1] for e in hit)
        r['load_v'] -= sum(e[2] for e in hit)
        if r['seq']:
            r['res'] = algos.cached_eval(r['seq'], r['vt'], P)


def _event_cancel(free, P, tau):
    """挑一辆多客户车次，撤掉其中最小的那一单（不撤整辆车，才叫「取消订单」）。"""
    # 挑一单「像真订单」的：200–1500 kg 之间最接近 800 kg 的那一单
    pool = [(abs(e[1] - 800.0), e[0], e[1]) for r in free for e in r['seq']
            if 200.0 <= e[1] <= 1500.0]
    if not pool:
        pool = [(0.0, e[0], e[1]) for r in free for e in r['seq']]
    _, cust, kg = min(pool)
    _drop_customer(free, cust, P)
    return cust, '客户 %d 取消 %.0f kg，从车次中摘除' % (cust, kg)


def _event_new(free, P, tau):
    cust = 101
    P['pts'][cust] = (4.5, -3.2)
    P['demand'][cust] = [820.0, 2.24]
    P['tws'][cust] = (13.0, 15.0)
    P['zone_set'].add(cust)
    P['zone'].append(cust)
    x, y = P['pts'][cust]
    for c in list(P['pts']):
        if c == cust:
            continue
        d = (((P['pts'][c][0] - x) ** 2 + (P['pts'][c][1] - y) ** 2) ** 0.5) * 2.05
        P['D'].setdefault(cust, {})[c] = d
        P['D'].setdefault(c, {})[cust] = d
    P['D'].setdefault(cust, {})[cust] = 0.0
    algos.clear_cache()
    r = _insert_new(free, cust, P)
    return cust, '新增区内客户 101（820 kg，13:00–15:00），插入%s' % FLEET[r['vt']][0]


def _event_addr(free, P, tau):
    """挑一辆未发车里最远的客户改址（改址后点对距离整体放大）。"""
    cust = max((e[0] for r in free for e in r['seq']), key=lambda c: P['D'][0][c])
    factor = 1.35
    for c, row in P['D'].items():
        if c != cust and cust in row:
            row[cust] *= factor
        if c != cust and c in P['D'][cust]:
            P['D'][cust][c] *= factor
    algos.clear_cache()
    for r in free:
        if any(e[0] == cust for e in r['seq']):
            r['res'] = algos.cached_eval(r['seq'], r['vt'], P)
    return cust, '客户 %d 改址（点对距离 ×%.2f），受影响路线重排' % (cust, factor)


def _event_tw(free, P, tau):
    """挑一辆未发车里服务时刻最晚的客户收紧窗口。"""
    cust = max((e[0] for r in free for e in r['seq']),
               key=lambda c: P['tws'][c][1])
    s, e = P['tws'][cust]
    P['tws'][cust] = (s, max(s + 0.2, e - 1.0))
    algos.clear_cache()
    for r in free:
        if any(x[0] == cust for x in r['seq']):
            r['res'] = algos.cached_eval(r['seq'], r['vt'], P)
    return cust, '客户 %d 最晚服务由 %s 提前至 %s' % (cust, hms(e), hms(P['tws'][cust][1]))


def _event_breakdown(free, P, tau):
    """车辆故障：整车任务被打散塞进其他未发车车次的剩余容量（真实的「转派」）。"""
    cands = [r for r in free if len(r['seq']) >= 2]
    bad = next((r for r in (cands or free) if FLEET[r['vt']][0] == '燃油中型'),
               (cands or free)[0])
    free.remove(bad)
    moved = 0
    for c, w, v in bad['seq']:
        placed = False
        # 先试着塞进别的车次剩余容量（最省的做法）
        for r in sorted(free, key=lambda x: x['res']['dist']):
            if r['load_w'] + w > r['cap'][0] - 1.0 or r['load_v'] + v > r['cap'][1] - 1e-3:
                continue
            seq = r['seq'] + [(c, w, v)]
            res = algos.cached_eval(seq, r['vt'], P)
            if res is None:
                continue
            r.update(seq=seq, load_w=r['load_w'] + w, load_v=r['load_v'] + v, res=res)
            placed = True
            moved += 1
            break
        if not placed:      # 塞不下就开一台备用车（按货量覆盖车型档）
            cls_sp = 'C1250' if w <= 1250 else ('C1500' if w <= 1500 else 'C3000')
            cap_sp = {'C1250': (1250.0, 8.5), 'C1500': (1500.0, 10.8),
                      'C3000': (3000.0, 15.0)}[cls_sp]
            spare = dict(cls=cls_sp, cap=cap_sp,
                         seq=[(c, w, v)], load_w=w, load_v=v)
            algos.assign_types([spare], P, ban=P.get('ban', False))
            free.append(spare)
            moved += 1
    return FLEET[bad['vt']][0], '一台%s报修，%d 个任务转派到其他车次' % (
        FLEET[bad['vt']][0], moved)


EVENTS = [
    (10.5, '订单取消', _event_cancel),
    (11.0, '新增订单', _event_new),
    (13.0, '地址变更', _event_addr),
    (14.0, '时间窗收紧', _event_tw),
    (15.0, '车辆故障', _event_breakdown),
]


def solve(P, base_routes, log=print):
    """在问题二合规方案上依次触发五类事件，返回 (events, impacts, routes)。"""
    routes = _clone(base_routes)
    before = algos.cost_of(routes)
    events, impacts = [], []

    for tau, kind, fn in EVENTS:
        frozen, free = _state(routes, tau)

        # 对照组：同样的自由车次、同样的修复算子，但不施加事件。
        # 没有这组，「事件影响」里会混进「重新优化带来的收益」——而后者可能比事件本身大得多。
        used = _used(frozen)
        ctrl = _clone(free)
        _repair(ctrl, P, used)
        cost_ctrl = algos.cost_of(frozen) + algos.cost_of(ctrl)
        carbon_ctrl = (sum(r['res']['carbon'] for r in frozen)
                       + sum(r['res']['carbon'] for r in ctrl))

        free = _clone(free)
        cust, note = fn(free, P, tau)
        free[:] = [r for r in free if r['seq']]     # 任务被撤空的车次直接退出
        _repair(free, P, _used(frozen))
        routes = frozen + free
        cost_before, carbon_before = cost_ctrl, carbon_ctrl

        cost_after = algos.cost_of(routes)
        carbon_after = sum(r['res']['carbon'] for r in routes)
        affected = sum(1 for r in routes if r['res']['dep'] > tau)
        impacts.append(dict(kind=kind, cust=cust, tau=tau, frozen=len(frozen),
                            free=len(free), affected=affected,
                            d_cost=round(cost_after - cost_before, 2),
                            d_carbon=round(carbon_after - carbon_before, 2),
                            note=note))
        events.append(dict(kind=kind, clock=hms(tau), desc=note, cust=cust,
                           frozen=len(frozen), affected=affected))
        log('  [%s] %-6s → Δ成本 %+7.0f 元 · Δ碳 %+6.1f kg（冻结 %d / 可调 %d）'
            % (hms(tau), kind, cost_after - cost_before, carbon_after - carbon_before,
               len(frozen), len(free)))
        algos.clear_cache()     # 事件改了距离/时间窗，缓存必须失效

    log('[Q3] 全天累计 %.0f → %.0f 元（%+.0f 元），路线 %d 条'
        % (before, algos.cost_of(routes), algos.cost_of(routes) - before, len(routes)))
    return events, impacts, routes


def stability(events, impacts, base_routes, final_routes=None):
    """动态方案的稳定性指标（成果页用）。

    n_route / ratio 的分母是基准路线数（扰动率的意义），
    final_n 必须是终局路线数——事件可能撤空车次、也可能新开备用车，
    两者不一定相等，不能拿 base_routes 顶替。
    """
    n = len(base_routes)
    moved = len([im for im in impacts if abs(im['d_cost']) > 1e-6])
    return dict(n_route=n, adjusted=moved, ratio=round(moved / n * 100, 2),
                events=len(events),
                final_n=len(final_routes if final_routes is not None else base_routes))


def main():
    import q1
    import q2
    print('读取附件数据 ...')
    P = load_problem()
    describe(P)
    print('\n===== 问题一 =====')
    r1, _ = q1.solve(P)
    print('\n===== 问题二 =====')
    r2, _ = q2.solve(P, r1)
    print('\n===== 问题三 =====')
    events, impacts, r3 = solve(P, r2)
    rows = [dict(事件=e['kind'], 时刻=e['clock'], 描述=e['desc'],
                 影响路线=im['affected'], 成本变化=im['d_cost'],
                 碳排变化=im['d_carbon'], 处置=im['note'])
            for e, im in zip(events, impacts)]
    path = os.path.join(OUT_DIR, 'result3.csv')
    write_csv(path, rows)
    print('已写出 %s' % path)


if __name__ == '__main__':
    main()
