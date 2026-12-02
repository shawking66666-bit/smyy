#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""一键复跑四问，生成结果表与汇总 JSON。"""
import common as C
import q1, q2, q3, q4


def main():
    d = C.load_data()
    a1 = q1.run(d)
    a2 = q2.run(d)
    a3 = q3.run(d, a2)
    a4 = q4.run(d, a2, a3)
    out = {
        'title': '晶硅片产销策略优化',
        'months': C.MONTHS,
        'products': C.PRODUCTS,
        'labels': C.LABELS,
        'q1': {
            'monthly': a1['monthly'],
            'factors': a1['factors'],
            'max_abs_model_gap': max(abs(r[8]) for r in a1['monthly']),
            'breakdown': a1['breakdown'],
            'elasticity': a1['elasticity'],
            'break_even': a1['break_even'],
            'contribution': a1['contribution'],
            'net_check': a1['net_check'],
            'gap': a1['gap']},
        'q2': {k: v for k, v in a2.items() if not k.startswith('_')},
        'q2_profit': a2['_profit'],
        'q2_diag': a2['_diag'],
        'q3': a3,
        'q4': a4,
    }
    C.write_json('results.json', out)
    print('OK results.json  模型误差 %.2f  最优利润 %.2f  融合利润 %.2f' %
          (out['q1']['max_abs_model_gap'], a3['profit'], a4['strategy_level']))
    print('   3 月差额 %.2f 元，反解出被引用公共成本 %.2f 元，最接近第 %d 月（差 %.2f 元）' %
          (abs(a1['gap']['gap']), a1['gap']['implicit'], a1['gap']['nearest'],
           a1['gap']['nearest_delta']))
    print('   区间覆盖 %d/%d，游程检验 z=%.2f；标定利润区间宽度贡献最大的是 %s' %
          (a2['_diag']['coverage']['hit'], a2['_diag']['coverage']['total'],
           a2['_diag']['run_test']['z'],
           max(a2['_diag']['attribution'], key=lambda r: abs(r[3]))[0]))
    print('   信号结构校验 %s；去掉需求信号后策略级利润 %.2f' %
          ('通过' if a4['_diag']['schema_check']['ok'] else '未通过',
           a4['_diag']['ablation'][1][1]))


if __name__ == '__main__':
    main()
