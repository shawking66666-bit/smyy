"""问题四：术后满意度相关因素与关系方向。

满意度为 1–5 级有序结局（1=非常不满意，5=非常满意）。用比例优势模型
检验「哪些因素有关、方向如何」，并用二分类口径做敏感性对照。
42 例未勾选满意度的记录作为缺失剔除并单独报告。
"""

from __future__ import annotations

import math

import common as C

FEATURES = [
    "R", "age", "male", "bmi", "sed_total", "sed_extra",
    "intra_adverse", "post_adverse", "post_nv", "post_drowsy",
    "ana_sat", "endo_sat", "ipi3", "eye_min", "pacu_min",
]
FEATURE_LABELS = {
    "R": "R 药（相对 B 药）", "age": "年龄", "male": "男性", "bmi": "BMI",
    "sed_total": "镇静药总剂量", "sed_extra": "追加镇静",
    "intra_adverse": "术中不良反应", "post_adverse": "术后任一不良反应",
    "post_nv": "术后恶心呕吐", "post_drowsy": "术后嗜睡乏力",
    "ana_sat": "麻醉医生评分", "endo_sat": "内镜医生评分",
    "ipi3": "诱导后 3min IPI", "eye_min": "睁眼耗时", "pacu_min": "出 PACU 耗时",
}


def minutes(row, start_index, end_index):
    a, b = C.num(row["raw"][start_index]), C.num(row["raw"][end_index])
    if a is None or b is None:
        return None
    delta = (b - a) * 1440.0
    if delta < 0:
        delta += 1440.0
    return delta if 0 <= delta <= 1440 else None


def row_extra(row):
    return {
        "intra_adverse": 1.0 if C.intra_adverse(row) else 0.0,
        "post_adverse": 1.0 if C.post_adverse(row) else 0.0,
        "post_nv": 1.0 if C.post_adverse(row, "恶心呕吐") else 0.0,
        "post_drowsy": 1.0 if C.post_adverse(row, "嗜睡乏力") else 0.0,
        "ana_sat": C.doctor_score(row, "ana_sat"),
        "endo_sat": C.doctor_score(row, "endo_sat"),
        "ipi3": C.vital(row, "诱导后3min", "IPI"),
        "eye_min": minutes(row, 144, 148),
        "pacu_min": minutes(row, 144, 149),
    }


def build_dataset(rows):
    X_raw, y, kept = [], [], []
    for row in rows:
        score = C.satisfaction(row)
        if score is None:
            continue
        extra = row_extra(row)
        X_raw.append(C.make_matrix([row], FEATURES, extra={k: (lambda r, k=k: extra[k]) for k in extra})[0])
        y.append(score)
        kept.append(row)
    X, _, _, scales = C.fill_and_standardize(X_raw, X_raw)
    # R 与二值指示变量保持 0/1 原尺度，系数可直接解释
    binary = {"R", "male", "sed_extra", "intra_adverse", "post_adverse", "post_nv", "post_drowsy"}
    for index, name in enumerate(FEATURES):
        if name in binary:
            factor = scales[index]
            for row in X:
                row[index] = row[index] * factor
    return X, y, kept, scales


def ordinal_information(params, X, y, levels=5):
    """在收敛点累计观测信息矩阵，给出系数标准误与 Wald p 值。"""
    K = levels - 1
    size = K + len(X[0])
    info = [[0.0] * size for _ in range(size)]
    for row, label in zip(X, y):
        for j in range(K):
            z = params["thresholds"][j] + sum(b * x for b, x in zip(params["beta"], row))
            p = C.sigmoid(z)
            w = max(p * (1 - p), 1e-8)
            vector = [0.0] * size
            vector[j] = 1.0
            for a, value in enumerate(row):
                vector[K + a] = value
            for a in range(size):
                if not vector[a]:
                    continue
                for b in range(a, size):
                    info[a][b] += w * vector[a] * vector[b]
    for a in range(size):
        info[a][a] += 1e-6
        for b in range(a):
            info[b][a] = info[a][b]
    se = []
    for a in range(size):
        unit = [1.0 if i == a else 0.0 for i in range(size)]
        se.append(math.sqrt(max(C.solve_linear(info, unit)[a], 0.0)))
    return se


def coefficient_table(params, X, y):
    se = ordinal_information(params, X, y)
    K = len(params["thresholds"])
    out = []
    for index, name in enumerate(FEATURES):
        beta = params["beta"][index]
        z = beta / se[K + index] if se[K + index] else 0.0
        out.append({
            "feature": name, "label": FEATURE_LABELS[name], "beta": beta,
            "se": se[K + index], "odds_ratio": math.exp(beta),
            "z": z, "p": 2 * C.normal_sf(abs(z)),
            "direction": "满意度更高" if beta > 0 else "满意度更低",
        })
    return out


def binary_sensitivity(X, y):
    """把 4/5 级合并为满意，做普通 logistic 回归看方向是否一致。"""
    target = [1 if label >= 4 else 0 for label in y]
    model = C.logistic_fit(C.add_intercept(X), target, lam=1.0)
    return [{"feature": name, "beta": beta, "odds_ratio": math.exp(beta)}
            for name, beta in zip(["截距"] + FEATURES, model["beta"]) if name != "截距"]


def satisfaction_counts(rows):
    out = {}
    for group in ("R药", "B药"):
        values = [C.satisfaction(row) for row in rows if (C.is_R(row) == (group == "R药"))]
        values = [v for v in values if v is not None]
        out[group] = {"n": len(values), "mean": C.mean(values),
                      "levels": {str(k): values.count(k) for k in range(1, 6)}}
    return out


def write_predictions(kept, params, X, path):
    header = ["受试者编号", "组别", "满意等级"] + [f"概率等级{k}" for k in range(1, 6)] + ["期望得分"]
    records = []
    for row, score, vector in zip(kept, [C.satisfaction(r) for r in kept], X):
        probs = C.ordinal_probs(params, vector)
        records.append([row["id"], "R药" if C.is_R(row) else "B药", score]
                       + [round(p, 6) for p in probs]
                       + [round(sum((k + 1) * p for k, p in enumerate(probs)), 4)])
    C.write_csv(path, header, records)


def solve():
    rows = C.read_rows()
    X, y, kept, scales = build_dataset(rows)
    params = C.ordinal_fit(X, y, levels=5, lam=0.5, lr=0.08, max_iter=380)
    null_params = C.ordinal_fit([[] for _ in y], y, levels=5, lam=0.0, lr=0.08, max_iter=380)
    coefficients = coefficient_table(params, X, y)
    binary = binary_sensitivity(X, y)
    write_predictions(kept, params, X, C.RESULT_DIR / "result4.csv")
    ll = params["loglik"]
    ll0 = null_params["loglik"]
    significant = [item for item in coefficients if item["p"] < 0.05]
    return {
        "headline": {
            "R_log_or": next(c["beta"] for c in coefficients if c["feature"] == "R"),
            "mcfadden_r2": 1 - ll / ll0 if ll0 else 0.0,
            "missing": len(rows) - len(kept),
        },
        "sample": {"total": len(rows), "usable": len(kept),
                   "missing": len(rows) - len(kept),
                   "missing_rate": (len(rows) - len(kept)) / len(rows)},
        "counts": satisfaction_counts(rows),
        "thresholds": params["thresholds"],
        "coefficients": coefficients,
        "binary_sensitivity": binary,
        "fit": {"loglik": ll, "null_loglik": ll0,
                "mcfadden_r2": 1 - ll / ll0 if ll0 else 0.0},
        "significant_factors": [item["label"] for item in significant],
        "method": "比例优势有序 logistic（4 个阈值 + 15 个协变量），L2=0.5；二分类口径只作方向对照",
        "limitation": "满意度受护理、心理与未记录因素共同影响；本模型的解释度有限，系数表示条件相关而非因果。",
    }


if __name__ == "__main__":
    C.cfg.prepare_outputs()
    document = solve()
    C.dump_json(C.RESULT_DIR / "results_q4.json", document)
    print("q4 done", len(document["significant_factors"]), "significant factors")
