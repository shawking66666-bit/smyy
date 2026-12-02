# -*- coding: utf-8 -*-
"""问题一：球队实力与需求预测基础模型（Elo + 删失对数正态需求 + 回测验证）。"""
import json
import math
import statistics

import case_config as cfg
import common as C


def solve():
    games = C.load_games()
    records, season_end = C.elo_season(games)

    # ---- 建模求解 1：Elo 全史回测 ----
    val = C.elo_validation(records)
    fever_elo_end = season_end[cfg.__dict__.get("BASE_SEASON", 2025)][C.TARGET_TEAM]
    league_2025 = {t: season_end[2025][t] for t in C.LEAGUE_2025 if t in season_end[2025]}
    strength_rank = sorted(league_2025.items(), key=lambda kv: -kv[1])
    fever_rank = [t for t, _ in strength_rank].index(C.TARGET_TEAM) + 1

    # 2026 赛季期望胜场：用 2025 赛程逐场胜率，强度=2025 季末值
    wins_base = C.team_expected_wins(records, C.TARGET_TEAM, 2025)
    wins_injury = C.team_expected_wins(records, C.TARGET_TEAM, 2025,
                                       shift=C.ASSUMP["elo_injury"])
    # 2025 实际胜场（比分统计）供对照
    wins_actual_2025 = sum(
        1.0 for r in records
        if r["season"] == 2025 and ((r["home"] == C.TARGET_TEAM and r["home_win"] == 1.0)
                                    or (r["away"] == C.TARGET_TEAM and r["home_win"] == 0.0)))
    # 伤停敏感性：冲击量扫描
    injury_scan = []
    for shift in (0, 50, 100, 150, 200, 250):
        injury_scan.append({"shift": shift,
                            "wins": C.team_expected_wins(records, C.TARGET_TEAM, 2025, shift=shift)})

    # ---- 建模求解 2：删失对数正态需求 ----
    samples = C.build_demand_sample(games, records)
    beta, sigma, fit_info = C.fit_censored_lognormal(samples)
    demand_val = C.demand_validation(samples, beta, sigma)

    # 校验 1：需求预测逐行明细（验证集：2022 时序后 30%）
    detail = []
    for s in samples:
        if s["season"] != 2022:
            continue
        pred = C.predict_attendance(beta, sigma, s)
        detail.append({"season": s["season"], "date": str(s["date"]),
                       "home": s["home"], "away": s["away"],
                       "att": s["att"], "pred": round(pred, 1),
                       "cap": s["cap"], "censored": s["censored"]})

    # 校验 2：校准曲线（预测概率分箱 vs 实际胜率）
    bins = [{"lo": lo / 10, "hi": lo / 10 + 0.1, "n": 0, "p_sum": 0.0, "win": 0}
            for lo in range(2, 8)]
    for r in records:
        if r["home"] not in C.LEAGUE_2025 or r["away"] not in C.LEAGUE_2025:
            continue
        p = r["p_home"]
        idx = int(p * 10) - 2
        if 0 <= idx < len(bins):
            bins[idx]["n"] += 1
            bins[idx]["p_sum"] += p
            bins[idx]["win"] += r["home_win"]
    calibration = [{"lo": b["lo"], "hi": b["hi"], "n": b["n"],
                    "p_mean": b["p_sum"] / b["n"] if b["n"] else None,
                    "win_rate": b["win"] / b["n"] if b["n"] else None}
                   for b in bins if b["n"] >= 20]

    # 校验 3：Elo 零和守恒——每场位移和为零，等价于季末全联盟总分仍等于 1500×队数
    _end = season_end[2025]
    cons = abs(sum(_end.values()) - C.ELO_INIT * len(_end)) < 1e-6

    # 灵敏度：K 因子对回测准确率的影响
    k_scan = []
    old_k = C.K_ELO
    for k in (10, 15, 20, 25, 30, 40):
        C.K_ELO = k
        recs2, _ = C.elo_season(games)
        v2 = C.elo_validation(recs2)
        k_scan.append({"k": k, "accuracy": round(v2["accuracy"], 4),
                       "brier": round(v2["brier"], 4)})
        recs_k = recs2
    C.K_ELO = old_k

    # 需求特征系数解读（标准化前）
    feat_names = ["截距", "主胜率", "双方均强", "滚动人气", "休整天数", "周末", "月份"]
    coefs = {n: round(b, 1) for n, b in zip(feat_names, beta)}

    out = {
        "elo": {
            "n_games": len(records), "n_seasons": len(season_end),
            "k": C.K_ELO, "init": C.ELO_INIT,
            "validation": {k: round(v, 6) for k, v in val.items()},
            "fever_elo_2025": round(fever_elo_end, 1),
            "fever_rank_2025": fever_rank,
            "strength_top5": [(t, round(e, 1)) for t, e in strength_rank[:5]],
            "wins_base": round(wins_base, 3),
            "wins_actual_2025": wins_actual_2025,
            "wins_note": "期望胜场用 2025 赛程+2025 季末 Elo 重算（下赛季预测口径）；实际 2025 胜场供对照",
            "wins_injury": round(wins_injury, 3),
            "injury_scan": injury_scan,
            "conservation_symmetric": cons,
            "k_scan": k_scan,
        },
        "demand": {
            "n_samples": fit_info["n"], "n_censored": fit_info["n_censored"],
            "censor_rate": C.ASSUMP["censor_rate"], "ridge": C.ASSUMP["ridge"],
            "sigma": round(sigma, 4), "coefs": coefs,
            "validation": {k: (round(v, 4) if isinstance(v, float) else v)
                           for k, v in demand_val.items()
                           if k not in ("beta_test", "sigma_test")},
            "val_note": "验证集为最后一季(2022)内部时序后 30%：跨季验证被疫情后需求跳变主导，故改为同季时序切分",
            "test_seasons": [2022],
            "detail_rows": len(detail),
        },
        "calibration": calibration,
    }

    # 明细与预测表落盘
    C.dump(out, "q1_out.json")
    with open(cfg.RESULT_DIR / "result1_elo_validation.csv", "w", encoding="utf-8") as f:
        f.write("season,date,home,away,p_home,home_win\n")
        for r in records:
            if r["season"] >= 2024:
                f.write(f"{r['season']},{r['date']},{r['home']},{r['away']},"
                        f"{r['p_home']:.4f},{r['home_win']:.0f}\n")
    with open(cfg.RESULT_DIR / "result1_demand_detail.csv", "w", encoding="utf-8") as f:
        f.write("season,date,home,away,actual,pred,cap,censored\n")
        for d in detail:
            f.write(f"{d['season']},{d['date']},{d['home']},{d['away']},"
                    f"{d['att']},{d['pred']},{d['cap']},{d['censored']:.0f}\n")

    # 供后续问复用的预测样本：2025 Fever 主场作为 2026 赛程代理
    pred_samples = _fever_2026_samples(games, records, samples, beta)
    out["fever_2026"] = {"n_games": len(pred_samples),
                         "cap_median": statistics.median(s["cap"] for s in pred_samples)}
    C.dump(out, "q1_out.json")

    return out, pred_samples, beta, sigma, records


def _fever_2026_samples(games, records, samples, beta):
    """2026 赛程代理：2024-2025 ESPN 主场节奏 + 历史需求样本的容量。

    ESPN 镜像无上座，容量取历史需求样本中该队主场容量的众数；特征用 2025 季末 Elo。"""
    recs, ends = C.elo_season(games)
    elo_end = ends[2025]
    fever_short = C.TARGET_TEAM.replace("Indiana Fever", "Indiana")  # wehoop 口径
    fever_key = "Indiana"
    # 容量：历史需求样本中该队主场容量众数
    caps = [s["cap"] for s in samples if s["home"] == fever_key]
    cap_use = statistics.mode(caps) if caps else 12200.0
    # 赛程代理：2025 ESPN 镜像里 Fever 的主场（对手、周末、月份）
    home25 = [g for g in games if g["season"] == 2025 and g["home"] == C.TARGET_TEAM]
    out = []
    for g in home25:
        e_opp = elo_end.get(g["away"], 1500.0)
        e_fever = elo_end.get(C.TARGET_TEAM, 1500.0)
        s2 = {"season": 2026, "date": g["date"], "home": C.TARGET_TEAM, "away": g["away"],
              "cap": cap_use,
              "x_p": 1.0 / (1.0 + 10 ** (-(e_fever - e_opp) / 400.0)),
              "x_elo": (e_fever + e_opp) / 2,
              "x_pop": 0.62,   # 2022 联盟均值 0.515 上浮：Clark 效应后 Fever 人气更高
              "x_rest": 2.0, "x_weekend": 1.0 if g["date"].weekday() >= 5 else 0.0,
              "x_month": g["date"].month / 10.0}
        out.append(s2)
    return out


if __name__ == "__main__":
    out, _, _, _, _ = solve()
    print(json.dumps(out["elo"]["validation"], ensure_ascii=False))
    print(json.dumps(out["demand"]["validation"], ensure_ascii=False))
