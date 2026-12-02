# -*- coding: utf-8 -*-
"""问题三：对附件3 的 20 条记录预测是否发生不良事件。

沿用问题二交叉验证选出的单一模型，在全部 1158 条训练记录上重拟合；
只读取附件3 中实际给出的字段，缺失值由同一预处理器按训练集中位数/众数填补。
输出逐条概率与阈值 0.5 下的类别，并给出模型在训练集上的交叉验证表现。
"""
from __future__ import annotations

import numpy as np
import pandas as pd

import common as C


def solve(features, test_features, y2, best_kind, q2_cv):
    cols = C.FEATURE_SETS["q3"]
    Xtr, Xte = features[cols], test_features[cols]
    pipe = C.make_pipeline(C.new_estimator(best_kind), cols)
    pipe.fit(Xtr, y2)
    prob = np.round(pipe.predict_proba(Xte)[:, 1], 12)
    pred = (prob >= 0.5).astype(int)
    out = pd.DataFrame({
        "sample_no": range(1, len(prob) + 1),
        "probability": prob,
        "prediction": pred,
        "risk_level": np.where(prob >= 0.5, "高风险", "低风险"),
    })
    C.RESULT_DIR.mkdir(parents=True, exist_ok=True)
    out.to_csv(C.RESULT_DIR / "test_predictions.csv", index=False, float_format="%.12g", encoding="utf-8-sig")
    best_row = max(q2_cv, key=lambda r: r["auc"])
    return {
        "model": best_kind, "n_test": int(len(prob)), "n_positive": int(pred.sum()),
        "n_negative": int(len(pred) - pred.sum()),
        "p_min": float(prob.min()), "p_max": float(prob.max()),
        "p_mean": float(prob.mean()),
        "cv_auc": float(best_row["auc"]), "cv_accuracy": float(best_row["accuracy"]),
        "threshold": 0.5,
        "predictions": out.to_dict("records"),
    }
