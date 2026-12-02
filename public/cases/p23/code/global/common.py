"""公共数据层与统计算子。

题源：第十五届华中杯 A 题，附件1.xls「胃镜项目全数据」1245 行 × 185 列。
本模块只负责读附件、统一口径和提供可独立复算的统计函数，
四问的差异全部放在 q1/q2/q3/q4 中。除 xlrd 读取旧版 .xls 外只用标准库。
"""

from __future__ import annotations

import csv
import json
import math
import random
import statistics
from pathlib import Path

import xlrd

import case_config as cfg

RESULT_DIR = cfg.RESULT_DIR
DATA_DIR = cfg.DATA_DIR

# ---------------- 字段索引（题面附件2 采集表的列顺序） ----------------
COL = {
    "id": 0, "sex": 3, "age": 4, "height": 5, "weight": 6, "asa": 7,
    "prior_surgery": 8, "prior_history": 10, "smoke": 12, "alcohol": 13,
    "ponv_hist": 14, "motion_hist": 15, "drug": 16, "induction": 17,
    "sed_extra": 18, "sed_extra_n": 19, "sed_total": 24,
    "analg_induction": 25, "analg_extra": 26, "analg_total": 29,
    "ana_sat": 150, "endo_sat": 151,
    "cough": 152, "body_move": 153, "intra_other": 154,
    "ipid4": 142, "ipimin": 143,
    "eye_open": 148, "out_pacu": 149,
}
SATIS_COLS = [180, 181, 182, 183, 184]  # 非常满意→非常不满意
VITAL_NAMES = ["sbp", "dbp", "petco2", "RR", "spo2", "HR", "IPI", "moaas"]
TIMEPOINTS = {
    "诱导前": (30, 31, 32, 33, 34, 35, 36, 37),
    "诱导后1min": (46, 47, 48, 49, 50, 51, 52, 53),
    "进镜时": (54, 55, 56, 57, 58, 59, 60, 61),
    "诱导后2min": (70, 71, 72, 73, 74, 75, 76, 77),
    "诱导后3min": (86, 87, 88, 89, 90, 91, 92, 93),
    "诱导后5min": (94, 95, 96, 97, 98, 99, 100, 101),
    "手术结束时": (134, 135, 136, 137, 138, 139, 140, 141),
}
# 给药后 3 分钟内的六个 IPI 观察点；进镜时点不是固定时刻，不纳入时序预测。
EARLY_IPI = [
    ("诱导后0.5min", 44), ("诱导后1min", 52), ("诱导后1.5min", 68),
    ("诱导后2min", 76), ("诱导后2.5min", 84), ("诱导后3min", 92),
]

POST_GROUPS = {
    "恶心呕吐": (156, 157, 158, 159),
    "头晕头昏头痛": (162, 163, 164, 165, 166),
    "嗜睡乏力": (168, 169, 170, 171),
    "腹胀腹痛": (173, 174, 175, 176),
    "其他不适": (178,),
}

_ROWS_CACHE = None


# ---------------- 基础解析 ----------------
def num(value):
    """附件里的数值可能是 1.0 / '1.0' / 空串，统一成 float 或 None。"""
    if value is None or value == "":
        return None
    if isinstance(value, (int, float)):
        return float(value)
    text = str(value).strip()
    if not text:
        return None
    try:
        return float(text)
    except ValueError:
        return None


def yes(value):
    return str(value).strip() in ("有", "是")


def read_rows():
    global _ROWS_CACHE
    if _ROWS_CACHE is None:
        path = cfg.attachment_path("附件1.xls", "附件1.xlsx")
        sheet = xlrd.open_workbook(str(path)).sheet_by_index(0)
        header = [str(sheet.cell_value(0, c)).strip() for c in range(sheet.ncols)]
        rows = []
        for r in range(1, sheet.nrows):
            raw = [sheet.cell_value(r, c) for c in range(sheet.ncols)]
            if num(raw[COL["id"]]) is None:
                continue
            rows.append({
                "id": int(num(raw[COL["id"]])),
                "raw": raw,
                "header": header,
            })
        _ROWS_CACHE = rows
    return _ROWS_CACHE


def subject(row, name):
    return row["raw"][COL[name]]


def vital(row, timepoint, name):
    i = VITAL_NAMES.index(name)
    return num(row["raw"][TIMEPOINTS[timepoint][i]])


def satisfaction(row):
    """取五个勾选项中唯一被勾选的等级。5=非常满意，1=非常不满意。"""
    marks = [k for k, i in enumerate(SATIS_COLS) if yes(row["raw"][i])]
    if len(marks) != 1:
        return None
    return 5 - marks[0]


def doctor_score(row, which="ana_sat"):
    value = num(subject(row, which))
    if value is None:
        raw = str(subject(row, which)).strip()
        return num(raw[:-1]) if raw.endswith("分") else None
    return value


def intra_adverse(row):
    return any(yes(subject(row, k)) for k in ("cough", "body_move", "intra_other"))


def post_adverse(row, group=None):
    if group is None:
        return any(post_adverse(row, g) for g in POST_GROUPS)
    return any(yes(row["raw"][i]) for i in POST_GROUPS[group])


def is_R(row):
    return str(subject(row, "drug")).strip().startswith("R")


def baseline_features(row):
    """题问1限定的「患者基本信息 + 镇静药种类」，不含任何生命体征。"""
    bmi = None
    h, w = num(subject(row, "height")), num(subject(row, "weight"))
    if h and w and h > 0:
        bmi = w / (h / 100.0) ** 2
    smoke = str(subject(row, "smoke")).strip()
    return {
        "age": num(subject(row, "age")),
        "male": 1.0 if str(subject(row, "sex")).strip() == "男" else 0.0,
        "bmi": bmi,
        "ever_smoke": 0.0 if smoke.startswith("从未") else 1.0,
        "alcohol": 1.0 if yes(subject(row, "alcohol")) else 0.0,
        "prior_surgery": 1.0 if yes(subject(row, "prior_surgery")) else 0.0,
        "prior_history": 1.0 if yes(subject(row, "prior_history")) else 0.0,
        "ponv_hist": 1.0 if yes(subject(row, "ponv_hist")) else 0.0,
        "motion_hist": 1.0 if yes(subject(row, "motion_hist")) else 0.0,
        "sed_extra": 1.0 if yes(subject(row, "sed_extra")) else 0.0,
        "sed_total": num(subject(row, "sed_total")),
        "analg_extra": 1.0 if yes(subject(row, "analg_extra")) else 0.0,
        "analg_total": num(subject(row, "analg_total")),
        "R": 1.0 if is_R(row) else 0.0,
    }


def medication_features(row):
    """问题三的用药信息：镇静药、两种追加标志、两类药物总剂量。"""
    return {
        "R": 1.0 if is_R(row) else 0.0,
        "sed_extra": 1.0 if yes(subject(row, "sed_extra")) else 0.0,
        "sed_total": num(subject(row, "sed_total")),
        "analg_extra": 1.0 if yes(subject(row, "analg_extra")) else 0.0,
        "analg_total": num(subject(row, "analg_total")),
    }


# ---------------- 设计矩阵 ----------------
def make_matrix(rows, keys, extra=None):
    """返回 (X, y_index_map)；缺失数值用训练集列均值由调用方填补。"""
    X = []
    for row in rows:
        base = baseline_features(row)
        med = medication_features(row)
        vector = []
        for key in keys:
            if key in base:
                vector.append(base[key])
            elif key in med:
                vector.append(med[key])
            elif extra and key in extra:
                vector.append(extra[key](row))
            else:
                raise KeyError(key)
        X.append(vector)
    return X


def fill_and_standardize(train, test):
    """仅用训练集求均值与标准差，杜绝测试信息泄漏。"""
    n = len(train[0])
    means, scales = [], []
    for j in range(n):
        col = [x[j] for x in train if x[j] is not None]
        mu = sum(col) / len(col) if col else 0.0
        sd = math.sqrt(sum((v - mu) ** 2 for v in col) / len(col)) if len(col) > 1 else 1.0
        if sd < 1e-9:
            sd = 1.0
        means.append(mu)
        scales.append(sd)
    def transform(matrix):
        out = []
        for row in matrix:
            new = []
            for j, value in enumerate(row):
                if value is None:
                    new.append(0.0)
                else:
                    new.append((value - means[j]) / scales[j])
            out.append(new)
        return out
    return transform(train), transform(test), means, scales


def add_intercept(X):
    return [[1.0] + list(row) for row in X]


# ---------------- 数值线性代数（纯标准库） ----------------
def solve_linear(A, b):
    """带部分主元的高斯消元；A 为对称正定矩阵。"""
    n = len(A)
    M = [list(A[i]) + [b[i]] for i in range(n)]
    for c in range(n):
        pivot = max(range(c, n), key=lambda r: abs(M[r][c]))
        if abs(M[pivot][c]) < 1e-12:
            M[c][c] += 1e-8
            pivot = c
        M[c], M[pivot] = M[pivot], M[c]
        factor = M[c][c]
        for k in range(c, n + 1):
            M[c][k] /= factor
        for r in range(n):
            if r == c:
                continue
            factor = M[r][c]
            if factor == 0:
                continue
            for k in range(c, n + 1):
                M[r][k] -= factor * M[c][k]
    return [M[i][n] for i in range(n)]


def logit_loglik(beta, X, y, lam=0.0):
    total = 0.0
    for row, label in zip(X, y):
        z = max(-35.0, min(35.0, sum(b * x for b, x in zip(beta, row))))
        total += label * z - math.log(1 + math.exp(z))
    return total - 0.5 * lam * sum(b * b for b in beta[1:])


def logistic_fit(X, y, lam=1.0, max_iter=100, tol=1e-9):
    """带 L2 正则与回溯线搜索的 Newton-Raphson，避免完全分离时发散。"""
    n, p = len(X), len(X[0])
    beta = [0.0] * p
    current = logit_loglik(beta, X, y, lam)
    iteration = 0
    for iteration in range(max_iter):
        eta = [sum(b * x for b, x in zip(beta, row)) for row in X]
        prob = [sigmoid(t) for t in eta]
        H = [[0.0] * p for _ in range(p)]
        g = [0.0] * p
        for xi, yi, pi in zip(X, y, prob):
            w = max(pi * (1 - pi), 1e-8)
            residual = yi - pi
            for a in range(p):
                g[a] += residual * xi[a]
                if not xi[a]:
                    continue
                for b in range(a, p):
                    H[a][b] += w * xi[a] * xi[b]
        for a in range(p):
            g[a] -= lam * beta[a] if a else 0.0
            H[a][a] += lam if a else 1e-6
            for b in range(a):
                H[b][a] = H[a][b]
        step = solve_linear(H, g)
        scale = max(abs(s) for s in step)
        if scale > 5.0:  # 防止单步跨过整个似然曲面
            step = [s * 5.0 / scale for s in step]
        accepted = False
        rate = 1.0
        for _ in range(24):
            candidate = [b + rate * s for b, s in zip(beta, step)]
            value = logit_loglik(candidate, X, y, lam)
            if value >= current - 1e-10:
                improvement = value - current
                beta, current = candidate, value
                accepted = True
                break
            rate *= 0.5
        if not accepted or (improvement < tol and rate == 1.0):
            break
    prob = predict_logit(beta, X)
    H = [[0.0] * p for _ in range(p)]
    for xi, pi in zip(X, prob):
        w = max(pi * (1 - pi), 1e-8)
        for a in range(p):
            if not xi[a]:
                continue
            for b in range(a, p):
                H[a][b] += w * xi[a] * xi[b]
    for a in range(p):
        H[a][a] += lam if a else 1e-6
        for b in range(a):
            H[b][a] = H[a][b]
    se = []
    for a in range(p):
        unit = [1.0 if i == a else 0.0 for i in range(p)]
        se.append(math.sqrt(max(solve_linear(H, unit)[a], 0.0)))
    return {"beta": beta, "se": se, "prob": prob, "iterations": iteration + 1}


def sigmoid(t):
    return 1.0 / (1.0 + math.exp(-max(-35.0, min(35.0, t))))


def predict_logit(beta, X):
    return [sigmoid(sum(b * x for b, x in zip(beta, row))) for row in X]


def linear_fit(X, y, lam=1.0):
    """岭回归闭式解；截距不惩罚。"""
    n, p = len(X), len(X[0])
    A = [[0.0] * p for _ in range(p)]
    b = [0.0] * p
    for xi, yi in zip(X, y):
        for a in range(p):
            b[a] += xi[a] * yi
            for c in range(p):
                A[a][c] += xi[a] * xi[c]
    for a in range(1, p):
        A[a][a] += lam
    return solve_linear(A, b)


def predict_linear(beta, X):
    return [sum(b * x for b, x in zip(beta, row)) for row in X]


# ---------------- 统计量与评价 ----------------
def mean(xs):
    xs = [x for x in xs if x is not None]
    return sum(xs) / len(xs) if xs else float("nan")


def stdev(xs):
    xs = [x for x in xs if x is not None]
    return statistics.stdev(xs) if len(xs) > 1 else 0.0


def normal_sf(z):
    return 0.5 * math.erfc(z / math.sqrt(2.0))


def two_proportion_test(k1, n1, k2, n2):
    """双侧两比例 z 检验 + 风险差与比值比（Haldane 校正）。"""
    p1, p2 = k1 / n1, k2 / n2
    pooled = (k1 + k2) / (n1 + n2)
    se = math.sqrt(pooled * (1 - pooled) * (1 / n1 + 1 / n2))
    z = (p1 - p2) / se if se else 0.0
    p = 2 * normal_sf(abs(z))
    a = k1 + 0.5
    b = n1 - k1 + 0.5
    c = k2 + 0.5
    d = n2 - k2 + 0.5
    odds = (a / b) / (c / d)
    se_log = math.sqrt(1 / a + 1 / b + 1 / c + 1 / d)
    return {
        "n1": n1, "k1": k1, "rate1": p1, "n2": n2, "k2": k2, "rate2": p2,
        "risk_diff": p1 - p2, "odds_ratio": odds,
        "or_low": math.exp(math.log(odds) - 1.96 * se_log),
        "or_high": math.exp(math.log(odds) + 1.96 * se_log),
        "z": z, "p": p,
    }


def welch_test(xs, ys):
    nx, ny = len(xs), len(ys)
    mx, my = mean(xs), mean(ys)
    vx, vy = stdev(xs) ** 2, stdev(ys) ** 2
    se2 = vx / nx + vy / ny
    t = (mx - my) / math.sqrt(se2) if se2 else 0.0
    df = se2 ** 2 / ((vx / nx) ** 2 / (nx - 1) + (vy / ny) ** 2 / (ny - 1)) if se2 else 1
    p = 2 * normal_sf(abs(t))  # n>400，t 分布与正态差异可忽略
    pooled = math.sqrt(((nx - 1) * vx + (ny - 1) * vy) / (nx + ny - 2))
    return {"n1": nx, "n2": ny, "mean1": mx, "mean2": my, "diff": mx - my,
            "t": t, "df": df, "p": p, "cohen_d": (mx - my) / pooled if pooled else 0.0}


def bh_fdr(items):
    """items: [(key, p)]，返回 {key: q}。"""
    order = sorted(items, key=lambda kv: kv[1])
    m = len(order)
    out = {}
    prev = 1.0
    for i in range(m - 1, -1, -1):
        key, p = order[i]
        prev = min(prev, p * m / (i + 1))
        out[key] = prev
    return out


def auc_score(y, prob):
    pairs = sorted(zip(prob, y))
    rank_sum = 0.0
    i = 0
    while i < len(pairs):
        j = i
        while j + 1 < len(pairs) and pairs[j + 1][0] == pairs[i][0]:
            j += 1
        avg_rank = (i + j) / 2.0 + 1.0
        rank_sum += avg_rank * sum(v for _, v in pairs[i:j + 1])
        i = j + 1
    n_pos = sum(y)
    n_neg = len(y) - n_pos
    if not n_pos or not n_neg:
        return float("nan")
    return (rank_sum - n_pos * (n_pos + 1) / 2.0) / (n_pos * n_neg)


def confusion(y, prob, threshold=0.5):
    tp = sum(1 for a, p in zip(y, prob) if a == 1 and p >= threshold)
    fp = sum(1 for a, p in zip(y, prob) if a == 0 and p >= threshold)
    fn = sum(1 for a, p in zip(y, prob) if a == 1 and p < threshold)
    tn = sum(1 for a, p in zip(y, prob) if a == 0 and p < threshold)
    sens = tp / (tp + fn) if tp + fn else 0.0
    spec = tn / (tn + fp) if tn + fp else 0.0
    prec = tp / (tp + fp) if tp + fp else 0.0
    f1 = 2 * prec * sens / (prec + sens) if prec + sens else 0.0
    return {"tp": tp, "fp": fp, "fn": fn, "tn": tn, "sensitivity": sens,
            "specificity": spec, "precision": prec, "f1": f1,
            "accuracy": (tp + tn) / len(y)}


def roc_curve(y, prob):
    points = sorted(zip(prob, y), reverse=True)
    n_pos, n_neg = sum(y), len(y) - sum(y)
    tp = fp = 0
    out = [{"threshold": None, "tp": 0, "fp": 0, "fn": n_pos, "tn": n_neg,
            "precision": 0.0, "recall": 0.0, "f1": 0.0, "specificity": 0.0}]
    for score, label in points:
        if label:
            tp += 1
        else:
            fp += 1
        precision = tp / (tp + fp)
        recall = tp / n_pos
        specificity = (n_neg - fp) / n_neg
        f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
        out.append({"threshold": score, "tp": tp, "fp": fp,
                    "fn": n_pos - tp, "tn": n_neg - fp,
                    "precision": precision, "recall": recall,
                    "specificity": specificity, "f1": f1})
    return out


def stratified_folds(y, k=5, seed=20231123):
    rng = random.Random(seed)
    groups = {0: [], 1: []}
    for i, value in enumerate(y):
        groups[int(value)].append(i)
    for indices in groups.values():
        rng.shuffle(indices)
    folds = [[] for _ in range(k)]
    for label, indices in groups.items():
        for j, index in enumerate(indices):
            folds[j % k].append(index)
    for fold in folds:
        rng.shuffle(fold)
    return folds


def kfold_indices(n, k=5, seed=20231123):
    indices = list(range(n))
    random.Random(seed).shuffle(indices)
    return [sorted(indices[i::k]) for i in range(k)]


def r2_score(y, pred):
    mu = mean(y)
    ss_res = sum((a - b) ** 2 for a, b in zip(y, pred))
    ss_tot = sum((a - mu) ** 2 for a in y)
    return 1 - ss_res / ss_tot if ss_tot else 0.0


def rmse(y, pred):
    return math.sqrt(sum((a - b) ** 2 for a, b in zip(y, pred)) / len(y))


def mae(y, pred):
    return sum(abs(a - b) for a, b in zip(y, pred)) / len(y)


def log_likelihood_ordinal(thresholds, beta, X, y):
    """比例优势模型：P(Y>j)=sigmoid(theta_j + x'beta)，j=1..K-1。"""
    total = 0.0
    for row, label in zip(X, y):
        for j, theta in enumerate(thresholds):
            z = theta + sum(b * x for b, x in zip(beta, row))
            z = max(-35.0, min(35.0, z))
            if label > j:
                total += math.log(sigmoid(z) + 1e-12)
            else:
                total += math.log(1 - sigmoid(z) + 1e-12)
    return total


def ordinal_fit(X, y, levels=5, lam=0.5, lr=0.08, max_iter=450):
    """梯度上升拟合比例优势模型；阈值用 -inf<theta1<...<theta4 的自然参数。"""
    K = levels - 1
    thresholds = [math.log((K - j) / (j + 1)) for j in range(K)]
    beta = [0.0] * len(X[0])
    for _ in range(max_iter):
        g_theta = [0.0] * K
        g_beta = [0.0] * len(beta)
        for row, label in zip(X, y):
            for j in range(K):
                z = thresholds[j] + sum(b * x for b, x in zip(beta, row))
                p = sigmoid(z)
                residual = (1.0 if label > j else 0.0) - p
                g_theta[j] += residual
                for a, value in enumerate(row):
                    g_beta[a] += residual * value
        for a in range(len(beta)):
            g_beta[a] -= lam * beta[a] if a else 0.0
        scale = max(1.0, max(abs(g) for g in g_theta + g_beta))
        step = lr / scale
        thresholds = [t + step * g for t, g in zip(thresholds, g_theta)]
        beta = [b + step * g for b, g in zip(beta, g_beta)]
        # 保持阈值单调
        for j in range(1, K):
            if thresholds[j] <= thresholds[j - 1] + 1e-4:
                thresholds[j] = thresholds[j - 1] + 1e-4
    return {"thresholds": thresholds, "beta": beta,
            "loglik": log_likelihood_ordinal(thresholds, beta, X, y)}


def ordinal_probs(params, row, levels=5):
    cum = [sigmoid(params["thresholds"][j] + sum(b * x for b, x in zip(params["beta"], row)))
           for j in range(levels - 1)]
    probs = []
    prev = 1.0
    for value in cum:
        probs.append(prev - value)
        prev = value
    probs.append(prev)
    return probs


# ---------------- 输出 ----------------
def write_csv(path, header, rows):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.writer(stream)
        writer.writerow(header)
        writer.writerows(rows)


def dump_json(path, document):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(document, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def load_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def round_dict(value, digits=6):
    if isinstance(value, dict):
        return {k: round_dict(v, digits) for k, v in value.items()}
    if isinstance(value, list):
        return [round_dict(v, digits) for v in value]
    if isinstance(value, float) and math.isfinite(value):
        return round(value, digits)
    return value
