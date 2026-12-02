#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""第一问：月利润计算模型、逐月校验、决策因子灵敏度与保本分析。"""
import common as C

PRICE_STEPS = (-0.10, -0.05, -0.02, 0.0, 0.02, 0.05, 0.10)


def factor_table(d):
    """逐因子 +1% 的利润响应，其余因子保持 8 月水平。"""
    m = 7
    base = C.monthly_parts(d, m)
    keys = []
    for k in range(4):
        keys.append(('销量_' + C.PRODUCTS[k], 'q', k))
    for k in range(4):
        keys.append(('售价_' + C.PRODUCTS[k], 'p', k))
    for k in range(4):
        keys.append(('棒价_' + C.PRODUCTS[k], 'ip', k))
    keys.append(('电价', 'ep', 0))
    rows = []
    for name, typ, k in keys:
        q = list(d['q'][m])
        p = list(d['p'][m])
        ingot = list(d['ingot_price'][m])
        other = list(d['other_cost_10k'][m])
        ep = d['elec_price'][m]
        if typ == 'q':
            q[k] *= 1.01
        elif typ == 'p':
            p[k] *= 1.01
        elif typ == 'ip':
            ingot[k] *= 1.01
        elif typ == 'ep':
            ep *= 1.01
        r = C.forecast_parts(q, p, ingot, ep, other, d['public_cost'][m],
                             d['fixed_labor'][m], d['selling'][m], d['admin'][m],
                             d['finance'][m], d['unit_cons'][m], d['elec_usage_10k'])
        rows.append([name, base['profit'], r['profit'], r['profit'] - base['profit'],
                     (r['profit'] - base['profit']) / base['profit']])
    return rows


def breakdown(d, m=7):
    """单月利润五项拆解：看清固定费用占收入多大比例。"""
    r = C.monthly_parts(d, m)
    items = [('销售收入', r['revenue']),
             ('生产变动成本', -r['prod_vc']),
             ('硅泥冲减', r['mud']),
             ('计件工资', -r['piece']),
             ('固定费用', -r['fixed'])]
    total = sum(v for _, v in items)
    return [[nm, v, v / r['revenue'] if r['revenue'] else 0.0] for nm, v in items] + \
           [['销售利润', total, total / r['revenue'] if r['revenue'] else 0.0]]


def alignment(d):
    """逐月模型值与汇总表值对照。"""
    rows = []
    for m in range(C.MONTHS):
        r = C.monthly_parts(d, m)
        rows.append([m + 1, r['profit'], d['sum_profit'][m], r['profit'] - d['sum_profit'][m]])
    return rows


def locate_gap(d, m=2):
    """把汇总差额反解成被引用的公共成本，并定位到具体月份。"""
    r = C.monthly_parts(d, m)
    gap = r['profit'] - d['sum_profit'][m]
    detail = d['public_cost'][m]
    implicit = detail + gap
    best = min(range(C.MONTHS), key=lambda j: abs(d['public_cost'][j] - implicit))
    return dict(month=m + 1, detail=detail, implicit=implicit, gap=gap,
                nearest=best + 1, nearest_cost=d['public_cost'][best],
                nearest_delta=d['public_cost'][best] - implicit)


def price_elasticity(d, m=7, steps=PRICE_STEPS):
    """售价整体上下浮动时利润的非线性响应。"""
    rows = []
    base = C.monthly_parts(d, m)['profit']
    for s in steps:
        p = [d['p'][m][k] * (1 + s) for k in range(4)]
        r = C.monthly_parts(d, m, d['q'][m], p)
        rows.append([s, r['profit'], r['profit'] - base,
                     (r['profit'] - base) / abs(base) if base else 0.0])
    return rows


def break_even(d, m=7):
    """逐型保本价：单位变动成本扣硅泥加计件，再摊固定费用。"""
    r = C.monthly_parts(d, m)
    q = d['q'][m]
    total_q = sum(q)
    rows = []
    for k in range(4):
        unit_vc = d['unit_vc_10k'][m][k] / 10000.0 - C.MUD_CREDIT + C.PIECE_WAGE
        share = q[k] / total_q if total_q else 0.0
        fixed_per = r['fixed'] * share / q[k] if q[k] else 0.0
        bep = unit_vc + fixed_per
        rows.append([C.LABELS[k], unit_vc, fixed_per, bep, d['p'][m][k],
                     d['p'][m][k] - bep])
    return rows


def contribution(d, m=7):
    """单位贡献毛益与总贡献，判断哪型产品在分摊固定费用上更有效。"""
    q = d['q'][m]
    rows = []
    for k in range(4):
        unit_vc = d['unit_vc_10k'][m][k] / 10000.0 - C.MUD_CREDIT + C.PIECE_WAGE
        cm = d['p'][m][k] - unit_vc
        rows.append([C.LABELS[k], d['p'][m][k], unit_vc, cm, cm * q[k]])
    return rows


def net_rule_check(d):
    """净利润口径核对：模型净利与表内净利逐月比对。"""
    rows = []
    for m in range(C.MONTHS):
        r = C.monthly_parts(d, m)
        rows.append([m + 1, r['profit'], r['net'], d['sum_net'][m],
                     r['net'] - d['sum_net'][m]])
    return rows


def run(d=None, write=True):
    d = d or C.load_data()
    rows = []
    for m in range(C.MONTHS):
        r = C.monthly_parts(d, m)
        rows.append([m + 1, r['revenue'], r['prod_vc'], r['mud'], r['piece'], r['fixed'],
                     r['profit'], d['sum_profit'][m], r['profit'] - d['sum_profit'][m],
                     r['net'], d['sum_net'][m]])
    fac = factor_table(d)
    bd = breakdown(d)
    ela = price_elasticity(d)
    bep = break_even(d)
    cm = contribution(d)
    netchk = net_rule_check(d)
    gap = locate_gap(d)
    if write:
        C.write_csv('result1.csv',
                    ['月份', '销售收入', '生产变动成本', '硅泥冲减', '计件工资', '固定费用',
                     '模型销售利润', '表内销售利润', '差额', '模型净利润', '表内净利润'],
                    [[round(v, 2) for v in row] for row in rows])
        C.write_csv('factor_sensitivity.csv',
                    ['因子', '基准利润', '因子+1%利润', '利润变化', '相对变化'],
                    [[r[0]] + [round(v, 6) for v in r[1:]] for r in fac])
        C.write_csv('profit_breakdown.csv',
                    ['项目', '金额（元）', '占收入比'],
                    [[r[0], round(r[1], 2), round(r[2], 6)] for r in bd])
        C.write_csv('price_elasticity.csv',
                    ['售价浮动', '销售利润', '利润变化', '相对变化'],
                    [[r[0]] + [round(v, 6) for v in r[1:]] for r in ela])
        C.write_csv('break_even.csv',
                    ['型号', '单位变动成本', '固定费用分摊', '保本价', '8月实际价', '价差'],
                    [[r[0]] + [round(v, 6) for v in r[1:]] for r in bep])
    return dict(monthly=rows, factors=fac, breakdown=bd, alignment=alignment(d),
                elasticity=ela, break_even=bep, contribution=cm, net_check=netchk,
                gap=gap)


if __name__ == '__main__':
    a = run()
    print('3 月差额 %.2f 元，反解公共成本 %.2f 元，最接近第 %d 月' % (
        a['gap']['gap'], a['gap']['implicit'], a['gap']['nearest']))
    print('保本价与 8 月实际价差额：', [round(r[5], 3) for r in a['break_even']])
