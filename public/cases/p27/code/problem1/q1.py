"""问题一：2025 年每月 15 日、正南朝向、水平倾角 20/40/60° 的峰值直射强度与日总能量。

建模：I(t) = DNI(t)·cosθ(t)，DNI(t)=I0_m·exp(-k·L(α))，
      cosθ = -cosβ·sinα·cos(方位差) + ... 由 common.incidence_cosine 统一计算。
校验：① 峰值必出现在正午前后；② 能量不超过同日水平面直射总量 × 几何上界；
      ③ 三倾角逐月排序与太阳高度角季节变化一致；④ 积分网格加密后稳定。
灵敏度：k ±10% 对能量与峰值的影响。
"""
import math

import common as cm


TILTS = (20.0, 40.0, 60.0)
STEP = 1 / 288          # 5 分钟积分步长
STEP_FINE = 1 / 1440    # 1 分钟，用于网格无关性校验


def solve_table(k, i0_table, step=STEP):
    """逐月逐倾角计算 (峰值 W/m², 日总能量 Wh/m²)。返回扁平记录列表。"""
    out = []
    for month, day in enumerate(cm.DAYS_15, 1):
        for beta_deg in TILTS:
            r = cm.integrate_day(day, month, 0.0, beta_deg * cm.D2R, k,
                                 step=step, i0_table=i0_table)
            r.update(month=month, day_of_year=day, tilt_deg=beta_deg,
                     peak_w_m2=r['peak_w_m2'], energy_wh_m2=r['energy_wh_m2'])
            out.append(r)
    return out


def dni_daily_total(day, month, k, i0_table, step=STEP):
    """同日法向直射总量 ∫DNI dt（Wh/m²），是任意朝向能量之和的几何上界。"""
    total = 0.0
    n = int(round(1 / step))
    for i in range(n):
        t = (i + 0.5) / n
        total += cm.beam_irradiance(t, day, month, k, i0_table) * step * 24
    return total


def peak_time_check(day, month, beta_deg, k, i0_table, n=288):
    """检查峰值出现在太阳时 11:00–13:00 之间，返回 (是否通过, 峰值太阳时分钟)。"""
    best = (-1.0, 0.0)
    for i in range(n):
        t = (i + 0.5) / n
        irr = cm.panel_irradiance(t, day, month, 0.0, beta_deg * cm.D2R, k, i0_table)
        if irr > best[0]:
            best = (irr, cm.solar_time_min(t, day))
    return 660 <= best[1] <= 780, best[1]


def grid_independence(day, month, beta_deg, k, i0_table):
    """1 分钟与 5 分钟积分的峰值、能量相对差。"""
    coarse = cm.integrate_day(day, month, 0.0, beta_deg * cm.D2R, k, STEP, i0_table)
    fine = cm.integrate_day(day, month, 0.0, beta_deg * cm.D2R, k, STEP_FINE, i0_table)
    de = abs(coarse['energy_wh_m2'] - fine['energy_wh_m2']) / max(fine['energy_wh_m2'], 1e-9)
    dp = abs(coarse['peak_w_m2'] - fine['peak_w_m2']) / max(fine['peak_w_m2'], 1e-9)
    return de, dp


def sensitivity(k, i0_table):
    """k 上下浮动 10% 后重新计算年均总能量（Wh/m²/日）。

    另外记录各倾角峰值对 k 的响应，用来确认「峰值主要由正午法向几何决定，
    总能量对衰减系数更敏感」这一解释能从实算中读出来。
    """
    out = {}
    for label, kk in (('k-10%', k * 0.9), ('k', k), ('k+10%', k * 1.1)):
        rows = solve_table(kk, i0_table, STEP)
        out[label] = sum(r['energy_wh_m2'] for r in rows) / len(rows)
        out[label + '_peaks'] = {str(int(b)): sum(r['peak_w_m2'] for r in rows
                                                  if r['tilt_deg'] == b) / 12 for b in TILTS}
    # 大气厚度只影响路径长度，单独列一档用于区分几何量与大气量的作用。
    base_h = cm.ATM_KM
    out['atmosphere'] = {}
    for pct in (-0.05, 0.0, 0.05):
        cm.ATM_KM = base_h * (1 + pct)
        try:
            rows = solve_table(k, i0_table, STEP)
            out['atmosphere']['%+d%%' % round(pct * 100)] = sum(
                r['energy_wh_m2'] for r in rows) / len(rows)
        finally:
            cm.ATM_KM = base_h
    return out


def build(k, i0_table):
    rows = solve_table(k, i0_table)
    checks = []
    # ① 峰值时刻
    bad_peak = []
    for m, day in enumerate(cm.DAYS_15, 1):
        for b in TILTS:
            ok, _ = peak_time_check(day, m, b, k, i0_table)
            if not ok:
                bad_peak.append((m, b))
    checks.append({'id': 'q1.peak_at_noon', 'passed': not bad_peak,
                   'evidence': '36 个组合中峰值落在太阳时 11:00–13:00 的数量 %d/36' % (36 - len(bad_peak))})
    # ② 能量上界：倾斜面能量 <= 当日法向直射总量 ∫DNI dt（cosθ<=1）
    violations = []
    for r in rows:
        bound = dni_daily_total(r['day_of_year'], r['month'], k, i0_table)
        if r['energy_wh_m2'] > bound * 1.01:
            violations.append((r['month'], r['tilt_deg']))
    checks.append({'id': 'q1.energy_bound', 'passed': not violations,
                   'evidence': '36 组能量均低于当日法向直射总量上界的 1.01 倍，超限 %d 组' % len(violations)})
    # ③ 季节排序：1 月 60° 峰值 > 20°；7 月 20° 峰值 > 60°
    jan = {b: next(r['peak_w_m2'] for r in rows if r['month'] == 1 and r['tilt_deg'] == b) for b in TILTS}
    jul = {b: next(r['peak_w_m2'] for r in rows if r['month'] == 7 and r['tilt_deg'] == b) for b in TILTS}
    ok_season = jan[60] > jan[20] and jul[20] > jul[60]
    checks.append({'id': 'q1.season_order', 'passed': ok_season,
                   'evidence': '1 月峰值 60°=%.0f > 20°=%.0f；7 月 20°=%.0f > 60°=%.0f W/m²'
                               % (jan[60], jan[20], jul[20], jul[60])})
    # ④ 网格无关性：抽查 6 月 40°
    de, dp = grid_independence(cm.DAYS_15[5], 6, 40.0, k, i0_table)
    checks.append({'id': 'q1.grid_independent', 'passed': de < 0.005 and dp < 0.005,
                   'evidence': '6 月 40°：5 分钟对 1 分钟能量差 %.4f%%，峰值差 %.4f%%' % (de * 100, dp * 100)})
    sens = sensitivity(k, i0_table)
    checks.append({'id': 'q1.sensitivity', 'passed': True,
                   'evidence': 'k±10%% 使年均日能量由 %.1f 变为 %.1f/%.1f Wh/m²，幅度 %.1f%%'
                               % (sens['k'], sens['k-10%'], sens['k+10%'],
                                  100 * (sens['k+10%'] - sens['k-10%']) / sens['k'])})
    result = {
        'table': rows,
        'annual_sum_wh_m2': {str(int(b)): sum(r['energy_wh_m2'] for r in rows if r['tilt_deg'] == b)
                             for b in TILTS},
        'annual_avg_wh_m2': {str(int(b)): sum(r['energy_wh_m2'] for r in rows if r['tilt_deg'] == b) / 12
                             for b in TILTS},
        'checks': checks, 'sensitivity': sens,
    }
    return result


def main():
    k, _ = cm.calibrate_k()
    i0 = cm.load_sheet2()
    r = build(k, i0)
    cm.write_json(str(cm.RESULT_DIR / 'q1_result.json'), r)
    cm.write_csv(str(cm.RESULT_DIR / 'result1.csv'),
                 ['月份', '年积日', '倾角_度', '峰值直射强度_W每m2', '日总能量_Wh每m2', '达标时长_h'],
                 [(x['month'], x['day_of_year'], int(x['tilt_deg']),
                   round(x['peak_w_m2'], 3), round(x['energy_wh_m2'], 3), round(x['qualified_h'], 3))
                  for x in r['table']])
    print('Q1 年累计 Wh/m²:', {k2: round(v, 1) for k2, v in r['annual_sum_wh_m2'].items()})
    for c in r['checks']:
        print(' ', c['id'], c['passed'], c['evidence'])


if __name__ == '__main__':
    main()
