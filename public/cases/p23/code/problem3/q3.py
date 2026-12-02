"""问题三：给药后 3 分钟内 IPI 的时序预测。

只用给药前可得的患者信息与用药信息作为输入，绝不把同一时刻或更晚的
生命体征放进特征；5 折交叉验证给出 OOF 预测，避免同一患者信息泄漏。
IPI 的实际量纲为 0–10，预测值裁剪到该区间后再评价。
"""

from __future__ import annotations

import math

import common as C

BASE_VITALS = {
    "base_IPI": ("诱导前", "IPI"), "base_spo2": ("诱导前", "spo2"),
    "base_HR": ("诱导前", "HR"), "base_RR": ("诱导前", "RR"),
    "base_petco2": ("诱导前", "petco2"), "base_moaas": ("诱导前", "moaas"),
    "base_sbp": ("诱导前", "sbp"), "base_dbp": ("诱导前", "dbp"),
}
EXTRA = {key: (lambda row, t=t, n=n: C.vital(row, t, n)) for key, (t, n) in BASE_VITALS.items()}
FEATURE_KEYS = [
    "R", "sed_extra", "sed_total", "analg_extra", "analg_total",
    "age", "male", "bmi", "ever_smoke", "alcohol", "prior_surgery",
    "prior_history", "ponv_hist", "motion_hist",
    "base_IPI", "base_spo2", "base_HR", "base_RR", "base_petco2",
    "base_moaas", "base_sbp", "base_dbp",
]
IPI_MIN, IPI_MAX = 0.0, 10.0


def clip(value):
    return max(IPI_MIN, min(IPI_MAX, value))


def build_matrix(rows, keys):
    return C.make_matrix(rows, keys, extra=EXTRA)


def cross_validated_ridge(rows, targets, keys, lam=1.0, k=5, seed=20231123):
    """对单个目标时点做 5 折 OOF 岭回归。"""
    X = build_matrix(rows, keys)
    usable = [i for i, value in enumerate(targets) if value is not None]
    y = [targets[i] for i in usable]
    folds = C.kfold_indices(len(usable), k=k, seed=seed)
    oof = [None] * len(usable)
    coef_sum = [0.0] * (len(keys) + 1)
    for test_local in folds:
        train_local = [i for i in range(len(usable)) if i not in set(test_local)]
        Xtr, Xte, _, _ = C.fill_and_standardize(
            [X[usable[i]] for i in train_local], [X[usable[i]] for i in test_local])
        model = C.linear_fit(C.add_intercept(Xtr), [y[i] for i in train_local], lam=lam)
        coef_sum = [a + b for a, b in zip(coef_sum, model)]
        pred = C.predict_linear(model, C.add_intercept(Xte))
        for local, index in enumerate(test_local):
            oof[index] = clip(pred[local])
    return {"usable": usable, "y": y, "oof": oof,
            "coef": [v / k for v in coef_sum], "features": ["截距"] + keys}


def metrics(y, pred, baseline):
    return {
        "n": len(y), "rmse": C.rmse(y, pred), "mae": C.mae(y, pred),
        "r2": C.r2_score(y, pred),
        "persistence_rmse": C.rmse(y, baseline),
        "mean_rmse": C.rmse(y, [C.mean(y)] * len(y)),
        "rmse_gain_vs_persistence": C.rmse(y, baseline) - C.rmse(y, pred),
        "within_1": sum(abs(a - b) <= 1.0 for a, b in zip(y, pred)) / len(y),
    }


def solve_timepoint(rows, label, column, keys=FEATURE_KEYS, lam=1.0):
    targets = [C.num(row["raw"][column]) for row in rows]
    model = cross_validated_ridge(rows, targets, keys, lam=lam)
    usable_set = set(model["usable"])
    baseline = [C.vital(row, "诱导前", "IPI") for i, row in enumerate(rows) if i in usable_set]
    baseline = [IPI_MIN if v is None else clip(v) for v in baseline]
    return {"label": label, "column": column, "model": model,
            "metrics": metrics(model["y"], model["oof"], baseline)}


def sensitivity_scan(rows, column):
    out = []
    for lam in (0.1, 1.0, 10.0):
        result = solve_timepoint(rows, "诱导后3min", column, lam=lam)
        out.append({"factor": "岭正则 λ", "value": lam, "rmse": result["metrics"]["rmse"],
                    "r2": result["metrics"]["r2"]})
    for keys, label in [([k for k in FEATURE_KEYS if k != "base_IPI"], "去掉诱导前 IPI"),
                        (["R", "base_IPI"], "仅药物+诱导前 IPI")]:
        result = solve_timepoint(rows, "诱导后3min", column, keys=keys)
        out.append({"factor": "特征集合", "value": label, "rmse": result["metrics"]["rmse"],
                    "r2": result["metrics"]["r2"]})
    return out


def write_prediction_csv(rows, predictions, path):
    header = ["受试者编号", "组别"]
    for label, _ in C.EARLY_IPI:
        header += [label + "_实际", label + "_OOF预测"]
    records = []
    for i, row in enumerate(rows):
        record = [row["id"], "R药" if C.is_R(row) else "B药"]
        for label, column in C.EARLY_IPI:
            actual = C.num(row["raw"][column])
            value = predictions[label]["oof_by_id"].get(row["id"])
            record.append("" if actual is None else round(actual, 4))
            record.append("" if value is None else round(value, 4))
        records.append(record)
    C.write_csv(path, header, records)


def solve():
    rows = C.read_rows()
    results = {}
    for label, column in C.EARLY_IPI:
        results[label] = solve_timepoint(rows, label, column)
    sensitivity = sensitivity_scan(rows, C.EARLY_IPI[-1][1])

    for label, result in results.items():
        mapping = {}
        actuals = {}
        usable = result["model"]["usable"]
        column = result["column"]
        for index, value in zip(usable, result["model"]["oof"]):
            mapping[rows[index]["id"]] = value
            actuals[rows[index]["id"]] = C.num(rows[index]["raw"][column])
        result["oof_by_id"] = mapping
        result["actual_by_id"] = actuals
    write_prediction_csv(rows, results, C.RESULT_DIR / "result3.csv")

    payload = {}
    for label, result in results.items():
        payload[label] = {
            "column": result["column"], "metrics": result["metrics"],
            "coefficients": [{"feature": name, "beta": beta}
                             for name, beta in zip(result["model"]["features"], result["model"]["coef"])],
        }
    return {
        "targets": payload,
        "sensitivity": sensitivity,
        "feature_keys": FEATURE_KEYS,
        "method": "给药前信息 + 5 折 OOF 岭回归 λ=1；IPI 裁剪到 0–10；种子 20231123",
        "leakage_note": "进镜时点不是固定时刻，未纳入 3 分钟时序；所有基线值取自诱导前。",
    }


if __name__ == "__main__":
    C.cfg.prepare_outputs()
    document = solve()
    C.dump_json(C.RESULT_DIR / "results_q3.json", document)
    print("q3 done", len(document["targets"]), "timepoints")
