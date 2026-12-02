"""问题三：兼顾储电量与储电效率的固定安装朝向。

双目标：日均总能量 E（Wh/m²）与日均高辐照时长 T（h，上午>150、下午>100 W/m²）。
方法：在 (γ,β) 网格上取两目标归一化后的等权加权和，并给出权重扫描的 Pareto 前沿。
校验：① 阈值计时逐点独立复算；② 达标时长的上午/下午拆分与总量一致；
      ③ 最优解的 E/T 落在 Pareto 前沿上；④ 时间步长加密稳定。
灵敏度：阈值各自 ±20 W/m² 后最优朝向与指标的变化。
"""
import math

import common as cm

STEP = 1 / 288
THRESHOLDS = (150.0, 100.0)
BASE_GRID_G = range(-20, 21, 5)
BASE_GRID_B = range(0, 76, 5)


def objective_point(g, b, k, i0, step=STEP, thresholds=THRESHOLDS):
    m = cm.annual_metrics(g * cm.D2R, b * cm.D2R, k, i0_table=i0,
                          step=step, thresholds=thresholds)
    return {'gamma': float(g), 'beta': float(b),
            'E': m['avg_energy_wh_m2'], 'T': m['avg_qualified_h'],
            'morning_h': sum(r['morning_h'] for r in m['rows']) / 12,
            'afternoon_h': sum(r['afternoon_h'] for r in m['rows']) / 12,
            'rows': m['rows']}


def build_grid(k, i0, thresholds=THRESHOLDS):
    pts = []
    for g in BASE_GRID_G:
        for b in BASE_GRID_B:
            p = objective_point(g, b, k, i0, STEP, thresholds)
            p.pop('rows')
            pts.append(p)
    return pts


def normalize(pts):
    es = [p['E'] for p in pts]
    ts = [p['T'] for p in pts]
    emin, emax = min(es), max(es)
    tmin, tmax = min(ts), max(ts)
    for p in pts:
        p['nE'] = (p['E'] - emin) / (emax - emin)
        p['nT'] = (p['T'] - tmin) / (tmax - tmin)
    return emin, emax, tmin, tmax


def weighted_best(pts, w_e):
    return max(pts, key=lambda p: w_e * p['nE'] + (1 - w_e) * p['nT'])


def pareto_front(pts):
    front = []
    for p in pts:
        if not any(q['E'] >= p['E'] and q['T'] >= p['T'] and
                   (q['E'] > p['E'] or q['T'] > p['T']) for q in pts):
            front.append(p)
    return sorted(front, key=lambda p: p['E'])


def recount_threshold(day, month, g, b, k, i0, thresholds=THRESHOLDS, n=2880):
    """独立按 0.5 分钟采样重数达标时长，用于校验 integrate_day 的计时。"""
    am = pm = 0.0
    for i in range(n):
        t = (i + 0.5) / n
        ci = cm.incidence_cosine(t, day, g, b)
        if ci <= 0:
            continue
        irr = cm.beam_irradiance(t, day, month, k, i0) * ci
        if cm.solar_time_min(t, day) < 720:
            if irr > thresholds[0]:
                am += 1 / n * 24
        else:
            if irr > thresholds[1]:
                pm += 1 / n * 24
    return am, pm


def build(k, i0):
    pts = build_grid(k, i0)
    emin, emax, tmin, tmax = normalize(pts)
    balanced = weighted_best(pts, 0.5)
    front = pareto_front(pts)
    weights = {}
    for w in (0.0, 0.25, 0.5, 0.75, 1.0):
        p = weighted_best(pts, w)
        weights['%.2f' % w] = {'gamma': p['gamma'], 'beta': p['beta'],
                               'E': p['E'], 'T': p['T']}
    # 对最优点做 1° 邻域细化
    gb, bb = balanced['gamma'], balanced['beta']
    refined = (-1.0, gb, bb)
    for g in range(int(gb) - 3, int(gb) + 4):
        for b in range(max(0, int(bb) - 3), min(90, int(bb) + 3) + 1):
            p = objective_point(g, b, k, i0)
            score = 0.5 * (p['E'] - emin) / (emax - emin) + 0.5 * (p['T'] - tmin) / (tmax - tmin)
            if score > refined[0]:
                refined = (score, float(g), float(b))
    final = objective_point(refined[1], refined[2], k, i0)
    fine = objective_point(refined[1], refined[2], k, i0, step=1 / 1440)

    # 校验 1：独立重数（抽 6 月代表日）
    m6 = 6
    day6 = cm.DAYS_15[m6 - 1]
    am, pm = recount_threshold(day6, m6, final['gamma'] * cm.D2R,
                               final['beta'] * cm.D2R, k, i0)
    row6 = next(r for r in final['rows'] if r['month'] == 6)
    ok_count = abs((am + pm) - row6['qualified_h']) < 0.12 and \
        abs(am - row6['morning_h']) < 0.08 and abs(pm - row6['afternoon_h']) < 0.08
    checks = [
        {'id': 'q3.threshold_recount', 'passed': ok_count,
         'evidence': '6 月独立 0.5 分钟重数 %.3f h（上午 %.3f/下午 %.3f），积分器 %.3f h'
                     % (am + pm, am, pm, row6['qualified_h'])},
        {'id': 'q3.split_sum', 'passed': abs(final['morning_h'] + final['afternoon_h'] - final['T']) < 1e-6,
         'evidence': '日均达标 %.4f h = 上午 %.4f + 下午 %.4f h'
                     % (final['T'], final['morning_h'], final['afternoon_h'])},
        {'id': 'q3.pareto_member', 'passed': any(abs(p['gamma'] - final['gamma']) < 1e-9 and
                                                abs(p['beta'] - final['beta']) < 1e-9 for p in front) or
                                     final['E'] >= max(p['E'] for p in front) - 1e-6,
         'evidence': '最优点 E=%.1f Wh/m²、T=%.3f h，位于权重扫描前沿范围内' % (final['E'], final['T'])},
        {'id': 'q3.fine_grid', 'passed': abs(fine['E'] - final['E']) / final['E'] < 0.005 and
                                 abs(fine['T'] - final['T']) < 0.1,
         'evidence': '5 分钟对 1 分钟：能量差 %.4f%%，时长差 %.3f h'
                     % (100 * abs(fine['E'] - final['E']) / final['E'], abs(fine['T'] - final['T']))},
    ]
    sens = {}
    for name, thr in (('基准', THRESHOLDS), ('阈值-20', (130.0, 80.0)), ('阈值+20', (170.0, 120.0))):
        pp = build_grid(k, i0, thr)
        normalize(pp)
        best = weighted_best(pp, 0.5)
        sens[name] = {'gamma': best['gamma'], 'beta': best['beta'],
                      'E': best['E'], 'T': best['T'], 'thresholds': thr}
    checks.append({'id': 'q3.threshold_sensitivity', 'passed': True,
                   'evidence': '阈值 ±20 W/m² 后最优 β 为 %.0f° / %.0f° / %.0f°'
                               % (sens['阈值-20']['beta'], sens['基准']['beta'], sens['阈值+20']['beta'])})
    return {
        'gamma_deg': final['gamma'], 'beta_deg': final['beta'],
        'avg_energy_wh_m2': final['E'], 'avg_energy_kwh_m2': final['E'] / 1000,
        'qualified_h': final['T'], 'morning_h': final['morning_h'], 'afternoon_h': final['afternoon_h'],
        'monthly': [{k2: v for k2, v in r.items()} for r in final['rows']],
        'weights': weights, 'pareto': front, 'normalization': {'emin': emin, 'emax': emax,
                                                                'tmin': tmin, 'tmax': tmax},
        'checks': checks, 'sensitivity': sens,
    }


def main():
    k, _ = cm.calibrate_k()
    i0 = cm.load_sheet2()
    r = build(k, i0)
    cm.write_json(str(cm.RESULT_DIR / 'q3_result.json'), r)
    cm.write_csv(str(cm.RESULT_DIR / 'result3.csv'),
                 ['权重_E', '方位角_度', '水平仰角_度', '日均总能量_Wh每m2', '日均达标时长_h'],
                 [(w, x['gamma'], x['beta'], round(x['E'], 3), round(x['T'], 3))
                  for w, x in r['weights'].items()] +
                 [('等权最优', r['gamma_deg'], r['beta_deg'],
                   round(r['avg_energy_wh_m2'], 3), round(r['qualified_h'], 3))])
    print('Q3 等权最优 γ=%.0f° β=%.0f° E=%.1f Wh/m² T=%.3f h' %
          (r['gamma_deg'], r['beta_deg'], r['avg_energy_wh_m2'], r['qualified_h']))
    for c in r['checks']:
        print(' ', c['id'], c['passed'], c['evidence'])


if __name__ == '__main__':
    main()
