"""问题二：生命体征的组间差异，以及差异能否由新药以外因素解释。

三步证据链：
  1) 诱导前基线均衡性检验，确认两组起点是否可比；
  2) 各时点八项体征的 Welch 检验与效应量；
  3) 以同一体征的诱导前值为协变量做 ANCOVA，并用倾向得分分层做对照。
观察性 NIS 数据只能支持「调整后仍存在的关联」，不能直接证明因果。
"""

from __future__ import annotations

import math

import common as C

ADJUST_KEYS = [
    "age", "male", "bmi", "ever_smoke", "alcohol",
    "prior_surgery", "prior_history", "sed_extra", "sed_total", "analg_total",
]
PROPENSITY_KEYS = ["age", "male", "bmi", "ever_smoke", "alcohol",
                   "prior_surgery", "prior_history", "ponv_hist", "motion_hist"]


def numeric_matrix(rows, keys):
    """构造原始尺度的协变量矩阵，缺失以列均值填补。"""
    X = C.make_matrix(rows, keys)
    means = []
    for j in range(len(keys)):
        col = [row[j] for row in X if row[j] is not None]
        means.append(sum(col) / len(col) if col else 0.0)
    return [[0.0 if v is None else v for v in row] for row in X], means


def linear_inference(X, y, target=0):
    """带截距的 ANCOVA：连续协变量标准化，药物指示变量保留 0/1。

    系数还原到原始量纲后，target 列就是「R 药相对 B 药的均值差」。
    """
    n, p = len(X), len(X[0])
    drug_col = target + 1  # 第 0 列为截距
    means, scales = [0.0] * (p + 1), [1.0] * (p + 1)
    for j in range(1, p + 1):
        if j == drug_col:
            continue
        col = [row[j - 1] for row in X if row[j - 1] is not None]
        mu = sum(col) / len(col) if col else 0.0
        sd = math.sqrt(sum((v - mu) ** 2 for v in col) / len(col)) if len(col) > 1 else 1.0
        means[j], scales[j] = mu, sd if sd > 1e-9 else 1.0
    Xs = [[1.0] + [0.0 if v is None else (v - means[j + 1]) / scales[j + 1]
                   for j, v in enumerate(row)] for row in X]
    size = p + 1
    beta_s = C.linear_fit(Xs, y, lam=1e-6)
    beta = [beta_s[j] / scales[j] for j in range(size)]
    beta[0] = beta_s[0] - sum(beta[j] * means[j] for j in range(1, size))
    residual = [yi - sum(b * x for b, x in zip(beta_s, xi)) for xi, yi in zip(Xs, y)]
    sigma2 = sum(v * v for v in residual) / (n - size)
    gram = [[sum(row[a] * row[b] for row in Xs) + (1e-6 if a == b else 0.0)
             for b in range(size)] for a in range(size)]
    unit = [1.0 if i == drug_col else 0.0 for i in range(size)]
    inv_diag = C.solve_linear(gram, unit)[drug_col]
    se = math.sqrt(max(sigma2 * inv_diag / (scales[drug_col] ** 2), 0.0))
    z = beta[drug_col] / se if se else 0.0
    raw_design = [[1.0] + list(row) for row in X]
    return {"coef": beta[drug_col], "se": se, "p": 2 * C.normal_sf(abs(z)),
            "beta": beta, "r2": C.r2_score(y, C.predict_linear(beta, raw_design))}


def baseline_balance(rows):
    out = {}
    for name, key in [("年龄", "age"), ("BMI", "bmi"), ("镇静药总剂量", "sed_total")]:
        values = {g: [C.baseline_features(row)[key] for row in rows if (C.is_R(row) == (g == "R药"))]
                  for g in ("R药", "B药")}
        values = {g: [v for v in vs if v is not None] for g, vs in values.items()}
        out[name] = C.welch_test(values["R药"], values["B药"])
    for name, field in [("男性比例", "male"), ("吸烟比例", "ever_smoke"), ("酗酒比例", "alcohol")]:
        a = [C.baseline_features(row)[field] for row in rows if C.is_R(row)]
        b = [C.baseline_features(row)[field] for row in rows if not C.is_R(row)]
        out[name] = C.two_proportion_test(int(sum(a)), len(a), int(sum(b)), len(b))
    return out


def propensity_strata(rows):
    keys = PROPENSITY_KEYS
    X, _ = numeric_matrix(rows, keys)
    y = [1.0 if C.is_R(row) else 0.0 for row in rows]
    Xs, _, _, scales = C.fill_and_standardize(X, X)
    model = C.logistic_fit(C.add_intercept(Xs), y, lam=1.0)
    score = C.predict_logit(model["beta"], C.add_intercept(Xs))
    order = sorted(range(len(rows)), key=lambda i: score[i])
    edges = [int(len(rows) * k / 5) for k in range(1, 5)]
    strata = []
    start = 0
    for end in edges + [len(rows)]:
        group = order[start:end]
        n1 = sum(1 for i in group if y[i])
        n0 = len(group) - n1
        strata.append((group, n1, n0))
        start = end
    return {"score": score, "strata": strata, "scales": scales,
            "auc": C.auc_score(y, score)}


def stratified_difference(rows, values, prop):
    """在同一倾向得分层内比较两组均值，按层样本量加权。"""
    total_w = total = 0.0
    for group, n1, n0 in prop["strata"]:
        if n1 < 10 or n0 < 10:
            continue
        a = [values[i] for i in group if C.is_R(rows[i]) and values[i] is not None]
        b = [values[i] for i in group if not C.is_R(rows[i]) and values[i] is not None]
        if len(a) < 5 or len(b) < 5:
            continue
        weight = len(group)
        total_w += weight
        total += weight * (C.mean(a) - C.mean(b))
    return total / total_w if total_w else float("nan")


def analyse_vital(rows, timepoint, name, prop):
    values = [C.vital(row, timepoint, name) for row in rows]
    a = [v for row, v in zip(rows, values) if C.is_R(row) and v is not None]
    b = [v for row, v in zip(rows, values) if not C.is_R(row) and v is not None]
    unadjusted = C.welch_test(a, b)
    keys = ["R"] + ADJUST_KEYS
    if timepoint != "诱导前":
        keys.append("baseline_" + name)
        baseline = [C.vital(row, "诱导前", name) for row in rows]
        X = []
        for row, base in zip(rows, baseline):
            features = C.baseline_features(row)
            vector = [features[k] if k in features else None for k in keys[:-1]]
            vector.append(base)
            X.append(vector)
        means = []
        for j in range(len(keys)):
            col = [row[j] for row in X if row[j] is not None]
            means.append(sum(col) / len(col) if col else 0.0)
        X = [[0.0 if v is None else v for v in row] for row in X]
    else:
        X, means = numeric_matrix(rows, keys)
    usable = [i for i, value in enumerate(values) if value is not None]
    X = [X[i] for i in usable]
    y = [values[i] for i in usable]
    adjusted = linear_inference(X, y, target=0)
    unadj_share = (abs(unadjusted["diff"]) - abs(adjusted["coef"])) / abs(unadjusted["diff"]) \
        if abs(unadjusted["diff"]) > 1e-9 else 0.0
    return {
        "timepoint": timepoint, "vital": name, "n_R": len(a), "n_B": len(b),
        "mean_R": unadjusted["mean1"], "mean_B": unadjusted["mean2"],
        "diff": unadjusted["diff"], "cohen_d": unadjusted["cohen_d"],
        "p_unadjusted": unadjusted["p"],
        "adjusted_coef": adjusted["coef"], "adjusted_se": adjusted["se"],
        "p_adjusted": adjusted["p"], "attenuation": unadj_share,
        "r2_adjusted": adjusted["r2"],
        "p_propensity_stratified": stratified_difference(rows, values, prop),
        "unadjusted_significant": unadjusted["p"] < 0.05,
        "adjusted_significant": adjusted["p"] < 0.05,
        "attribution": classify(unadjusted, adjusted, unadj_share),
    }


def classify(unadjusted, adjusted, share):
    if not unadjusted["p"] < 0.05 and not adjusted["p"] < 0.05:
        return "无显著差异"
    if unadjusted["p"] < 0.05 and not adjusted["p"] < 0.05 and share > 0.3:
        return "调整后消失，主要与其他因素或基线构成有关"
    if adjusted["p"] < 0.05:
        return "调整后仍显著，不能在已测因素中解释"
    return "方向不稳定，需扩大样本"


def write_detail_csv(records, path):
    header = ["时点", "指标", "R药均值", "B药均值", "原始差", "标准化效应量",
              "原始p", "调整后药物系数", "调整后p", "衰减比例", "倾向分层差", "归因判断"]
    C.write_csv(path, header, [[
        r["timepoint"], r["vital"], round(r["mean_R"], 4), round(r["mean_B"], 4),
        round(r["diff"], 4), round(r["cohen_d"], 4), round(r["p_unadjusted"], 6),
        round(r["adjusted_coef"], 4), round(r["p_adjusted"], 6),
        round(r["attenuation"], 4), round(r["p_propensity_stratified"], 4), r["attribution"],
    ] for r in records])


def solve():
    rows = C.read_rows()
    prop = propensity_strata(rows)
    records = []
    for timepoint in C.TIMEPOINTS:
        for name in C.VITAL_NAMES:
            records.append(analyse_vital(rows, timepoint, name, prop))
    write_detail_csv(records, C.RESULT_DIR / "result2.csv")
    notable = [r for r in records if r["unadjusted_significant"]]

    def find(timepoint, name):
        return next(r for r in records if r["timepoint"] == timepoint and r["vital"] == name)

    return {
        "headline": {
            "hr_3min_diff": find("诱导后3min", "HR")["diff"],
            "hr_3min_adjusted": find("诱导后3min", "HR")["adjusted_coef"],
            "sbp_3min_diff": find("诱导后3min", "sbp")["diff"],
            "sbp_3min_adjusted": find("诱导后3min", "sbp")["adjusted_coef"],
            "spo2_3min_diff": find("诱导后3min", "spo2")["diff"],
            "ipimin_3min": find("诱导后3min", "IPI")["diff"],
        },
        "baseline_balance": baseline_balance(rows),
        "propensity": {"auc": prop["auc"], "strata_sizes": [[n1, n0] for _, n1, n0 in prop["strata"]]},
        "comparisons": records,
        "summary": {
            "n_comparisons": len(records),
            "n_unadjusted_significant": len(notable),
            "n_adjusted_significant": sum(r["adjusted_significant"] for r in records),
            "n_attributed_to_other": sum("其他因素" in r["attribution"] for r in records),
            "largest_effect": max(records, key=lambda r: abs(r["cohen_d"])),
        },
        "missing_note": "诱导后 0.5min / 1.5min 的收缩压与舒张压整列缺失，不参与比较；"
                        "术后 7min 以后缺失率升高，仅报告现有记录。",
        "causal_note": "非干预性研究，调整只覆盖已观测混杂；结论为关联而非因果证明。",
    }


if __name__ == "__main__":
    C.cfg.prepare_outputs()
    document = solve()
    C.dump_json(C.RESULT_DIR / "results_q2.json", document)
    print("q2 done", document["summary"]["n_comparisons"], "comparisons")
