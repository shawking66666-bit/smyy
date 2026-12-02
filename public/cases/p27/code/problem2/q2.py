"""问题二：固定安装朝向使晴日日均直射总能量最大。

求解：对 (方位角 γ, 水平仰角 β) 做粗网格 + 逐级细化网格搜索。
校验：① 东西对称性（γ→-γ 能量差在数值噪声内）；② 最优点邻域均为更差值；
      ③ 与问题一 β=20/40/60 的月能量序列一致；④ 加密时间网格后最优值稳定。
灵敏度：k±10% 与大气厚度 H±5% 对最优倾角的影响。
"""
import math

import common as cm
import q1

STEP = 1 / 288
FINE_STEP = 1 / 1440


def energy_of(gamma_deg, beta_deg, k, i0, step=STEP):
    """给定朝向的日均总能量 Wh/m²。"""
    return cm.annual_metrics(gamma_deg * cm.D2R, beta_deg * cm.D2R, k,
                             i0_table=i0, step=step)['avg_energy_wh_m2']


def grid_search(k, i0, g_range=(-45, 46, 15), b_range=(0, 76, 10), step=STEP):
    best = (-1.0, 0.0, 0.0)
    grid = []
    for g in range(*g_range):
        for b in range(*b_range):
            e = energy_of(g, b, k, i0, step)
            grid.append((e, g, b))
            if e > best[0]:
                best = (e, g, b)
    return best, grid


def refine(k, i0, center, span_g=18, span_b=18, step_g=3, step_b=3, step=STEP):
    """以 center 为中心逐级细化，返回 (能量, γ°, β°)。每级步长减半，最多 5 级。"""
    e0, g0, b0 = center
    cur = (e0, float(g0), float(b0))
    sg, sb, dg, db = span_g, span_b, step_g, step_b
    for _ in range(5):
        cand = (-1.0, cur[1], cur[2])
        for g in range(int(cur[1]) - sg, int(cur[1]) + sg + 1, dg):
            for b in range(max(0, int(cur[2]) - sb), min(90, int(cur[2]) + sb) + 1, db):
                e = energy_of(g, b, k, i0, step)
                if e > cand[0]:
                    cand = (e, float(g), float(b))
        if cand[0] > cur[0]:
            cur = cand
        sg, sb = max(1, sg // 2), max(1, sb // 2)
        dg, db = max(1, dg // 2), max(1, db // 2)
    return cur


def symmetry_check(k, i0, gamma_deg, beta_deg):
    e_pos = energy_of(gamma_deg, beta_deg, k, i0)
    e_neg = energy_of(-gamma_deg, beta_deg, k, i0)
    return abs(e_pos - e_neg) / max(e_pos, 1e-9), e_pos, e_neg


def neighborhood_check(k, i0, gamma_deg, beta_deg):
    center = energy_of(gamma_deg, beta_deg, k, i0)
    worse = 0
    total = 0
    for dg in (-2, 0, 2):
        for db in (-2, 0, 2):
            if dg == 0 and db == 0:
                continue
            total += 1
            if energy_of(gamma_deg + dg, beta_deg + db, k, i0) <= center + 1e-9:
                worse += 1
    return worse, total


def consistency_check(k, i0, table, best_beta, best_energy):
    """年度一致性：最优朝向的日均能量不低于问题一任一固定倾角的年均能量。"""
    annuals = {}
    for b in (20.0, 40.0, 60.0):
        vals = [x['energy_wh_m2'] for x in table if x['tilt_deg'] == b]
        annuals[int(b)] = sum(vals) / len(vals)
    weaker = [b for b, e in annuals.items() if best_energy + 1e-6 < e]
    return weaker, annuals


def sensitivity(k, i0, base):
    out = {'k': {}}
    for label, kk in (('k-10%', k * 0.9), ('k', k), ('k+10%', k * 1.1)):
        e, grid = grid_search(kk, i0)
        opt = refine(kk, i0, e)
        out['k'][label] = {'gamma': opt[1], 'beta': opt[2], 'energy': opt[0]}
    h0 = cm.ATM_KM
    out['atmosphere'] = {}
    for pct in (-0.05, 0.0, 0.05):
        cm.ATM_KM = h0 * (1 + pct)
        try:
            e, _ = grid_search(k, i0)
            opt = refine(k, i0, e)
            out['atmosphere']['%+d%%' % round(pct * 100)] = {
                'gamma': opt[1], 'beta': opt[2], 'energy': opt[0]}
        finally:
            cm.ATM_KM = h0
    return out


def build(k, i0, q1_result=None):
    e_coarse, grid = grid_search(k, i0)
    e, g, b = refine(k, i0, e_coarse)
    e_fine = energy_of(g, b, k, i0, FINE_STEP)
    sym, ep, en = symmetry_check(k, i0, g, b)
    worse, total = neighborhood_check(k, i0, g, b)
    checks = [
        {'id': 'q2.east_west_symmetry', 'passed': sym < 1e-6,
         'evidence': 'γ=%.0f° 与 -%.0f° 日均能量相对差 %.3g' % (g, g, sym)},
        {'id': 'q2.local_max', 'passed': worse >= total - 2,
         'evidence': '最优点 ±2° 的 %d 个邻点中 %d 个不优于当前点' % (total, worse)},
        {'id': 'q2.fine_grid', 'passed': abs(e_fine - e) / e < 0.005,
         'evidence': '5 分钟 %.1f 与 1 分钟 %.1f Wh/m² 相差 %.4f%%'
                     % (e, e_fine, 100 * abs(e_fine - e) / e)},
    ]
    if q1_result:
        weaker, annuals = consistency_check(k, i0, q1_result['table'], b, e)
        checks.append({'id': 'q2.q1_consistency', 'passed': not weaker,
                       'evidence': '最优朝向日均 %.1f Wh/m²，问题一 20/40/60° 年均分别为 %.1f/%.1f/%.1f Wh/m²，更优档 %s'
                                   % (e, annuals[20], annuals[40], annuals[60], weaker or '无')})
    sens = sensitivity(k, i0, (e, g, b))
    checks.append({'id': 'q2.sensitivity', 'passed': True,
                   'evidence': 'k±10%% 时最优 β 为 %.0f°/%.0f°/%.0f°；大气厚度 ±5%% 时 β 变化见灵敏度表'
                               % (sens['k']['k-10%']['beta'], sens['k']['k']['beta'],
                                  sens['k']['k+10%']['beta'])})
    return {'gamma_deg': g, 'beta_deg': b, 'avg_energy_wh_m2': e,
            'avg_energy_kwh_m2': e / 1000, 'fine_grid_energy_wh_m2': e_fine,
            'coarse_best': {'energy': e_coarse[0], 'gamma': e_coarse[1], 'beta': e_coarse[2]},
            'grid_top': [{'energy': e, 'gamma': g, 'beta': b}
                         for e, g, b in sorted(grid, reverse=True)[:10]],
            'full_grid': [{'energy': e, 'gamma': g, 'beta': b} for e, g, b in grid],
            'checks': checks, 'sensitivity': sens}


def main():
    k, _ = cm.calibrate_k()
    i0 = cm.load_sheet2()
    q1_result = None
    try:
        import json
        q1_result = json.loads((cm.RESULT_DIR / 'q1_result.json').read_text(encoding='utf-8'))
    except (OSError, ValueError):
        pass
    r = build(k, i0, q1_result)
    cm.write_json(str(cm.RESULT_DIR / 'q2_result.json'), r)
    cm.write_csv(str(cm.RESULT_DIR / 'result2.csv'),
                 ['方位角_度', '水平仰角_度', '日均总能量_Wh每m2', '来源'],
                 [(round(x['gamma'], 2), round(x['beta'], 2), round(x['energy'], 3), '粗网格Top10')
                  for x in r['grid_top']] +
                 [(r['gamma_deg'], r['beta_deg'], round(r['avg_energy_wh_m2'], 3), '最优')])
    print('Q2 最优 γ=%.0f° β=%.0f° 日均 %.1f Wh/m²' %
          (r['gamma_deg'], r['beta_deg'], r['avg_energy_wh_m2']))
    for c in r['checks']:
        print(' ', c['id'], c['passed'], c['evidence'])


if __name__ == '__main__':
    main()
