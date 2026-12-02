"""一键复跑入口：顺序执行 q1 → q2 → q3，并汇总 results.json。"""
import json
import sys
import time

import common as cm


def main():
    t0 = time.time()
    k, calib = cm.calibrate_k(verbose=True)
    i0 = cm.load_sheet2()
    print('I0 表：', i0)
    print('代表日年积日：', cm.DAYS_15)
    import q1, q2, q3
    r1 = q1.build(k, i0)
    cm.write_json(str(cm.RESULT_DIR / 'q1_result.json'), r1)
    cm.write_csv(str(cm.RESULT_DIR / 'result1.csv'),
                 ['月份', '年积日', '倾角_度', '峰值直射强度_W每m2', '日总能量_Wh每m2', '达标时长_h'],
                 [(x['month'], x['day_of_year'], int(x['tilt_deg']),
                   round(x['peak_w_m2'], 3), round(x['energy_wh_m2'], 3), round(x['qualified_h'], 3))
                  for x in r1['table']])
    r2 = q2.build(k, i0, r1)
    cm.write_json(str(cm.RESULT_DIR / 'q2_result.json'), r2)
    cm.write_csv(str(cm.RESULT_DIR / 'result2.csv'),
                 ['方位角_度', '水平仰角_度', '日均总能量_Wh每m2', '来源'],
                 [(round(x['gamma'], 2), round(x['beta'], 2), round(x['energy'], 3), '粗网格Top10')
                  for x in r2['grid_top']] +
                 [(r2['gamma_deg'], r2['beta_deg'], round(r2['avg_energy_wh_m2'], 3), '最优')])
    r3 = q3.build(k, i0)
    cm.write_json(str(cm.RESULT_DIR / 'q3_result.json'), r3)
    cm.write_csv(str(cm.RESULT_DIR / 'result3.csv'),
                 ['权重_E', '方位角_度', '水平仰角_度', '日均总能量_Wh每m2', '日均达标时长_h'],
                 [(w, x['gamma'], x['beta'], round(x['E'], 3), round(x['T'], 3))
                  for w, x in r3['weights'].items()] +
                 [('等权最优', r3['gamma_deg'], r3['beta_deg'],
                   round(r3['avg_energy_wh_m2'], 3), round(r3['qualified_h'], 3))])
    results = {
        'schema': 1,
        'meta': {'elapsed_s': round(time.time() - t0, 2), 'python': sys.version.split()[0],
                 'integrator': '5 min step, spherical-shell atmosphere'},
        'constants': {'lat_deg': cm.LAT_DEG, 'lon_deg': cm.LON_DEG,
                      'atm_km': cm.ATM_KM, 'earth_r_km': cm.EARTH_R_KM,
                      'k_per_km': k, 'i0_month': cm.load_sheet2(),
                      'calibration_points': len(calib)},
        'q1': {'annual_sum_wh_m2': r1['annual_sum_wh_m2'],
               'annual_avg_wh_m2': r1['annual_avg_wh_m2'],
               'peak_20_jul': next(x['peak_w_m2'] for x in r1['table']
                                   if x['month'] == 7 and x['tilt_deg'] == 20),
               'checks': r1['checks'], 'sensitivity': r1['sensitivity']},
        'q2': {'gamma_deg': r2['gamma_deg'], 'beta_deg': r2['beta_deg'],
               'avg_daily_energy_wh_m2': r2['avg_energy_wh_m2'],
               'avg_daily_energy_kwh_m2': r2['avg_energy_kwh_m2'],
               'checks': r2['checks'], 'sensitivity': r2['sensitivity']},
        'q3': {'gamma_deg': r3['gamma_deg'], 'beta_deg': r3['beta_deg'],
               'avg_daily_energy_wh_m2': r3['avg_energy_wh_m2'],
               'avg_daily_energy_kwh_m2': r3['avg_energy_kwh_m2'],
               'qualified_hours': r3['qualified_h'],
               'morning_hours': r3['morning_h'], 'afternoon_hours': r3['afternoon_h'],
               'weights': r3['weights'], 'checks': r3['checks'],
               'sensitivity': r3['sensitivity']},
    }
    cm.write_json(str(cm.RESULT_DIR / 'results.json'), results)
    print('\n汇总 results.json 已写入', cm.RESULT_DIR)
    print('Q2 最优 γ=%.1f β=%.1f，日均 %.2f Wh/m²'
          % (r2['gamma_deg'], r2['beta_deg'], r2['avg_energy_wh_m2']))
    print('Q3 等权 γ=%.1f β=%.1f，日均 %.2f Wh/m²，达标 %.3f h'
          % (r3['gamma_deg'], r3['beta_deg'], r3['avg_energy_wh_m2'], r3['qualified_h']))
    print('耗时 %.1f s' % results['meta']['elapsed_s'])


if __name__ == '__main__':
    main()
