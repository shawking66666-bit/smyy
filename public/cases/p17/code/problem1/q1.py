# -*- coding: utf-8 -*-
"""问题一：转运中病情变化的影响因素与重要度排序。

口径：只用转运前可得变量（不接触转运中生命体征、病情变化本身与转运后结局）。
先比较三种候选模型的 5 折交叉验证 AUC，再用最优模型的逐列置换重要性、
多元 logistic 标准化系数和单变量 AUC 三个视角做秩平均，得到最终排序。
"""
from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.model_selection import StratifiedKFold

import common as C


def cv_compare(X, y, columns, tag, folds=5):
    """同一分层折上比较三种模型，保存逐行 out-of-fold 概率供独立验算。"""
    C.RESULT_DIR.mkdir(parents=True, exist_ok=True)
    skf = StratifiedKFold(n_splits=folds, shuffle=True, random_state=C.SEED)
    rows, oof = [], {}
    for kind in ("logit", "forest", "gboost"):
        probs = np.full(len(y), np.nan)
        for tr, va in skf.split(X, y):
            pipe = C.make_pipeline(C.new_estimator(kind), columns)
            pipe.fit(X.iloc[tr][columns], y[tr])
            probs[va] = pipe.predict_proba(X.iloc[va][columns])[:, 1]
        auc = C.sk_auc(y, probs)
        pred = (probs >= 0.5).astype(int)
        rows.append({"target": tag, "model": kind, "auc": auc,
                     "accuracy": float(np.mean(pred == y)),
                     "f1": float(2 * np.sum(pred & y) / max(1, np.sum(pred) + np.sum(y)))})
        oof[kind] = probs
    cv = pd.DataFrame(rows)
    cv.to_csv(C.RESULT_DIR / ("cv_%s.csv" % tag), index=False, float_format="%.12g", encoding="utf-8-sig")
    detail = pd.DataFrame({"y": y, **{"p_" + k: oof[k] for k in oof}})
    detail.to_csv(C.RESULT_DIR / ("oof_%s.csv" % tag), index=False, float_format="%.12g", encoding="utf-8-sig")
    return cv, oof


def rank_factors(X, y, columns, best_kind, out_name="q1_importance.csv"):
    """三视角排序：置换重要性 / logistic 系数 / 单变量 AUC，秩平均融合。"""
    pipe = C.make_pipeline(C.new_estimator(best_kind), columns)
    pipe.fit(X[columns], y)
    perm, base_auc = C.permutation_importance_by_column(pipe, X, y, columns)

    lpipe = C.make_pipeline(C.new_estimator("logit"), columns)
    lpipe.fit(X[columns], y)
    names = lpipe.named_steps["pre"].get_feature_names_out()
    coefs = np.abs(lpipe.named_steps["model"].coef_[0])
    cmax = {c: 0.0 for c in columns}
    for name, coef in zip(names, coefs):
        for c in columns:
            if name.startswith("num__" + c) or name.startswith("cat__" + c + "_"):
                cmax[c] = max(cmax[c], float(coef))

    univar = {}
    for c in columns:
        v = pd.to_numeric(X[c], errors="coerce")
        if v.notna().sum() < len(v) * 0.5:
            v = pd.Series(pd.factorize(X[c].astype(str))[0].astype(float), index=X.index)
        else:
            v = v.fillna(v.median())
        try:
            univar[c] = abs(C.sk_auc(y, v.to_numpy()) - 0.5)
        except Exception:
            univar[c] = 0.0

    ranks = {}
    for key, values in (("perm", perm), ("coef", cmax), ("univar", univar)):
        order = sorted(columns, key=lambda c: -values[c])
        ranks[key] = {c: i + 1 for i, c in enumerate(order)}
    table = []
    for c in columns:
        table.append({"feature": c, "label": C.FEATURE_LABELS.get(c, c),
                      "perm_drop": perm[c], "logit_abs_coef": cmax[c],
                      "univar_auc_gap": univar[c],
                      "rank_perm": ranks["perm"][c], "rank_coef": ranks["coef"][c],
                      "rank_univar": ranks["univar"][c],
                      "mean_rank": np.mean([ranks["perm"][c], ranks["coef"][c],
                                            ranks["univar"][c]])})
    table = pd.DataFrame(table).sort_values("mean_rank").reset_index(drop=True)
    table.insert(0, "final_rank", range(1, len(table) + 1))
    table.to_csv(C.RESULT_DIR / out_name, index=False, float_format="%.12g", encoding="utf-8-sig")
    return table, base_auc


def solve(features, y1, y2):
    """病情变化标签缺失 129 条，按完整病例分析，不把缺失当作“无变化”。"""
    mask = np.isfinite(y1)
    X = features.loc[mask, C.FEATURE_SETS["q1"]].reset_index(drop=True)
    y = y1[mask].astype(int)
    cv, oof = cv_compare(X, y, C.FEATURE_SETS["q1"], "q1")
    best = cv.loc[cv["auc"].idxmax(), "model"]
    table, full_auc = rank_factors(X, y, C.FEATURE_SETS["q1"], best)
    top = table.head(10)
    return {
        "n": int(len(y)), "positive": int(y.sum()),
        "missing_labels_dropped": int((~mask).sum()),
        "rate": float(y.mean()), "features": len(C.FEATURE_SETS["q1"]),
        "cv": cv.to_dict("records"), "best_model": best,
        "full_fit_auc_for_permutation": full_auc,
        "ranking": table.to_dict("records"),
        "top10": [{"rank": int(r.final_rank), "feature": r.feature, "label": r.label,
                   "mean_rank": float(r.mean_rank), "perm_drop": float(r.perm_drop)}
                  for r in top.itertuples()],
    }
