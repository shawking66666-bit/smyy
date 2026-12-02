# -*- coding: utf-8 -*-
"""问题二：用问题一提取的指标预测每 5 分钟成交量。

    python q2.py       单独运行
    python q2.py all   由 q1.py all 调用，返回对象供汇总

数据切分严格按题面：训练 2021-07-14 至 2021-12-31，
测试 2022-01-04 至 2022-01-28，共 912 根测试 bar。
目标 log1p(成交量)，缓解长尾；预测后反变换回原始量纲再算 RMSE/MAPE。
特征只用截至当前 bar 的历史量价与截至当日可见的外部指标。

对照：① 上一 bar 成交量朴素预测；② 同 bar 位置历史均值。
灵敏度：岭回归 alpha ∈ {0.1, 1, 10, 100} 实跑，观察测试 RMSE 变化。
"""
import math
import sys

import numpy as np

import algos
import common as c

ALPHAS = (0.1, 1.0, 10.0, 100.0)


def prepare(bars, kept):
    """构造训练/测试特征与目标。

    目标采用增量形式 d_t = log1p(vol_t) - log1p(vol_{t-1})，
    预测时再叠加上一 bar 的对数成交量。这样当外部指标没有增量信息时，
    模型自然退化为朴素预测，不会比"沿用上一 bar"更差。
    """
    train, test = c.split_bars(bars)
    all_bars = bars
    lags = algos.lag_volume_features(all_bars)
    index = {id(b): i for i, b in enumerate(all_bars)}
    def features(subset):
        rows = algos.build_bar_features(subset, all_bars, kept)
        rows_lag = [lags[index[id(b)]] for b in subset]
        cum = algos.intraday_cumulative(subset)
        for row, lg, cu in zip(rows, rows_lag, cum):
            row.update(lg)
            row["cum_vol_share"] = cu
            # 增量建模不使用上一 bar 的绝对水平，避免恒等复制朴素预测
            row.pop("log_vol_lag1", None)
        return rows
    tr_rows = features(train)
    te_rows = features(test)
    cols = list(tr_rows[0].keys())
    fills = algos.fill_features(tr_rows, te_rows, cols)
    Xtr = algos.matrix(tr_rows, cols)
    Xte = algos.matrix(te_rows, cols)
    def delta_target(subset):
        out = []
        for b in subset:
            i = index[id(b)]
            prev = all_bars[i - 1] if i > 0 else b
            cur = math.log1p(b["volume"])
            base = math.log1p(prev["volume"])
            out.append(cur - base if prev["date"] == b["date"] else 0.0)
        return np.array(out)
    def last_log(subset):
        out = []
        for b in subset:
            i = index[id(b)]
            prev = all_bars[i - 1] if i > 0 else b
            out.append(math.log1p(prev["volume"]))
        return np.array(out)
    ytr = delta_target(train)
    yte = delta_target(test)
    base_te = last_log(test)
    return train, test, cols, Xtr, Xte, ytr, yte, fills, base_te


def naive_baselines(train, test, all_bars=None):
    """两个无需训练的对照预测，返回原始成交量尺度。"""
    if all_bars is None:
        all_bars = train + test
    index = {id(b): i for i, b in enumerate(all_bars)}
    naive = []
    for b in test:
        i = index[id(b)]
        if i > 0 and all_bars[i - 1]["date"] == b["date"]:
            naive.append(all_bars[i - 1]["volume"])
        else:
            naive.append(b["volume"])
    by_pos = {}
    for b in train:
        by_pos.setdefault(b["bar"], []).append(b["volume"])
    pos_mean = np.array([np.mean(by_pos[b["bar"]]) for b in test])
    return np.array(naive), pos_mean


def full_prediction(alpha=100.0, bars=None, kept=None):
    """返回与 bars 等长的成交量预测：训练段 in-sample，测试段 out-of-sample。

    供问题三作为特征使用，保证每段预测只依赖该段可见的信息口径。
    """
    if bars is None:
        bars = c.load_minute()
    if kept is None:
        _, kept, _ = __import__("q1").run_selection(bars, c.load_external())
    (train, test, cols, Xtr, Xte, ytr, yte,
     fills, base_te) = prepare(bars, kept)
    model = algos.RidgeModel(alpha).fit(Xtr, ytr)
    # 训练段用自身上一根作为基线，构造与测试一致的口径
    index = {id(b): i for i, b in enumerate(bars)}
    base_tr = np.array([
        math.log1p(bars[index[id(b)] - 1]["volume"])
        if index[id(b)] > 0 and bars[index[id(b)] - 1]["date"] == b["date"]
        else math.log1p(b["volume"])
        for b in train
    ])
    pred_tr = np.clip(np.expm1(base_tr + model.predict(Xtr)), 0, None)
    pred_te = np.clip(np.expm1(base_te + model.predict(Xte)), 0, None)
    return np.concatenate([pred_tr, pred_te])


def run(alpha=100.0, bars=None, kept=None, write=True):
    if bars is None:
        bars = c.load_minute()
    if kept is None:
        _, kept, _ = __import__("q1").run_selection(bars, c.load_external())
    train, test, cols, Xtr, Xte, ytr, yte, fills, base_te = prepare(bars, kept)
    model = algos.RidgeModel(alpha).fit(Xtr, ytr)
    pred_delta = model.predict(Xte)
    pred_log = base_te + pred_delta
    true_log = base_te + yte
    pred = np.clip(np.expm1(pred_log), 0, None)
    actual = np.expm1(true_log)
    metrics = {
        "rmse": c.rmse(actual, pred),
        "mae": c.mae(actual, pred),
        "mape": c.mape(actual, pred),
        "r2_log": c.r2_score(true_log, pred_log),
        "n_train": len(train), "n_test": len(test), "alpha": alpha,
    }
    naive, pos_mean = naive_baselines(train, test, bars)
    metrics["naive_rmse"] = c.rmse(actual, naive)
    metrics["posmean_rmse"] = c.rmse(actual, pos_mean)
    metrics["improvement_vs_naive_pct"] = (
        (metrics["naive_rmse"] - metrics["rmse"]) / metrics["naive_rmse"] * 100)
    # 灵敏度实跑
    curve = []
    for a in ALPHAS:
        m = algos.RidgeModel(a).fit(Xtr, ytr)
        pl = base_te + m.predict(Xte)
        curve.append({"alpha": a, "rmse": c.rmse(actual, np.clip(np.expm1(pl), 0, None)),
                      "r2_log": c.r2_score(true_log, pl)})
    if write:
        header = ["日期", "时间", "第几根bar", "实际成交量", "预测成交量",
                  "上一bar朴素预测", "同bar历史均值", "预测对数成交量"]
        rows = []
        naive, pos_mean = naive_baselines(train, test, bars)
        for i, b in enumerate(test):
            rows.append([
                b["date"].isoformat(), b["dt"].strftime("%H:%M"), b["bar"],
                c.rounded(actual[i], 2), c.rounded(pred[i], 2),
                c.rounded(naive[i], 2), c.rounded(pos_mean[i], 2),
                c.rounded(pred_log[i]),
            ])
        c.write_csv("result2.csv", header, rows)
    top = model.top_features(cols, k=10)
    result = {
        "metrics": metrics,
        "sensitivity": curve,
        "top_features": [{"name": n, "abs_coef": c.rounded(v, 4)} for n, v in top],
    }
    print("[Q2] 测试 RMSE=%.0f，MAPE=%.2f%%，对数R2=%.4f；较朴素降 %.1f%%" % (
        metrics["rmse"], metrics["mape"], metrics["r2_log"],
        metrics["improvement_vs_naive_pct"]))
    return result, pred, test, actual


if __name__ == "__main__":
    mode = "all" if len(sys.argv) > 1 and sys.argv[1] == "all" else "one"
    bars = c.load_minute()
    _, kept, _ = __import__("q1").run_selection(bars, c.load_external())
    res, _, _, _ = run(alpha=100.0, bars=bars, kept=kept, write=True)
    if mode == "one":
        c.write_json("results.json", {"problem2": res, "meta": {"mode": "one"}})
