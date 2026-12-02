# -*- coding: utf-8 -*-
"""问题二：转运后不良事件的影响因素与因素间相关性。

在问题一的转运前变量基础上加入转运中生命体征、变化量和病情变化；
结局由“病情相关不良事件”与“技术相关不良事件”两列合并为是否发生事件。
相关性分两层：全变量 Spearman 秩相关矩阵 + 重要离散变量的 Cramér's V。
"""
from __future__ import annotations

import itertools

import numpy as np
import pandas as pd
from scipy.stats import chi2_contingency, spearmanr

import common as C
import q1


def cramers_v(a, b):
    tab = pd.crosstab(a.astype(str), b.astype(str))
    if tab.shape[0] < 2 or tab.shape[1] < 2:
        return 0.0
    chi2 = chi2_contingency(tab, correction=False)[0]
    n = tab.to_numpy().sum()
    return float(np.sqrt(chi2 / (n * (min(tab.shape) - 1))))


def correlation_tables(X, top_features):
    cols = list(top_features)
    coded = pd.DataFrame(index=X.index)
    for c in cols:
        v = pd.to_numeric(X[c], errors="coerce")
        coded[c] = v if v.notna().sum() >= len(v) * 0.5 else pd.Series(
            pd.factorize(X[c].astype(str))[0].astype(float), index=X.index)
    rho, _ = spearmanr(coded, nan_policy="omit")
    rho = pd.DataFrame(np.atleast_2d(rho), index=cols, columns=cols)
    rho.to_csv(C.RESULT_DIR / "q2_correlation.csv", float_format="%.12g", encoding="utf-8-sig")

    pairs = []
    cat_cols = [c for c in cols if c in C.CAT_COLUMNS or c in
                ("deterioration", "sedation", "restraint", "expect_min", "patency")]
    for a, b in itertools.combinations(cat_cols, 2):
        pairs.append({"a": a, "a_label": C.FEATURE_LABELS.get(a, a),
                      "b": b, "b_label": C.FEATURE_LABELS.get(b, b),
                      "cramers_v": cramers_v(X[a], X[b])})
    cv = pd.DataFrame(pairs).sort_values("cramers_v", ascending=False).reset_index(drop=True)
    cv.to_csv(C.RESULT_DIR / "q2_cramers_v.csv", index=False, float_format="%.12g", encoding="utf-8-sig")
    strong = []
    for a, b in itertools.combinations(cols, 2):
        val = float(rho.loc[a, b])
        if np.isfinite(val) and abs(val) >= 0.30:
            strong.append({"a": a, "b": b, "rho": val})
    strong.sort(key=lambda d: -abs(d["rho"]))
    return rho, cv, strong


def solve(features, y1, y2):
    columns = C.FEATURE_SETS["q2"]
    X = features[columns]
    cv, oof = q1.cv_compare(X, y2, columns, "q2")
    best = cv.loc[cv["auc"].idxmax(), "model"]
    table, full_auc = q1.rank_factors(X, y2, columns, best, "q2_importance.csv")
    top = table.head(12)["feature"].tolist()
    rho, cv_tab, strong = correlation_tables(X, top)
    q1_top = set(pd.read_csv(C.RESULT_DIR / "q1_importance.csv").head(12)["feature"])
    q2_top = set(table.head(12)["feature"])
    return {
        "n": int(len(y2)), "positive": int(y2.sum()), "rate": float(y2.mean()),
        "features": len(columns), "cv": cv.to_dict("records"), "best_model": best,
        "full_fit_auc_for_permutation": full_auc,
        "top12": [{"rank": int(r.final_rank), "feature": r.feature, "label": r.label,
                   "mean_rank": float(r.mean_rank), "perm_drop": float(r.perm_drop)}
                  for r in table.head(12).itertuples()],
        "ranking": table.to_dict("records"),
        "shared_top12_q1q2": sorted(q1_top & q2_top),
        "top_correlations": strong[:20],
        "top_cramers_v": cv_tab.head(15).to_dict("records"),
    }
