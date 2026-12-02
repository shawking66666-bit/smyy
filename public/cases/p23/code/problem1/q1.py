"""问题一：术中 / 术后 24h 不良反应的组间差异与预判模型。

口径：
  * 术中不良反应 = 呛咳、体动、术中其他任一项勾选「有」。
  * 术后不良反应 = 恶心呕吐、头晕头昏头痛、嗜睡乏力、腹胀腹痛、其他不适任一勾选。
  * 组间比较用双侧两比例 z 检验，五个术后亚类用 BH 控制 FDR。
  * 预判只使用题问允许的患者基本信息与镇静药物种类，5 折分层交叉验证产出 OOF 概率。
"""

from __future__ import annotations

import math

import common as C

FEATURE_KEYS = [
    "R", "age", "male", "bmi", "ever_smoke", "alcohol",
    "prior_surgery", "prior_history", "ponv_hist", "motion_hist",
    "sed_extra", "sed_total", "analg_extra",
]
OUTCOMES = {
    "术中任一不良反应": lambda row: C.intra_adverse(row),
    "术后24h任一不良反应": lambda row: C.post_adverse(row),
    "术后恶心呕吐": lambda row: C.post_adverse(row, "恶心呕吐"),
    "术后头晕头昏头痛": lambda row: C.post_adverse(row, "头晕头昏头痛"),
    "术后嗜睡乏力": lambda row: C.post_adverse(row, "嗜睡乏力"),
    "术后腹胀腹痛": lambda row: C.post_adverse(row, "腹胀腹痛"),
    "术后其他不适": lambda row: C.post_adverse(row, "其他不适"),
}


def outcome_vector(rows, fn):
    return [1 if fn(row) else 0 for row in rows]


def group_test(rows, fn):
    y = outcome_vector(rows, fn)
    r = [v for row, v in zip(rows, y) if C.is_R(row)]
    b = [v for row, v in zip(rows, y) if not C.is_R(row)]
    result = C.two_proportion_test(sum(r), len(r), sum(b), len(b))
    result["difference_description"] = (
        "R 药更高" if result["risk_diff"] > 0 else "B 药更高" if result["risk_diff"] < 0 else "持平"
    )
    return result


def cross_validated_logit(rows, fn, keys, lam=1.0, seed=20231123, k=5):
    """分层 OOF：每折只在训练集标准化、拟合，测试集只做变换。"""
    y = outcome_vector(rows, fn)
    folds = C.stratified_folds(y, k=k, seed=seed)
    X = C.make_matrix(rows, keys)
    oof = [None] * len(rows)
    fold_ids = [None] * len(rows)
    for number, test in enumerate(folds):
        train = [i for i in range(len(rows)) if i not in set(test)]
        Xtr, Xte, _, _ = C.fill_and_standardize([X[i] for i in train], [X[i] for i in test])
        combined = C.add_intercept(Xtr + Xte)
        model = C.logistic_fit(combined[:len(train)], [y[i] for i in train], lam=lam)
        full_prob = C.predict_logit(model["beta"], combined)
        for local, index in enumerate(test):
            oof[index] = full_prob[len(train) + local]
            fold_ids[index] = number + 1
    # 全量模型给出可解释的系数（仅用于汇报方向，不用于 OOF 评价）
    Xall, _, _, _ = C.fill_and_standardize(X, X)
    full = C.logistic_fit(C.add_intercept(Xall), y, lam=lam)
    return {"y": y, "oof": oof, "folds": fold_ids, "full_beta": full["beta"],
            "full_se": full["se"], "features": ["截距"] + keys}


def evaluate_binary(y, prob, name):
    auc = C.auc_score(y, prob)
    curves = C.roc_curve(y, prob)
    youden = max(curves, key=lambda item: item["recall"] + item["specificity"])
    at_half = C.confusion(y, prob, 0.5)
    at_youden = C.confusion(y, prob, youden["threshold"])
    majority = max(sum(y), len(y) - sum(y)) / len(y)
    return {
        "name": name, "auc": auc, "n": len(y), "positive": sum(y),
        "prevalence": sum(y) / len(y), "majority_accuracy": majority,
        "at_0.5": at_half,
        "youden_threshold": youden["threshold"],
        "at_youden": at_youden,
        "roc_nodes": curves[::max(1, len(curves) // 40)],
    }


def coefficient_table(result):
    rows = []
    for name, beta, se in zip(result["features"], result["full_beta"], result["full_se"]):
        if name == "截距":
            continue
        z = beta / se if se and math.isfinite(se) else 0.0
        rows.append({"feature": name, "beta": beta, "se": se,
                     "odds_ratio": math.exp(beta), "z": z,
                     "p": 2 * C.normal_sf(abs(z))})
    return rows


def sensitivity_scan(rows, fn):
    """实跑正则强度与去药模型，不做线性推断。"""
    scan = []
    for lam in (0.1, 1.0, 10.0):
        model = cross_validated_logit(rows, fn, FEATURE_KEYS, lam=lam)
        scan.append({"factor": "L2 正则", "value": lam,
                     "auc": C.auc_score(model["y"], model["oof"])})
    no_drug = cross_validated_logit(rows, fn, [k for k in FEATURE_KEYS if k != "R"], lam=1.0)
    scan.append({"factor": "剔除药物变量", "value": "无 R", "auc": C.auc_score(no_drug["y"], no_drug["oof"])})
    return {"scan": scan, "no_drug_model": no_drug}


def write_prediction_csv(rows, models, path):
    header = ["受试者编号", "组别", "折号", "术中实际", "术中OOF概率",
              "术后任一实际", "术后任一OOF概率", "术后恶心呕吐实际", "术后恶心呕吐OOF概率"]
    intra, post, nv = models["术中任一不良反应"], models["术后24h任一不良反应"], models["术后恶心呕吐"]
    records = []
    for i, row in enumerate(rows):
        records.append([
            row["id"], "R药" if C.is_R(row) else "B药", intra["folds"][i],
            intra["y"][i], round(intra["oof"][i], 6),
            post["y"][i], round(post["oof"][i], 6),
            nv["y"][i], round(nv["oof"][i], 6),
        ])
    C.write_csv(path, header, records)


def solve():
    rows = C.read_rows()
    tests = {name: group_test(rows, fn) for name, fn in OUTCOMES.items()}
    post_keys = [key for key in tests if key.startswith("术后")]
    q = C.bh_fdr([(key, tests[key]["p"]) for key in post_keys])
    for key in post_keys:
        tests[key]["q_bh"] = q[key]
        tests[key]["significant_fdr_0.05"] = q[key] < 0.05
    for key in tests:
        if "significant_fdr_0.05" not in tests[key]:
            tests[key]["significant_fdr_0.05"] = tests[key]["p"] < 0.05
        tests[key]["rate1_pct"] = 100 * tests[key]["rate1"]
        tests[key]["rate2_pct"] = 100 * tests[key]["rate2"]
        tests[key]["risk_diff_pp"] = 100 * tests[key]["risk_diff"]

    selected = ["术中任一不良反应", "术后24h任一不良反应", "术后恶心呕吐"]
    models, metrics, coefficients = {}, {}, {}
    for name in selected:
        result = cross_validated_logit(rows, OUTCOMES[name], FEATURE_KEYS)
        models[name] = result
        metrics[name] = evaluate_binary(result["y"], result["oof"], name)
        coefficients[name] = coefficient_table(result)
    sensitivity = sensitivity_scan(rows, OUTCOMES["术后恶心呕吐"])
    write_prediction_csv(rows, models, C.RESULT_DIR / "result1.csv")

    return {
        "sample": {"n": len(rows), "R": sum(C.is_R(r) for r in rows),
                   "B": sum(not C.is_R(r) for r in rows)},
        "outcome_definitions": {
            "术中任一不良反应": "呛咳 / 体动 / 术中其他 任一为有",
            "术后24h任一不良反应": "恶心呕吐 / 头晕头昏头痛 / 嗜睡乏力 / 腹胀腹痛 / 其他不适 任一为有",
            "术后恶心呕吐": "恶心、呕吐、两者都有任一勾选",
        },
        "group_tests": tests,
        "models": {name: {"auc": metrics[name]["auc"], "metrics": metrics[name],
                          "coefficients": coefficients[name],
                          "features": ["截距"] + FEATURE_KEYS} for name in selected},
        "sensitivity": {
            "scan": sensitivity["scan"],
            "no_drug_auc": C.auc_score(sensitivity["no_drug_model"]["y"],
                                       sensitivity["no_drug_model"]["oof"]),
        },
        "method": "分层5折交叉验证；标准化仅在训练折拟合；L2 正则 λ=1；种子 20231123",
    }


if __name__ == "__main__":
    C.cfg.prepare_outputs()
    document = solve()
    C.dump_json(C.RESULT_DIR / "results_q1.json", document)
    print("q1 done", len(document["group_tests"]), "outcomes")
