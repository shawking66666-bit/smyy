# -*- coding: utf-8 -*-
"""问题三：根据问题一、二的结果预测每 5 分钟收盘价。

    python q3.py       单独运行（内部会先跑 q2 取得成交量预测）
    python q3.py all   由 q1.py all 调用

目标为收益率 r_t = close_t / close_{t-1} - 1（跨日首根置 0），
预测价格 = 上一根收盘价 × (1 + 预测收益)，避免直接预测价格水平的伪回归。
特征 = 问题一的外部指标 + 已知的量价历史 + 问题二预测的当期成交量。
问题二的成交量预测来自"上一根及更早"的信息，不含当期真实收盘价，
因此作为特征不构成前视。

对照：① 随机游走（预测收益为 0，价格沿用上一根）；
      ② 历史同 bar 位置平均收益。
灵敏度：alpha ∈ {1, 10, 50, 100} 实跑；同时做标签打乱的显著性对照。
"""
import math
import sys

import numpy as np

import algos
import common as c

ALPHAS = (1.0, 10.0, 50.0, 100.0)


def prepare(bars, kept, vol_pred, all_bars=None):
    """构造价格预测的特征与收益率目标。"""
    if all_bars is None:
        all_bars = bars
    train, test = c.split_bars(bars)
    index = {id(b): i for i, b in enumerate(all_bars)}
    def features(subset, pred_slice):
        rows = algos.build_bar_features(subset, all_bars, kept, for_price=True)
        for row, vp in zip(rows, pred_slice):
            row["pred_log_volume"] = math.log1p(max(vp, 0.0))
            row["pred_vol_vs_prev"] = row["pred_log_volume"] - row.get("log_vol_lag1", row["pred_log_volume"])
        return rows
    def ret_target(subset):
        out = []
        for b in subset:
            i = index[id(b)]
            prev = all_bars[i - 1] if i > 0 else b
            out.append(b["close"] / prev["close"] - 1 if prev["date"] == b["date"] else 0.0)
        return np.array(out)
    def prev_close(subset):
        out = []
        for b in subset:
            i = index[id(b)]
            prev = all_bars[i - 1] if i > 0 else b
            out.append(prev["close"])
        return np.array(out)
    ntr = len(train)
    tr_rows = features(train, vol_pred[:ntr])
    te_rows = features(test, vol_pred[ntr:])
    cols = list(tr_rows[0].keys())
    algos.fill_features(tr_rows, te_rows, cols)
    Xtr = algos.matrix(tr_rows, cols)
    Xte = algos.matrix(te_rows, cols)
    return (train, test, cols, Xtr, Xte,
            ret_target(train), ret_target(test),
            prev_close(train), prev_close(test))


def run(alpha=10.0, bars=None, kept=None, vol_pred=None, write=True):
    if bars is None:
        bars = c.load_minute()
    if kept is None:
        _, kept, _ = __import__("q1").run_selection(bars, c.load_external())
    if vol_pred is None:
        vol_pred = __import__("q2").full_prediction(
            alpha=100.0, bars=bars, kept=kept)
    (train, test, cols, Xtr, Xte, ytr, yte,
     pclose_tr, pclose_te) = prepare(bars, kept, vol_pred)
    model = algos.RidgeModel(alpha).fit(Xtr, ytr)
    pred_ret = np.clip(model.predict(Xte), -0.05, 0.05)
    pred_close = pclose_te * (1 + pred_ret)
    actual_close = np.array([b["close"] for b in test])
    # 方向准确率：预测当期收益率与实际当期收益率的符号一致率（同日 bar）
    same_day = np.array([b["bar"] > 0 for b in test])
    actual_ret = np.array([
        b["close"] / test[i - 1]["close"] - 1 if b["bar"] > 0 else 0.0
        for i, b in enumerate(test)])
    dir_acc = float(np.mean(
        np.sign(pred_ret[same_day]) == np.sign(actual_ret[same_day])))
    metrics = {
        "rmse": c.rmse(actual_close, pred_close),
        "mae": c.mae(actual_close, pred_close),
        "mape": c.mape(actual_close, pred_close),
        "direction_accuracy": dir_acc,
        "n_train": len(train), "n_test": len(test), "alpha": alpha,
    }
    # 对照 1：随机游走，价格沿用上一根
    rw_close = pclose_te.copy()
    metrics["rw_rmse"] = c.rmse(actual_close, rw_close)
    metrics["rw_mape"] = c.mape(actual_close, rw_close)
    metrics["improvement_vs_rw_pct"] = (
        (metrics["rw_mape"] - metrics["mape"]) / metrics["rw_mape"] * 100)
    # 对照 2：同 bar 位置的训练期平均收益
    by_pos = {}
    for i, b in enumerate(train):
        by_pos.setdefault(b["bar"], []).append(ytr[i])
    pos_ret = np.array([np.mean(by_pos.get(b["bar"], [0.0])) for b in test])
    pos_close = pclose_te * (1 + np.clip(pos_ret, -0.05, 0.05))
    metrics["posbar_rmse"] = c.rmse(actual_close, pos_close)
    # 灵敏度实跑
    curve = []
    for a in ALPHAS:
        m = algos.RidgeModel(a).fit(Xtr, ytr)
        pr = np.clip(m.predict(Xte), -0.05, 0.05)
        pc = pclose_te * (1 + pr)
        curve.append({"alpha": a, "rmse": c.rmse(actual_close, pc),
                      "direction_accuracy": float(np.mean(
                          np.sign(pr[same_day]) == np.sign(actual_ret[same_day])))})
    # 标签打乱对照：收益可预测性是否来自真实时序
    rng = np.random.default_rng(2026)
    shuffled = []
    for _ in range(50):
        perm = rng.permutation(len(ytr))
        m = algos.RidgeModel(alpha).fit(Xtr, ytr[perm])
        pr = np.clip(m.predict(Xte), -0.05, 0.05)
        shuffled.append(c.rmse(actual_close, pclose_te * (1 + pr)))
    metrics["shuffle_rmse_mean"] = float(np.mean(shuffled))
    if write:
        header = ["日期", "时间", "第几根bar", "实际收盘价", "预测收盘价",
                  "上一根收盘价", "预测收益率", "预测成交量"]
        rows = []
        ntr = len(train)
        for i, b in enumerate(test):
            rows.append([
                b["date"].isoformat(), b["dt"].strftime("%H:%M"), b["bar"],
                c.rounded(actual_close[i], 4), c.rounded(pred_close[i], 4),
                c.rounded(pclose_te[i], 4), c.rounded(pred_ret[i], 6),
                c.rounded(vol_pred[ntr + i], 2),
            ])
        c.write_csv("result3.csv", header, rows)
    result = {
        "metrics": metrics,
        "sensitivity": curve,
        "top_features": [
            {"name": n, "abs_coef": c.rounded(v, 6)}
            for n, v in model.top_features(cols, k=10)
        ],
    }
    print("[Q3] 测试 MAPE=%.4f%%，RMAE=%.2f，方向准确率=%.2f%%；较随机游走降 %.2f%%" % (
        metrics["mape"], metrics["mae"], metrics["direction_accuracy"] * 100,
        metrics["improvement_vs_rw_pct"]))
    return result, pred_close, test, actual_close


if __name__ == "__main__":
    mode = "all" if len(sys.argv) > 1 and sys.argv[1] == "all" else "one"
    bars = c.load_minute()
    _, kept, _ = __import__("q1").run_selection(bars, c.load_external())
    vol_pred = __import__("q2").full_prediction(
        alpha=100.0, bars=bars, kept=kept)
    res, _, _, _ = run(alpha=10.0, bars=bars, kept=kept, vol_pred=vol_pred, write=True)
    if mode == "one":
        c.write_json("results.json", {"problem3": res, "meta": {"mode": "one"}})
