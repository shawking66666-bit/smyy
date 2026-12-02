"""问题三：引入外部市场与宏观变量后的就业状态预测优化。"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import train_test_split

from case_config import RESULT_DIR
from common import (
    CAT_COLS, NUM_COLS, SEED, build_features, external_wage_feature,
    load_external, load_tables, make_label, metrics_from, write_csv, write_json,
)
from q2 import make_pipeline


def _augment(frame: pd.DataFrame, wage: pd.DataFrame, macro: pd.DataFrame) -> pd.DataFrame:
    out = build_features(frame).copy()
    out["external_wage"] = external_wage_feature(frame, wage)
    for key, col in [("居民消费价格指数", "cpi"), ("地区生产总值增长率", "gdp_growth"),
                     ("城镇新增就业", "new_jobs")]:
        value = float(macro.loc[macro["指标"] == key, "数值"].iloc[0])
        out[col] = value
    return out


def run():
    train, pred, _, _ = load_tables()
    external = load_external()
    wage, macro = external["wage"], external["macro"]
    y = make_label(train)
    X = _augment(train, wage, macro)
    Xp = _augment(pred, wage, macro)

    q2_path = RESULT_DIR / "q2_results.json"
    if q2_path.is_file():
        selected_q2 = json.loads(q2_path.read_text(encoding="utf-8"))["selected_features"]
    else:
        selected_q2 = [c for c in X.columns if c not in ("external_wage", "cpi", "gdp_growth", "new_jobs")]
    selected = selected_q2 + ["external_wage", "cpi", "gdp_growth", "new_jobs"]
    num_cols = [c for c in selected if c in NUM_COLS or c in ("external_wage", "cpi", "gdp_growth", "new_jobs")]

    X_tr, X_te, y_tr, y_te, idx_tr, idx_te = train_test_split(
        X, y, train.index.to_numpy(), test_size=0.25, stratify=y, random_state=SEED
    )
    estimators = {
        "LogisticRegression": LogisticRegression(max_iter=2000, class_weight="balanced", random_state=SEED),
        "RandomForest": RandomForestClassifier(
            n_estimators=300, min_samples_leaf=5, max_features="sqrt",
            class_weight="balanced_subsample", random_state=SEED, n_jobs=-1,
        ),
    }
    rows, fitted = [], {}
    for name, est in estimators.items():
        pipe = make_pipeline(est, selected, num_cols=num_cols)
        pipe.fit(X_tr[selected], y_tr)
        yp = pipe.predict(X_te[selected])
        prob = pipe.predict_proba(X_te[selected])[:, 1]
        metric = metrics_from(y_te, yp)
        metric["模型"] = name
        rows.append(metric)
        fitted[name] = pipe
        pd.DataFrame({"id": train.loc[idx_te, "id"].to_numpy(), "y_true": y_te,
                      "y_pred": yp, "prob": prob}).to_csv(
            RESULT_DIR / f"q3_test_{name}.csv", index=False, encoding="utf-8-sig")
    metrics = pd.DataFrame(rows)[["模型", "accuracy", "precision", "recall", "f1", "tp", "tn", "fp", "fn", "n"]]
    write_csv(metrics, "q3_metrics.csv")

    q2m = pd.read_csv(RESULT_DIR / "q2_metrics.csv")
    compare = q2m[["模型", "accuracy", "precision", "recall", "f1"]].merge(
        metrics[["模型", "accuracy", "precision", "recall", "f1"]],
        on="模型", suffixes=("_Q2", "_Q3"))
    for col in ["accuracy", "precision", "recall", "f1"]:
        compare[col + "_提升"] = compare[col + "_Q3"] - compare[col + "_Q2"]
    write_csv(compare, "q2_vs_q3.csv")

    best_name = max(dict(zip(metrics["模型"], metrics["f1"])).items(), key=lambda kv: kv[1])[0]
    raw_prob = fitted[best_name].predict_proba(Xp[selected])[:, 1]
    label = (raw_prob >= 0.5).astype(int)
    # 与问题二一致：按 10 位小数冻结概率，保证干净重跑逐字节一致
    prob = np.round(raw_prob, 10)
    detail = pd.DataFrame({"people_id": pred["people_id"], "预测": label, "就业概率": prob})
    write_csv(detail, "q3_prediction_set.csv")
    wide = pd.DataFrame({"预测": label}).T
    wide.columns = pred["people_id"].tolist()
    wide.insert(0, "预测", ["就业状态"])
    write_csv(wide, "q3_prediction_table.csv")

    ext_rows = []
    for _, r in macro.iterrows():
        ext_rows.append({"变量": r["指标"], "取值": r["数值"], "单位": r["单位"],
                         "来源": r["来源"], "链接": r["链接"], "是否入模": "是（全体样本同值，仅作宏观背景）"})
    ext_rows.append({"变量": "行业平均工资（按专业门类映射）", "取值": "50337~173999", "单位": "元/年",
                     "来源": "湖北省统计局来信公示（2024-05-28）",
                     "链接": "https://tjj.hubei.gov.cn/hdjl/lxgs/202405/t20240528_5218775.shtml",
                     "是否入模": "是"})
    ext_rows.append({"变量": "招聘公告月度计数", "取值": "0~2", "单位": "条/月",
                     "来源": "宜昌市人民政府就业通知公告", "链接": "http://www.yichang.gov.cn/list-62561-0.html",
                     "是否入模": "否（无个体级变异，作为市场热度证据）"})
    write_csv(pd.DataFrame(ext_rows), "q3_external_vars.csv")

    result = {
        "selected_features": selected,
        "external_wage_range": [float(wage["平均工资_元"].min()), float(wage["平均工资_元"].max())],
        "metrics": {row["模型"]: {k: row[k] for k in ["accuracy", "precision", "recall", "f1", "tp", "tn", "fp", "fn", "n"]}
                    for row in rows},
        "best_model": best_name,
        "prediction_counts": {"就业": int(label.sum()), "失业": int((1 - label).sum())},
        "note": "宏观变量在横截面样本中取值相同，不能提供个体区分度；入模仅用于如实实现题目要求，改进主要来自行业工资代理变量。",
    }
    write_json(result, "q3_results.json")
    return result
