#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""第二问：小样本因子预测与变化区间。灰色优先，Holt 作交叉校验。"""
import common as C

T_CRIT = 3.182
THRESHOLDS = (1.00, 1.05, 1.10, 1.15, 1.20)


def select(series):
    bt = C.rolling_backtest(series)
    g, h = C.mape(bt['gm']), C.mape(bt['holt'])
    method = 'GM(1,1)' if g <= h * 1.10 else 'Holt'
    pairs = bt['gm'] if method == 'GM(1,1)' else bt['holt']
    point = C.gm11(series) if method == 'GM(1,1)' else C.holt(series)
    rel = [abs(a - b) / abs(b) for a, b in pairs if b]
    sd = (sum(v * v for v in rel) / len(rel)) ** 0.5
    half = T_CRIT * sd * abs(point)
    low, high = max(0.0, point - half), point + half
    cover = sum(1 for a, b in pairs if b * (1 - T_CRIT * sd) <= a <= b * (1 + T_CRIT * sd))
    return dict(point=point, low=low, high=high, method=method,
                gm_mape=g, holt_mape=h, sd=sd, cover=cover, folds=len(pairs))


def series_list(d):
    """十八条待预测序列：4 销量 + 4 售价 + 4 棒价 + 电价 + 4 其他材料 + 公用成本。"""
    series = []
    for k in range(4):
        series.append(('销量_' + C.PRODUCTS[k], [d['q'][m][k] for m in range(8)]))
    for k in range(4):
        series.append(('售价_' + C.PRODUCTS[k], [d['p'][m][k] for m in range(8)]))
    for k in range(4):
        series.append(('棒价_' + C.PRODUCTS[k], [d['ingot_price'][m][k] for m in range(8)]))
    series.append(('电价', d['elec_price']))
    for k in range(4):
        series.append(('其他材料_' + C.PRODUCTS[k],
                       [d['other_cost_10k'][m][k] for m in range(8)]))
    series.append(('生产公用成本', d['public_cost']))
    return series


def fold_table(series):
    """逐折明细：第 5 至 8 月各折的实际值、两种模型预测值与误差。"""
    bt = C.rolling_backtest(series)
    rows = []
    for j, (g, h) in enumerate(zip(bt['gm'], bt['holt']), start=5):
        act = g[1]
        rows.append([j, act, g[0], g[0] - act, h[0], h[0] - act])
    return rows


def threshold_sweep(d, thresholds=THRESHOLDS):
    """选模阈值从 1.00 放宽到 1.20，看有多少序列改判。"""
    out = []
    for th in thresholds:
        gm = 0
        for _, ys in series_list(d):
            bt = C.rolling_backtest(ys)
            gm += 1 if C.mape(bt['gm']) <= C.mape(bt['holt']) * th else 0
        out.append([th, gm, 18 - gm])
    return out


def sign_run_test(residuals):
    """残差符号游程：游程过少说明存在系统性偏移，模型没吃干净趋势。"""
    signs = [1 if r >= 0 else -1 for r in residuals]
    n = len(signs)
    if n < 4:
        return dict(runs=0, n_pos=0, n_neg=0, z=0.0)
    runs = 1 + sum(1 for i in range(1, n) if signs[i] != signs[i - 1])
    n1, n2 = signs.count(1), signs.count(-1)
    mu = 2.0 * n1 * n2 / n + 1
    var = 2.0 * n1 * n2 * (2.0 * n1 * n2 - n) / (n * n * (n - 1))
    z = (runs - mu) / (var ** 0.5) if var > 0 else 0.0
    return dict(runs=runs, n_pos=n1, n_neg=n2, z=z)


def residuals_of(series, method):
    bt = C.rolling_backtest(series)
    pairs = bt['gm'] if method == 'GM(1,1)' else bt['holt']
    return [a - b for a, b in pairs]


def coverage_summary(out):
    """十八条序列的区间覆盖率汇总。"""
    hit = sum(1 for k, v in out.items() if isinstance(v, dict) and v.get('folds')
              for _ in range(v['cover']))
    tot = sum(v['folds'] for k, v in out.items() if isinstance(v, dict) and v.get('folds'))
    return dict(hit=hit, total=tot, rate=hit / tot if tot else 0.0)


def _base_factors(d, out):
    q = [out['销量_' + C.PRODUCTS[k]]['point'] for k in range(4)]
    p = [out['售价_' + C.PRODUCTS[k]]['point'] for k in range(4)]
    ip = [out['棒价_' + C.PRODUCTS[k]]['point'] for k in range(4)]
    other = [out['其他材料_' + C.PRODUCTS[k]]['point'] for k in range(4)]
    ep = out['电价']['point']
    pub = out['生产公用成本']['point']
    return q, p, ip, other, ep, pub


def _fixed_tail(d):
    return (d['fixed_labor'][-1], sum(d['selling'][-3:]) / 3,
            sum(d['admin'][-3:]) / 3, d['finance'][-1])


def _profit(d, f2, q, p, ip, ep, other, pub):
    fl, sell, adm, fin = _fixed_tail(d)
    return C.forecast_parts(q, p, ip, ep, other, pub, fl, sell, adm, fin,
                            d['unit_cons'][7], d['elec_usage_10k'])['profit']


def interval_attribution(d, out):
    """一次只放开一类因子的区间，看它对利润区间宽度的贡献。"""
    q, p, ip, other, ep, pub = _base_factors(d, out)
    base = _profit(d, out, q, p, ip, ep, other, pub)
    groups = [('销量', 0), ('售价', 1), ('棒价', 2), ('其他材料', 3), ('电价', 4), ('公用成本', 5)]
    rows = []
    for name, g in groups:
        if g == 0:
            lo = [out['销量_' + C.PRODUCTS[k]]['low'] for k in range(4)]
            hi = [out['销量_' + C.PRODUCTS[k]]['high'] for k in range(4)]
            lo_p = _profit(d, out, lo, p, ip, ep, other, pub)
            hi_p = _profit(d, out, hi, p, ip, ep, other, pub)
        elif g == 1:
            lo = [out['售价_' + C.PRODUCTS[k]]['low'] for k in range(4)]
            hi = [out['售价_' + C.PRODUCTS[k]]['high'] for k in range(4)]
            lo_p = _profit(d, out, q, lo, ip, ep, other, pub)
            hi_p = _profit(d, out, q, hi, ip, ep, other, pub)
        elif g == 2:
            lo = [out['棒价_' + C.PRODUCTS[k]]['low'] for k in range(4)]
            hi = [out['棒价_' + C.PRODUCTS[k]]['high'] for k in range(4)]
            lo_p = _profit(d, out, q, p, lo, ep, other, pub)
            hi_p = _profit(d, out, q, p, hi, ep, other, pub)
        elif g == 3:
            lo = [out['其他材料_' + C.PRODUCTS[k]]['low'] for k in range(4)]
            hi = [out['其他材料_' + C.PRODUCTS[k]]['high'] for k in range(4)]
            lo_p = _profit(d, out, q, p, ip, ep, lo, pub)
            hi_p = _profit(d, out, q, p, ip, ep, hi, pub)
        elif g == 4:
            lo_p = _profit(d, out, q, p, ip, out['电价']['low'], other, pub)
            hi_p = _profit(d, out, q, p, ip, out['电价']['high'], other, pub)
        else:
            lo_p = _profit(d, out, q, p, ip, ep, other, out['生产公用成本']['low'])
            hi_p = _profit(d, out, q, p, ip, ep, other, out['生产公用成本']['high'])
        rows.append([name, lo_p - base, hi_p - base, hi_p - lo_p])
    return rows


def run(d=None, write=True):
    d = d or C.load_data()
    series = series_list(d)
    out = {}
    rows = []
    for name, ys in series:
        o = select(ys)
        out[name] = o
        rows.append([name, o['method'], ys[-1], o['point'], o['low'], o['high'],
                     o['gm_mape'], o['holt_mape'], o['sd'],
                     '%d/%d' % (o['cover'], o['folds'])])
    q = [out['销量_' + C.PRODUCTS[k]]['point'] for k in range(4)]
    p = [out['售价_' + C.PRODUCTS[k]]['point'] for k in range(4)]
    ip = [out['棒价_' + C.PRODUCTS[k]]['point'] for k in range(4)]
    other = [out['其他材料_' + C.PRODUCTS[k]]['point'] for k in range(4)]
    ep = out['电价']['point']
    pub = out['生产公用成本']['point']
    fixed_labor = d['fixed_labor'][-1]
    sell = sum(d['selling'][-3:]) / 3
    adm = sum(d['admin'][-3:]) / 3
    fin = d['finance'][-1]
    base = C.forecast_parts(q, p, ip, ep, other, pub, fixed_labor, sell, adm, fin,
                            d['unit_cons'][7], d['elec_usage_10k'])
    lo_q = [out['销量_' + C.PRODUCTS[k]]['low'] for k in range(4)]
    hi_q = [out['销量_' + C.PRODUCTS[k]]['high'] for k in range(4)]
    lo_p = [out['售价_' + C.PRODUCTS[k]]['low'] for k in range(4)]
    hi_p = [out['售价_' + C.PRODUCTS[k]]['high'] for k in range(4)]
    lo_ip = [out['棒价_' + C.PRODUCTS[k]]['low'] for k in range(4)]
    hi_ip = [out['棒价_' + C.PRODUCTS[k]]['high'] for k in range(4)]
    lo_other = [out['其他材料_' + C.PRODUCTS[k]]['low'] for k in range(4)]
    hi_other = [out['其他材料_' + C.PRODUCTS[k]]['high'] for k in range(4)]
    p_low = C.forecast_parts(lo_q, lo_p, lo_ip, out['电价']['low'], lo_other,
                             out['生产公用成本']['low'], fixed_labor, sell, adm, fin,
                             d['unit_cons'][7], d['elec_usage_10k'])
    p_high = C.forecast_parts(hi_q, hi_p, hi_ip, out['电价']['high'], hi_other,
                              out['生产公用成本']['high'], fixed_labor, sell, adm, fin,
                              d['unit_cons'][7], d['elec_usage_10k'])
    folds = fold_table([d['q'][m][0] for m in range(8)])
    sweep = threshold_sweep(d)
    rt = sign_run_test(residuals_of([d['q'][m][0] for m in range(8)],
                                    out['销量_N182']['method']))
    cover = coverage_summary(out)
    attr = interval_attribution(d, out)
    if write:
        C.write_csv('result2.csv',
                    ['因子', '选定模型', '8月实际', '9月点预测', '区间下限', '区间上限',
                     '灰色MAPE', 'HoltMAPE', '回测相对残差SD', '区间覆盖'],
                    [[r[0], r[1]] + [round(v, 6) for v in r[2:9]] + [r[9]] for r in rows])
        C.write_csv('backtest_folds.csv',
                    ['外推月份', '实际值', '灰色预测', '灰色误差', 'Holt预测', 'Holt误差'],
                    [[int(r[0])] + [round(v, 6) for v in r[1:]] for r in folds])
        C.write_csv('interval_attribution.csv',
                    ['因子组', '下沿利润变化', '上沿利润变化', '区间跨度'],
                    [[r[0]] + [round(v, 2) for v in r[1:]] for r in attr])
    out['_profit'] = dict(point=base['profit'], low=p_low['profit'], high=p_high['profit'],
                          fixed_labor=fixed_labor, selling=sell, admin=adm, finance=fin,
                          public=pub)
    out['_diag'] = dict(folds=folds, sweep=sweep, run_test=rt, coverage=cover,
                        attribution=attr)
    return out


if __name__ == '__main__':
    o = run()
    print('九月利润点估 %.2f，区间 %.2f 至 %.2f' % (
        o['_profit']['point'], o['_profit']['low'], o['_profit']['high']))
    print('区间覆盖 %d/%d，游程 z=%.2f' % (
        o['_diag']['coverage']['hit'], o['_diag']['coverage']['total'], o['_diag']['run_test']['z']))
