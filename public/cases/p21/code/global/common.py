# -*- coding: utf-8 -*-
"""公共数据层：解析附表、对齐频率、构造特征、封装统计量与结果写出。

本模块是 B 题四问共用的底座。所有路径只从 case_config.py 读取，
换机器或迁移到沙箱时不改这里。附件为 2022 年第十四届华中杯 B 题附表.xlsx，
共 8 个工作表；5 分钟行情在"数字经济版块信息"，按序号递减（最新在前）。
"""
import csv
import datetime as _dt
import json
import math
import re
import zipfile
from xml.etree import ElementTree as ET

import numpy as np

import case_config as cfg

cfg.prepare_outputs()
DATA_DIR = cfg.DATA_DIR
RESULT_DIR = cfg.RESULT_DIR
ATTACH = cfg.attachment_path("附表.xlsx", "B题 附件.xlsx")

_NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
_EPOCH = _dt.datetime(1899, 12, 30)

TRAIN_END = _dt.date(2021, 12, 31)
TEST_START = _dt.date(2022, 1, 4)
TEST_END = _dt.date(2022, 1, 28)


# ---------------------------------------------------------------------------
# 1. 轻量 xlsx 读取（仅标准库 + numpy，避免环境缺少 openpyxl）
# ---------------------------------------------------------------------------
def _shared_strings(book):
    if "xl/sharedStrings.xml" not in book.namelist():
        return []
    root = ET.fromstring(book.read("xl/sharedStrings.xml"))
    return ["".join(t.text or "" for t in si.iter(_NS + "t"))
            for si in root.iter(_NS + "si")]


def _sheet_map(book):
    wb = ET.fromstring(book.read("xl/workbook.xml"))
    rels = ET.fromstring(book.read("xl/_rels/workbook.xml.rels"))
    targets = {}
    for rel in rels:
        targets[rel.get("Id")] = rel.get("Target").lstrip("/")
    rid_attr = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"
    out = {}
    for sh in wb.iter(_NS + "sheet"):
        target = targets[sh.get(rid_attr)]
        if not target.startswith("xl/"):
            target = "xl/" + target
        out[sh.get("name")] = target
    return out


def _cell_value(cell, strings):
    ctype = cell.get("t")
    value = cell.find(_NS + "v")
    inline = cell.find(_NS + "is")
    if ctype == "inlineStr" and inline is not None:
        return "".join(t.text or "" for t in inline.iter(_NS + "t"))
    if value is None:
        return None
    raw = value.text
    if ctype == "s":
        return strings[int(raw)]
    if ctype in ("str", "e"):
        return raw
    try:
        return float(raw)
    except (TypeError, ValueError):
        return raw


def _col_index(ref):
    letters = re.match(r"[A-Z]+", ref or "A").group()
    idx = 0
    for ch in letters:
        idx = idx * 26 + (ord(ch) - 64)
    return idx - 1


def read_sheet(sheet_name):
    """返回二维列表，行内按列序补 None，首行为表头。"""
    with zipfile.ZipFile(ATTACH) as book:
        strings = _shared_strings(book)
        sheets = _sheet_map(book)
        root = ET.fromstring(book.read(sheets[sheet_name]))
        rows = []
        for row in root.iter(_NS + "row"):
            cells = {}
            for cell in row.iter(_NS + "c"):
                cells[_col_index(cell.get("r"))] = _cell_value(cell, strings)
            if not cells:
                continue
            width = max(cells) + 1
            rows.append([cells.get(i) for i in range(width)])
    if rows:
        width = len(rows[0])
        rows = [r + [None] * (width - len(r)) if len(r) < width else r for r in rows]
    return rows


def excel_date(serial):
    """Excel 序列号转 datetime，兼容 1900/1904 差异中的本题区间。"""
    return _EPOCH + _dt.timedelta(days=float(serial))


# ---------------------------------------------------------------------------
# 2. 行情与外部指标装载
# ---------------------------------------------------------------------------
def load_minute():
    """返回按时间升序的 5 分钟 bar 列表。

    每条含 date/time/dt/bar/close/volume/amount/open/high/low。
    每日 48 根 bar，bar 取 0..47；跨日按 date 分组重排。
    """
    rows = read_sheet("数字经济版块信息")
    head = rows[0]
    cols = {name: i for i, name in enumerate(head) if isinstance(name, str)}
    raw = []
    for row in rows[1:]:
        serial = row[cols["时间"]]
        if not isinstance(serial, (int, float)):
            continue
        stamp = excel_date(serial)
        raw.append({
            "dt": stamp,
            "date": stamp.date(),
            "serial": float(serial),
            "open": float(row[cols["开盘价"]]),
            "close": float(row[cols["收盘价"]]),
            "high": float(row[cols["最高价"]]),
            "low": float(row[cols["最低价"]]),
            "volume": float(row[cols["成交量"]]),
            "amount": float(row[cols["成交额"]]),
        })
    raw.sort(key=lambda r: r["serial"])
    buckets = {}
    for rec in raw:
        buckets.setdefault(rec["date"], []).append(rec)
    ordered = []
    for day in sorted(buckets):
        bars = buckets[day]
        intraday = {(b["dt"].hour, b["dt"].minute): b for b in bars}
        keys = sorted(intraday)
        pos = {key: i for i, key in enumerate(keys)}
        for key in keys:
            item = intraday[key]
            item["bar"] = pos[key]
            ordered.append(item)
    return ordered


def split_bars(bars):
    """按题面日期切训练/测试集，返回 (train, test)，并校验边界不重叠。"""
    train = [b for b in bars if b["date"] <= TRAIN_END]
    test = [b for b in bars if TEST_START <= b["date"] <= TEST_END]
    if not train or not test:
        raise ValueError("训练或测试集为空，检查题面日期与附表是否一致")
    if max(b["date"] for b in train) >= min(b["date"] for b in test):
        raise ValueError("训练/测试日期重叠，存在前视风险")
    return train, test


def daily_from_bars(bars):
    """把 5 分钟 bar 聚合为日频：收盘价、成交量、成交额、振幅、收益率。"""
    days = {}
    for b in bars:
        days.setdefault(b["date"], []).append(b)
    out = []
    prev_close = None
    for day in sorted(days):
        seq = days[day]
        close = seq[-1]["close"]
        row = {
            "date": day,
            "close": close,
            "open": seq[0]["open"],
            "high": max(x["high"] for x in seq),
            "low": min(x["low"] for x in seq),
            "volume": sum(x["volume"] for x in seq),
            "amount": sum(x["amount"] for x in seq),
            "nbars": len(seq),
        }
        row["range_pct"] = (row["high"] - row["low"]) / row["close"] * 100
        row["ret"] = (close / prev_close - 1) if prev_close else 0.0
        out.append(row)
        prev_close = close
    return out


def _table_to_series(rows, value_cols, date_col=0, date_is_serial=True):
    """把含表头/频率/单位的中文表转成 {日期: {列名: 值}}。"""
    head = rows[0]
    result = {}
    for row in rows[3:]:
        if not row or row[date_col] in (None, ""):
            continue
        raw = row[date_col]
        if date_is_serial:
            if not isinstance(raw, (int, float)):
                continue
            day = excel_date(raw).date()
        else:
            try:
                day = _dt.datetime.strptime(str(raw)[:10], "%Y-%m-%d").date()
            except ValueError:
                continue
        values = {}
        for col in value_cols:
            idx = head.index(col) if col in head else None
            if idx is None or idx >= len(row):
                continue
            val = row[idx]
            if isinstance(val, str):
                try:
                    val = float(val)
                except ValueError:
                    val = None
            if isinstance(val, (int, float)):
                values[col] = float(val)
        if values:
            result[day] = values
    return result


def load_external():
    """汇总 5 类外部指标，统一为按日索引的字典列表。

    返回 indicators = [{key, name, group, freq, unit, series:{date:value}}]
    月频与季频指标只在其发布日期可见，对齐时用"截至当日最近一次发布"。
    """
    specs = [
        ("宏观市场指标1", "月", False, [
            ("中国战略性新兴产业采购经理指数(EPMI):当月值", "%"),
            ("社会消费品零售总额:当月值", "亿元"),
            ("全国:居民消费价格指数:当期值", "%"),
            ("股票市场:期末市价总值", "亿元"),
            ("中国香港:少于10万元人民币的存款利率:12个月:期内平均数", "%"),
            ("金融机构人民币贷款利率区间占比:等于LPR", "%"),
        ]),
        ("宏观市场指标2", "季", True, [("GDP:现价", "亿元")]),
        ("国内市场指标", "日", True, [
            ("成交量:上证综合指数", "亿股"), ("成交金额:上证综合指数", "亿元"),
            ("沪市:股票:流通市值", "元"), ("深市:股票:流通市值", "元"),
            ("沪深300指数", "点"), ("上证综合指数", "点"), ("中证500指数", "点"),
            ("创业板指数", "点"), ("上证50指数", "点"), ("上证A股指数", "点"),
            ("深证成份指数", "点"), ("深证综合指数", "点"),
        ]),
        ("国际市场指标", "日", True, [
            ("道琼斯工业平均指数", "点"), ("纳斯达克综合指数", "点"),
            ("标准普尔500指数", "点"), ("美国证交所", "点"), ("恒生指数", "点"),
            ("东京日经225指数", "点"), ("伦敦金融时报100指数", "点"),
            ("法国巴黎CAC40指数", "点"), ("荷兰AEX指数", "点"),
            ("俄罗斯RTS指数", "点"), ("意大利MIB指数", "点"),
        ]),
        ("汇率", "日", True, [
            ("美国:美元兑人民币", "比价"), ("美国:欧元兑美元", "比价"),
        ]),
        ("其他板块信息", "日", True, [
            ("数字媒体", "点"), ("数字孪生", "点"), ("快手概念", "点"),
            ("互联网电商", "点"), ("互联网", "点"),
        ]),
    ]
    indicators = []
    group_names = {"宏观市场指标1": "宏观", "宏观市场指标2": "宏观",
                   "国内市场指标": "国内市场", "国际市场指标": "国际市场",
                   "汇率": "汇率", "其他板块信息": "其他板块"}
    for sheet, freq, serial, cols in specs:
        rows = read_sheet(sheet)
        names = [name for name, _ in cols]
        mapped = _table_to_series(rows, names, date_col=0, date_is_serial=serial)
        for name, unit in cols:
            series = {day: vals[name] for day, vals in mapped.items() if name in vals}
            indicators.append({
                "key": "%s|%s" % (sheet, name), "name": name,
                "group": group_names[sheet], "freq": freq, "unit": unit,
                "series": series,
            })
    # 技术指标表结构不同：首行表头，第二行起即数据，时间列用 Excel serial
    tech = read_sheet("技术指标")
    head = tech[0]
    tech_cols = [c for c in head[3:] if isinstance(c, str)]
    tech_series = {}
    for row in tech[1:]:
        if not row or len(row) < 4 or not isinstance(row[1], (int, float)):
            continue
        day = excel_date(row[1]).date()
        vals = {}
        for col in tech_cols:
            idx = head.index(col)
            if idx < len(row) and isinstance(row[idx], (int, float)):
                vals[col] = float(row[idx])
        if vals:
            tech_series[day] = vals
    for col in tech_cols:
        indicators.append({
            "key": "技术指标|%s" % col, "name": col, "group": "技术指标",
            "freq": "日", "unit": "指标值",
            "series": {day: v[col] for day, v in tech_series.items() if col in v},
        })
    return indicators


def asof_aligned(series, days):
    """截至交易日的最近一次发布值，避免月频/季频指标未来函数。"""
    known = sorted(series)
    if not known:
        return [float("nan")] * len(days)
    out, j = [], 0
    for day in days:
        while j + 1 < len(known) and known[j + 1] <= day:
            j += 1
        if known[j] > day:
            out.append(float("nan"))
        else:
            out.append(series[known[j]])
    return out


# ---------------------------------------------------------------------------
# 3. 统计与评价函数
# ---------------------------------------------------------------------------
def pearson(x, y):
    a = np.asarray(x, dtype=float)
    b = np.asarray(y, dtype=float)
    mask = np.isfinite(a) & np.isfinite(b)
    a, b = a[mask], b[mask]
    if len(a) < 3 or np.std(a) == 0 or np.std(b) == 0:
        return float("nan"), len(a)
    r = float(np.corrcoef(a, b)[0, 1])
    return r, len(a)


def _ranks(values):
    arr = np.asarray(values, dtype=float)
    order = np.argsort(arr, kind="mergesort")
    ranks = np.empty(len(arr), dtype=float)
    i = 0
    while i < len(arr):
        j = i
        while j + 1 < len(arr) and arr[order[j + 1]] == arr[order[i]]:
            j += 1
        ranks[order[i:j + 1]] = (i + j) / 2 + 1
        i = j + 1
    return ranks


def spearman(x, y):
    a = np.asarray(x, dtype=float)
    b = np.asarray(y, dtype=float)
    mask = np.isfinite(a) & np.isfinite(b)
    return pearson(_ranks(a[mask]), _ranks(b[mask]))


def normal_p_from_r(r, n):
    """相关系数的双侧显著性：t 统计量在大样本下用正态近似。"""
    if not math.isfinite(r) or n < 3 or abs(r) >= 1:
        return 0.0 if abs(r) >= 1 else 1.0
    t = abs(r) * math.sqrt((n - 2) / max(1e-12, 1 - r * r))
    return math.erfc(t / math.sqrt(2))


def rmse(actual, pred):
    a, p = np.asarray(actual, float), np.asarray(pred, float)
    return float(np.sqrt(np.mean((a - p) ** 2)))


def mae(actual, pred):
    a, p = np.asarray(actual, float), np.asarray(pred, float)
    return float(np.mean(np.abs(a - p)))


def mape(actual, pred):
    a, p = np.asarray(actual, float), np.asarray(pred, float)
    mask = np.abs(a) > 1e-9
    return float(np.mean(np.abs((a[mask] - p[mask]) / a[mask])) * 100)


def r2_score(actual, pred):
    a, p = np.asarray(actual, float), np.asarray(pred, float)
    ss_res = float(np.sum((a - p) ** 2))
    ss_tot = float(np.sum((a - np.mean(a)) ** 2))
    return 1 - ss_res / ss_tot if ss_tot else float("nan")


def direction_accuracy(actual, pred):
    """方向准确率：预测与实际的相邻差分同号比例。"""
    a = np.diff(np.asarray(actual, float))
    p = np.diff(np.asarray(pred, float))
    hit = np.sum(np.sign(a) == np.sign(p))
    return float(hit / len(a)) if len(a) else float("nan")


def write_csv(path, header, rows):
    target = RESULT_DIR / path
    with open(target, "w", encoding="utf-8-sig", newline="") as fh:
        writer = csv.writer(fh)
        writer.writerow(header)
        writer.writerows(rows)
    return target


def write_json(path, payload):
    target = RESULT_DIR / path
    target.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
                      encoding="utf-8")
    return target


def rounded(value, digits=6):
    if value is None or not math.isfinite(float(value)):
        return None
    return round(float(value), digits)


def finite_float(value, default=0.0):
    try:
        x = float(value)
        return x if math.isfinite(x) else default
    except (TypeError, ValueError):
        return default
