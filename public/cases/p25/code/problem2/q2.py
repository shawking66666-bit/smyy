"""问题二：PM2.5 浓度多步预测（直接多步 + 起点特征，岭回归闭环）。

对每个预测步长 h 单独训练一个模型：用起点 t 的 PM2.5 滞后、当日气象与
当日污染物浓度预测 t+h 的 PM2.5。固定时间切分（后 365 个起点做测试），
λ 用时间顺序 5 折交叉验证在训练段选定；持久化基线（用 t 日值直报）对照。
最后以最后一天为起点，用 h=1..12 各模型给出附件 3 的 12 天预测。
"""

from __future__ import annotations

import common as C

HORIZONS = [3, 5, 7, 12]
TEST_ORIGINS = 365
LAGS = [0, 1, 2, 3, 7, 14]
LAM_GRID = [1.0, 3.0, 10.0, 30.0, 100.0]
EXO = ["降水", "气压", "风速", "气温", "湿度", "PM10", "O3", "SO2", "NO2", "CO"]


def features(rows, t):
    import math
    doy = t % 365
    feats = [rows[t - lag]["PM2.5"] for lag in LAGS]
    feats += [rows[t][col] for col in EXO]
    feats += [math.sin(2 * math.pi * doy / 365), math.cos(2 * math.pi * doy / 365)]
    return feats


def cv_lam(xs, ys):
    """时间顺序 5 折在训练段选 λ。"""
    n = len(xs)
    fold = max(5, n // 6)
    best_lam, best_err = LAM_GRID[0], float("inf")
    for lam in LAM_GRID:
        errs = []
        for start in range(0, n - fold, fold):
            end = start + fold
            tr_x = xs[:start] + xs[end:]
            tr_y = ys[:start] + ys[end:]
            if len(tr_x) < 60:
                continue
            m = C.ridge_fit(tr_x, tr_y, lam=lam)
            errs.append(C.rmse(ys[start:end], m["predict"](xs[start:end])))
        if errs:
            e = C.mean(errs)
            if e < best_err:
                best_err, best_lam = e, lam
    return best_lam


def analyse():
    rows, stats = C.prepared_rows()
    n = len(rows)
    pm25 = [r["PM2.5"] for r in rows]

    rmse_table, base_table, mae_table, lam_table = {}, {}, {}, {}
    test_curve = {}
    for h in HORIZONS:
        origins = list(range(max(LAGS), n - h))
        xs = [features(rows, t) for t in origins]
        ys = [pm25[t + h] for t in origins]
        train_cut = len(origins) - TEST_ORIGINS
        tr_x, tr_y = xs[:train_cut], ys[:train_cut]
        te_x, te_y = xs[train_cut:], ys[train_cut:]
        lam = cv_lam(tr_x, tr_y)
        model = C.ridge_fit(tr_x, tr_y, lam=lam)
        pred = model["predict"](te_x)
        rmse_table[h] = round(C.rmse(te_y, pred), 4)
        mae_table[h] = round(C.mae(te_y, pred), 4)
        base_table[h] = round(C.rmse(
            te_y, [pm25[t] for t in origins[train_cut:]]), 4)
        lam_table[h] = lam
        if h == 12:
            test_curve = {"dates": [C.date_str(rows[origins[train_cut:][i]]["date"])
                                    for i in range(len(te_y))],
                          "actual": [round(v, 2) for v in te_y],
                          "pred": [round(v, 2) for v in pred]}

    # 附件 3 未来 12 天：以最后一天为起点，h=1..12 各自训练后外推
    future = C.load_future_dates()
    t0 = n - 1
    forecast = []
    for h, (y, m, d) in enumerate(future, 1):
        origins = list(range(max(LAGS), n - h))
        xs = [features(rows, t) for t in origins]
        ys = [pm25[t + h] for t in origins]
        lam = cv_lam(xs, ys)
        model = C.ridge_fit(xs, ys, lam=lam)
        val = model["predict"]([features(rows, t0)])[0]
        forecast.append({"date": C.date_str((y, m, d)), "pm25": round(max(0.0, val), 2)})

    C.write_csv(C.CFG.RESULT_DIR / "result2.csv",
                ["日期", "PM2.5预测值"],
                [[f["date"], f["pm25"]] for f in forecast])
    C.write_csv(C.CFG.RESULT_DIR / "result2_rmse.csv",
                ["指标", "3步预测", "5步预测", "7步预测", "12步预测"],
                [["RMSE"] + [rmse_table[h] for h in HORIZONS],
                 ["持久化基线RMSE"] + [base_table[h] for h in HORIZONS],
                 ["MAE"] + [mae_table[h] for h in HORIZONS]])

    return {
        "n": n, "date_range": stats["date_range"], "test_origins": TEST_ORIGINS,
        "horizons": HORIZONS, "lambda": lam_table,
        "rmse": rmse_table, "baseline": base_table, "mae": mae_table,
        "improvement_12": round((base_table[12] - rmse_table[12]) / base_table[12] * 100, 2),
        "forecast": forecast,
        "chart": test_curve,
    }


if __name__ == "__main__":
    r = analyse()
    print("rmse", r["rmse"], "base", r["baseline"], "improve12", r["improvement_12"], "%")
    print("forecast head", r["forecast"][:3], "tail", r["forecast"][-1])
