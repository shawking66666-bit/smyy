# -*- coding: utf-8 -*-
"""算法层：特征工程、岭回归、指标筛选与交易回测。

环境只有 numpy 与标准库，因此岭回归、标准化、滚动特征均自行实现。
所有函数保持纯计算，不写文件，便于独立验算脚本逐段复用同一口径。
"""
import math

import numpy as np

import common as c


# ---------------------------------------------------------------------------
# 1. 岭回归（标准化 + 闭式解，带截距）
# ---------------------------------------------------------------------------
class RidgeModel:
    def __init__(self, alpha=1.0):
        self.alpha = float(alpha)
        self.mean = None
        self.std = None
        self.coef = None
        self.intercept = None

    def fit(self, X, y):
        X = np.asarray(X, dtype=float)
        y = np.asarray(y, dtype=float)
        self.mean = X.mean(axis=0)
        self.std = X.std(axis=0)
        self.std[self.std < 1e-9] = 1.0
        Z = (X - self.mean) / self.std
        Z = np.column_stack([np.ones(len(Z)), Z])
        gram = Z.T @ Z + self.alpha * np.eye(Z.shape[1])
        gram[0, 0] -= self.alpha
        theta = np.linalg.solve(gram, Z.T @ y)
        self.intercept = theta[0]
        self.coef = theta[1:]
        return self

    def predict(self, X):
        X = np.asarray(X, dtype=float)
        Z = (X - self.mean) / self.std
        return self.intercept + Z @ self.coef

    def top_features(self, names, k=10):
        pairs = list(zip(names, np.abs(self.coef)))
        pairs.sort(key=lambda x: -x[1])
        return [(n, float(v)) for n, v in pairs[:k]]


# ---------------------------------------------------------------------------
# 2. Q1：指标筛选（相关性 + 显著性 + 去冗余）
# ---------------------------------------------------------------------------
def select_indicators(indicators, daily, max_keep=12, r_threshold=0.18,
                      p_threshold=0.05, redundancy=0.85):
    """先用相关与显著性打分，再按相关矩阵去冗余。

    目标变量为日收益率与日成交量对数，两者都反映板块状态；
    综合分 = 0.6*|r_ret| + 0.4*|r_vol|。
    """
    days = [row["date"] for row in daily]
    y_ret = np.array([row["ret"] for row in daily])
    y_vol = np.array([math.log1p(row["volume"]) for row in daily])
    table = []
    for ind in indicators:
        x = np.array(c.asof_aligned(ind["series"], days))
        r_ret, n = c.pearson(x, y_ret)
        r_vol, n2 = c.pearson(x, y_vol)
        rho, _ = c.spearman(x, y_ret)
        p_ret = c.normal_p_from_r(r_ret, n)
        p_vol = c.normal_p_from_r(r_vol, n2)
        score = 0.6 * abs(r_ret) + 0.4 * abs(r_vol) if math.isfinite(r_ret) and math.isfinite(r_vol) else 0.0
        table.append({
            "key": ind["key"], "name": ind["name"], "group": ind["group"],
            "freq": ind["freq"], "unit": ind["unit"], "n": n,
            "r_ret": r_ret, "r_vol": r_vol, "rho": rho,
            "p_ret": p_ret, "p_vol": p_vol, "score": score,
            "x": x, "series": ind["series"],
        })
    pool = [t for t in table if math.isfinite(t["score"]) and t["n"] >= 40]
    pool.sort(key=lambda t: -t["score"])
    kept = []
    for cand in pool:
        if cand["score"] < r_threshold:
            continue
        if cand["p_ret"] > p_threshold and cand["p_vol"] > p_threshold:
            continue
        redundant = False
        for chosen in kept:
            r, _ = c.pearson(cand["x"], chosen["x"])
            if math.isfinite(r) and abs(r) >= redundancy:
                redundant = True
                break
        if not redundant:
            kept.append(cand)
        if len(kept) >= max_keep:
            break
    for t in table:
        t["selected"] = any(k["key"] == t["key"] for k in kept)
    return table, kept


# ---------------------------------------------------------------------------
# 3. 特征工程：5 分钟 bar 的时序与外部日指标对齐
# ---------------------------------------------------------------------------
def build_bar_features(bars, all_bars, kept, use_flow=True, for_price=False):
    """构造每个 bar 的特征向量，严格只用当前 bar 及历史信息。

    use_flow=True 时加入上一 bar 的成交量与成交额，供成交量预测；
    预测价格时同时用到成交量信息，但都来自已发生的上一时刻。
    """
    index = {id(b): i for i, b in enumerate(all_bars)}
    history = {}
    rows = []
    for b in bars:
        i = index[id(b)]
        day = b["date"]
        bar_pos = b["bar"]
        # 全局时间上的前一根；跨日时为上一交易日最后一根，仍属合法历史信息
        prev = all_bars[i - 1] if i > 0 else b
        prevprev = all_bars[i - 2] if i > 1 else prev
        same_day_prev = prev["date"] == day
        prev_close, prev_vol, prev_amt = prev["close"], prev["volume"], prev["amount"]
        # 滞后收益 = 上一根相对上上根，严禁使用 b["close"]（当期目标）
        lag_ret = (prev["close"] / prevprev["close"] - 1) if (
            same_day_prev and prevprev["date"] == prev["date"]) else 0.0
        lag_gap = (prev["open"] / prevprev["close"] - 1) if (
            same_day_prev and prevprev["date"] == prev["date"]) else 0.0
        # range_pct 用 b 的最高/最低/收盘，属于当期已实现特征，价格预测时保留，
        # 成交量预测时目标为当期成交量，range 同期已知，属于合法同期协变量。
        # 价格预测只能用上一根已完成的 bar 派生的振幅，避免当期 OHLC 前视
        range_val = ((prev["high"] - prev["low"]) / prev["close"] * 100
                     if for_price else (b["high"] - b["low"]) / b["close"] * 100)
        feats = {
            "bar_pos": bar_pos,
            "bar_sin": math.sin(2 * math.pi * bar_pos / 48),
            "bar_cos": math.cos(2 * math.pi * bar_pos / 48),
            "log_vol_lag1": math.log1p(prev_vol),
            "log_amt_lag1": math.log1p(prev_amt),
            "ret_lag1": lag_ret,
            "range_pct": range_val,
            "open_gap": lag_gap,
        }
        rows.append(feats)
        history[day] = history.get(day, 0) + 1
    # 外部日指标一律对齐到前一交易日，确保当日 bar 预测时该值已发布
    days = [b["date"] for b in bars]
    all_days = sorted({b["date"] for b in all_bars})
    day_pos = {d: i for i, d in enumerate(all_days)}
    for k in kept:
        per_day = dict(zip(all_days, c.asof_aligned(k["series"], all_days)))
        lagged = []
        for day in days:
            pos = day_pos.get(day, 0)
            prior = all_days[max(0, pos - 1)]
            lagged.append(per_day.get(prior, float("nan")))
        col = "ext_" + k["key"].replace("|", "_").replace(":", "_")
        for row, v in zip(rows, lagged):
            row[col] = v
    # 缺失值以训练集可见的中位数填充，由调用方在 fit 时给出 fill 字典
    return rows


def fill_features(train_rows, test_rows, columns):
    """用训练集统计量填充测试集缺失，避免用到测试分布。"""
    fills = {}
    for col in columns:
        vals = np.array([r.get(col, float("nan")) for r in train_rows], dtype=float)
        finite = vals[np.isfinite(vals)]
        fills[col] = float(np.median(finite)) if len(finite) else 0.0
    for rows in (train_rows, test_rows):
        for r in rows:
            for col in columns:
                v = r.get(col, float("nan"))
                if not math.isfinite(v):
                    r[col] = fills[col]
    return fills


def matrix(rows, columns):
    return np.array([[float(r[col]) for col in columns] for r in rows], dtype=float)


def lag_volume_features(all_bars, lags=(1, 2, 3, 5, 10)):
    """为每个 bar 附加多阶成交量滞后（跨日置 nan，由填充处理）。"""
    out = []
    for i, b in enumerate(all_bars):
        feats = {}
        for lag in lags:
            if i - lag >= 0 and all_bars[i - lag]["date"] == b["date"]:
                feats["vlag%d" % lag] = math.log1p(all_bars[i - lag]["volume"])
            else:
                feats["vlag%d" % lag] = float("nan")
        out.append(feats)
    return out


def intraday_cumulative(bars):
    """当日截至上一 bar 的累计成交量占比，刻画日内量能节奏。"""
    totals = {}
    for b in bars:
        totals[b["date"]] = totals.get(b["date"], 0) + b["volume"]
    running = {}
    out = []
    for b in bars:
        day = b["date"]
        run = running.get(day, 0.0)
        out.append(run / totals[day] if totals[day] else 0.0)
        running[day] = run + b["volume"]
    return out


# ---------------------------------------------------------------------------
# 4. Q4：交易回测（按题面定义计算总收益率 / 信息比率 / 最大回撤）
# ---------------------------------------------------------------------------
def position_from_signal(signal, threshold=0.0):
    """预测收益为正且超过门槛则满仓，否则空仓，控制换手。"""
    if not math.isfinite(signal):
        return 0
    return 1 if signal > threshold else 0


def backtest(test_bars, pred_close, fee_rate=0.003, threshold=0.0,
             csi_returns=None):
    """按日结算的组合回测。

    pred_close[i] 是 t 时刻对 t+1 收盘价的预测；当日最后一 bar 的信号
    决定次日持仓，次日用实际收盘价成交，避免前视。
    """
    by_day = {}
    for i, b in enumerate(test_bars):
        by_day.setdefault(b["date"], []).append(i)
    days = sorted(by_day)
    cash = 1_000_000.0
    shares = 0.0
    equity_rows = []
    prev_equity = 1_000_000.0
    trades = 0
    turnover = 0.0
    for di, day in enumerate(days):
        idxs = by_day[day]
        # 用上一交易日末段生成的次日信号；首日空仓建仓
        if di > 0:
            sig_idx = by_day[days[di - 1]][-1]
            # 预测相对当前收盘的变动方向
            j = sig_idx
            if j + 1 < len(test_bars):
                signal = (pred_close[j + 1] / test_bars[j]["close"] - 1)
            else:
                signal = 0.0
            target = position_from_signal(signal, threshold)
            day_close = test_bars[idxs[-1]]["close"]
            if target == 1 and shares == 0:
                shares = cash * (1 - fee_rate) / day_close
                cash = 0.0
                trades += 1
                turnover += 1.0
            elif target == 0 and shares > 0:
                cash = shares * day_close * (1 - fee_rate)
                shares = 0.0
                trades += 1
                turnover += 1.0
        # 当日最后一个收盘价结算
        last_close = test_bars[idxs[-1]]["close"]
        equity = cash + shares * last_close
        daily_ret = equity / prev_equity - 1 if prev_equity else 0.0
        csi = csi_returns.get(day, 0.0) if csi_returns else 0.0
        excess = daily_ret - csi * 0.9
        equity_rows.append({
            "date": day, "equity": equity, "daily_ret": daily_ret,
            "csi_ret": csi, "excess": excess, "position": 1 if shares > 0 else 0,
            "trades": trades,
        })
        prev_equity = equity
    return equity_rows, {"trades": trades, "turnover": turnover}


def performance(equity_rows):
    """按题面说明计算三项绩效指标。"""
    rets = np.array([r["daily_ret"] for r in equity_rows], dtype=float)
    excess = np.array([r["excess"] for r in equity_rows], dtype=float)
    equity = np.array([r["equity"] for r in equity_rows], dtype=float)
    total_return = float((np.prod(1 + rets) - 1) * 100)
    t = len(excess)
    mean_excess = float(np.mean(excess))
    std_excess = float(np.std(excess, ddof=1)) if t > 1 else 0.0
    ir = mean_excess / std_excess if std_excess else 0.0
    # 最大回撤：max_{i<j} (D_i - D_j)/D_i
    peak = np.maximum.accumulate(equity)
    drawdown = (peak - equity) / peak
    max_dd = float(np.max(drawdown) * 100)
    return {
        "total_return_pct": total_return,
        "information_ratio": float(ir),
        "max_drawdown_pct": max_dd,
        "mean_excess": mean_excess,
        "std_excess": std_excess,
        "final_equity": float(equity[-1]),
        "trading_days": t,
    }


def csi500_daily_returns(indicators, days):
    """从中证500指数日频序列构造交易日收益率。"""
    csi = next((x for x in indicators if "中证500" in x["name"]), None)
    if csi is None:
        return {}
    vals = c.asof_aligned(csi["series"], days)
    out = {}
    for i in range(1, len(days)):
        if math.isfinite(vals[i]) and math.isfinite(vals[i - 1]) and vals[i - 1] != 0:
            out[days[i]] = vals[i] / vals[i - 1] - 1
    out[days[0]] = 0.0
    return out


def buy_hold_benchmark(test_bars, fee_rate=0.003):
    """等资金买入持有对照，用于回答策略是否优于被动持有。"""
    days = sorted({b["date"] for b in test_bars})
    first = next(b for b in test_bars if b["date"] == days[0])
    last = next(b for b in reversed(test_bars) if b["date"] == days[-1])
    shares = 1_000_000 * (1 - fee_rate) / first["close"]
    final = shares * last["close"] * (1 - fee_rate)
    return (final / 1_000_000 - 1) * 100


def sensitivity_curve(base_rows, transform, alphas):
    """给定同一份特征与目标，实跑多个超参数，返回实测指标曲线。"""
    X, y = transform
    curve = []
    for alpha in alphas:
        model = RidgeModel(alpha).fit(X, y)
        pred = model.predict(X)
        curve.append({"alpha": alpha, "r2": c.r2_score(y, pred),
                      "mae": c.mae(y, pred)})
    return curve
