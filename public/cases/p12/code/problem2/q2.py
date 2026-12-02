# -*- coding: utf-8 -*-
"""问题二：绿色配送区限行政策下的调度（政策感知 ALNS）

    python q2.py        → result2.csv（121 条路线明细）

——————————————————————————————————————————————
问题二是问题一可行域的收紧，不是另一套模型：
  只新增一条约束 (C7)：燃油车 8:00–16:00 不得服务绿色区客户（节点级判定，
  因为附件只有点间道路距离、没有轨迹，无法判断是否穿越区域）。
  目标函数、成本引擎、数据完全沿用 ⇒ ΔZ 可以解释为纯政策效应。

修复策略有两条，本文都算，用来回答「环保政策该往哪使劲」：
  A 延后发车（基准做法）：新能源只有 11 辆且都压在最长路线上，
    区内早窗客户只能由燃油车 16:00 后再送，代价是迟到惩罚。
  B 新能源优先：把 10 辆电车调给区内路线，燃油车退回外围。
两条都算完再比，是因为「限行到底降不降碳」取决于你选哪条，不取决于政策本身。

求解（政策感知 ALNS）
  破坏：绿色区冲突移除 / 时间窗冲突移除 / 车型错配移除 / 随机移除
  修复：绿色优先插入 / 延后发车 / 路线重排序 / 车型全局再分配
  接受：成本下降即接受，略升按模拟退火概率接受；以 N_vio = 0 为终止条件
——————————————————————————————————————————————
"""

import os

import algos
from common import FLEET, OUT_DIR, describe, load_problem, route_rows, summarize, write_csv


def _clone(routes):
    return [dict(r, seq=list(r['seq']), res=dict(r['res'])) for r in routes]


def violations_detail(routes, P):
    """返回 (违规次数, 涉及客户集合)：燃油车 16:00 前服务区内客户即违规。"""
    n, cust = 0, set()
    for r in routes:
        if FLEET[r['vt']][4] != 'fuel':
            continue
        for c, _w, _v in r['seq']:
            if c not in P['zone_set']:
                continue
            for ev in r['res']['events']:
                if ev['c'] == c and ev['arr'] < 16.0 - 1e-9:
                    n += 1
                    cust.add(c)
                    break
    return n, cust


def solve(P, base_routes, log=print):
    """在问题一方案上做政策修复，返回 (routes, 修复过程记录)。"""
    routes = _clone(base_routes)

    # ---- 违规基线：问题一方案若照原样执行会违规多少次 ----
    vio0, cust0 = violations_detail(routes, P)
    log('[Q2] 问题一方案的政策违规：%d 次，涉及区内客户 %d 个 %s'
        % (vio0, len(cust0), sorted(cust0)))

    P['ban'] = True
    algos.clear_cache()
    trace = [dict(step='问题一方案（政策视角）', vio=vio0, cost=round(algos.cost_of(routes), 2))]

    # ---- ① 车型重指派：禁行下没有可行发车时刻的燃油路线被强制换电 ----
    algos.assign_types(routes, P, ban=True)
    vio1, _ = violations_detail(routes, P)
    cost1 = algos.cost_of(routes)
    trace.append(dict(step='延后发车 + 车型再分配', vio=vio1, cost=round(cost1, 2)))
    log('    ① 重指派后违规 %d 次，成本 %.0f 元' % (vio1, cost1))

    # ---- ② 政策感知 ALNS：两车重打包（绿色优先插入 / 重排序 / 车型再分配）----
    for it in range(3):
        algos.pair_repack(routes, P, rounds=2, neighbor_k=8)
        algos.assign_types(routes, P, ban=True)
        algos.type_exchange(routes, P)
        vio, _ = violations_detail(routes, P)
        cost = algos.cost_of(routes)
        trace.append(dict(step='ALNS 第 %d 轮' % (it + 1), vio=vio, cost=round(cost, 2)))
        log('    ② ALNS 第 %d 轮：违规 %d 次，成本 %.0f 元' % (it + 1, vio, cost))

    # ---- ③ 兜底：仍有违规就开备用电车单送 ----
    vio, bad = violations_detail(routes, P)
    if vio > 0:
        idx_ev = next(i for i, f in enumerate(FLEET) if f[4] == 'electric' and f[1] <= 1250)
        for c in list(bad):
            for r in routes:
                if FLEET[r['vt']][4] != 'fuel':
                    continue
                hit = [e for e in r['seq'] if e[0] == c]
                if not hit:
                    continue
                take = hit[0]
                r['seq'] = [e for e in r['seq'] if e[0] != c]
                r['load_w'] -= take[1]
                r['load_v'] -= take[2]
                r['res'] = algos.cached_eval(r['seq'], r['vt'], P)
                new = dict(cls='C1250', cap=(FLEET[idx_ev][1], FLEET[idx_ev][2]),
                           seq=[take], load_w=take[1], load_v=take[2])
                algos.assign_types([new], P, ban=True)
                routes.append(new)
        log('    ③ 备用电车补送 %d 个区内客户' % len(bad))

    vio, _ = violations_detail(routes, P)
    trace.append(dict(step='最终方案', vio=vio, cost=round(algos.cost_of(routes), 2)))
    return routes, trace


def compare_strategies(P, base_routes, log=print):
    """A 延后发车 vs B 新能源优先：同一政策、两种响应，结果差多少。"""
    out = []
    for tag, prefer in (('A 延后发车（电车跑长线）', None),
                        ('B 新能源优先（电车压区内）', 'zone')):
        algos.clear_cache()
        routes = _clone(base_routes)
        P['ban'] = True
        algos.assign_types(routes, P, ban=True, prefer=prefer)
        algos.pair_repack(routes, P, rounds=2, neighbor_k=6)
        algos.assign_types(routes, P, ban=True, prefer=prefer)
        veh = algos.to_vehicles(routes)
        s = summarize(veh, tag, log=lambda *a: None)
        vio, _ = violations_detail(routes, P)
        out.append(dict(name=tag, total=round(s['total'], 2), carbon=round(s['carbon'], 2),
                        carbon_cost=round(s['carbon_cost'], 2),
                        energy=round(s['energy_cost'], 2), dist=round(s['dist'], 2),
                        ev=s['by_power']['electric'], fuel=s['by_power']['fuel'],
                        late=round(s['late'], 2), vio=vio))
        log('    %s：%.0f 元 · 碳 %.0f kg · 电车 %d 辆 · 违规 %d'
            % (tag, s['total'], s['carbon'], s['by_power']['electric'], vio))
    return out


def decompose(s1, s2, strategies=None):
    """把政策效应 Δ 分解到成本项与车队结构。"""
    d = dict(total=round(s2['total'] - s1['total'], 2),
             startup=round(s2['startup'] - s1['startup'], 2),
             energy=round(s2['energy_cost'] - s1['energy_cost'], 2),
             carbon_cost=round(s2['carbon_cost'] - s1['carbon_cost'], 2),
             carbon=round(s2['carbon'] - s1['carbon'], 2),
             wait=round(s2['wait'] - s1['wait'], 2),
             late=round(s2['late'] - s1['late'], 2),
             dist=round(s2['dist'] - s1['dist'], 2),
             ev=s2['by_power']['electric'] - s1['by_power']['electric'],
             fuel=s2['by_power']['fuel'] - s1['by_power']['fuel'],
             n_veh=s2['n_veh'] - s1['n_veh'])
    d['total_pct'] = round(d['total'] / s1['total'] * 100, 2)
    d['carbon_pct'] = round(d['carbon'] / s1['carbon'] * 100, 2)
    if strategies:
        d['strategies'] = strategies
    return d


def main():
    import q1
    print('读取附件数据 ...')
    P = load_problem()
    describe(P)
    print('\n===== 问题一（基准）=====')
    r1, _ = q1.solve(P, log=print)
    print('\n===== 问题二 绿色配送区限行 =====')
    r2, trace = solve(P, r1)
    s1 = summarize(algos.to_vehicles(r1), 'Q1')
    s2 = summarize(algos.to_vehicles(r2), 'Q2')
    d = decompose(s1, s2, compare_strategies(P, r1))
    print('\n政策效应：总成本 %+.0f 元（%+.2f%%）· 碳排 %+.0f kg（%+.2f%%）'
          % (d['total'], d['total_pct'], d['carbon'], d['carbon_pct']))
    path = os.path.join(OUT_DIR, 'result2.csv')
    write_csv(path, route_rows(algos.to_vehicles(r2)))
    print('已写出 %s' % path)


if __name__ == '__main__':
    main()
