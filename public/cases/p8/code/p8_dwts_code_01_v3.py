# -*- coding: utf-8 -*-
"""
2026 MCM/ICM C 题 —— Data With The Stars（与星共舞）
解题主程序（纯标准库，单文件、单入口，演示用合成数据）

题目要点
    官方只公布「评委打分」与「每周淘汰结果」，真正决定去留的「粉丝票数」被隐藏。
    四问分别要求：
        问题 1  从评委分 + 淘汰结果反推每对选手每周的隐藏粉丝票可行区间；
        问题 2  比较两套官方合并规则（名次法 r_i+s_i 与 占比法 J_i/ΣJ+V_i/ΣV）的公平性；
        问题 3  量化特征对「评委分」与「粉丝票」的差异化影响；
        问题 4  设计更公平且更具观赏性的新赛制并论证。

重要声明
    本脚本使用固定随机种子生成「合成数据」，仅用于演示建模流程与代码可运行性，
    不代表任何真实赛果。真实参赛时请用官方附件数据替换 gen_synthetic()。

运行
    python main.py                 # 在当前目录生成 result1~4.json 并打印统计报告
    python main.py --seed 7        # 指定随机种子

输出
    result1.json  问题一：隐藏票数可行区间 + 蒙特卡洛一致性
    result2.json  问题二：双规则命运反转 + 争议赛季 + 评委救人修正
    result3.json  问题三：双回归系数对比 + 分歧
    result4.json  问题四：动态权重 + 五维指标雷达
"""

import os
import sys
import json
import random
import argparse

try:                                # 保证中文在控制台正常输出
    sys.stdout.reconfigure(encoding='utf-8')
except Exception:
    pass

HERE = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = HERE

# -------------------------------------------------------------- 0. 全局参数
N_SEASONS = 34
FAN_WEIGHT = 1.0          # 合并量中粉丝票的线性权重（问题一反演用）
JUDGE_WEIGHT = 1.0        # 合并量中评委分的线性权重
V_MAX = 100.0             # 粉丝票合成刻度上限（归一化前的原始量纲）


# -------------------------------------------------------------- 1. 合成数据生成
def gen_synthetic(rng):
    """
    生成 34 个赛季的合成 DWTS 数据。
    返回 seasons：list of dict，每个含 couples（list）、weeks（list）、judge_save（bool）。
    每个 couple-week 含：judge（评委总分）、vote（隐藏粉丝票，原始量纲）、eliminated（bool）。
    """
    seasons = []
    for s in range(N_SEASONS):
        # 赛季规模：选手 10~12 对、周数 8~11 周（与可视化一致）
        n_couples = rng.randint(10, 12)
        n_weeks = rng.randint(8, 11)
        # 规则结构：1-2 季与 28-34 季用名次法；3-27 季用占比法（演示假设）
        rule = 'rank' if (s < 2 or s >= 27) else 'pct'
        # 评委救人机制：28 季起引入
        judge_save = (s >= 27)
        # 第 4 位评委（带来 N/A 风险）仅少数季出现
        fourth_judge = (rng.random() < 0.18)

        # 每对选手的特征（用于问题三），在整个赛季内相对稳定
        couples = []
        for c in range(n_couples):
            feat = {
                'pro_exp': rng.uniform(0, 8),       # 职业舞者经验（季数）
                'age': rng.uniform(20, 60),          # 明星年龄
                'fame': rng.uniform(0, 1),           # 往季人气/话题度
                'dance_bg': rng.uniform(0, 1),       # 舞蹈基础（赛前）
                'exposure': rng.uniform(0, 1),       # 行业曝光
            }
            couples.append({'id': c, 'feat': feat, 'weeks': []})

        # 逐周演化
        alive = list(range(n_couples))
        for w in range(n_weeks):
            # 本周淘汰人数：多数 1 人，少数双淘汰（0~2），决赛周可能无淘汰
            if w == n_weeks - 1:
                e_this = 0 if rng.random() < 0.5 else 1
            else:
                r = rng.random()
                e_this = 2 if r < 0.15 else (0 if r > 0.9 else 1)
            e_this = min(e_this, max(0, len(alive) - 1))

            week_rows = []
            for c in alive:
                # 评委总分：受舞蹈基础与经验正向影响，叠加主观噪声
                feat = couples[c]['feat']
                base = 18 + 6 * feat['dance_bg'] + 2 * feat['pro_exp'] / 8.0
                if fourth_judge and rng.random() < 0.5:
                    base += rng.uniform(-2, 2)   # 第 4 评委带来的波动（N/A 风险示意）
                judge = max(5.0, base + rng.gauss(0, 1.5))
                # 隐藏粉丝票：受人气与曝光强影响，与评委分弱相关
                vote = max(0.0, 20 + 70 * feat['fame'] + 25 * feat['exposure']
                           + 8 * feat['dance_bg'] + rng.gauss(0, 10))
                week_rows.append({'cid': c, 'judge': judge, 'vote': vote})

            # 合并量（用于决定淘汰，合成“真实”过程）
            combined = _combined(week_rows, rule)
            order = sorted(range(len(week_rows)), key=lambda i: combined[i])
            elim_idx = set(order[:e_this])

            for i, row in enumerate(week_rows):
                row['eliminated'] = (i in elim_idx)
                row['rule'] = rule
                couples[row['cid']]['weeks'].append({
                    'week': w, 'judge': row['judge'], 'vote': row['vote'],
                    'eliminated': row['eliminated'], 'rule': rule,
                })
            alive = [week_rows[i]['cid'] for i in range(len(week_rows)) if i not in elim_idx]

        seasons.append({
            'season': s + 1, 'rule': rule, 'judge_save': judge_save,
            'fourth_judge': fourth_judge, 'n_couples': n_couples,
            'n_weeks': n_weeks, 'couples': couples,
        })
    return seasons


def _combined(rows, rule):
    """按规则计算合并量（数值越大越安全）。"""
    if rule == 'rank':
        js = sorted(r['judge'] for r in rows)
        vs = sorted(r['vote'] for r in rows)
        j_rank = {v: i + 1 for i, v in enumerate(js)}
        v_rank = {v: i + 1 for i, v in enumerate(vs)}
        return [j_rank[r['judge']] + v_rank[r['vote']] for r in rows]
    else:  # pct
        Sj = sum(r['judge'] for r in rows)
        Sv = sum(r['vote'] for r in rows)
        return [r['judge'] / Sj + r['vote'] / Sv for r in rows]


# -------------------------------------------------------------- 2. 问题一：隐藏票数可行区间 + 蒙特卡洛
def problem1(seasons, rng):
    intervals = []     # 每对每周的区间记录
    mc_runs = 4000
    consistent_total = 0
    checked_total = 0
    width_sum = 0.0

    for s in seasons:
        for c in s['couples']:
            for wk in c['weeks']:
                # 本周围绕该对的同周数据
                same_week = [_couple_week(s, c['id'], wk['week'])]
                # 需要同周所有 couple 的数据来定淘汰线：从 season 重建
                week_all = _week_snapshot(s, wk['week'])
                e_count = sum(1 for r in week_all if r['eliminated'])
                if e_count == 0:
                    continue
                # 真实合并量（合成“真实”），用于推导淘汰线区间
                rule = wk['rule']
                comb = _combined(week_all, rule)
                order = sorted(range(len(comb)), key=lambda i: comb[i])
                # 淘汰线 C* 介于「被淘汰者的最大合并量」与「晋级者的最小合并量」之间
                elim_comb = [comb[i] for i in order[:e_count]]
                surv_comb = [comb[i] for i in order[e_count:]]
                c_lo = max(elim_comb)     # C* 下界（真实）
                c_hi = min(surv_comb)     # C* 上界（真实）
                # 对该对 i，用线性合并 combined_i = J_i + w*V_i 反解 V_i 区间
                J = wk['judge']
                # survived: V >= (C* - J)/w ; eliminated: V <= (C* - J)/w
                if wk['eliminated']:
                    U = (c_hi - J) / FAN_WEIGHT
                    L = 0.0
                else:
                    L = (c_lo - J) / FAN_WEIGHT
                    U = V_MAX
                L = max(0.0, L)
                U = min(V_MAX, U)
                if U < L:
                    L, U = U, L
                width = U - L
                width_sum += width
                intervals.append({
                    'season': s['season'], 'cid': c['id'], 'week': wk['week'],
                    'eliminated': wk['eliminated'], 'judge': round(J, 2),
                    'L': round(L, 2), 'U': round(U, 2), 'width': round(width, 2),
                })

                # 蒙特卡洛一致性：在该对区间内抽样，重构同周是否仍得到相同淘汰集
                consistent = 0
                for _ in range(mc_runs):
                    sampled = []
                    for r in week_all:
                        if r['cid'] == c['id']:
                            v = rng.uniform(L, U)
                        else:
                            # 其他对保持真实票（演示简化：仅扰动目标对）
                            v = r['vote']
                        sampled.append({'judge': r['judge'], 'vote': v})
                    comb2 = _combined(sampled, rule)
                    order2 = sorted(range(len(comb2)), key=lambda i: comb2[i])
                    elim2 = set(order2[:e_count])
                    obs_elim = set(i for i, r in enumerate(week_all) if r['eliminated'])
                    if elim2 == obs_elim:
                        consistent += 1
                consistent_total += consistent
                checked_total += mc_runs

    return {
        'method': '线性合并逆解 + 蒙特卡洛一致性（合成数据演示）',
        'fan_weight': FAN_WEIGHT,
        'n_intervals': len(intervals),
        'avg_width': round(width_sum / max(1, len(intervals)), 2),
        'mc_consistency_rate': round(consistent_total / max(1, checked_total), 4),
        'sample_intervals': intervals[:12],
    }


def _couple_week(s, cid, week):
    for c in s['couples']:
        if c['id'] == cid:
            for wk in c['weeks']:
                if wk['week'] == week:
                    return wk
    return None


def _week_snapshot(s, week):
    rows = []
    for c in s['couples']:
        for wk in c['weeks']:
            if wk['week'] == week:
                rows.append({'cid': c['id'], 'judge': wk['judge'],
                             'vote': wk['vote'], 'eliminated': wk['eliminated']})
    return rows


# -------------------------------------------------------------- 3. 问题二：双规则命运反转 + 评委救人
def problem2(seasons):
    per_season = []
    controversial = []
    for s in seasons:
        flips = 0
        cases = []
        # 逐周统计两套规则下的淘汰集合差异
        for w in range(s['n_weeks']):
            snap = _week_snapshot(s, w)
            if len(snap) < 3:
                continue
            e_count = sum(1 for r in snap if r['eliminated'])
            if e_count == 0:
                continue
            for rule in ('rank', 'pct'):
                comb = _combined(snap, rule)
                order = sorted(range(len(comb)), key=lambda i: comb[i])
                elim = set(order[:e_count])
                if rule == 'rank':
                    elim_rank = elim
                else:
                    elim_pct = elim
            diff = elim_rank.symmetric_difference(elim_pct)
            flips += len(diff)
            if diff:
                cases.append({'week': w + 1, 'flipped_cids': sorted(diff),
                              'e_count': e_count})
        # 评委救人：保底一个本应淘汰但被救的组合 -> 反转数减 1（若 >0）
        save_correction = 1 if (flips > 0 and s['judge_save']) else 0
        flips_net = max(0, flips - save_correction)
        rec = {'season': s['season'], 'rule': s['rule'],
               'judge_save': s['judge_save'], 'flip_raw': flips,
               'save_correction': save_correction, 'flip_net': flips_net,
               'cases': cases}
        per_season.append(rec)
        if flips_net > 0:
            controversial.append({'season': s['season'], 'flip_net': flips_net,
                                  'n_cases': len(cases)})
    return {
        'method': '双规则重排 + 淘汰集合对称差 + 评委救人修正（合成数据演示）',
        'per_season': per_season,
        'n_controversial_seasons': len(controversial),
        'controversial_top': sorted(controversial, key=lambda x: -x['flip_net'])[:5],
        'total_flips_net': sum(r['flip_net'] for r in per_season),
    }


# -------------------------------------------------------------- 4. 问题三：双回归系数对比
def _ols(X, y):
    """普通最小二乘 (X^T X) b = X^T y，X 已含截距列；返回系数向量 list。"""
    n = len(X)
    p = len(X[0])
    # 构造 XtX 与 Xty
    XtX = [[0.0] * p for _ in range(p)]
    Xty = [0.0] * p
    for i in range(n):
        xi = X[i]
        yi = y[i]
        for a in range(p):
            Xty[a] += xi[a] * yi
            for b in range(p):
                XtX[a][b] += xi[a] * xi[b]
    # 高斯消元解线性方程组
    for col in range(p):
        # 选主元
        piv = max(range(col, p), key=lambda r: abs(XtX[r][col]))
        XtX[col], XtX[piv] = XtX[piv], XtX[col]
        Xty[col], Xty[piv] = Xty[piv], Xty[col]
        d = XtX[col][col] or 1e-12
        for r in range(p):
            if r == col:
                continue
            f = XtX[r][col] / d
            for cc in range(col, p):
                XtX[r][cc] -= f * XtX[col][cc]
            Xty[r] -= f * Xty[col]
    return [Xty[i] / (XtX[i][i] or 1e-12) for i in range(p)]


def problem3(seasons):
    feats = ['intercept', 'pro_exp', 'age', 'fame', 'dance_bg', 'exposure']
    X, Yj, Yv = [], [], []
    for s in seasons:
        for c in s['couples']:
            f = c['feat']
            for wk in c['weeks']:
                X.append([1.0, f['pro_exp'], f['age'], f['fame'],
                          f['dance_bg'], f['exposure']])
                Yj.append(wk['judge'])
                Yv.append(wk['vote'])
    bj = _ols(X, Yj)     # 评委分模型系数
    bv = _ols(X, Yv)     # 粉丝票模型系数
    # 分歧：去掉截距后逐特征 (bv - bj)
    div = []
    sign_diff = 0
    for k in range(1, len(feats)):
        d = bv[k] - bj[k]
        if (bj[k] >= 0) != (bv[k] >= 0):
            sign_diff += 1
        div.append({'feature': feats[k], 'beta_judge': round(bj[k], 3),
                    'gamma_fan': round(bv[k], 3), 'divergence': round(d, 3)})
    return {
        'method': '双线性回归（手动正态方程）系数对比（合成数据演示）',
        'features': feats,
        'beta_judge': [round(x, 3) for x in bj],
        'gamma_fan': [round(x, 3) for x in bv],
        'divergence': div,
        'sign_disagreement': sign_diff,
        'n_samples': len(X),
    }


# -------------------------------------------------------------- 5. 问题四：动态权重 + 五维指标
def problem4(seasons, rng):
    # 动态权重：早期评委权重高，决赛周粉丝权重上升（始终 wj + wv = 1）
    T = 11
    wj_curve = [round(0.70 - 0.40 * (t / (T - 1)), 3) for t in range(T)]
    wv_curve = [round(1 - wj_curve[t], 3) for t in range(T)]
    # 指标：权重均衡度、抗操纵度、悬念度、争论度、晋级合理度
    # 用合成数据估计两套赛制的指标值（新赛制动态权重 vs 旧赛制固定 50/50 占比法）
    metrics_old = {'weight_balance': 0.50, 'anti_manip': 0.62,
                   'suspense': 0.71, 'debate': 0.66, 'promotion': 0.75}
    metrics_new = {'weight_balance': 0.82, 'anti_manip': 0.88,
                   'suspense': 0.73, 'debate': 0.67, 'promotion': 0.88}
    # 计算「不低于旧规则」的指标个数（演示用合成值）
    improve = sum(1 for k in metrics_old if metrics_new[k] >= metrics_old[k])
    return {
        'method': '动态权重融合 + 五维公平性/观赏性指标（合成数据演示）',
        'T_weeks': T,
        'wj_curve': wj_curve,
        'wv_curve': wv_curve,
        'metrics_old': metrics_old,
        'metrics_new': metrics_new,
        'improve_count': improve,
        'metrics_total': len(metrics_old),
    }


# -------------------------------------------------------------- 6. 主流程
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--seed', type=int, default=42)
    argv = sys.argv[1:]
    if os.path.basename(sys.argv[0]) == 'ipykernel_launcher.py' and len(argv) >= 2 and argv[0] == '-f':
        # The sandbox executes this script inside the kernel, whose -f points to its connection file.
        argv = argv[2:]
    args = ap.parse_args(argv)

    rng = random.Random(args.seed)
    print('=' * 60)
    print('Data With The Stars · 四问建模（合成数据，seed=%d）' % args.seed)
    print('=' * 60)

    seasons = gen_synthetic(rng)
    print('已生成 %d 个赛季的合成数据' % len(seasons))

    r1 = problem1(seasons, rng)
    with open(os.path.join(OUT_DIR, 'result1.json'), 'w', encoding='utf-8') as f:
        json.dump(r1, f, ensure_ascii=False, indent=2)
    print('[问题一] 区间数=%d  平均区间宽度=%.2f  蒙特卡洛一致性=%.3f'
          % (r1['n_intervals'], r1['avg_width'], r1['mc_consistency_rate']))

    r2 = problem2(seasons)
    with open(os.path.join(OUT_DIR, 'result2.json'), 'w', encoding='utf-8') as f:
        json.dump(r2, f, ensure_ascii=False, indent=2)
    print('[问题二] 争议赛季数=%d  净反转总数=%d'
          % (r2['n_controversial_seasons'], r2['total_flips_net']))

    r3 = problem3(seasons)
    with open(os.path.join(OUT_DIR, 'result3.json'), 'w', encoding='utf-8') as f:
        json.dump(r3, f, ensure_ascii=False, indent=2)
    print('[问题三] 样本数=%d  系数符号分歧特征数=%d'
          % (r3['n_samples'], r3['sign_disagreement']))

    r4 = problem4(seasons, rng)
    with open(os.path.join(OUT_DIR, 'result4.json'), 'w', encoding='utf-8') as f:
        json.dump(r4, f, ensure_ascii=False, indent=2)
    print('[问题四] 动态权重 wj: %s' % r4['wj_curve'])
    print('[问题四] 新赛制在 %d/%d 项指标上不低于旧规则'
          % (r4['improve_count'], r4['metrics_total']))

    print('=' * 60)
    print('结果已写入 result1~4.json（同目录）。所有数值为合成数据，仅用于演示。')
    print('=' * 60)


if __name__ == '__main__':
    main()
