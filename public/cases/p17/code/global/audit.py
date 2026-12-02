# -*- coding: utf-8 -*-
"""独立验算：只读原始附件与冻结结果，不调用求解代码的目标函数或模型。

按题面口径独立复算标签、样本量、CV 指标、秩融合、相关性与预测阈值；
并构造一条故意违反阈值规则的预测副本，确认检查能拒绝错误结果。
输出 JSON 到标准输出，日志到标准错误。
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.stats import spearmanr

ROOT = Path(__file__).resolve().parent.parent
CODE = ROOT / "代码"
OUT = CODE / "output"
ATTACH = CODE / "附件"


def log(msg):
    print(msg, file=sys.stderr)


def codes(v):
    if v is None or (isinstance(v, float) and np.isnan(v)):
        return []
    return [int(x) for x in re.findall(r"(?<!\d)\d+(?!\d)", str(v))]


def auc_manual(y, p):
    """Mann–Whitney U 口径独立计算 AUC，不调用 sklearn。"""
    y = np.asarray(y, dtype=int)
    p = np.asarray(p, dtype=float)
    n1, n0 = int(y.sum()), int((1 - y).sum())
    if n1 == 0 or n0 == 0:
        return float("nan")
    ranks = pd.Series(p).rank(method="average").to_numpy()
    return float((ranks[y == 1].sum() - n1 * (n1 + 1) / 2) / (n1 * n0))


def read_train():
    a1 = pd.read_excel(ATTACH / "附件1：神经外科患者转运数据.xls", header=None).iloc[5:, :63]
    sheets = pd.read_excel(ATTACH / "附件2：急诊危重患者转运数据.xls", sheet_name=None, header=None)
    a2 = pd.concat([v.iloc[5:, :63] for v in sheets.values()], ignore_index=True)
    return a1, a2


def check_pred_rule(preds):
    """独立判定：预测类别必须等于概率≥0.5；概率必须在 [0,1]。"""
    bad = []
    for r in preds:
        p = float(r["probability"])
        y = int(r["prediction"])
        if not (0.0 <= p <= 1.0) or y != int(p >= 0.5):
            bad.append(int(r["sample_no"]))
    return bad


def main():
    results = json.loads((OUT / "results.json").read_text(encoding="utf-8"))
    a1, a2 = read_train()
    test = pd.read_excel(ATTACH / "附件3：模型测试数据.xls", header=None)
    checks = []

    def add(cid, passed, evidence):
        checks.append({"id": cid, "passed": bool(passed), "evidence": evidence})

    n1, n2 = len(a1), len(a2)
    add("q1.sample", n1 == 866 and n2 == 292 and results["data"]["n_train"] == 1158,
        "附件1 %d 行、附件2 %d 行（题面 866/292），训练合计 %d" % (n1, n2, n1 + n2))

    y1_raw = a1[51].tolist() + a2[51].tolist()
    y1_valid = [codes(v)[0] for v in y1_raw if codes(v)]
    pos1 = sum(v > 0 for v in y1_valid)
    add("q1.label", pos1 == results["problem1"]["positive"] and
        len(y1_valid) == results["problem1"]["n"],
        "病情变化字段有效 %d 条、阳性 %d 条；results 记为 %d/%d" %
        (len(y1_valid), pos1, results["problem1"]["n"], results["problem1"]["positive"]))

    imp1 = pd.read_csv(OUT / "q1_importance.csv")
    calc = (imp1["rank_perm"] + imp1["rank_coef"] + imp1["rank_univar"]) / 3
    ok = bool(np.allclose(calc, imp1["mean_rank"].to_numpy(), atol=1e-9))
    ok = ok and imp1.loc[imp1["final_rank"] == 1, "feature"].iloc[0] == \
        imp1.loc[calc.idxmin(), "feature"]
    add("q1.fusion", ok, "逐行重算三视角秩平均，最大偏差 %.2e，首位=%s" %
        (np.max(np.abs(calc - imp1["mean_rank"])), imp1.loc[calc.idxmin(), "feature"]))

    def event(v1, v2):
        return int(any(c > 0 for c in codes(v1) + codes(v2)))
    y2 = [event(a, b) for a, b in zip(a1[60].tolist() + a2[60].tolist(),
                                      a1[61].tolist() + a2[61].tolist())]
    add("q2.event", sum(y2) == results["problem2"]["positive"] and len(y2) == len(a1) + len(a2),
        "按病情相关/技术相关两列独立合并：%d/%d 例事件，results 记 %d 例" %
        (sum(y2), len(y2), results["problem2"]["positive"]))

    errs = []
    for tag, expected in (("q1", results["problem1"]["cv"]), ("q2", results["problem2"]["cv"])):
        oof = pd.read_csv(OUT / ("oof_%s.csv" % tag))
        if tag == "q1":
            valid = np.isfinite(np.array([codes(v)[0] if codes(v) else np.nan
                                          for v in y1_raw], dtype=float))
            yy = np.asarray(y1_valid, dtype=int)
        else:
            valid = np.ones(len(y2), dtype=bool)
            yy = np.asarray(y2, dtype=int)
        if len(oof) != valid.sum():
            errs.append("%s oof 行数 %d≠有效样本 %d" % (tag, len(oof), valid.sum()))
        for row in expected:
            val = auc_manual(yy, oof["p_" + row["model"]].to_numpy())
            if abs(val - row["auc"]) > 1e-6:
                errs.append("%s/%s AUC %.6f≠%.6f" % (tag, row["model"], val, row["auc"]))
    add("q2.cv", not errs, "独立 Mann–Whitney AUC 复算 6 项，最大偏差 %.2e" %
        max([abs(auc_manual(np.asarray(y2), pd.read_csv(OUT / "oof_q2.csv")["p_" + m]) -
                 r["auc"]) for m, r in (("logit", results["problem2"]["cv"][0]),
                                        ("forest", results["problem2"]["cv"][1]),
                                        ("gboost", results["problem2"]["cv"][2]))]) if not errs else 0)

    rho_tab = pd.read_csv(OUT / "q2_correlation.csv", index_col=0)
    allrows = pd.concat([a1, a2], ignore_index=True)
    cvals = []
    gvals = []
    for a, b in zip(allrows[13], allrows[50]):
        ca, cb = codes(a), codes(b)
        cvals.append(ca[0] if ca else np.nan)
        gvals.append(float(b) if re.search(r"\d", str(b)) else np.nan)
    rho = spearmanr(cvals, gvals, nan_policy="omit")[0]
    stored = float(rho_tab.loc["consciousness", "GCS_trans"])
    add("q2.correlation", abs(rho - stored) < 1e-6,
        "独立复算意识等级与转运中GCS的 Spearman ρ=%.6f，冻结矩阵 %.6f" % (rho, stored))

    preds = results["problem3"]["predictions"]
    bad = check_pred_rule(preds)
    mutant = [dict(r) for r in preds]
    mutant[0]["prediction"] = 1 - mutant[0]["prediction"]
    caught = len(check_pred_rule(mutant)) > 0
    add("q3.pred", not bad and caught and len(preds) == 20 and
        sum(r["prediction"] for r in preds) == results["problem3"]["n_positive"],
        "20 条预测概率/阈值逐条一致；正例 %d；负控翻转 1 条后被拒绝=%s" %
        (sum(r["prediction"] for r in preds), caught))

    test_body = test.iloc[5:]
    add("q3.mapping", test.shape[1] == 59 and len(test_body) == 20 and
        test_body.iloc[:, 58].isna().all(),
        "附件3 表头4行、数据 %d 行×%d 列，末列全空待预测；训练 63 列按第2..59列对齐" %
        (len(test_body), test.shape[1]))

    imp2 = pd.read_csv(OUT / "q2_importance.csv")
    add("q2.top1", imp2.iloc[0]["feature"] == "deterioration" and
        float(imp2.iloc[0]["perm_drop"]) > 0,
        "问题二首位=%s，置换重要性下降 %.4f" %
        (imp2.iloc[0]["label"], float(imp2.iloc[0]["perm_drop"])))

    report = {"checks": checks}
    print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0 if all(c["passed"] for c in checks) else 1


if __name__ == "__main__":
    sys.exit(main())
