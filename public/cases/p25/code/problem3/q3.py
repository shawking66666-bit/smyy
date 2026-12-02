"""问题三：AQI 多步预测与逐日预警等级。

与问题二同一套直接多步岭回归框架，目标换为 AQI；起点特征为 AQI 滞后、
当日气象、当日污染物与 PM2.5。测试段 RMSE 评估，最后预测附件 3 的 12 天
AQI，并按题面四级规则给出每天预警等级与颜色次数汇总。
"""

from __future__ import annotations

import common as C

HORIZONS = [3, 5, 7, 12]
TEST_ORIGINS = 365
LAGS = [0, 1, 2, 3, 7, 14]
LAM_GRID = [1.0, 3.0, 10.0, 30.0, 100.0]
EXO = ["降水", "气压", "风速", "气温", "湿度", "PM10", "O3", "SO2", "NO2", "CO", "PM2.5"]


def features(rows, t):
    import math
    doy = t % 365
    feats = [rows[t - lag]["AQI"] for lag in LAGS]
    feats += [rows[t][col] for col in EXO]
    feats += [math.sin(2 * math.pi * doy / 365), math.cos(2 * math.pi * doy / 365)]
    return feats


def cv_lam(xs, ys):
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
    aqi = [r["AQI"] for r in rows]

    rmse_table, base_table, mae_table, lam_table = {}, {}, {}, {}
    test_curve = {}
    for h in HORIZONS:
        origins = list(range(max(LAGS), n - h))
        xs = [features(rows, t) for t in origins]
        ys = [aqi[t + h] for t in origins]
        train_cut = len(origins) - TEST_ORIGINS
        tr_x, tr_y = xs[:train_cut], ys[:train_cut]
        te_x, te_y = xs[train_cut:], ys[train_cut:]
        lam = cv_lam(tr_x, tr_y)
        model = C.ridge_fit(tr_x, tr_y, lam=lam)
        pred = model["predict"](te_x)
        rmse_table[h] = round(C.rmse(te_y, pred), 4)
        mae_table[h] = round(C.mae(te_y, pred), 4)
        base_table[h] = round(C.rmse(te_y, [aqi[t] for t in origins[train_cut:]]), 4)
        lam_table[h] = lam
        if h == 12:
            test_curve = {"dates": [C.date_str(rows[origins[train_cut:][i]]["date"])
                                    for i in range(len(te_y))],
                          "actual": [round(v, 2) for v in te_y],
                          "pred": [round(v, 2) for v in pred]}

    # 附件 3 未来 12 天
    future = C.load_future_dates()
    t0 = n - 1
    forecast = []
    for h, (y, m, d) in enumerate(future, 1):
        origins = list(range(max(LAGS), n - h))
        xs = [features(rows, t) for t in origins]
        ys = [aqi[t + h] for t in origins]
        lam = cv_lam(xs, ys)
        model = C.ridge_fit(xs, ys, lam=lam)
        val = model["predict"]([features(rows, t0)])[0]
        forecast.append({"date": C.date_str((y, m, d)),
                         "aqi": round(max(0.0, min(500.0, val)), 2)})

    prefix = [aqi[-2], aqi[-1]]
    levels = C.warning_daily([f["aqi"] for f in forecast], prefix)
    counts = C.level_counts(levels)

    C.write_csv(C.CFG.RESULT_DIR / "result3.csv",
                ["日期", "AQI", "预警等级"],
                [[f["date"], f["aqi"], lv] for f, lv in zip(forecast, levels)])
    C.write_csv(C.CFG.RESULT_DIR / "result3_rmse.csv",
                ["指标", "3步预测", "5步预测", "7步预测", "12步预测"],
                [["RMSE"] + [rmse_table[h] for h in HORIZONS],
                 ["持久化基线RMSE"] + [base_table[h] for h in HORIZONS],
                 ["MAE"] + [mae_table[h] for h in HORIZONS]])
    C.write_csv(C.CFG.RESULT_DIR / "result4.csv",
                ["预警等级颜色", "天数"],
                [["蓝色", counts["蓝色"]], ["黄色", counts["黄色"]],
                 ["橙色", counts["橙色"]], ["红色", counts["红色"]],
                 ["无", counts["无"]], ["合计", len(forecast)]])

    return {
        "n": n, "date_range": stats["date_range"], "test_origins": TEST_ORIGINS,
        "horizons": HORIZONS, "lambda": lam_table,
        "rmse": rmse_table, "baseline": base_table, "mae": mae_table,
        "mean_rmse": round(C.mean([rmse_table[h] for h in HORIZONS]), 4),
        "improvement_12": round((base_table[12] - rmse_table[12]) / base_table[12] * 100, 2),
        "forecast": forecast, "levels": levels, "counts": counts,
        "chart": test_curve,
    }


if __name__ == "__main__":
    r = analyse()
    print("rmse", r["rmse"], "mean", r["mean_rmse"], "levels", r["levels"], r["counts"])
