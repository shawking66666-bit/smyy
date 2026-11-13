# -*- coding: utf-8 -*-
"""附件数据读取、事实摘要与图表数据解析。

这一层的目标不是替题目求解，而是把附件真正变成可被生成器引用的事实：
- 窄表（例如附件 1）提供完整序列与统计量；
- 宽表（例如「365 天 × 144 个时段」）提供按时刻平均、按天平均以及逐列序列；
- 所有事实都带稳定的 `facts:...` 引用键，供 HTML 图表直接使用。
"""
from __future__ import annotations

import csv
import io
import math
import re
import statistics
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Tuple


# ---------------------------------------------------------------------------
# 基础类型转换
# ---------------------------------------------------------------------------


def _clean_label(value: Any, fallback: str = "") -> str:
    if value is None:
        return fallback
    text = str(value).strip()
    return text or fallback


def _to_float(value: Any) -> Optional[float]:
    """把 Excel 单元格安全地转成数值；日期/时间/布尔值不当成数值。"""
    if value is None or isinstance(value, (bool,)):
        return None
    # datetime/date/time 都不应该被误识别为浮点数
    if hasattr(value, "hour") and not isinstance(value, (int, float)):
        return None
    if isinstance(value, (int, float)):
        value = float(value)
        return value if math.isfinite(value) else None
    text = str(value).strip().replace(",", "")
    if not text:
        return None
    if text.endswith("%"):
        try:
            return float(text[:-1]) / 100.0
        except ValueError:
            return None
    try:
        value = float(text)
    except (TypeError, ValueError):
        return None
    return value if math.isfinite(value) else None


def _numbers(values: Iterable[Any]) -> List[float]:
    out: List[float] = []
    for value in values:
        number = _to_float(value)
        if number is not None:
            out.append(number)
    return out


def _quantile(sorted_values: List[float], q: float) -> float:
    """线性插值分位数（输入必须已排序）。q 取 0~1。"""
    if not sorted_values:
        return 0.0
    if len(sorted_values) == 1:
        return float(sorted_values[0])
    pos = (len(sorted_values) - 1) * max(0.0, min(1.0, q))
    lo = int(math.floor(pos))
    hi = min(lo + 1, len(sorted_values) - 1)
    frac = pos - lo
    return float(sorted_values[lo] * (1 - frac) + sorted_values[hi] * frac)


def _stats(values: Iterable[Any]) -> Optional[Dict[str, Any]]:
    nums = _numbers(values)
    if not nums:
        return None
    ordered = sorted(nums)
    return {
        "min": float(ordered[0]),
        "max": float(ordered[-1]),
        "mean": float(statistics.fmean(nums)),
        "median": _quantile(ordered, 0.5),
        "p10": _quantile(ordered, 0.10),
        "p90": _quantile(ordered, 0.90),
        "std": float(statistics.pstdev(nums)) if len(nums) > 1 else 0.0,
        "n": len(nums),
    }


def _mean_columns(rows: List[List[Optional[float]]]) -> List[float]:
    if not rows:
        return []
    width = max((len(row) for row in rows), default=0)
    out: List[float] = []
    for col in range(width):
        vals = [row[col] for row in rows if col < len(row) and row[col] is not None]
        out.append(float(statistics.fmean(vals)) if vals else 0.0)
    return out


def _mean_rows(rows: List[List[Optional[float]]]) -> List[float]:
    out: List[float] = []
    for row in rows:
        vals = [v for v in row if v is not None]
        out.append(float(statistics.fmean(vals)) if vals else 0.0)
    return out


# ---------------------------------------------------------------------------
# 表格读取
# ---------------------------------------------------------------------------


def _unique_headers(values: Iterable[Any]) -> List[str]:
    seen: Dict[str, int] = {}
    result: List[str] = []
    for index, value in enumerate(values):
        base = _clean_label(value, f"列{index + 1}")
        seen[base] = seen.get(base, 0) + 1
        result.append(base if seen[base] == 1 else f"{base}_{seen[base]}")
    return result


def _rows_to_table(name: str, rows: List[Any]) -> Optional[Dict[str, Any]]:
    """把二维单元格转成兼容旧接口、同时保留宽表结构的字典。"""
    if not rows:
        return None
    header = _unique_headers(list(rows[0] or []))
    if not header:
        return None
    data_rows = [list(row or []) for row in rows[1:]]
    ncol = len(header)

    # 每列数值（窄表和宽表都保留，供统计与单列图表使用）
    columns: Dict[str, List[float]] = {}
    column_facts = {}
    counts: List[int] = []
    for col_index, label in enumerate(header):
        vals = []
        for row in data_rows:
            vals.append(row[col_index] if col_index < len(row) else None)
        parsed = [_to_float(value) for value in vals]
        nums = [value for value in parsed if value is not None]
        counts.append(len(nums))
        if nums:
            columns[label] = nums
            if ncol <= 32:
                points = [(row, value) for row, value in enumerate(parsed, 2) if value is not None]
                diffs = [b - a for a, b in zip(parsed, parsed[1:]) if a is not None and b is not None]
                column_facts[label] = {
                    "count": len(nums),
                    "first": nums[0],
                    "last": nums[-1],
                    "min": min(nums),
                    "max": max(nums),
                    "min_row": min(points, key=lambda p: p[1])[0],
                    "max_row": max(points, key=lambda p: p[1])[0],
                    "examples": [value for _, value in points[:3]],
                    "increases": sum(diff > 0 for diff in diffs),
                    "decreases": sum(diff < 0 for diff in diffs),
                    "ties": sum(diff == 0 for diff in diffs),
                    "step": diffs[0] if diffs and len(diffs) == len(parsed) - 1
                    and all(math.isclose(diff, diffs[0], rel_tol=1e-9, abs_tol=1e-12) for diff in diffs)
                    else None,
                }

    # 找出「连续数值矩阵」：宽表的第一列通常是日期，前若干列可能是时间/发布时刻。
    threshold = max(3, int(len(data_rows) * 0.60))
    matrix_indices = [i for i, count in enumerate(counts) if count >= threshold]
    matrix: List[List[Optional[float]]] = []
    row_labels: List[str] = []
    matrix_headers: List[str] = [header[i] for i in matrix_indices]
    if len(matrix_indices) >= 3:
        for row in data_rows:
            parsed = [_to_float(row[i]) if i < len(row) else None for i in matrix_indices]
            valid = sum(v is not None for v in parsed)
            # 允许少量空格/空单元格，但过滤完全空行
            if valid >= max(2, int(len(matrix_indices) * 0.55)):
                matrix.append(parsed)
                label = ""
                for i, value in enumerate(row):
                    if i in matrix_indices:
                        continue
                    if value not in (None, ""):
                        label = str(value).strip()
                        break
                row_labels.append(label)

    return {
        "name": name,
        "header": header,
        "nrow": len(data_rows),
        "columns": columns,
        "matrix": matrix,
        "matrix_headers": matrix_headers,
        "row_labels": row_labels,
        "observations": {
            "filled_after_first_column": sum(
                value is not None and str(value).strip() != ""
                for row in data_rows for value in row[1:]
            ),
            "numeric_columns": column_facts,
        },
    }


def read_xlsx_tables(path: Path) -> List[Dict[str, Any]]:
    try:
        import openpyxl
    except ImportError as exc:
        raise RuntimeError("缺少 openpyxl，请先执行 pip install -r requirements.txt") from exc

    wb = openpyxl.load_workbook(str(path), read_only=True, data_only=True)
    tables: List[Dict[str, Any]] = []
    try:
        for sheet_name in wb.sheetnames:
            ws = wb[sheet_name]
            rows = list(ws.iter_rows(values_only=True))
            table = _rows_to_table(sheet_name, rows)
            if table is not None:
                tables.append(table)
    finally:
        wb.close()
    return tables


def read_csv_table(path: Path) -> List[Dict[str, Any]]:
    text = path.read_text(encoding="utf-8", errors="replace")
    rows = list(csv.reader(io.StringIO(text)))
    table = _rows_to_table(path.stem, rows)
    return [table] if table is not None else []


def read_docx_tables(path: Path) -> List[Dict[str, Any]]:
    try:
        import docx
    except ImportError as exc:
        raise RuntimeError("缺少 python-docx，请先执行 pip install -r requirements.txt") from exc
    doc = docx.Document(str(path))
    tables: List[Dict[str, Any]] = []
    for index, table in enumerate(doc.tables):
        rows = [[cell.text for cell in row.cells] for row in table.rows]
        parsed = _rows_to_table(f"表{index + 1}", rows)
        if parsed is not None:
            tables.append(parsed)
    return tables


# ---------------------------------------------------------------------------
# 事实构建
# ---------------------------------------------------------------------------


def _attachment_label(name: str, path: Path) -> str:
    stem = path.stem or Path(name).stem
    # 竞赛题附件通常已经带「附件N」；保留这个短名，prompt 更稳定。
    if re.match(r"^附件\d+", stem):
        return stem
    return stem or path.name


def _namespace(label: str, sheet_name: str, sheet_count: int) -> str:
    if sheet_count <= 1 or not sheet_name or sheet_name.lower() in {"sheet1", "sheet"}:
        return label
    return f"{label}/{sheet_name}"


def _add_series(facts: Dict[str, Any], key: str, values: Iterable[Any],
                *, kind: str = "series", axis: str = "", label: str = "") -> None:
    nums = _numbers(values)
    if nums:
        facts.setdefault("_series", {})[key] = nums
        facts.setdefault("_series_meta", {})[key] = {
            "kind": kind,
            "axis": axis or "逐行序列",
            "label": label,
            "n": len(nums),
        }


def _add_stat(facts: Dict[str, Any], key: str, values: Iterable[Any]) -> None:
    stat = _stats(values)
    if stat:
        facts.setdefault("_stats", {})[key] = stat
        for field in ("min", "max", "mean", "median", "p10", "p90", "std"):
            facts.setdefault("_series", {})[f"{key}:{field}"] = stat[field]


def _read_attachment_tables(path: Path) -> List[Dict[str, Any]]:
    suffix = path.suffix.lower()
    if suffix == ".xlsx":
        return read_xlsx_tables(path)
    if suffix == ".csv":
        return read_csv_table(path)
    if suffix == ".docx":
        return read_docx_tables(path)
    return []


def _column_std(rows: List[List[Optional[float]]]) -> List[float]:
    if not rows:
        return []
    width = max((len(row) for row in rows), default=0)
    out: List[float] = []
    for col in range(width):
        vals = [row[col] for row in rows if col < len(row) and row[col] is not None]
        out.append(float(statistics.pstdev(vals)) if len(vals) > 1 else 0.0)
    return out


def _row_std(rows: List[List[Optional[float]]]) -> List[float]:
    out: List[float] = []
    for row in rows:
        vals = [v for v in row if v is not None]
        out.append(float(statistics.pstdev(vals)) if len(vals) > 1 else 0.0)
    return out


def _fill_missing(values: List[Optional[float]]) -> List[float]:
    """单行序列里的空格用前一个有效值补齐；开头空格用后一个有效值。"""
    out: List[Optional[float]] = [None] * len(values)
    last: Optional[float] = None
    for i, value in enumerate(values):
        if value is not None:
            last = value
            out[i] = value
    nxt: Optional[float] = None
    for i in range(len(values) - 1, -1, -1):
        if out[i] is not None:
            nxt = out[i]
        elif nxt is not None:
            out[i] = nxt
    return [float(v) if v is not None else 0.0 for v in out]


def _short_row_label(label: str) -> str:
    text = re.sub(r"\s+", " ", str(label or "")).strip()
    m = re.match(r"^(\d{4}[-/]\d{1,2}[-/]\d{1,2})(?:\s+00:00(?::00)?)?$", text)
    if m:
        return m.group(1)
    return text[:24]


def _row_profile_key(namespace: str, label: str, index: int) -> str:
    safe = re.sub(r"[\s:：/\\]+", " ", _short_row_label(label)).strip()
    return f"{namespace}/{safe or ('第%d行' % (index + 1))}:row"


def _row_pick_indices(daily_mean: List[float], nrows: int) -> List[int]:
    """代表日：等距四天 + 首尾 + 日均最高/最低日，足以让模型引用具体日期。"""
    picked = {0, nrows - 1, nrows // 4, nrows // 2, 3 * nrows // 4}
    if daily_mean:
        picked.add(max(range(len(daily_mean)), key=lambda i: daily_mean[i]))
        picked.add(min(range(len(daily_mean)), key=lambda i: daily_mean[i]))
    return sorted(i for i in picked if 0 <= i < nrows)


def _add_table_facts(facts: Dict[str, Any], namespace: str, table: Dict[str, Any]) -> None:
    columns = table.get("columns") or {}
    matrix = table.get("matrix") or []
    matrix_headers = table.get("matrix_headers") or []
    row_labels = [str(x).strip() for x in (table.get("row_labels") or [])]
    facts.setdefault("_table_meta", {})[namespace] = {
        "rows": int(table.get("nrow") or 0),
        "columns": len(matrix_headers) if matrix_headers else len(columns),
        "headers": list(table.get("header") or [])[:20],
        "matrix": bool(matrix),
    }

    # 所有数值列都有统计；窄表直接暴露完整序列。
    for col, values in columns.items():
        key = f"{namespace}/{col}"
        _add_stat(facts, key, values)
        if len(values) <= 600:
            _add_series(facts, f"{key}:series", values,
                        kind="column", axis="逐行序列（与表格行一一对应）", label=str(col))

    if not matrix or len(matrix_headers) < 12:
        return

    # 宽表：按列平均（一天的典型 144 格）、按行平均（全年每日均值）。
    slot_mean = _mean_columns(matrix)
    daily_mean = _mean_rows(matrix)
    _add_series(facts, f"{namespace}:slot_mean", slot_mean,
                kind="slot_profile", axis="日内时段谱（按时刻跨天平均，横轴是当天时刻）")
    _add_series(facts, f"{namespace}:daily_mean", daily_mean,
                kind="daily_series", axis="日序列（按天平均，横轴是日期/第几天）")
    # 方差不大的平均曲线会掩盖真实波动；同时提供逐时刻/逐日标准差。
    _add_series(facts, f"{namespace}:slot_std", _column_std(matrix),
                kind="slot_variability", axis="日内时段波动（同一时刻跨天的标准差）")
    _add_series(facts, f"{namespace}:daily_std", _row_std(matrix),
                kind="daily_variability", axis="逐日波动（同一天跨时段的标准差）")

    for col_index, header in enumerate(matrix_headers):
        values = [row[col_index] for row in matrix if col_index < len(row) and row[col_index] is not None]
        if not values:
            continue
        key = f"{namespace}/{header}"
        _add_stat(facts, key, values)
        # 单列（某个时刻跨天）序列可供需要时作图。
        if len(values) <= 600:
            _add_series(facts, f"{key}:series", values,
                        kind="slot_column", axis=f"逐日序列（固定时刻 {header}）", label=str(header))

    # 单日时刻谱：给"具体日期"而非"全年平均"准备可引用的行序列。
    nrows = len(matrix)
    labels = row_labels if len(row_labels) == nrows else []
    facts.setdefault("_labels", {})[namespace] = labels
    facts["_table_meta"][namespace]["row_labels"] = [_short_row_label(x) for x in labels[:8]]
    facts["_table_meta"][namespace]["row_label_count"] = len(labels)
    if labels:
        facts["_table_meta"][namespace]["date_range"] = [
            _short_row_label(labels[0]), _short_row_label(labels[-1])
        ]
    for idx in _row_pick_indices(daily_mean, nrows):
        row = matrix[idx] if idx < len(matrix) else []
        if not row:
            continue
        label = labels[idx] if labels else f"第{idx + 1}行"
        key = _row_profile_key(namespace, label, idx)
        filled = _fill_missing(row)
        _add_series(facts, key, filled, kind="row_profile",
                    axis=f"单日时刻谱（具体日期/行：{_short_row_label(label)}，横轴是当天时刻）",
                    label=_short_row_label(label))
        facts.setdefault("_row_profiles", {}).setdefault(namespace, []).append({
            "key": key, "label": _short_row_label(label), "row": idx + 1,
            "daily_mean": daily_mean[idx] if idx < len(daily_mean) else None,
        })


def _find_series(facts: Dict[str, Any], key: str) -> Optional[List[float]]:
    value = (facts.get("_series") or {}).get(key)
    return value if isinstance(value, list) else None


def _add_derived_facts(facts: Dict[str, Any]) -> None:
    series = facts.setdefault("_series", {})
    meta = facts.setdefault("_series_meta", {})
    # 兼容附件 1 与附件 2/4 的 144 段平均谱比较。
    for col in ("小区负载", "光伏发电预测功率"):
        a = _find_series(facts, f"附件1/{col}:series")
        for att in ("附件2", "附件4"):
            b = _find_series(facts, f"{att}/{col}:slot_mean")
            if a and b and len(a) == len(b):
                mae = sum(abs(x - y) for x, y in zip(a, b)) / len(a)
                series[f"附件1_vs_{att}/{col}:mae"] = float(mae)
                meta[f"附件1_vs_{att}/{col}:mae"] = {
                    "kind": "derived", "axis": "单值（MAE）", "label": "平均绝对误差", "n": 1,
                }
    # 价格附件的全年日均曲线，名称明确，便于问题 4 使用。
    p4 = _find_series(facts, "附件4:daily_mean")
    if p4:
        series["附件4/日均电价:series"] = p4
        meta["附件4/日均电价:series"] = {
            "kind": "daily_series", "axis": "日序列（按天平均电价）", "label": "日均电价", "n": len(p4),
        }

    def add_net(key: str, load_key: str, pv_key: str, axis: str, kind: str) -> None:
        load = _find_series(facts, load_key)
        pv = _find_series(facts, pv_key)
        if not load or not pv:
            return
        n = min(len(load), len(pv))
        series[key] = [float(a) - float(b) for a, b in zip(load[:n], pv[:n])]
        meta[key] = {
            "kind": kind, "axis": axis,
            "label": "净负荷 = 负载 - 光伏", "n": n, "formula": "load - pv",
        }

    add_net("附件1/净负荷:series", "附件1/小区负载:series", "附件1/光伏发电预测功率:series",
            "逐行序列（144 段，净负荷 = 负载 - 光伏）", "derived")
    add_net("附件2/净负荷:slot_mean", "附件2/小区负载:slot_mean", "附件2/光伏发电实际功率:slot_mean",
            "日内时段谱（按时刻平均的净负荷）", "derived")
    add_net("附件2/净负荷:daily_mean", "附件2/小区负载:daily_mean", "附件2/光伏发电实际功率:daily_mean",
            "日序列（按天平均的净负荷）", "derived")


def compute_facts(problem: Dict[str, Any]) -> Dict[str, Any]:
    """从 scan_problem_dir 返回的题目字典构建可引用事实。"""
    facts: Dict[str, Any] = {
        "_notes": [],
        "_series": {},
        "_series_meta": {},
        "_stats": {},
        "_table_meta": {},
        "_catalog": [],
        "_labels": {},
        "_row_profiles": {},
    }
    attachments = problem.get("attachments") or []

    for att in attachments:
        raw_path = att.get("path")
        if not raw_path:
            facts["_notes"].append(f"{att.get('name', '未知附件')} 缺少本地路径")
            continue
        path = Path(raw_path)
        label = _attachment_label(str(att.get("name") or path.name), path)
        try:
            tables = _read_attachment_tables(path)
        except Exception as exc:  # noqa: BLE001
            facts["_notes"].append(f"{att.get('name', path.name)} 读取失败：{exc}")
            tables = []

        catalog_entry = {
            "name": str(att.get("name") or path.name),
            "path": str(path),
            "label": label,
            "suffix": path.suffix.lower(),
            "size": int(att.get("size") or (path.stat().st_size if path.exists() else 0)),
            "sheets": [],
        }
        for table in tables:
            catalog_entry["sheets"].append({
                "name": table.get("name", ""),
                "rows": int(table.get("nrow") or 0),
                "columns": len(table["header"]),
                "numeric": bool(table.get("columns") or table.get("matrix")),
                "observations": table["observations"],
            })
        facts["_catalog"].append(catalog_entry)

        sheet_count = len(tables)
        for table in tables:
            ns = _namespace(label, str(table.get("name") or ""), sheet_count)
            _add_table_facts(facts, ns, table)

    _add_derived_facts(facts)
    return facts


# ---------------------------------------------------------------------------
# Prompt 摘要与图表引用解析
# ---------------------------------------------------------------------------


def _fmt(value: Any) -> str:
    if isinstance(value, float):
        return f"{value:.6g}"
    return str(value)


def _series_tag(meta: Dict[str, Any], key: str) -> str:
    kind = str(meta.get("kind") or "")
    label = str(meta.get("label") or "")
    n = meta.get("n")
    axis = str(meta.get("axis") or "")
    names = {
        "slot_profile": "日内时刻谱",
        "daily_series": "日序列",
        "row_profile": "单日时刻谱",
        "slot_column": "逐日序列（固定时刻）",
        "slot_variability": "日内波动（标准差）",
        "daily_variability": "逐日波动（标准差）",
        "derived": "派生序列",
        "column": "逐行序列",
    }
    name = names.get(kind)
    if not name:
        if "slot_mean" in key:
            name, axis = "日内时刻谱", "横轴=当天时刻"
        elif "daily_mean" in key:
            name, axis = "日序列", "横轴=日期/第几天"
        elif key.endswith(":row"):
            name = "单日时刻谱"
        else:
            name = "序列"
    bits = [name]
    if label and kind in {"row_profile", "slot_column", "derived"}:
        bits.append(label)
    if isinstance(n, int) and n > 1:
        bits.append(f"{n} 点")
    if axis and axis not in name:
        bits.append(axis)
    return "｜".join(bits)


def summarize(facts: Dict[str, Any], max_series_points: int = 12) -> str:
    series = facts.get("_series") or {}
    stats = facts.get("_stats") or {}
    meta = facts.get("_series_meta") or {}
    catalog = facts.get("_catalog") or []
    lines: List[str] = []
    if catalog:
        lines.append("### 已读取附件（路径已由程序校验）")
        for item in catalog:
            sheets = item.get("sheets") or []
            shape = ", ".join(
                f"{s.get('name', '')} {s.get('rows', 0)}×{s.get('columns', 0)}"
                for s in sheets
            ) or "无可解析数值表"
            lines.append(f"- `{item.get('label')}` ← `{item.get('name')}`：{shape}")
            for sheet in sheets:
                observed = sheet.get("observations", {})
                if not observed:
                    continue
                lines.append(f"  - `{sheet['name']}` 首列之外有效值格数 {observed['filled_after_first_column']}")
                for column, summary in observed["numeric_columns"].items():
                    lines.append(
                        f"    - `{column}` {summary['count']} 点，首末 {summary['first']} / {summary['last']}，"
                        f"最小 {summary['min']}（第 {summary['min_row']} 行），"
                        f"最大 {summary['max']}（第 {summary['max_row']} 行），"
                        f"升/降/平 {summary['increases']}/{summary['decreases']}/{summary['ties']}，"
                        f"等间隔差 {summary['step']}，前几值 {summary['examples']}"
                    )
    if not series and not stats:
        lines.append("\n（无可用数值附件；图表只能使用题面中的短序列。）")
        return "\n".join(lines)

    lines.append("\n### 维度约定（绑定滑杆/图表前必读）")
    lines.append("- **日内时刻谱**（键含 `:slot_mean`）：144 段，横轴是当天 00:00–24:00，只能绑定「时段」滑杆；")
    lines.append("- **日序列**（键含 `:daily_mean`）：按天排列，横轴是日期/第几天，只能绑定「天」滑杆；")
    lines.append("- **单日时刻谱**（键以 `:row` 结尾）：某一具体日期的 144 段，横轴是当天时刻，不能当全年日序列；")
    lines.append("- 同一张图的滑杆长度必须等于该图序列长度；不要用「第几天」滑杆去拖「144 段」曲线。")
    lines.append("- 平均曲线只适合概览。每个问题档至少引用一条**具体日期**（`:row`）或**具体条件**下的序列，"
                 "并在标题/图注里写出日期或时段。")

    table_meta = facts.get("_table_meta") or {}
    for namespace, info in table_meta.items():
        labels = facts.get("_labels", {}).get(namespace) or []
        if labels:
            lines.append(
                f"- `{namespace}` 行标签范围：{_short_row_label(labels[0])} … {_short_row_label(labels[-1])}"
                f"（共 {len(labels)} 行，可按行取 `:row` 单日序列）"
            )

    lines.append("\n### 可引用的真实序列（chart 的 series.d 使用 {\"from\":\"facts:键\"}）")
    grouped: Dict[str, List[str]] = {}
    for key in sorted(series):
        if key.endswith((":min", ":max", ":mean", ":median", ":p10", ":p90", ":std")):
            continue
        group = key.split(":", 1)[0].split("/", 1)[0]
        grouped.setdefault(group, []).append(key)

    def sort_key(key: str):
        kind = str((meta.get(key) or {}).get("kind") or "")
        priority = {
            "slot_profile": 0, "daily_series": 1, "row_profile": 2,
            "slot_column": 3, "derived": 4, "slot_variability": 5,
            "daily_variability": 6,
        }.get(kind, 7)
        return (priority, key)

    for group, keys in grouped.items():
        lines.append(f"\n#### {group}")
        keys = sorted(keys, key=sort_key)
        rows = facts.get("_row_profiles", {}).get(group) or []
        if rows:
            examples = "；".join(
                f"{item.get('label') or ('第%d行' % (int(item.get('row') or 1)))} → `facts:{item.get('key')}`"
                for item in rows[:4]
            )
            lines.append(f"- 具体日期/行示例：{examples}")
        shown = 0
        row_shown = 0
        for key in keys[:20]:
            value = series[key]
            kind = str((meta.get(key) or {}).get("kind") or "")
            if kind == "row_profile":
                row_shown += 1
                if row_shown > 4:
                    continue
            tag = _series_tag(meta.get(key) or {}, key)
            if isinstance(value, list):
                head = ", ".join(_fmt(v) for v in value[:max_series_points])
                lines.append(
                    f"- `facts:{key}` ［{tag}］：长度 {len(value)}；前 {min(len(value), max_series_points)} 项 "
                    f"{head}{' …' if len(value) > max_series_points else ''}"
                )
            else:
                lines.append(f"- `facts:{key}` ［{tag}］ = {_fmt(value)}")
            shown += 1
            if shown >= 10:
                break

    lines.append("\n### 派生序列写法（按模型公式从真实数据计算，无需运行求解器）")
    lines.append("- 只引用上文已登记的本题序列。算式、系数和单位换算依据本题模型和数据口径填写。")
    lines.append("- 支持 `add` / `sub` / `mul` / `div` / `scale` / `offset` / `cumsum` / `diff` / `abs`。"
                 "派生结果须在图注注明公式及证据范围。")

    lines.append("\n### 关键统计（可直接写进说明）")
    for key, stat in sorted(stats.items()):
        if ":" in key:
            continue
        lines.append(
            f"- `{key}`：min={_fmt(stat['min'])} p10={_fmt(stat.get('p10', stat['min']))} "
            f"median={_fmt(stat.get('median', stat['mean']))} mean={_fmt(stat['mean'])} "
            f"p90={_fmt(stat.get('p90', stat['max']))} max={_fmt(stat['max'])} "
            f"std={_fmt(stat['std'])} n={stat['n']}"
        )
        if len(lines) >= 110:
            break
    notes = facts.get("_notes") or []
    if notes:
        lines.append("\n### 数据读取备注")
        lines.extend(f"- {note}" for note in notes[:12])
    return "\n".join(lines)


def resolve_fact_ref(facts: Dict[str, Any], ref: str) -> Any:
    if not ref or not isinstance(ref, str) or not ref.startswith("facts:"):
        return None
    return (facts.get("_series") or {}).get(ref[len("facts:"):])


def _expr_label(node: Any) -> str:
    if isinstance(node, dict):
        if isinstance(node.get("from"), str):
            return node["from"][len("facts:"):] if node["from"].startswith("facts:") else node["from"]
        op = str(node.get("op") or "").strip()
        if op:
            return f"{op}({_expr_label(node.get('a'))}, {_expr_label(node.get('b'))})"
    if isinstance(node, (int, float)):
        return _fmt(node)
    if isinstance(node, list):
        return "内联数组"
    return "?"


def _eval_series_expr(facts: Dict[str, Any], node: Any, notes: List[str], depth: int = 0) -> Any:
    """解析 {from:...} 与声明式算术（op），返回数值/数值数组。"""
    if depth > 8:
        notes.append("派生序列嵌套过深，已忽略")
        return None
    if isinstance(node, bool) or node is None:
        return None
    if isinstance(node, (int, float)):
        return float(node)
    if isinstance(node, list):
        return [float(v) for v in node if isinstance(v, (int, float)) and math.isfinite(float(v))]
    if isinstance(node, str):
        return resolve_fact_ref(facts, node) if node.startswith("facts:") else None
    if not isinstance(node, dict):
        return None
    if isinstance(node.get("from"), str):
        resolved = resolve_fact_ref(facts, node["from"])
        if resolved is None:
            notes.append(f"未解析图表数据引用：{node['from']}")
            return None
        value = resolved
    else:
        op = str(node.get("op") or "").strip().lower()
        if not op:
            return None
        a = _eval_series_expr(facts, node.get("a"), notes, depth + 1)
        b = _eval_series_expr(facts, node.get("b"), notes, depth + 1)
        if op == "neg":
            value = _map_series(a, lambda x: -x)
        elif op == "abs":
            value = _map_series(a, abs)
        elif op in {"add", "sub", "mul", "div", "min", "max"}:
            value = _zip_series(a, b, op, notes)
        elif op in {"scale", "offset"}:
            factor = b if isinstance(b, (int, float)) else (node.get("factor") if isinstance(node.get("factor"), (int, float)) else node.get("b"))
            if not isinstance(factor, (int, float)):
                notes.append(f"派生序列 {op} 缺少数值系数：{_expr_label(node)}")
                return None
            if op == "scale":
                value = _map_series(a, lambda x: x * float(factor))
            else:
                value = _map_series(a, lambda x: x + float(factor))
        elif op == "cumsum":
            start = node.get("start", 0.0)
            total = float(start) if isinstance(start, (int, float)) else 0.0
            value = []
            for x in (a or []):
                total += float(x)
                value.append(total)
        elif op == "diff":
            base = a or []
            value = [0.0] + [float(base[i]) - float(base[i - 1]) for i in range(1, len(base))]
        else:
            notes.append(f"不支持的派生运算：{op}")
            return None
    if isinstance(value, list):
        lo = node.get("clampMin") if isinstance(node, dict) else None
        hi = node.get("clampMax") if isinstance(node, dict) else None
        if isinstance(lo, (int, float)):
            value = [max(float(lo), float(x)) for x in value]
        if isinstance(hi, (int, float)):
            value = [min(float(hi), float(x)) for x in value]
    return value


def _map_series(value: Any, fn) -> Any:
    if isinstance(value, list):
        return [float(fn(x)) for x in value]
    if isinstance(value, (int, float)):
        return float(fn(value))
    return None


def _zip_series(a: Any, b: Any, op: str, notes: List[str]) -> Any:
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        pairs = [(float(a), float(b))]
        scalar_out = True
    elif isinstance(a, list) and isinstance(b, list):
        if len(a) != len(b):
            notes.append(f"派生序列长度不一致（{len(a)} vs {len(b)}），已按较短长度截断：{op}")
        pairs = list(zip(a, b))
        scalar_out = False
    elif isinstance(a, list) and isinstance(b, (int, float)):
        pairs = [(float(x), float(b)) for x in a]
        scalar_out = False
    elif isinstance(b, list) and isinstance(a, (int, float)):
        pairs = [(float(a), float(x)) for x in b]
        scalar_out = False
    else:
        return None

    def apply(pair):
        x, y = pair
        if op == "add":
            return x + y
        if op == "sub":
            return x - y
        if op == "mul":
            return x * y
        if op == "div":
            return x / y if y else 0.0
        if op == "min":
            return min(x, y)
        return max(x, y)

    out = [float(apply(p)) for p in pairs]
    return out[0] if scalar_out else out


def resolve_chart_data(facts: Dict[str, Any], deck: Dict[str, Any]) -> None:
    """就地解析 chart series.d 里的 {from:"facts:..."} 与 {op:...}，并记录来源。"""
    notes = facts.setdefault("_notes", [])

    def walk(value: Any, key_name: str = "") -> Any:
        if isinstance(value, dict):
            if value.get("type") == "evidence":
                from evidence_chart import resolve_evidence_chart
                return resolve_evidence_chart(value, facts)
            if key_name == "d" and (isinstance(value.get("from"), str) or value.get("op")):
                resolved = _eval_series_expr(facts, value, notes)
                if resolved is None:
                    notes.append(f"未解析图表数据表达式：{_expr_label(value)}")
                    return []
                return resolved
            # chart series: 保留可追溯来源，供验收检查“平均数据是否被滥用”。
            data = value.get("d")
            if isinstance(data, dict) and ("name" in value or "c" in value):
                src = _expr_label(data)
                if src and not value.get("source"):
                    value["source"] = src
            for key in list(value.keys()):
                value[key] = walk(value[key], key)
            return value
        if isinstance(value, list):
            return [walk(item, key_name) for item in value]
        return value

    walk(deck)
