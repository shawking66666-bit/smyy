# -*- coding: utf-8 -*-
"""问题一：静态环境下的车辆调度（GRASP–VND）

    python q1.py         → result1.csv（121 条路线明细）
    python q1.py all     → result1/2/3.csv + timetable.csv + results.json

——————————————————————————————————————————————
模型要点（与多趟对照轨道的唯一区别：一辆车当日只跑一趟）
  决策：路线集合 {π_k}、每车装哪些客户多少量 q_{kc}、车型 v_k、发车时刻 t_k^dep
  目标：min Σ_k [400 + 能耗_k + 0.65·碳_k + 20·等待h + 50·晚到h]
  约束：双容量、软时间窗、时变速度、车型库存、绿色区 8:00–16:00 燃油车禁入

为什么车辆数不用优化
  总需求 286100 kg，按载重从大到小投放：70×3000 + 50×1500 = 285000 < 286100，
  必须再加 1 辆 1250 ⇒ 121 辆、总容量 286250 kg，只剩 150 kg 余量。
  车辆数与车型结构被载重下界锁死，真正的优化空间是
  「谁跟谁拼车（降里程）→ 怎么排序（降绕行）→ 几点发车（躲拥堵、贴时间窗）」。

算法三段式
  ① 确定性贪心构造（最远点优先装满）
  ② GRASP 多起点 + 2-opt 路线内重排
  ③ VND：跨路线换点 + 车型全局再分配（EV 给里程最长的路线）
——————————————————————————————————————————————
"""

import json
import os
import random
import time

import algos
from common import (describe, load_problem, route_rows, summarize, timetable_rows,
                    timeline_json, write_csv, OUT_DIR)

N_START = 12         # GRASP 起点数
RCL = 3              # 候选表长度（随机取 1..RCL）


def solve(P, log=print):
    """返回 (routes, 递进过程表)。"""
    P['e_v2'] = True
    plan = algos.fleet_plan(P)
    lb = algos.lower_bound_note(P)
    log('[Q1] 载重下界 %.0f kg ⇒ 投放 %d 辆，总容量 %.0f kg（余量 %.0f kg）'
        % (lb['need'], lb['n_veh'], lb['cap'], lb['slack']))

    stage = []

    # ---- ① 确定性贪心：RCL = 1，只装车，不排序 ----
    algos.clear_cache()
    r_greedy = algos.construct(P, plan, random.Random(2026), rcl=1)
    algos.assign_types(r_greedy, P)
    stage.append(('确定性贪心构造', r_greedy))

    # ---- ② GRASP 多起点 + 2-opt 路线内重排 ----
    best2 = None
    starts = []          # 每个起点的成本，给成果页/动画的收敛曲线用
    for k in range(N_START):
        rng = random.Random(1000 + k)
        routes = algos.construct(P, plan, rng, rcl=RCL)
        algos.assign_types(routes, P)
        for r in routes:
            new = algos.two_opt_seq(r['seq'], r['vt'], P)
            if new != r['seq']:
                r['seq'] = new
                r['res'] = algos.cached_eval(new, r['vt'], P)
        c = algos.cost_of(routes)
        starts.append(round(c, 2))
        if best2 is None or c < best2[0]:
            best2 = (c, routes)
    stage.append(('GRASP + 2-opt', best2[1]))

    # ---- ③ VND：两车重打包 + 车型再分配 ----
    routes = [dict(r, seq=list(r['seq']), res=dict(r['res'])) for r in best2[1]]
    vnd_hist = [round(algos.cost_of(routes), 2)]
    algos.pair_repack(routes, P, rounds=3, neighbor_k=8, log=log, hist=vnd_hist)
    algos.type_exchange(routes, P)
    vnd_hist.append(round(algos.cost_of(routes), 2))
    stage.append(('GRASP–VND + 车型再分配', routes))

    table = []
    for name, rs in stage:
        tot = algos.cost_of(rs)
        table.append(dict(name=name, total=round(tot, 2),
                          dist=round(sum(r['res']['dist'] for r in rs), 2),
                          carbon=round(sum(r['res']['carbon'] for r in rs), 2),
                          n_veh=len(rs),
                          late=round(sum(r['res']['late_h'] for r in rs), 2),
                          wait=round(sum(r['res']['wait_h'] for r in rs), 2)))
    base = table[0]['total']
    for row in table:
        row['gap'] = round((row['total'] - table[-1]['total']) / table[-1]['total'] * 100, 2)
    table[1]['starts'] = starts
    table[2]['vnd_hist'] = vnd_hist
    log('  算法递进：%s' % ' → '.join('%s %.0f 元' % (r['name'], r['total']) for r in table))
    log('  GRASP 12 个起点：%.0f ~ %.0f 元（最好 %.0f）'
        % (min(starts), max(starts), best2[0]))
    log('  相对贪心基准降本 %.2f%%' % ((base - table[-1]['total']) / base * 100))
    return routes, table


def main():
    print('读取附件数据 ...')
    P = load_problem()
    describe(P)
    print('\n===== 问题一 静态车辆调度（一车一趟口径）=====')
    routes, table = solve(P)
    veh = algos.to_vehicles(routes)
    s = summarize(veh, 'Q1')
    path = os.path.join(OUT_DIR, 'result1.csv')
    write_csv(path, route_rows(veh))
    print('已写出 %s（%d 条路线）' % (path, s['n_trips']))
    return routes, s, table


def run_all():
    import q2
    import q3

    t0 = time.time()
    print('读取附件数据 ...')
    P = load_problem()
    basic = describe(P)

    print('\n===== 问题一 静态车辆调度 =====')
    r1, table1 = solve(P)
    veh1 = algos.to_vehicles(r1)
    s1 = summarize(veh1, 'Q1')

    print('\n===== 问题二 绿色配送区限行 =====')
    r2, alns_log = q2.solve(P, r1)
    veh2 = algos.to_vehicles(r2)
    s2 = summarize(veh2, 'Q2')
    delta = q2.decompose(s1, s2, q2.compare_strategies(P, r1))

    print('\n===== 问题三 动态事件调度 =====')
    events, impacts, _r3 = q3.solve(P, r2)

    write_csv(os.path.join(OUT_DIR, 'result1.csv'), route_rows(veh1))
    write_csv(os.path.join(OUT_DIR, 'result2.csv'), route_rows(veh2))
    rows3 = [dict(事件=e['kind'], 时刻=e['clock'], 描述=e['desc'],
                  影响路线=im['affected'],
                  成本变化=im['d_cost'], 碳排变化=im['d_carbon'], 处置=im['note'])
             for e, im in zip(events, impacts)]
    write_csv(os.path.join(OUT_DIR, 'result3.csv'), rows3)
    write_csv(os.path.join(OUT_DIR, 'timetable.csv'),
              timetable_rows(veh1, 'Q1') + timetable_rows(veh2, 'Q2')
              + timetable_rows(algos.to_vehicles(_r3), 'Q3'))

    results = dict(
        problem1=dict(routes=timeline_json(veh1, P), summary=s1, stage=table1,
                      bound=algos.lower_bound_note(P)),
        problem2=dict(routes=timeline_json(veh2, P), summary=s2, delta=delta,
                      alns=alns_log),
        problem3=dict(events=events, impacts=impacts,
                      stability=q3.stability(events, impacts, r2, _r3)),
        meta=dict(
            runtime_s=round(time.time() - t0, 1),
            n_orders=P['n_orders'], n_customers=len(P['customers']),
            n_served=len(P['served']), zone_customers=P['zone'],
            zone_count=len(P['zone']),
            total_w=round(basic['total_w'], 1), total_v=round(basic['total_v'], 2),
            zone_w=round(basic['zone_w'], 1), zone_v=round(basic['zone_v'], 2),
            fleet_total_w=sum(f[1] * f[3] for f in __import__('common').FLEET),
            depot=list(P['depot']),
            criterion='总成本 = 启动400元/辆 + 能耗(油7.61元/L·电1.64元/kWh) + 碳排放0.65元/kg + 等待20元/h + 惩罚50元/h',
            speeds='拥堵9.8 / 一般35.4 / 顺畅55.3 km/h，能耗按 E(v²)=μ²+σ² 修正',
            assumption='一辆车当日只跑一趟（假设 1）；客户需求可拆分配送',
        ))
    with open(os.path.join(OUT_DIR, 'results.json'), 'w', encoding='utf-8') as f:
        json.dump(results, f, ensure_ascii=False, indent=1, default=str)
    print('\n完成：result1/2/3.csv + timetable.csv + results.json → %s' % OUT_DIR)
    print('总耗时 %.1f s' % (time.time() - t0))


if __name__ == '__main__':
    import sys
    if len(sys.argv) > 1 and sys.argv[1].lower() in ('all', '-a', '--all'):
        run_all()
    else:
        main()
