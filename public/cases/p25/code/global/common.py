"""C 题公共层：附件读取、缺失处理、相关与置换检验、岭回归、预警规则。

纯标准库实现。所有随机源仅来自固定种子的置换检验，其余计算完全确定性。
"""

from __future__ import annotations

import csv
import json
import math
import random
import statistics
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

import case_config as CFG

RNG = random.Random(20231123)
PERM_N = 1000

M = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
RID = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"

AIR_COLS = ["AQI", "PM10", "O3", "SO2", "PM2.5", "NO2", "CO"]
METEO_COLS = ["降水", "气压", "风速", "气温", "湿度"]
FACTORS = ["PM10", "O3", "SO2", "NO2", "CO", "降水", "气压", "风速", "气温", "湿度"]
FACTOR_UNITS = {
    "PM10": "μg/m³", "O3": "μg/m³", "SO2": "μg/m³", "NO2": "μg/m³", "CO": "mg/m³",
    "降水": "mm", "气压": "hPa", "风速": "m/s", "气温": "℃", "湿度": "%",
}


# ---------------------------------------------------------------- 附件读取

def read_xlsx_rows(path, sheet_name=None, numeric_cols=()):
    """用 zipfile+ElementTree 读 xlsx，返回 [{列字母: 值}]；不依赖第三方库。"""
    with zipfile.ZipFile(path) as z:
        try:
            sst_root = ET.fromstring(z.read("xl/sharedStrings.xml"))
            sst = ["".join(t.text or "" for t in si.findall(".//{%s}t" % M))
                   for si in sst_root]
        except KeyError:
            sst = []
        rels = ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))
        rmap = {r.get("Id"): r.get("Target") for r in rels}
        wb = ET.fromstring(z.read("xl/workbook.xml"))
        chosen = None
        for s in wb.find("{%s}sheets" % M):
            if sheet_name is None or s.get("name") == sheet_name:
                chosen = s
                break
        if chosen is None:
            raise ValueError("sheet not found: %s" % sheet_name)
        target = rmap[chosen.get(RID)]
        if not target.startswith("xl/"):
            target = "xl/" + target.lstrip("/")
        sheet = ET.fromstring(z.read(target))
        rows = []
        for row in sheet.find("{%s}sheetData" % M):
            cells = {}
            for c in row.findall("{%s}c" % M):
                ref = c.get("r")
                col = "".join(ch for ch in ref if ch.isalpha())
                v = c.find("{%s}v" % M)
                if v is None:
                    val = ""
                elif c.get("t") == "s":
                    val = sst[int(v.text)]
                else:
                    val = v.text
                if col in numeric_cols and val != "":
                    try:
                        val = float(val)
                    except ValueError:
                        val = val
                cells[col] = val
            rows.append(cells)
    return rows


def serial_to_date(serial):
    """Excel 1900 日期序列号转 (年, 月, 日)。"""
    n = int(float(serial))
    days = n - 2  # 1900-01-01 为序号 1，且 Excel 假闰日占一天
    y = 1900
    while True:
        leap = (y % 4 == 0 and y % 100 != 0) or y % 400 == 0
        ndays = 366 if leap else 365
        if days < ndays:
            break
        days -= ndays
        y += 1
    leap = (y % 4 == 0 and y % 100 != 0) or y % 400 == 0
    month_days = [31, 29 if leap else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    m = 1
    for md in month_days:
        if days < md:
            break
        days -= md
        m += 1
    return (y, m, days + 1)


def date_key(row, cols=("A", "B", "C")):
    return (int(float(row[cols[0]])), int(float(row[cols[1]])), int(float(row[cols[2]])))


def load_air():
    path = CFG.attachment_path("附件1_污染物浓度数据.xlsx", "附件1：污染物浓度数据.xlsx")
    rows = read_xlsx_rows(path, "污染物浓度数据", numeric_cols=("A", "B", "C", "D", "F", "G", "H", "I", "J", "K"))
    out = []
    for r in rows[1:]:
        out.append({
            "date": date_key(r),
            "AQI": r.get("D"), "quality": r.get("E", ""),
            "PM10": r.get("F"), "O3": r.get("G"), "SO2": r.get("H"),
            "PM2.5": r.get("I"), "NO2": r.get("J"), "CO": r.get("K"),
        })
    return out


def load_meteo():
    path = CFG.attachment_path("附件2_气象数据.xlsx", "附件2：气象数据.xlsx")
    rows = read_xlsx_rows(path, "气象数据", numeric_cols=("A", "B", "C", "D", "E", "F", "G", "H", "I"))
    out = []
    for r in rows[1:]:
        out.append({
            "date": date_key(r, ("B", "C", "D")),
            "降水": r.get("E"), "气压": r.get("F"), "风速": r.get("G"),
            "气温": r.get("H"), "湿度": r.get("I"),
        })
    return out


def load_future_dates():
    path = CFG.attachment_path("附件3_时间段.xlsx", "附件3：时间段.xlsx")
    rows = read_xlsx_rows(path, "Sheet1", numeric_cols=("A",))
    dates = []
    for r in rows[1:]:
        if r.get("A") in ("", None):
            continue
        dates.append(serial_to_date(float(r["A"])))
    return dates


def merge_series():
    air = load_air()
    meteo = load_meteo()
    m_map = {r["date"]: r for r in meteo}
    out = []
    for r in air:
        m = m_map.get(r["date"])
        if m is None:
            raise ValueError("气象数据缺日期 %s" % (r["date"],))
        out.append({**r, **{k: v for k, v in m.items() if k != "date"}})
    return out


# ---------------------------------------------------------------- 缺失与异常

def fill_series(values):
    """前向填充 + 线性插值，填补空白；返回 (序列, 填补数)。"""
    vals = [None if v in ("", None) else float(v) for v in values]
    filled = 0
    last = None
    for i, v in enumerate(vals):
        if v is None:
            if last is not None:
                vals[i] = last
                filled += 1
        else:
            last = v
    # 尾部仍缺则回填
    if vals and vals[0] is None:
        first = next((v for v in vals if v is not None), None)
        if first is not None:
            for i in range(len(vals)):
                if vals[i] is None:
                    vals[i] = first
                    filled += 1
                else:
                    break
    return vals, filled


def winsorize(values, k=3.0):
    """按 IQR 的 k 倍截尾，返回 (新序列, 被修正数)。"""
    s = sorted(v for v in values if v is not None)
    n = len(s)
    q1 = s[int(n * 0.25)]
    q3 = s[int(n * 0.75)]
    iqr = q3 - q1
    lo, hi = q1 - k * iqr, q3 + k * iqr
    out, changed = [], 0
    for v in values:
        if v < lo:
            out.append(lo)
            changed += 1
        elif v > hi:
            out.append(hi)
            changed += 1
        else:
            out.append(v)
    return out, changed


# ---------------------------------------------------------------- 统计

def mean(xs):
    return statistics.fmean(xs)


def sd(xs):
    return statistics.stdev(xs) if len(xs) > 1 else 0.0


def pearson(xs, ys):
    n = len(xs)
    mx, my = mean(xs), mean(ys)
    sxy = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    sxx = sum((x - mx) ** 2 for x in xs)
    syy = sum((y - my) ** 2 for y in ys)
    if sxx <= 0 or syy <= 0:
        return 0.0
    return sxy / math.sqrt(sxx * syy)


def rankdata(xs):
    order = sorted(range(len(xs)), key=lambda i: xs[i])
    ranks = [0.0] * len(xs)
    i = 0
    while i < len(order):
        j = i
        while j + 1 < len(order) and xs[order[j + 1]] == xs[order[i]]:
            j += 1
        avg = (i + j) / 2.0 + 1.0
        for k in range(i, j + 1):
            ranks[order[k]] = avg
        i = j + 1
    return ranks


def spearman(xs, ys):
    return pearson(rankdata(xs), rankdata(ys))


def permutation_p(xs, ys, nperm=PERM_N, rng=RNG):
    """双尾置换检验：固定种子打乱一个变量，比较 |r| 尾部比例。"""
    base = spearman(xs, ys)
    xr = rankdata(xs)
    yr = rankdata(ys)
    n = len(xs)
    count = 0
    perm = list(range(n))
    for _ in range(nperm):
        rng.shuffle(perm)
        r = pearson([xr[i] for i in perm], yr)
        if abs(r) >= abs(base) - 1e-12:
            count += 1
    return (count + 1) / (nperm + 1)


# ---------------------------------------------------------------- 岭回归

def standardize_matrix(xs):
    """列标准化，返回 (Z, 均值, 标准差)。"""
    n_col = len(xs[0])
    mus, sigs = [], []
    for j in range(n_col):
        col = [row[j] for row in xs]
        m, s = mean(col), sd(col)
        if s == 0:
            s = 1.0
        mus.append(m)
        sigs.append(s)
    z = [[(row[j] - mus[j]) / sigs[j] for j in range(n_col)] for row in xs]
    return z, mus, sigs


def _solve(a, b):
    """高斯消元解 Ax=b，带部分主元；A 为 n×n 方阵副本。"""
    n = len(a)
    aug = [row[:] + [b[i]] for i, row in enumerate(a)]
    for col in range(n):
        pivot = max(range(col, n), key=lambda r: abs(aug[r][col]))
        if abs(aug[pivot][col]) < 1e-14:
            raise ValueError("奇异矩阵")
        aug[col], aug[pivot] = aug[pivot], aug[col]
        for r in range(col + 1, n):
            f = aug[r][col] / aug[col][col]
            for c in range(col, n + 1):
                aug[r][c] -= f * aug[col][c]
    x = [0.0] * n
    for i in range(n - 1, -1, -1):
        x[i] = (aug[i][n] - sum(aug[i][j] * x[j] for j in range(i + 1, n))) / aug[i][i]
    return x


def ridge_fit(xs, y, lam=10.0):
    """标准化后岭回归，返回可调用预测器与解释用系数。"""
    z, mus, sigs = standardize_matrix(xs)
    my = mean(y)
    sy = sd(y) or 1.0
    zy = [(v - my) / sy for v in y]
    n_col = len(z[0])
    ata = [[0.0] * n_col for _ in range(n_col)]
    aty = [0.0] * n_col
    for row, t in zip(z, zy):
        for i in range(n_col):
            aty[i] += row[i] * t
            for j in range(n_col):
                ata[i][j] += row[i] * row[j]
    for i in range(n_col):
        ata[i][i] += lam
    beta = _solve(ata, aty)

    def predict(rows):
        out = []
        for row in rows:
            v = 0.0
            for j in range(n_col):
                v += beta[j] * (row[j] - mus[j]) / sigs[j]
            out.append(my + sy * v)
        return out
    return {"beta": beta, "mu": mus, "sigma": sigs, "y_mu": my, "y_sigma": sy,
            "predict": predict}


def rmse(actual, pred):
    return math.sqrt(statistics.fmean((a - p) ** 2 for a, p in zip(actual, pred)))


def mae(actual, pred):
    return statistics.fmean(abs(a - p) for a, p in zip(actual, pred))


# ---------------------------------------------------------------- 输出

def write_csv(path, header, rows):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(header)
        w.writerows(rows)


def date_str(d):
    return "%04d/%02d/%02d" % d


# ---------------------------------------------------------------- 预警规则

def prepared_rows():
    """合并两附件并完成填补与截尾，返回 (行列表, 处理统计)。各问共用同一口径。"""
    rows = merge_series()
    missing = {}
    for col in AIR_COLS + METEO_COLS:
        missing[col] = sum(1 for r in rows if r.get(col) in ("", None))
    filled, winsor = {}, {}
    for col in AIR_COLS + METEO_COLS:
        vals, cnt = fill_series([r.get(col) for r in rows])
        filled[col] = cnt
        for r, v in zip(rows, vals):
            r[col] = v
    for col in AIR_COLS + METEO_COLS:
        vals, cnt = winsorize([r[col] for r in rows])
        winsor[col] = cnt
        for r, v in zip(rows, vals):
            r[col] = v
    stats = {"n": len(rows), "missing": missing, "filled": filled,
             "winsorized": winsor,
             "date_range": [date_str(rows[0]["date"]), date_str(rows[-1]["date"])]}
    return rows, stats


def warning_daily(seq, prefix):
    """按题面四级预警判定未来每天等级。

    seq：未来 AQI 序列；prefix：最近两天实际 AQI（用于窗口连续性）。
    24h=1 天，48h=2 天，72h=3 天。四级互斥，取触发的最高等级，否则「无」。
    """
    full = list(prefix) + list(seq)
    levels = []
    for i in range(len(seq)):
        aqi = seq[i]
        hist = full[: len(prefix) + i + 1]  # 到当天为止的序列
        run = 0
        for v in reversed(hist):
            if v > 200:
                run += 1
            else:
                break
        run150 = 0
        for v in reversed(hist):
            if v > 150:
                run150 += 1
            else:
                break
        run100 = 0
        for v in reversed(hist):
            if v > 100:
                run100 += 1
            else:
                break
        run300 = 0
        for v in reversed(hist):
            if v > 300:
                run300 += 1
            else:
                break
        if run >= 3 and run300 >= 1:
            levels.append("红色")
        elif run >= 2 or run150 >= 3:
            levels.append("橙色")
        elif aqi > 200 or run150 >= 2:
            levels.append("黄色")
        elif aqi > 150 or run100 >= 2:
            levels.append("蓝色")
        else:
            levels.append("无")
    return levels


def level_counts(levels):
    return {c: levels.count(c) for c in ("蓝色", "黄色", "橙色", "红色", "无")}


def dump_json(obj, path):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=1), encoding="utf-8")
