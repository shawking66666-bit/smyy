"""问题二：基于共有基础特征的就业状态预测与特征重要性。"""
from __future__ import annotations

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestClassifier
from sklearn.impute import SimpleImputer
from sklearn.inspection import permutation_importance
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

from case_config import RESULT_DIR
from common import (
    CAT_COLS, NUM_COLS, SEED, build_features, load_tables, make_label,
    metrics_from, select_features, write_csv, write_json,
)


def make_pipeline(estimator, selected, num_cols=None, cat_cols=None):
    num_pool = NUM_COLS if num_cols is None else num_cols
    cat_pool = CAT_COLS if cat_cols is None else cat_cols
    num = [c for c in selected if c in num_pool]
    cat = [c for c in selected if c in cat_pool]
    pre = ColumnTransformer([
        ("num", Pipeline([("imp", SimpleImputer(strategy="median")), ("sc", StandardScaler())]), num),
        ("cat", Pipeline([("imp", SimpleImputer(strategy="most_frequent")),
                          ("oh", OneHotEncoder(handle_unknown="ignore", min_frequency=8))]), cat),
    ])
    return Pipeline([("pre", pre), ("clf", estimator)])


def _importance_chart(imp: pd.DataFrame):
    plt.rcParams["font.sans-serif"] = ["Microsoft YaHei", "SimHei", "SimSun"]
    plt.rcParams["axes.unicode_minus"] = False
    fig, ax = plt.subplots(figsize=(8, 4.8))
    d = imp.head(12).iloc[::-1]
    ax.barh(d["特征"], d["重要性_F1下降"], color="#12a594")
    ax.set_xlabel("置换后 F1 下降量")
    ax.set_title("问题二：特征重要性（置换检验，测试集）")
    ax.grid(axis="x", alpha=0.25)
    fig.tight_layout()
    fig.savefig(RESULT_DIR / "q2_feature_importance.png", dpi=180)
    plt.close(fig)


def run():
    train, pred, _, _ = load_tables()
    y = make_label(train)
    X = build_features(train)
    Xp = build_features(pred)

    X_tr, X_te, y_tr, y_te, idx_tr, idx_te = train_test_split(
        X, y, train.index.to_numpy(), test_size=0.25, stratify=y, random_state=SEED
    )

    selected = select_features(X_tr, y_tr, k=10)
    X_tr_s, X_te_s, Xp_s = X_tr[selected], X_te[selected], Xp[selected]

    estimators = {
        "LogisticRegression": LogisticRegression(max_iter=2000, class_weight="balanced", random_state=SEED),
        "RandomForest": RandomForestClassifier(
            n_estimators=300, min_samples_leaf=5, max_features="sqrt",
            class_weight="balanced_subsample", random_state=SEED, n_jobs=-1,
        ),
    }
    fitted, rows, preds = {}, [], {}
    for name, est in estimators.items():
        pipe = make_pipeline(est, selected)
        pipe.fit(X_tr_s, y_tr)
        yp = pipe.predict(X_te_s)
        prob = pipe.predict_proba(X_te_s)[:, 1]
        metric = metrics_from(y_te, yp)
        metric["模型"] = name
        rows.append(metric)
        fitted[name] = pipe
        preds[name] = (yp, prob)
        pd.DataFrame({
            "id": train.loc[idx_te, "id"].to_numpy(),
            "y_true": y_te, "y_pred": yp, "prob": prob,
        }).to_csv(RESULT_DIR / f"q2_test_{name}.csv", index=False, encoding="utf-8-sig")

    metrics = pd.DataFrame(rows)[["模型", "accuracy", "precision", "recall", "f1", "tp", "tn", "fp", "fn", "n"]]
    write_csv(metrics, "q2_metrics.csv")

    best_name = max(dict(zip(metrics["模型"], metrics["f1"])).items(), key=lambda kv: kv[1])[0]
    best = fitted[best_name]
    imp = permutation_importance(best, X_te_s, y_te, scoring="f1", n_repeats=8, random_state=SEED, n_jobs=-1)
    imp_df = pd.DataFrame({
        "特征": selected,
        "重要性_F1下降": imp.importances_mean,
        "标准差": imp.importances_std,
    }).sort_values("重要性_F1下降", ascending=False).reset_index(drop=True)
    write_csv(imp_df, "q2_feature_importance.csv")
    _importance_chart(imp_df)

    raw_prob = best.predict_proba(Xp_s)[:, 1]
    pred_label = (raw_prob >= 0.5).astype(int)
    # 概率按 10 位小数冻结，避免 BLAS 线程差异在重跑时产生 1e-16 级漂移
    pred_prob = np.round(raw_prob, 10)
    detail = pd.DataFrame({
        "people_id": pred["people_id"], "预测": pred_label,
        "就业概率": pred_prob,
    })
    write_csv(detail, "q2_prediction_set.csv")
    wide = pd.DataFrame({"预测": pred_label}).T
    wide.columns = pred["people_id"].tolist()
    wide.insert(0, "预测", ["就业状态"])
    write_csv(wide, "q2_prediction_table.csv")

    result = {
        "selected_features": selected,
        "best_model": best_name,
        "metrics": {row["模型"]: {k: row[k] for k in ["accuracy", "precision", "recall", "f1", "tp", "tn", "fp", "fn", "n"]}
                    for row in rows},
        "feature_importance": imp_df.to_dict("records"),
        "prediction_set": detail.to_dict("records"),
        "prediction_counts": {"就业": int(pred_label.sum()), "失业": int((1 - pred_label).sum())},
        "split": {"test_size": 0.25, "stratified": True, "seed": SEED},
    }
    write_json(result, "q2_results.json")
    return result
