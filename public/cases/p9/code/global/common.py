# -*- coding: utf-8 -*-
"""公共层：数据读取、Elo、删失需求、票价、财务、估值、杠杆。所有分问共用同一引擎。"""
import csv
import json
import math
import statistics
from datetime import date, datetime

import case_config as cfg

# ---------------- 显式假设（口径见 支撑材料/数据附件/薪资与联盟口径.md） ----------------
ASSUMP = {
    "salary_m": 2.40,          # 球队薪资总额（百万美元/赛季）
    "cost_ratio": 0.62,        # 经营成本占收入比例
    "cash_floor": 1.50,        # 现金安全垫（百万美元）
    "lev_max": 0.60,           # 杠杆上限 debt/valuation
    "price_floor": 15.0,       # 最低票价（美元）
    "k0": 2.6,                 # 最低票 -> 均价系数
    "tier_high": 1.25,         # 上座>=0.98 提价
    "tier_mid": 1.12,          # 0.90-0.98 提价
    "tier_low": 0.92,          # <=0.65 降价
    "elasticity": 0.25,        # 价格弹性（主情景）
    "other_rev_m": 8.55,       # 媒体+赞助等其他收入（百万美元）
    "m_rev": 9.8,              # 收入倍数
    "m_ebitda": 12.0,          # EBITDA 倍数
    "dcf_years": 10,           # DCF 年限
    "g_long": 0.03,            # 终值长期增长率
    "risk_premium": 0.04,      # DCF 风险溢价
    "w_rev": 0.15,             # 估值权重：收入倍数（仅市场基准）
    "w_ebitda": 0.55,          # 估值权重：EBITDA 倍数
    "w_dcf": 0.30,             # 估值权重：DCF
    "elo_injury": 150.0,       # 核心伤停 Elo 冲击
    "censor_rate": 0.97,       # 上座率删失阈值
    "ridge": 0.01,             # 需求回归岭正则
}

TARGET_TEAM = "Indiana Fever"
BASE_SEASON = 2025   # 用 2024-2025 Elo 与需求特征推 2026 赛季

# 12 支常驻球队（2025 赛季，扩编情景另加 Golden State Valkyries / Toronto Tempo 口径）
LEAGUE_2025 = ["Atlanta Dream", "Chicago Sky", "Connecticut Sun", "Dallas Wings",
               "Golden State Valkyries", "Indiana Fever", "Las Vegas Aces",
               "Los Angeles Sparks", "Minnesota Lynx", "New York Liberty",
               "Phoenix Mercury", "Seattle Storm", "Washington Mystics"]

LEAGUE_ALL = set(LEAGUE_2025)

# 官方常规赛日期窗口（ESPN 镜像混入季前赛与季后赛，用窗口+名单双重过滤）
REGULAR_WINDOW = {
    2024: (date(2024, 5, 14), date(2024, 9, 19)),
    2025: (date(2025, 5, 17), date(2025, 9, 9)),
}

# 城市市场分级（教学口径：都市圈人口与媒体市场量级）
CITY_MARKET = {
    "Atlanta Dream": ("BIG", 1.10), "New York Liberty": ("BIG", 1.10),
    "Los Angeles Sparks": ("BIG", 1.10), "Chicago Sky": ("MID", 1.00),
    "Dallas Wings": ("MID", 1.00), "Minnesota Lynx": ("MID", 1.00),
    "Phoenix Mercury": ("MID", 1.00), "Seattle Storm": ("MID", 1.00),
    "Washington Mystics": ("MID", 1.00), "Las Vegas Aces": ("MID", 1.00),
    "Connecticut Sun": ("SMALL", 0.92), "Indiana Fever": ("MID", 1.00),
    "Golden State Valkyries": ("BIG", 1.10),
}
EXPANSION_CANDIDATES = [
    ("Toronto Tempo", "BIG", 1.10), ("Philadelphia", "BIG", 1.10),
    ("Portland", "MID", 1.00), ("Nashville", "SMALL", 0.92), ("Louisville", "SMALL", 0.92),
]

# 动作集：三元组 (加薪百万, Elo 增量, 人气增量)
ACTIONS = {
    "NO_MOVE": {"dsal": 0.0, "delo": 0.0, "dpop": 0.0},
    "SIGN_STAR": {"dsal": 6.0, "delo": 80.0, "dpop": 4.40},
    "TRADE_SUPERSTAR": {"dsal": 9.0, "delo": 120.0, "dpop": 0.54},
}


# ---------------- 数据读取 ----------------
def _parse_date(s):
    return datetime.strptime(s[:10], "%Y-%m-%d").date()


def load_games():
    """合并历史与近期赛程 -> 统一记录列表（只保留常驻球队、有比分、常规赛）。"""
    games = []
    with open(cfg.attachment_path(cfg.RAW_SCHEDULE_HISTORY), encoding="utf-8") as f:
        for r in csv.DictReader(f):
            try:
                season = int(r["season"])
            except (KeyError, ValueError):
                continue
            if season < 2002 or r.get("season_type") not in ("2", ""):
                continue
            home, away = (r.get("home_location") or "").strip(), (r.get("away_location") or "").strip()
            hs, as_ = r.get("home_score"), r.get("away_score")
            if not r.get("game_date") or not home or not away or hs in ("", None) or as_ in ("", None):
                continue
            try:
                hs_f, as_f = float(hs), float(as_)
            except ValueError:
                continue
            att = r.get("attendance") or ""
            try:
                att_f = float(att) if att and float(att) > 0 else None
            except ValueError:
                att_f = None
            cap = r.get("venue_capacity") or ""
            try:
                cap_f = float(cap) if cap and float(cap) > 0 else None
            except ValueError:
                cap_f = None
            games.append({"date": _parse_date(r["game_date"]), "season": season,
                          "home": home, "away": away,
                          "home_pts": hs_f, "away_pts": as_f,
                          "home_win": 1.0 if hs_f > as_f else 0.0,
                          "att": att_f, "cap": cap_f,
                          "src": "wehoop"})
    # ESPN 镜像的 season_type 全部标 2，不可用于区分常规赛；改用官方常规赛日期窗口
    # 与联盟名单双重过滤，剔除季前赛、表演赛（如 2025-05-04 对 Brazil）与季后赛。
    with open(cfg.attachment_path(cfg.RAW_SCHEDULE_RECENT), encoding="utf-8") as f:
        for r in csv.DictReader(f):
            home, away = (r.get("home_team") or "").strip(), (r.get("away_team") or "").strip()
            hs, as_ = r.get("home_score"), r.get("away_score")
            if not home or not away or hs == "" or as_ == "":
                continue
            season = int(r["season"])
            day = _parse_date(r["game_date"])
            window = REGULAR_WINDOW.get(season)
            if window and not (window[0] <= day <= window[1]):
                continue
            if home not in LEAGUE_ALL or away not in LEAGUE_ALL:
                continue
            games.append({"date": day, "season": season,
                          "home": home, "away": away,
                          "home_pts": float(hs), "away_pts": float(as_),
                          "home_win": 1.0 if float(hs) > float(as_) else 0.0,
                          "att": None, "cap": None, "src": "espn"})
    games.sort(key=lambda g: (g["date"], g["home"], g["away"]))
    return games


def load_rates():
    """FRED 两序列 -> 按年利率字典（无风险+利差）。"""
    def read_series(fn, col):
        out = {}
        with open(cfg.attachment_path(fn), encoding="utf-8") as f:
            for r in csv.DictReader(f):
                try:
                    out[int(r["observation_date"][:4])] = float(r[col])
                except (ValueError, KeyError):
                    continue
        return out
    dff = read_series(cfg.RAW_RATE_DFF, "DFF")
    spr = read_series(cfg.RAW_RATE_SPREAD, "BAMLH0A0HYM2")
    rates = {}
    for y in set(dff) & set(spr):
        rates[y] = (dff[y] + spr[y]) / 100.0   # 百分点 -> 小数
    return rates


# ---------------- Elo ----------------
ELO_INIT = 1500.0
K_ELO = 20.0


def elo_season(games):
    """逐季 Elo：每季从 1500 重置。返回 per-game 记录（含主胜率）与季末强度表。"""
    elo = {}
    season_now = None
    records = []
    season_end = {}
    for g in games:
        if g["season"] != season_now:
            if season_now is not None:
                season_end[season_now] = dict(elo)
            season_now = g["season"]
            elo = {t: ELO_INIT for t in LEAGUE_ALL_SEEN(games, season_now)}
        eh = elo.get(g["home"], ELO_INIT)
        ea = elo.get(g["away"], ELO_INIT)
        p = 1.0 / (1.0 + 10 ** (-(eh - ea) / 400.0))
        records.append({"season": g["season"], "date": g["date"], "home": g["home"],
                        "away": g["away"], "p_home": p, "home_win": g["home_win"],
                        "elo_h": eh, "elo_a": ea})
        delta = K_ELO * (g["home_win"] - p)
        elo[g["home"]] = eh + delta
        elo[g["away"]] = ea - delta
    if season_now is not None:
        season_end[season_now] = dict(elo)
    return records, season_end


def LEAGUE_ALL_SEEN(games, season):
    teams = set()
    for g in games:
        if g["season"] == season:
            teams.add(g["home"])
            teams.add(g["away"])
    return teams


def team_expected_wins(records, team, season, elo_override=None, shift=0.0):
    """给定赛季逐场主胜率 -> 该队期望胜场。elo_override 直接给该队强度，shift 为伤停下移。"""
    total = 0.0
    for r in records:
        if r["season"] != season:
            continue
        if r["home"] == team:
            eh = (elo_override if elo_override is not None else r["elo_h"]) - shift
            p = 1.0 / (1.0 + 10 ** (-(eh - r["elo_a"]) / 400.0))
            total += p
        elif r["away"] == team:
            ea = (elo_override if elo_override is not None else r["elo_a"]) - shift
            p = 1.0 / (1.0 + 10 ** (-(r["elo_h"] - ea) / 400.0))
            total += 1.0 - p
    return total


def elo_validation(records):
    """滚动回测指标：Brier、LogLoss、准确率（只统计常驻球队）。"""
    n = brier = ll = acc = 0
    for r in records:
        if r["home"] not in LEAGUE_2025 or r["away"] not in LEAGUE_2025:
            continue
        p = min(max(r["p_home"], 1e-9), 1 - 1e-9)
        y = r["home_win"]
        brier += (p - y) ** 2
        ll += -(y * math.log(p) + (1 - y) * math.log(1 - p))
        acc += 1 if (p > 0.5) == (y > 0.5) else 0
        n += 1
    return {"n": n, "brier": brier / n, "logloss": ll / n, "accuracy": acc / n}


# ---------------- 需求模型（对数正态 + 右删失 MLE） ----------------
def build_demand_sample(games, records):
    """构造需求建模样本：上座率、删失标记、特征。"""
    elo_map = {}
    for r in records:
        elo_map[(r["date"], r["home"], r["away"])] = (r["p_home"], r["elo_h"], r["elo_a"])
    # 每队滚动人气：近 10 场主场平均上座率（含跨季）
    pop_hist = {t: [] for t in set(g["home"] for g in games)}
    samples = []
    for g in games:
        if g["season"] < 2017 or g["season"] == 2020:   # 2020 疫情季闭门无代表性
            continue
        if g["att"] is None or g["cap"] is None:
            continue
        occ = g["att"] / g["cap"]
        if occ <= 0 or occ > 1.05:
            continue
        key = (g["date"], g["home"], g["away"])
        if key not in elo_map:
            continue
        p_home, elo_h, elo_a = elo_map[key]
        pop = statistics.mean(pop_hist[g["home"]]) if pop_hist[g["home"]] else 0.45
        rest = _rest_days(games, g)
        weekend = 1.0 if g["date"].weekday() >= 5 else 0.0
        month = g["date"].month
        samples.append({
            "season": g["season"], "date": g["date"], "home": g["home"], "away": g["away"],
            "att": g["att"], "cap": g["cap"], "occ": occ,
            "censored": 1.0 if occ >= ASSUMP["censor_rate"] else 0.0,
            "x_p": p_home, "x_elo": (elo_h + elo_a) / 2, "x_pop": pop,
            "x_rest": rest, "x_weekend": weekend, "x_month": month / 10.0,
        })
        pop_hist[g["home"]].append(occ)
        if len(pop_hist[g["home"]]) > 10:
            pop_hist[g["home"]].pop(0)
    return samples


def _rest_days(games, g):
    prev = None
    for h in games:
        if h is g:
            break
        if h["season"] == g["season"] and g["home"] in (h["home"], h["away"]):
            prev = h["date"]
    if prev is None:
        return 10.0
    return min(max((g["date"] - prev).days, 0), 10)


def _design(s):
    """特征向量（截距在前）。"""
    return [1.0, s["x_p"], s["x_elo"] / 1000.0, s["x_pop"], s["x_rest"] / 10.0,
            s["x_weekend"], s["x_month"]]


def fit_censored_lognormal(samples, ridge=None):
    """岭正则 + 右删失 MLE。返回 (beta, sigma, fit_info)。

    两段优化：先对 beta 做最小二乘热身（未删失子集），再跑删失似然的
    坐标上升（逐参数线搜索），避免朴素梯度在 Mills 比率上发散。"""
    ridge = ASSUMP["ridge"] if ridge is None else ridge
    xs = [_design(s) for s in samples]
    k = len(xs[0])
    n = len(xs)
    means = [sum(x[j] for x in xs) / n for j in range(k)]
    stds = [max(sum((x[j] - means[j]) ** 2 for x in xs) / n, 1e-6) ** 0.5 for j in range(k)]
    stds[0] = 1.0  # 截距列恒为 1，标准化坐标下保持不变
    zs = [[(x[j] - means[j]) / stds[j] for j in range(k)] for x in xs]
    y_raw = [math.log(s["att"]) for s in samples]
    y_mean = sum(y_raw) / n
    y = [v - y_mean for v in y_raw]      # 中心化：截距吸收量级，数值稳定
    cens = [s["censored"] for s in samples]

    def resid(beta, sigma):
        """负对数似然（标准化坐标）与梯度。返回 (-ll, grad)。"""
        g = [0.0] * (k + 1)
        ll = 0.0
        for i in range(n):
            mu = sum(beta[j] * zs[i][j] for j in range(k))
            zc = (y[i] - mu) / sigma
            z = min(max(zc, -4.0), 4.0)
            if cens[i] < 0.5:
                ph = max(_norm_cdf(z), 1e-12)
                ll += -0.5 * z * z - math.log(ph) - math.log(sigma)
                w = (z - _norm_pdf(z) / ph) / sigma
                g[k] += -1.0 / sigma + z * w
                for j in range(k):
                    g[j] += zs[i][j] * w
            else:
                tail = max(1.0 - _norm_cdf(z), 1e-12)
                pdfz = _norm_pdf(z)
                ll += math.log(tail)
                lam = pdfz / sigma / tail
                g[k] += lam * z
                for j in range(k):
                    g[j] += zs[i][j] * lam
        for j in range(1, k):
            g[j] -= n * ridge * beta[j]
            ll += 0.5 * n * ridge * beta[j] ** 2
        return -ll, g

    # 热身：未删失样本最小二乘（标准方程 + 岭，标准化坐标）。
    # 岭强度取 n*ridge*100 时矩阵仍病态（特征间相关 + 样本量中等），故
    # 改用岭扫描：在多个岭强度里选「热身解自身残差最小且系数有界」的那档。
    free = [i for i in range(n) if cens[i] < 0.5]
    ata0 = [[sum(zs[i][a] * zs[i][b] for i in free) for b in range(k)] for a in range(k)]
    atb = [sum(zs[i][a] * y[i] for i in free) for a in range(k)]
    best = None
    for lam_mult in (1.0, 10.0, 100.0, 1000.0):
        lam = n * ridge * lam_mult
        ata = [[ata0[a][b] + (lam if a == b else 0.0) for b in range(k)] for a in range(k)]
        beta_try = _gauss_solve(ata, atb)
        if any(b != b or abs(b) > 2.0 for b in beta_try):
            continue
        sse = sum((y[i] - sum(beta_try[j] * zs[i][j] for j in range(k))) ** 2 for i in free)
        if best is None or sse < best[0]:
            best = (sse, beta_try)
    beta = best[1] if best else [0.0] * k
    # 热身 sigma：未删失残差的稳健估计缩水 0.7（删失似然偏好更小 sigma）
    resid_free = [y[i] - sum(beta[j] * zs[i][j] for j in range(k)) for i in free]
    sigma = min(max(statistics.stdev(resid_free) * 0.7, 0.10), 2.0)

    # 坐标上升：逐参数线搜索，单调下降保证收敛；每参数限幅防跑飞
    LIM = 3.0
    f_prev, _ = resid(beta, sigma)
    for it in range(200):
        improved = False
        for j in range(k + 1):
            f0, g = resid(beta, sigma)
            gj = g[j]
            if abs(gj) < 1e-10:
                continue
            step = -gj * 0.05 / (n * (1.0 if j < k else 1.0) + 1e-9)
            step = max(min(step, 0.5), -0.5)
            for _ in range(14):
                old = beta[j] if j < k else sigma
                new = old + step
                if j == k:
                    new = min(max(new, 0.05), 2.0)
                elif abs(new) > LIM:
                    new = max(min(new, LIM), -LIM)
                if j < k:
                    beta[j] = new
                else:
                    sigma = new
                f1, _ = resid(beta, sigma)
                if f1 < f0 - 1e-9:
                    improved = True
                    step *= 1.6
                    break
                if j < k:
                    beta[j] = old
                else:
                    sigma = old
                step *= 0.4
                if abs(step) < 1e-10:
                    break
        if not improved:
            break
        f_new, _ = resid(beta, sigma)
        if f_prev - f_new < 1e-8:
            break
        f_prev = f_new

    beta_raw = [beta[j] / stds[j] for j in range(k)]
    intercept = y_mean + beta[0] - sum(beta_raw[j] * means[j] for j in range(1, k))
    beta_out = [intercept] + beta_raw[1:]
    return beta_out, sigma, {"n": n, "n_censored": sum(cens)}


def _gauss_solve(a, b):
    """高斯消元解小规模线性方程组。"""
    m = len(b)
    aug = [list(a[i]) + [b[i]] for i in range(m)]
    for c in range(m):
        piv = max(range(c, m), key=lambda r: abs(aug[r][c]))
        aug[c], aug[piv] = aug[piv], aug[c]
        if abs(aug[c][c]) < 1e-12:
            continue
        for r in range(m):
            if r != c:
                factor = aug[r][c] / aug[c][c]
                for cc in range(c, m + 1):
                    aug[r][cc] -= factor * aug[c][cc]
    return [aug[i][m] / (aug[i][i] if abs(aug[i][i]) > 1e-12 else 1e-12) for i in range(m)]


def _norm_pdf(z):
    return math.exp(-z * z / 2) / math.sqrt(2 * math.pi)


def _norm_cdf(z):
    return 0.5 * (1.0 + math.erf(z / math.sqrt(2.0)))


def predict_attendance(beta, sigma, s):
    """期望上座 E[max(D,cap) 截断修正] 的封闭式，再截到容量。"""
    mu = sum(beta[j] * v for j, v in enumerate(_design(s)))
    zc = (math.log(s["cap"]) - mu) / sigma
    e_untrunc = math.exp(mu + sigma * sigma / 2)
    e_trunc = e_untrunc * _norm_cdf(zc - sigma) + s["cap"] * (1 - _norm_cdf(zc))
    return min(max(e_trunc, 1.0), s["cap"])


def demand_validation(samples, beta, sigma):
    """样本外验证：按 season 时间切分，最后一季为验证集（同季内部时序切半）。

    跨季验证被 2021→2022 疫情后需求跳变主导（训练期看不到恢复季量级），
    改为最后一季内部时序切分：前 70% 场次训练、后 30% 验证。"""
    seasons = sorted(set(s["season"] for s in samples))
    te = [s for s in samples if s["season"] == seasons[-1]]
    te_sorted = sorted(te, key=lambda s: s["date"])
    split = int(len(te_sorted) * 0.7)
    tr = [s for s in samples if s["season"] != seasons[-1]] + te_sorted[:split]
    te_use = te_sorted[split:]
    bt, st, _ = fit_censored_lognormal(tr)
    errs, ape = [], []
    ss_res = ss_tot = 0.0
    mean_att = statistics.mean(s["att"] for s in te_use)
    for s in te_use:
        pred = predict_attendance(bt, st, s)
        errs.append(abs(pred - s["att"]))
        ape.append(abs(pred - s["att"]) / s["att"])
        ss_res += (pred - s["att"]) ** 2
        ss_tot += (s["att"] - mean_att) ** 2
    preds = [predict_attendance(bt, st, s) for s in te_use]
    le = [abs(math.log(p) - math.log(s["att"])) for s, p in zip(te_use, preds)]
    lres = sum((math.log(s['att']) - math.log(p)) ** 2 for s, p in zip(te_use, preds))
    ltot = sum((math.log(s['att']) - statistics.mean(math.log(s['att']) for s in te_use)) ** 2 for s in te_use)
    return {"n_train": len(tr), "n_test": len(te_use),
            "mae": statistics.mean(errs), "mape": statistics.mean(ape),
            "r2": 1.0 - ss_res / ss_tot,
            "mae_log": statistics.mean(le), "r2_log": 1.0 - lres / ltot,
            "beta_test": bt, "sigma_test": st}


# ---------------- 票价与票房 ----------------
def tier_rate(occ_hat):
    if occ_hat >= 0.98:
        return ASSUMP["tier_high"]
    if occ_hat >= 0.90:
        return ASSUMP["tier_mid"]
    if occ_hat <= 0.65:
        return ASSUMP["tier_low"]
    return 1.0


def game_price(occ_hat):
    return ASSUMP["price_floor"] * ASSUMP["k0"] * tier_rate(occ_hat)


def attendance_with_elasticity(occ_hat, price_mult, eps=None):
    """价格弹性：需求随价格乘数下降。"""
    eps = ASSUMP["elasticity"] if eps is None else eps
    return occ_hat * (price_mult ** (-eps))


def ticket_revenue(games_pred, eps=None):
    """games_pred: [(occ_hat, cap)] -> 票房百万美元。"""
    total = 0.0
    for occ_hat, cap in games_pred:
        pm = tier_rate(occ_hat)
        occ_adj = attendance_with_elasticity(occ_hat, pm, eps)
        att = min(occ_adj * cap, cap)
        total += att * game_price(occ_hat)
    return total / 1e6


# ---------------- 财务账本 / 估值 / 杠杆 ----------------
def finance_chain(ticket_rev_m, other_rev_m, salary_m, cost_ratio, rate, debt0, cash0,
                  lev_target, cash_floor=None, lev_max=None):
    """一季账本：收入->EBITDA->利息->净利；杠杆规则收期末债务。返回全链字典。"""
    cash_floor = ASSUMP["cash_floor"] if cash_floor is None else cash_floor
    lev_max = ASSUMP["lev_max"] if lev_max is None else lev_max
    rev = ticket_rev_m + other_rev_m
    ebitda = rev * (1 - cost_ratio) - salary_m
    interest = debt0 * rate
    profit = ebitda - interest
    # 估值三法
    v_rev = ASSUMP["m_rev"] * rev
    v_ebitda = ASSUMP["m_ebitda"] * max(ebitda, 0.0) * discount_factor(rate)
    disc = rate + ASSUMP["risk_premium"]
    fcf = ebitda * 0.85
    dcf = sum(fcf / (1 + disc) ** t for t in range(1, ASSUMP["dcf_years"] + 1))
    dcf += fcf * (1 + ASSUMP["g_long"]) / (disc - ASSUMP["g_long"]) / (1 + disc) ** ASSUMP["dcf_years"]
    valuation = ASSUMP["w_rev"] * v_rev + ASSUMP["w_ebitda"] * v_ebitda + ASSUMP["w_dcf"] * dcf
    # 杠杆规则：目标杠杆 -> 借/还，受现金安全垫约束；多年期重复将收敛到目标
    lev = debt0 / max(valuation, 1e-9)
    borrow = max(0.0, lev_target * valuation - debt0)
    repay = min(max(0.0, debt0 - lev_target * valuation), max(0.0, cash0 + profit - cash_floor))
    debt1 = debt0 + borrow - repay
    cash1 = cash0 + profit + borrow - repay
    lev1 = debt1 / max(valuation, 1e-9)
    lev_converged = abs(lev1 - lev_target) < 0.01
    feasible = cash1 >= cash_floor - 1e-9 and lev1 <= lev_max + 1e-9 and ebitda > 0
    return {"rev": rev, "ticket_rev": ticket_rev_m, "other_rev": other_rev_m,
            "ebitda": ebitda, "interest": interest, "profit": profit,
            "v_rev": v_rev, "v_ebitda": v_ebitda, "v_dcf": dcf, "valuation": valuation,
            "lev0": lev, "borrow": borrow, "repay": repay,
            "debt1": debt1, "cash1": cash1, "lev1": lev1, "feasible": feasible,
            "lev_converged": lev_converged, "disc": disc}


def discount_factor(rate):
    """利率折价函数：利率越高估值折扣越大（EBITDA/DCF 通道已含折现，此处为市场倍数折价）。"""
    return 1.0 / (1.0 + max(rate - 0.05, 0.0))


def objective_value(profit, valuation, mc_drawdown, lam=0.3, mu=0.5):
    """联合目标：利润 + 估值尺度缩放 - 风险。lambda/mu 为权衡系数。"""
    return profit + mu * valuation / 100.0 - lam * mc_drawdown


# ---------------- 动作评估 ----------------
def evaluate_action(base, action_key, pred_samples=None, beta=None, sigma=None, eps=None):
    """动作 -> 情景链 -> 财务结果。base 需含 ticket_rev/other_rev/salary_m/fin 参数。

    若给定 pred_samples/beta/sigma 则重算需求端；否则按票房弹性系数近似传导。"""
    a = ACTIONS[action_key]
    A_ = ASSUMP
    if pred_samples is not None and beta is not None:
        sc = {"pred_samples": pred_samples, "beta": beta, "sigma": sigma,
              "elo_boost": a["delo"], "pop_boost": a["dpop"] / 100.0,
              "elo_shift": 0.0}
        games_pred = season_demand(sc)
        tr = ticket_revenue(games_pred, eps)
    else:
        # 近似：Elo 增量对胜率的边际 -> 票房弹性按需求系数比例传导
        tr = base["ticket_rev"] * (1.0 + a["delo"] / 800.0 * 0.8)
    other = base.get("other_rev", A_["other_rev_m"]) + a["dpop"] / 100.0 * A_["other_rev_m"] * 0.3
    fin = finance_chain(tr, other, base["salary_m"] + a["dsal"],
                        A_["cost_ratio"], base["rate"], base["debt0"], base["cash0"],
                        base.get("lev_target", 0.05))
    fin["wins"] = base.get("wins", 0.0) + a["delo"] / 150.0 * 11.0
    fin["avg_occ"] = (statistics.mean(o for o, _ in games_pred)
                      if pred_samples is not None else base.get("avg_occ", 0.5))
    fin["action"] = action_key
    fin["ticket_rev"] = tr
    return fin


# ---------------- 赛季需求合成 ----------------
def season_demand(sc):
    """情景 -> 逐场 (预测上座率, 容量) 列表。sc 需含 games_pred 基础特征。"""
    out = []
    for s in sc["pred_samples"]:
        s2 = dict(s)
        s2["x_p"] = min(s["x_p"] + sc.get("elo_boost", 0.0) / 800.0, 0.97)
        s2["x_pop"] = min(s["x_pop"] + sc.get("pop_boost", 0.0), 0.95)
        if sc.get("elo_shift", 0.0) > 0:
            s2["x_p"] = max(s["x_p"] - sc["elo_shift"] / 800.0, 0.02)
        att = predict_attendance(sc["beta"], sc["sigma"], s2)
        out.append((min(att / s["cap"], 1.0), s["cap"]))
    return out


# ---------------- 结果输出 ----------------
def dump(obj, filename):
    cfg.prepare_outputs()
    with open(cfg.RESULT_DIR / filename, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=1, default=str)
