#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""第三问：需求函数 + 全局最优定价，模拟退火做独立校验。"""
import math
import random
import common as C


def demand_fit(d):
    out = []
    for k in range(4):
        a, slope = C.ols([d['p'][m][k] for m in range(8)],
                         [d['q'][m][k] for m in range(8)])
        out.append((a, -slope))
    return out


def bounds(d, fit):
    lo, hi, cap = [], [], []
    for k in range(4):
        ph = [d['p'][m][k] for m in range(8)]
        qh = [d['q'][m][k] for m in range(8)]
        a, b = fit[k]
        l = max(0.5, 0.8 * min(ph), (a - 1.2 * max(qh)) / b)
        u = min(1.2 * max(ph), a / b)
        lo.append(l)
        hi.append(max(l, u))
        cap.append(1.2 * max(qh))
    return lo, hi, cap


def make_factors(d, f2, ip_scale=1.0, ep_scale=1.0, other_scale=1.0, demand_scale=1.0):
    fit = demand_fit(d)
    if demand_scale != 1.0:
        fit = [(a * demand_scale, b) for a, b in fit]
    return dict(
        fit=fit,
        ip=[f2['棒价_' + C.PRODUCTS[k]]['point'] * ip_scale for k in range(4)],
        ep=f2['电价']['point'] * ep_scale,
        other=[f2['其他材料_' + C.PRODUCTS[k]]['point'] * other_scale for k in range(4)],
        pub=f2['生产公用成本']['point'],
        fl=f2['_profit']['fixed_labor'], sell=f2['_profit']['selling'],
        adm=f2['_profit']['admin'], fin=f2['_profit']['finance'],
        unit=d['unit_cons'][7], eu=d['elec_usage_10k'])


def unit_cost(f, k):
    ingot = f['unit'][k] * 10000.0 * f['ip'][k]
    elec = f['eu'][k] * f['ep']
    return (ingot + elec + f['other'][k]) / 10000.0 + C.PIECE_WAGE - C.MUD_CREDIT


def profit_of_prices(prices, f, cap):
    q, c = [], []
    for k in range(4):
        a, b = f['fit'][k]
        qk = a - b * prices[k]
        if prices[k] <= 0 or qk < 0 or qk > cap[k]:
            return -1e18, None, None
        q.append(qk)
        c.append(unit_cost(f, k))
    r = C.forecast_parts(q, list(prices), f['ip'], f['ep'], f['other'], f['pub'],
                         f['fl'], f['sell'], f['adm'], f['fin'], f['unit'], f['eu'])
    return r['profit'], q, c


def analytic(f, lo, hi, cap):
    p = []
    for k in range(4):
        a, b = f['fit'][k]
        raw = a / (2 * b) + unit_cost(f, k) / 2
        p.append(min(max(raw, lo[k]), hi[k]))
    profit, q, c = profit_of_prices(p, f, cap)
    return p, q, c, profit


def anneal(f, lo, hi, cap, iters=20000, seed=20251118):
    rng = random.Random(seed)
    best_p, _, _, best = analytic(f, lo, hi, cap)
    best = -1e18 if best < -1e17 else best
    cur = [min(max((lo[k] + hi[k]) / 2, lo[k]), hi[k]) for k in range(4)]
    cur_v, _, _ = profit_of_prices(cur, f, cap)
    if cur_v > best:
        best, best_p = cur_v, list(cur)
    for i in range(iters):
        t = 200000.0 * (0.997 ** i) + 10.0
        j = rng.randrange(4)
        step = (hi[j] - lo[j]) * 0.18
        cand = list(cur)
        cand[j] = min(max(cand[j] + rng.gauss(0, step), lo[j]), hi[j])
        v, _, _ = profit_of_prices(cand, f, cap)
        if v > cur_v or rng.random() < math.exp((v - cur_v) / t):
            cur, cur_v = cand, v
            if v > best:
                best, best_p = v, list(cand)
    return best_p, best


def run(d=None, f2=None, write=True):
    d = d or C.load_data()
    f2 = f2 or __import__('q2').run(d, write=False)
    f = make_factors(d, f2)
    fit = f['fit']
    lo, hi, cap = bounds(d, fit)
    p, q, c, profit = analytic(f, lo, hi, cap)
    sa_p, sa_v = anneal(f, lo, hi, cap)
    base_q = [f2['销量_' + C.PRODUCTS[k]]['point'] for k in range(4)]
    base_p = [f2['售价_' + C.PRODUCTS[k]]['point'] for k in range(4)]
    bv = C.forecast_parts(base_q, base_p, f['ip'], f['ep'], f['other'], f['pub'],
                          f['fl'], f['sell'], f['adm'], f['fin'], f['unit'], f['eu'])
    base_v = bv['profit']
    rows = []
    revenue = 0.0
    for k in range(4):
        rev = q[k] * p[k]
        revenue += rev
        rows.append([C.LABELS[k], fit[k][0], fit[k][1], p[k], q[k], c[k], rev,
                     q[k] * c[k], lo[k], hi[k], cap[k]])
    if write:
        C.write_csv('result3.csv',
                    ['型号', '需求截距', '需求斜率', '最优售价', '计划产量', '单件变动成本',
                     '销售收入', '变动成本', '价格下限', '价格上限', '产能上限'],
                    [[r[0]] + [round(v, 4) for v in r[1:]] for r in rows])
        scen = [('棒价+5%', run_scenario(d, f2, ip_scale=1.05)),
                ('电价+5%', run_scenario(d, f2, ep_scale=1.05)),
                ('其他材料+5%', run_scenario(d, f2, other_scale=1.05)),
                ('需求-5%', run_scenario(d, f2, demand_scale=0.95))]
        C.write_csv('sensitivity.csv', ['情景', '最优利润', '相对基准'],
                    [['定量基准', round(profit, 2), 0.0]] +
                    [[n, round(v, 2), round(v / profit - 1, 6)] for n, v in scen])
    return dict(fit=fit, lo=lo, hi=hi, cap=cap, price=p, qty=q, unit_cost=c,
                profit=profit, sa_price=sa_p, sa_profit=sa_v, baseline=base_v,
                baseline_q=base_q, baseline_p=base_p, revenue=revenue)


def run_scenario(d, f2, **kw):
    f = make_factors(d, f2, **kw)
    lo, hi, cap = bounds(d, f['fit'])
    return analytic(f, lo, hi, cap)[3]


if __name__ == '__main__':
    r = run()
    print('analytic', round(r['profit'], 2), 'SA', round(r['sa_profit'], 2),
          'baseline', round(r['baseline'], 2))
