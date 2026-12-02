#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""第四问：文本信号抽取、方向校验、结果级融合与策略级融合的可复跑验证。"""
import json
import common as C
import q2 as Q2
import q3 as Q3

SCHEMA = {
    "demand": "float", "ingot": "float", "electricity": "float",
    "confidence": "float", "evidence": "list[str]"
}
CONF_WEIGHTS = (0.0, 0.25, 0.5, 0.75, 1.0)


def make_texts(d):
    out = []
    for m in range(1, C.MONTHS):
        bits = []
        for k in range(4):
            dq = d['q'][m][k] / d['q'][m - 1][k] - 1
            dp = d['p'][m][k] / d['p'][m - 1][k] - 1
            if dq > 0.12:
                bits.append('%s 需求走强' % C.LABELS[k])
            elif dq < -0.12:
                bits.append('%s 需求转弱' % C.LABELS[k])
            if dp > 0.08:
                bits.append('%s 报价上调' % C.LABELS[k])
            elif dp < -0.08:
                bits.append('%s 报价下调' % C.LABELS[k])
        di = d['ingot_price'][m][0] / d['ingot_price'][m - 1][0] - 1
        de = d['elec_price'][m] / d['elec_price'][m - 1] - 1
        if di > 0.05:
            bits.append('单晶方棒采购价上行')
        elif di < -0.05:
            bits.append('单晶方棒采购价回落')
        if de > 0.02:
            bits.append('电价走高')
        elif de < -0.02:
            bits.append('电价回落')
        out.append('；'.join(bits) if bits else '各项因子平稳')
    return out


def parse_signals(text):
    s = dict(demand=1.0, ingot=1.0, electricity=1.0, confidence=0.5, evidence=[])
    rules = [
        ('需求走强', 'demand', 1.04), ('需求转弱', 'demand', 0.96),
        ('采购价上行', 'ingot', 1.03), ('采购价回落', 'ingot', 0.97),
        ('电价走高', 'electricity', 1.02), ('电价回落', 'electricity', 0.98)]
    for kw, key, val in rules:
        if kw in text:
            s[key] = val
            s['evidence'].append(kw)
    s['confidence'] = min(0.95, 0.5 + 0.1 * len(s['evidence']))
    return s


def schema_validate(texts):
    """结构校验：字段齐、类型对、取值在合理区间。"""
    bad = []
    for i, t in enumerate(texts):
        s = parse_signals(t)
        for k in SCHEMA:
            if k not in s:
                bad.append('第 %d 条缺字段 %s' % (i + 1, k))
        for k in ('demand', 'ingot', 'electricity'):
            if not (0.9 <= s[k] <= 1.1):
                bad.append('第 %d 条 %s 越界 %.3f' % (i + 1, k, s[k]))
        if not (0.0 <= s['confidence'] <= 1.0):
            bad.append('第 %d 条置信度越界' % (i + 1))
        if not isinstance(s['evidence'], list):
            bad.append('第 %d 条证据不是列表' % (i + 1))
    return dict(checked=len(texts), errors=bad, ok=not bad)


def direction_hit(d, texts):
    hits = {'demand': 0, 'ingot': 0, 'electricity': 0}
    total = {'demand': 0, 'ingot': 0, 'electricity': 0}
    for i, text in enumerate(texts[:-1]):
        sig = parse_signals(text)
        m = i + 2
        actual = {
            'demand': sum(d['q'][m]) / sum(d['q'][m - 1]) - 1,
            'ingot': d['ingot_price'][m][0] / d['ingot_price'][m - 1][0] - 1,
            'electricity': d['elec_price'][m] / d['elec_price'][m - 1] - 1}
        for k, v in actual.items():
            if abs(v) < 0.01:
                continue
            total[k] += 1
            pred = sig[k] - 1
            if pred * v > 0:
                hits[k] += 1
    return {k: [hits[k], total[k], hits[k] / total[k] if total[k] else 0.0]
            for k in hits}


def confusion(d, texts):
    """命中、反向、无效三类分开数，避免只看命中率掩盖方向反了的情况。"""
    out = {k: dict(hit=0, reverse=0, flat=0) for k in ('demand', 'ingot', 'electricity')}
    for i, text in enumerate(texts[:-1]):
        sig = parse_signals(text)
        m = i + 2
        actual = {
            'demand': sum(d['q'][m]) / sum(d['q'][m - 1]) - 1,
            'ingot': d['ingot_price'][m][0] / d['ingot_price'][m - 1][0] - 1,
            'electricity': d['elec_price'][m] / d['elec_price'][m - 1] - 1}
        for k, v in actual.items():
            pred = sig[k] - 1
            if abs(v) < 0.01:
                out[k]['flat'] += 1
            elif pred == 0:
                out[k]['flat'] += 1
            elif pred * v > 0:
                out[k]['hit'] += 1
            else:
                out[k]['reverse'] += 1
    return out


def _strategy_profit(d, f2, ip_scale=1.0, ep_scale=1.0, demand_scale=1.0):
    f_str = Q3.make_factors(d, f2, ip_scale=ip_scale, ep_scale=ep_scale,
                            demand_scale=demand_scale)
    lo, hi, cap = Q3.bounds(d, f_str['fit'])
    ps, qs, cs, prof = Q3.analytic(f_str, lo, hi, cap)
    return prof


def confidence_sweep(d, f2, sig):
    """把信号强度按置信度打折，看增益随权重单调变化，排除巧合。"""
    rows = []
    for w in CONF_WEIGHTS:
        ds = 1 + (sig['demand'] - 1) * w
        isg = 1 + (sig['ingot'] - 1) * w
        esg = 1 + (sig['electricity'] - 1) * w
        rows.append([w, ds, isg, esg, _strategy_profit(d, f2, isg, esg, ds)])
    return rows


def ablation(d, f2, sig):
    """逐类去掉一类信号，看增益主要来自哪一路。"""
    base = _strategy_profit(d, f2, sig['ingot'], sig['electricity'], sig['demand'])
    rows = [['全部信号', base]]
    rows.append(['去掉需求', _strategy_profit(d, f2, sig['ingot'], sig['electricity'], 1.0)])
    rows.append(['去掉棒价', _strategy_profit(d, f2, 1.0, sig['electricity'], sig['demand'])])
    rows.append(['去掉电价', _strategy_profit(d, f2, sig['ingot'], 1.0, sig['demand'])])
    rows.append(['全部去掉', _strategy_profit(d, f2, 1.0, 1.0, 1.0)])
    return [[nm, v, v - rows[-1][1]] for nm, v in rows]


def run(d=None, f2=None, f3=None, write=True):
    d = d or C.load_data()
    f2 = f2 or Q2.run(d, write=False)
    f3 = f3 or Q3.run(d, f2, write=False)
    texts = make_texts(d)
    sig = parse_signals(texts[-1])
    q = [f2['销量_' + C.PRODUCTS[k]]['point'] * sig['demand'] for k in range(4)]
    p = [f2['售价_' + C.PRODUCTS[k]]['point'] for k in range(4)]
    ip = [f2['棒价_' + C.PRODUCTS[k]]['point'] * sig['ingot'] for k in range(4)]
    other = [f2['其他材料_' + C.PRODUCTS[k]]['point'] for k in range(4)]
    ep = f2['电价']['point'] * sig['electricity']
    r_level = C.forecast_parts(q, p, ip, ep, other, f2['生产公用成本']['point'],
                               f2['_profit']['fixed_labor'], f2['_profit']['selling'],
                               f2['_profit']['admin'], f2['_profit']['finance'],
                               d['unit_cons'][7], d['elec_usage_10k'])
    f_str = Q3.make_factors(d, f2, ip_scale=sig['ingot'], ep_scale=sig['electricity'],
                            demand_scale=sig['demand'])
    lo, hi, cap = Q3.bounds(d, f_str['fit'])
    ps, qs, cs, profit_s = Q3.analytic(f_str, lo, hi, cap)
    hit = direction_hit(d, texts)
    base_q2 = f2['_profit']['point']
    rows = [
        ['结果级融合', r_level['profit'], r_level['profit'] - base_q2,
         json.dumps(sig, ensure_ascii=False)],
        ['策略级融合', profit_s, profit_s - f3['profit'],
         '需求%.2f 棒价%.2f 电价%.2f 置信度%.2f' %
         (sig['demand'], sig['ingot'], sig['electricity'], sig['confidence'])],
        ['定量基准', f3['profit'], 0.0, '无外部信号']]
    conf = confidence_sweep(d, f2, sig)
    abl = ablation(d, f2, sig)
    cmx = confusion(d, texts)
    sch = schema_validate(texts)
    if write:
        C.write_csv('result4.csv', ['方案', '预测利润', '相对对应基准增益', '信号摘要'],
                    [[r[0], round(r[1], 2), round(r[2], 2), r[3]] for r in rows])
        C.write_csv('confidence_sweep.csv',
                    ['置信权重', '需求系数', '棒价系数', '电价系数', '策略级利润'],
                    [[r[0]] + [round(v, 4) for v in r[1:]] for r in conf])
        C.write_csv('ablation.csv', ['信号组合', '策略级利润', '相对全信号的差'],
                    [[r[0], round(r[1], 2), round(r[2], 2)] for r in abl])
    return dict(signal=sig, texts=texts, hit=hit, result_level=r_level['profit'],
                strategy_level=profit_s, strategy_price=ps, strategy_qty=qs,
                math_only=f3['profit'], rows=rows, schema=SCHEMA,
                _diag=dict(confusion=cmx, sweep=conf, ablation=abl, schema_check=sch))


if __name__ == '__main__':
    r = run()
    print('结果级 %.2f，策略级 %.2f' % (r['result_level'], r['strategy_level']))
    print('结构校验', r['_diag']['schema_check']['ok'], '反向计数', r['_diag']['confusion'])
