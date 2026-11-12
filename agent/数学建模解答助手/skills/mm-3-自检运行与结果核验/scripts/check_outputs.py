#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""L3 输出契约与数值合理性核验（问题无关）。

不关心题目是什么，只按 expected_outputs.json 里登记的契约与**声明式断言**判定
「跑出来的东西是否真的符合题目要求」。支持三类数据文件（json / csv / xlsx）
和图片（png / jpeg）。

声明式断言（写在 expected_outputs.json 每个 output 项的 checks[] 里）：
    {"type":"row_count","value":1801}
    {"type":"col_count","value":21}
    {"type":"range","col":"0","min":27.9,"max":80.1}
    {"type":"monotonic","col":"水分浓度","direction":"decreasing"}
    {"type":"equals","row":0,"col":"0","value":28.0,"tol":1e-6}
    {"type":"header_equals","value":["时间(s)","0","0.5"]}
    {"type":"unique","col":"序号"}
    {"type":"no_null","col":"点击量"}
    {"type":"count_where","col":"类别","equals":"无效词","min":800}
    {"type":"distinct_count","col":"类别","value":5}
    {"type":"sum_range","col":"投入金额","min":0,"max":31253.69}
    {"type":"json_path","path":"holiday_effect.n_holiday","min":20}
    {"type":"date_coverage","col":"日期","start":"2025-02-01","end":"2025-02-08",
     "allow_missing":[],"forbid_extra":true}
    {"type":"placeholder_free","col":"关键词"}
    {"type":"rows_per_key","col":"日期","value":12}
    {"type":"sum_equals","col":"投入金额","value":31151.73,"tol":0.01}

数值型 JSON 摘要（对象里套对象）用 `json_path` 下钻；表格型输出用前几种。
表格类输出会自动做 `placeholder_free` 全表扫描与 `finite` 检查，不需要重复声明。

用法：
    python check_outputs.py --expected <expected_outputs.json> --root <产物根目录> \
        [--template-dir <附件模板目录>] --out <输出json>
"""
from __future__ import annotations

import argparse
import csv
import json
import math
import re
import struct
import sys
from pathlib import Path

KINDS_TABULAR = {"json", "csv", "xlsx"}
NUM_RE = re.compile(r"^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$")
PLACEHOLDER_RE = re.compile(
    r"(【\s*待|待投放|待补|待填|待回填|占位|placeholder|TODO|FIXME|XXX|示例文本|此处填写)")
DATE_PREFIX_RE = re.compile(r"^((?:19|20)\d{2})[-/年](\d{1,2})[-/月](\d{1,2})")


def _date_str(value) -> str | None:
    """把 datetime/date/Excel 序列号/字符串单元格统一成 YYYY-MM-DD；解析不了返回 None。"""
    if value is None:
        return None
    if hasattr(value, "strftime"):
        try:
            return value.strftime("%Y-%m-%d")
        except (ValueError, AttributeError):
            return None
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        # Excel 日期序列号（1900 日期系统）：20000≈1954，60000≈2064
        if 20000 <= float(value) <= 60000:
            from datetime import datetime, timedelta
            try:
                return (datetime(1899, 12, 30) + timedelta(days=float(value))).strftime("%Y-%m-%d")
            except (OverflowError, ValueError):
                return None
    m = DATE_PREFIX_RE.match(str(value).strip())
    if not m:
        return None
    return "%04d-%02d-%02d" % (int(m.group(1)), int(m.group(2)), int(m.group(3)))


def _read_text(path: Path) -> str:
    for enc in ("utf-8-sig", "utf-8", "gbk"):
        try:
            return path.read_text(encoding=enc)
        except (UnicodeDecodeError, LookupError):
            continue
    return path.read_text(encoding="utf-8", errors="replace")


def _num(value):
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value)
    if isinstance(value, str):
        s = value.strip()
        if not s:
            return None
        if NUM_RE.match(s):
            try:
                return float(s)
            except ValueError:
                return None
        try:
            return float(s.replace(",", ""))
        except ValueError:
            return None
    return None


class Table:
    """统一的表格视图：columns（表头）+ rows（list[list]）。"""

    def __init__(self, columns: list[str], rows: list[list], source: str):
        self.columns = columns
        self.rows = rows
        self.source = source

    def col_index(self, name) -> int | None:
        if isinstance(name, int):
            return name if 0 <= name < len(self.columns) else None
        text = str(name)
        if text in self.columns:
            return self.columns.index(text)
        stripped = [c.strip() for c in self.columns]
        if text.strip() in stripped:
            return stripped.index(text.strip())
        return None

    def column(self, name) -> list:
        idx = self.col_index(name)
        if idx is None:
            return []
        return [row[idx] if idx < len(row) else None for row in self.rows]

    def cell(self, row: int, name):
        idx = self.col_index(name)
        if idx is None or not (0 <= row < len(self.rows)):
            return None
        row_values = self.rows[row]
        return row_values[idx] if idx < len(row_values) else None


def load_json_table(path: Path) -> Table:
    data = json.loads(_read_text(path))
    if isinstance(data, list):
        if data and all(isinstance(x, dict) for x in data):
            columns = list(data[0].keys())
            rows = [[item.get(c) for c in columns] for item in data]
            return Table(columns, rows, "json-list")
        rows = [[v for v in item] if isinstance(item, list) else [item] for item in data]
        return Table([str(i) for i in range(len(rows[0]))] if rows else [], rows, "json-list")
    if isinstance(data, dict):
        # 单对象：优先当成一行；若含 rows/records/data 列表则用它
        for key in ("rows", "records", "data", "items", "values"):
            inner = data.get(key)
            if isinstance(inner, list) and inner and all(isinstance(x, dict) for x in inner):
                columns = list(inner[0].keys())
                rows = [[item.get(c) for c in columns] for item in inner]
                return Table(columns, rows, f"json-object.{key}")
        return Table(list(data.keys()), [[data[k] for k in data]], "json-object")
    raise ValueError("JSON 顶层既不是对象也不是数组")


def load_csv_table(path: Path) -> Table:
    with path.open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.reader(stream)
        all_rows = list(reader)
    if not all_rows:
        return Table([], [], "csv")
    return Table([c.strip() for c in all_rows[0]], all_rows[1:], "csv")


def load_xlsx_table(path: Path, sheet: str | None) -> Table:
    try:
        import openpyxl  # noqa: PLC0415
    except ImportError as exc:  # pragma: no cover
        raise RuntimeError("缺少 openpyxl，无法核验 xlsx") from exc
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        if sheet and sheet in wb.sheetnames:
            ws = wb[sheet]
        elif sheet:
            raise RuntimeError(f"指定的工作表不存在：{sheet}（实际 {wb.sheetnames}）")
        else:
            ws = wb.worksheets[0]
        rows = [list(r) for r in ws.iter_rows(values_only=True)]
    finally:
        wb.close()
    if not rows:
        return Table([], [], "xlsx")
    header = ["" if c is None else str(c).strip() for c in rows[0]]
    body = rows[1:]
    # 去掉尾部整列为空的列（模板常见）
    keep = [i for i in range(len(header))
            if header[i] or any(i < len(r) and r[i] not in (None, "") for r in body)]
    header = [header[i] for i in keep]
    body = [[r[i] if i < len(r) else None for i in keep] for r in body]
    # 去掉尾部整行为空的行
    while body and all(v in (None, "") for v in body[-1]):
        body.pop()
    return Table(header, body, "xlsx")


def check_png(path: Path) -> str | None:
    with path.open("rb") as stream:
        head = stream.read(24)
    if len(head) < 24 or head[:8] != b"\x89PNG\r\n\x1a\n":
        return "不是合法 PNG"
    if head[12:16] != b"IHDR":
        return "缺少 IHDR"
    w, h = struct.unpack(">II", head[16:24])
    if w == 0 or h == 0:
        return "PNG 尺寸为 0"
    return None


def check_jpeg(path: Path) -> str | None:
    with path.open("rb") as stream:
        head = stream.read(2)
        stream.seek(-2, 2)
        tail = stream.read(2)
    if head != b"\xff\xd8" or tail != b"\xff\xd9":
        return "不是合法 JPEG"
    return None


def _finite_or_error(values: list, label: str) -> str | None:
    for v in values:
        if v is None:
            continue
        text = str(v).strip()
        if text.lower() in {"nan", "inf", "-inf", "infinity", "-infinity"}:
            return f"{label} 含非有限值：{text}"
        num = _num(v)
        if num is not None and not math.isfinite(num):
            return f"{label} 含非有限值"
    return None


def _walk_json(obj, path: str):
    """按 'a.b[0].c' 取值；取不到抛 KeyError。"""
    cur = obj
    for part in path.replace("[", ".[").split("."):
        if not part:
            continue
        if part.startswith("["):
            cur = cur[int(part[1:-1])]
        elif isinstance(cur, dict):
            cur = cur[part]
        else:
            raise KeyError(f"{path} 在 {part!r} 处不可下钻")
    return cur


def run_check(table: Table, check: dict, label: str) -> tuple[bool, str]:
    kind = check.get("type")
    if kind == "row_count":
        want = check.get("value")
        got = len(table.rows)
        ok = (got == want) if isinstance(want, int) else (got >= int(want or 0))
        return ok, f"行数 {got}，期望 {want}"
    if kind == "col_count":
        want = check.get("value")
        got = len(table.columns)
        return got == want, f"列数 {got}，期望 {want}"
    if kind == "header_equals":
        want = [str(x) for x in (check.get("value") or [])]
        got = [c.strip() for c in table.columns]
        if got[:len(want)] != want:
            return False, f"表头不符：期望前 {len(want)} 列 {want}，实际 {got[:len(want)]}"
        return True, "表头逐字一致"
    if kind == "range":
        col = check.get("col")
        values = [v for v in (_num(x) for x in table.column(col)) if v is not None]
        if table.col_index(col) is None:
            return False, f"找不到列 {col!r}"
        if not values:
            return False, f"列 {col!r} 没有可比较的数值"
        lo, hi = check.get("min"), check.get("max")
        bad = [v for v in values
               if (lo is not None and v < lo) or (hi is not None and v > hi)]
        if bad:
            return False, f"列 {col!r} 有 {len(bad)} 个值越界（例 {bad[:3]}），要求 [{lo}, {hi}]"
        return True, f"列 {col!r} 共 {len(values)} 个值均在 [{lo}, {hi}]"
    if kind == "monotonic":
        col = check.get("col")
        if table.col_index(col) is None:
            return False, f"找不到列 {col!r}"
        seq = [v for v in (_num(x) for x in table.column(col)) if v is not None]
        if len(seq) < 2:
            return False, f"列 {col!r} 可比较的数值不足 2 个"
        direction = check.get("direction", "nondecreasing")
        tol = float(check.get("tol", 1e-9))
        if direction in {"increasing", "nondecreasing"}:
            bad = [(i, seq[i], seq[i + 1]) for i in range(len(seq) - 1)
                   if seq[i + 1] < seq[i] - tol]
        else:
            bad = [(i, seq[i], seq[i + 1]) for i in range(len(seq) - 1)
                   if seq[i + 1] > seq[i] + tol]
        if bad:
            i, a, b = bad[0]
            return False, (f"列 {col!r} 不满足 {direction}：第 {i} 项 {a} → {b}，"
                           f"共 {len(bad)} 处反向")
        return True, f"列 {col!r} 满足 {direction}（{len(seq)} 个数值）"
    if kind == "equals":
        row = int(check.get("row", 0))
        col = check.get("col")
        want = float(check["value"])
        tol = float(check.get("tol", 1e-6))
        got = _num(table.cell(row, col))
        if got is None:
            return False, f"第 {row} 行 {col!r} 取不到数值"
        return abs(got - want) <= tol, f"第 {row} 行 {col!r} = {got}，期望 {want}（容差 {tol}）"
    if kind == "unique":
        col = check.get("col")
        if table.col_index(col) is None:
            return False, f"找不到列 {col!r}"
        values = [str(v) for v in table.column(col)]
        dup = len(values) - len(set(values))
        return dup == 0, f"列 {col!r} 重复 {dup} 个"
    if kind == "no_null":
        col = check.get("col")
        if table.col_index(col) is None:
            return False, f"找不到列 {col!r}"
        blanks = [v for v in table.column(col) if v is None or str(v).strip() == ""]
        return not blanks, f"列 {col!r} 空值 {len(blanks)} 个"
    if kind == "count_where":
        col = check.get("col")
        if table.col_index(col) is None:
            return False, f"找不到列 {col!r}"
        want = str(check.get("equals"))
        got = sum(1 for v in table.column(col) if str(v).strip() == want)
        lo, hi = check.get("min"), check.get("max")
        ok = (lo is None or got >= lo) and (hi is None or got <= hi)
        return ok, f"列 {col!r} 中 {want!r} 共 {got} 行，要求 [{lo}, {hi}]"
    if kind == "distinct_count":
        col = check.get("col")
        if table.col_index(col) is None:
            return False, f"找不到列 {col!r}"
        got = len({str(v).strip() for v in table.column(col)})
        lo, hi = check.get("min"), check.get("max")
        value = check.get("value")
        if value is not None:
            return got == value, f"列 {col!r} 去重 {got} 个，期望 {value}"
        ok = (lo is None or got >= lo) and (hi is None or got <= hi)
        return ok, f"列 {col!r} 去重 {got} 个，要求 [{lo}, {hi}]"
    if kind == "sum_range":
        col = check.get("col")
        if table.col_index(col) is None:
            return False, f"找不到列 {col!r}"
        values = [v for v in (_num(x) for x in table.column(col)) if v is not None]
        if not values:
            return False, f"列 {col!r} 没有可求和的数值"
        total = sum(values)
        lo, hi = check.get("min"), check.get("max")
        ok = (lo is None or total >= lo) and (hi is None or total <= hi)
        return ok, f"列 {col!r} 合计 {total:.4f}，要求 [{lo}, {hi}]"
    if kind == "sum_equals":
        col = check.get("col")
        if table.col_index(col) is None:
            return False, f"找不到列 {col!r}"
        values = [v for v in (_num(x) for x in table.column(col)) if v is not None]
        want = float(check["value"])
        tol = float(check.get("tol", 1e-6))
        total = sum(values)
        return abs(total - want) <= tol, f"列 {col!r} 合计 {total}，期望 {want}（容差 {tol}）"
    if kind == "rows_per_key":
        col = check.get("col")
        if table.col_index(col) is None:
            return False, f"找不到列 {col!r}"
        counts: dict[str, int] = {}
        for v in table.column(col):
            key = str(v).strip()
            counts[key] = counts.get(key, 0) + 1
        bad = {k: n for k, n in counts.items()
               if (check.get("value") is not None and n != int(check["value"]))
               or (check.get("min") is not None and n < int(check["min"]))
               or (check.get("max") is not None and n > int(check["max"]))}
        ok = not bad
        want = []
        if check.get("value") is not None:
            want.append(f"={int(check['value'])}")
        if check.get("min") is not None:
            want.append(f">={int(check['min'])}")
        if check.get("max") is not None:
            want.append(f"<={int(check['max'])}")
        return ok, (f"列 {col!r} 每个键行数满足 {' '.join(want) or '未声明阈值'}"
                    if ok else f"列 {col!r} 有 {len(bad)} 个键行数不符：{list(bad.items())[:3]}")
    if kind == "date_coverage":
        col = check.get("col")
        if table.col_index(col) is None:
            return False, f"找不到列 {col!r}"
        specs = check.get("windows")
        if not specs:
            specs = [{"start": check.get("start"), "end": check.get("end"),
                      "allow_missing": check.get("allow_missing") or []}]
        if not isinstance(specs, list) or not specs:
            return False, "date_coverage 缺少 windows 或 start/end"
        from datetime import date, timedelta
        expected: list[str] = []
        allow: set[str] = set()
        for spec in specs:
            if not isinstance(spec, dict):
                return False, f"date_coverage.windows 项不是对象：{spec!r}"
            s, e = _date_str(spec.get("start")), _date_str(spec.get("end"))
            if not s or not e:
                return False, f"date_coverage 的 start/end 无法解析：{spec.get('start')!r}, {spec.get('end')!r}"
            y, m, d = (int(x) for x in s.split("-"))
            ey, em, ed = (int(x) for x in e.split("-"))
            cur, stop = date(y, m, d), date(ey, em, ed)
            if cur > stop:
                return False, f"date_coverage 的 start {s} 晚于 end {e}"
            while cur <= stop:
                expected.append(cur.strftime("%Y-%m-%d"))
                cur += timedelta(days=1)
            allow.update(str(x) for x in (spec.get("allow_missing") or []))
        allow.update(str(x) for x in (check.get("allow_missing") or []))
        seen = {_date_str(v) for v in table.column(col)}
        seen.discard(None)
        missing = [d for d in expected if d not in seen and d not in allow]
        extra = sorted(x for x in seen if x and x not in set(expected))
        if missing:
            return False, (f"窗口共 {len(expected)} 天，缺 {len(missing)} 天：{missing[:6]}"
                           f"{'…' if len(missing) > 6 else ''}")
        if extra and check.get("forbid_extra", True):
            return False, f"出现窗口外日期 {len(extra)} 个：{extra[:6]}"
        return True, f"窗口共 {len(expected)} 天全部覆盖（允许缺 {len(allow)} 天）"
    if kind == "placeholder_free":
        col = check.get("col")
        scope = table.column(col) if col else [v for row in table.rows for v in row]
        if col and table.col_index(col) is None:
            return False, f"找不到列 {col!r}"
        hits = [str(v) for v in scope if v is not None and PLACEHOLDER_RE.search(str(v))]
        return not hits, (f"列 {col!r} 无占位文本" if col else "全表无占位文本") if not hits \
            else f"发现 {len(hits)} 个占位文本：{hits[:3]}"
    return False, f"未知断言类型：{kind}"


def _run_json_path(raw, check: dict) -> tuple[bool, str]:
    """对嵌套 JSON 取值后断言：{"type":"json_path","path":"a.b","min":..,"max":..,"equals":..}"""
    path = check.get("path")
    if raw is None:
        return False, "该输出不是 JSON，json_path 断言不适用"
    try:
        value = _walk_json(raw, path)
    except (KeyError, IndexError, TypeError, ValueError) as exc:
        return False, f"JSON 路径取不到：{path}（{exc}）"
    if "equals" in check:
        want = check["equals"]
        if isinstance(want, (int, float)) and not isinstance(want, bool):
            got = _num(value)
            if got is None:
                return False, f"{path} = {value!r}，不是数值"
            tol = float(check.get("tol", 1e-6))
            return abs(got - float(want)) <= tol, f"{path} = {got}，期望 {want}"
        return value == want, f"{path} = {value!r}，期望 {want!r}"
    num = _num(value)
    if num is None:
        return False, f"{path} = {value!r}，不是数值"
    lo, hi = check.get("min"), check.get("max")
    ok = (lo is None or num >= lo) and (hi is None or num <= hi)
    return ok, f"{path} = {num}，要求 [{lo}, {hi}]"


def verify_output(item: dict, root: Path, template_dir: Path | None) -> dict:
    path_rel = item.get("path", "")
    kind = item.get("kind", "")
    rec = {"path": path_rel, "kind": kind, "status": "FAIL", "checks": [], "detail": ""}
    path = root / path_rel
    if not path.is_file():
        rec["detail"] = "文件不存在"
        return rec

    def note(name: str, ok: bool, detail: str) -> None:
        rec["checks"].append({"name": name, "status": "PASS" if ok else "FAIL",
                              "detail": detail})

    try:
        raw_json = None
        if kind == "json":
            raw_json = json.loads(_read_text(path))
            table = load_json_table(path)
        if kind in KINDS_TABULAR:
            if kind == "csv":
                table = load_csv_table(path)
            elif kind == "xlsx":
                table = load_xlsx_table(path, item.get("sheet"))
            note("load", True, f"{table.source}：{len(table.rows)} 行 × {len(table.columns)} 列")

            fields = item.get("fields") or []
            if fields:
                missing = [f.get("name") for f in fields
                           if isinstance(f, dict) and table.col_index(f.get("name")) is None]
                note("fields", not missing,
                     "契约字段齐全" if not missing else f"输出缺少契约字段：{missing}")

            min_rows = item.get("min_rows", 1 if kind == "xlsx" else None)
            if kind == "xlsx":
                if type(min_rows) is not int or min_rows < 1:
                    raise ValueError("min_rows 必须为正整数")
                columns = [table.col_index(field["name"]) for field in fields] if fields else range(len(table.columns))
                columns = [index for index in columns if index is not None]
                data_rows = sum(any(index < len(row) and row[index] is not None
                                    and str(row[index]).strip() for index in columns)
                                for row in table.rows)
                headers = [column for column in table.columns if column]
                note("unique_headers", len(headers) == len(set(headers)), "核验非空表头是否唯一")
                note("min_rows", data_rows >= min_rows, f"有效数据行数 {data_rows} ≥ {min_rows}")
            elif isinstance(min_rows, int):
                note("min_rows", len(table.rows) >= min_rows,
                     f"行数 {len(table.rows)} ≥ {min_rows}")

            err = _finite_or_error([v for row in table.rows for v in row], path_rel)
            note("finite", err is None, err or "无非有限值（NaN/Inf）")

            # 占位文本一律 FAIL：交付结果必须由数据计算，不能留【待…】/TODO/XXX
            placeholders = [str(v) for row in table.rows for v in row
                            if v is not None and PLACEHOLDER_RE.search(str(v))]
            note("placeholder_free", not placeholders,
                 "无占位文本" if not placeholders
                 else f"发现 {len(placeholders)} 个占位文本（例 {placeholders[:2]}）")

            # 模板表头逐字比对（题目给模板时，表头不许改）
            template = item.get("template")
            if template and template_dir:
                tpl_path = template_dir / template
                if tpl_path.is_file():
                    tpl = load_xlsx_table(tpl_path, item.get("template_sheet"))
                    same = ([c.strip() for c in tpl.columns] == [c.strip() for c in table.columns])
                    note("template_header", same,
                         "与模板表头逐字一致" if same
                         else f"模板表头 {tpl.columns} ≠ 输出 {table.columns}")
                else:
                    note("template_header", False, f"找不到模板 {tpl_path}")

            for check in item.get("checks") or []:
                if check.get("type") == "json_path":
                    ok, detail = _run_json_path(raw_json, check)
                else:
                    ok, detail = run_check(table, check, path_rel)
                note(f"check:{check.get('type')}", ok, detail)
        elif kind == "png":
            err = check_png(path)
            note("png", err is None, err or "PNG 合法")
        elif kind == "jpeg":
            err = check_jpeg(path)
            note("jpeg", err is None, err or "JPEG 合法")
        else:
            note("kind", False, f"未知 kind：{kind}")
    except Exception as exc:  # 读取失败一律 FAIL，不吞
        note("load", False, f"{type(exc).__name__}: {exc}")

    bad = [c for c in rec["checks"] if c["status"] == "FAIL"]
    rec["status"] = "PASS" if not bad else "FAIL"
    if bad:
        rec["detail"] = bad[0]["detail"]
    return rec


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="L3 输出契约与数值合理性核验（问题无关）")
    ap.add_argument("--expected", required=True, help="expected_outputs.json")
    ap.add_argument("--root", required=True, help="运行产物根目录（含 results/ figures/ 等）")
    ap.add_argument("--template-dir", default=None, help="题目附件模板所在目录（可选）")
    ap.add_argument("--out", required=True, help="输出 JSON")
    args = ap.parse_args(argv)

    expected_path = Path(args.expected)
    root = Path(args.root).resolve()
    expected = json.loads(_read_text(expected_path))
    outputs = expected.get("outputs")
    if not isinstance(outputs, list) or not outputs:
        report = {"layer": "L3_outputs", "status": "FAIL",
                  "error": "expected_outputs.json 没有顶层 outputs 数组，无法核验",
                  "outputs": []}
        _write(args.out, report)
        print(json.dumps({"layer": "L3_outputs", "status": "FAIL",
                          "error": report["error"]}, ensure_ascii=True))
        return 2

    template_dir = Path(args.template_dir).resolve() if args.template_dir else None
    records = [verify_output(item, root, template_dir) for item in outputs
               if isinstance(item, dict)]
    failed = [r for r in records if r["status"] != "PASS"]
    status = "PASS" if not failed else "FAIL"
    report = {"layer": "L3_outputs", "status": status, "root": str(root),
              "expected": str(expected_path), "checked": len(records),
              "passed": len(records) - len(failed), "failed": len(failed),
              "outputs": records,
              "note": "只核验文件结构与声明式数值断言；不证明数学建模正确。"}
    _write(args.out, report)
    print(json.dumps({"layer": report["layer"], "status": status,
                      "passed": report["passed"], "failed": report["failed"],
                      "out": str(args.out)}, ensure_ascii=True))
    for rec in failed:
        print(json.dumps({"path": rec["path"], "detail": rec["detail"]}, ensure_ascii=True))
    return 0 if status == "PASS" else 2


def _write(path: str, payload: dict) -> None:
    out = Path(path)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    raise SystemExit(main())
