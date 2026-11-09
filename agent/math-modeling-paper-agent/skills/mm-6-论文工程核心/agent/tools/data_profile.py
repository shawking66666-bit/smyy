"""附件数据画像。

不依赖 pandas：xlsx 使用 openpyxl，csv 使用标准库，json 递归统计。
输出每个 sheet 的行列、字段类型、缺失率、数值统计、类别分布、样例与重复行，
以及论文写作所需的 data_dictionary.csv。
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import re
import sys
from datetime import date, datetime
from pathlib import Path
from statistics import mean, median, pstdev
from typing import Any

from agent.runtime.artifacts import atomic_write_json, atomic_write_text, sha256_file, now_iso
from agent.runtime.errors import ToolError

_NUM_RE = re.compile(r"^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:[eE][+-]?\d+)?$")
_DATE_RE = re.compile(r"^\d{4}[-/年]\d{1,2}[-/月]\d{1,2}日?$")


def _to_number(value: Any) -> float | None:
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, (int, float)):
        if isinstance(value, float) and (math.isnan(value) or math.isinf(value)):
            return None
        return float(value)
    if isinstance(value, str):
        text = value.strip().replace(",", "")
        if _NUM_RE.match(text):
            try:
                return float(text)
            except ValueError:
                return None
    return None


def _is_date(value: Any) -> bool:
    if isinstance(value, (datetime, date)):
        return True
    return isinstance(value, str) and bool(_DATE_RE.match(value.strip()))


def _cell_text(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value)


def _stats(values: list[Any]) -> dict:
    numbers = [n for n in (_to_number(v) for v in values) if n is not None]
    non_empty = [v for v in values if v not in (None, "")]
    dates = sum(1 for v in non_empty if _is_date(v))
    result = {
        "non_empty": len(non_empty),
        "missing": len(values) - len(non_empty),
        "missing_rate": round((len(values) - len(non_empty)) / len(values), 4) if values else 0.0,
        "unique": len({_cell_text(v) for v in non_empty}),
        "numeric_count": len(numbers),
        "date_count": dates,
    }
    if numbers:
        result.update({
            "min": round(min(numbers), 6),
            "max": round(max(numbers), 6),
            "mean": round(mean(numbers), 6),
            "median": round(median(numbers), 6),
            "std": round(pstdev(numbers), 6) if len(numbers) > 1 else 0.0,
            "sum": round(sum(numbers), 6),
            "zeros": sum(1 for n in numbers if n == 0),
            "negatives": sum(1 for n in numbers if n < 0),
        })
    return result


def _infer_type(values: list[Any]) -> str:
    non_empty = [v for v in values if v not in (None, "")]
    if not non_empty:
        return "empty"
    numbers = sum(1 for v in non_empty if _to_number(v) is not None)
    dates = sum(1 for v in non_empty if _is_date(v))
    if numbers == len(non_empty):
        return "number"
    if dates == len(non_empty):
        return "date"
    if numbers / len(non_empty) >= 0.8:
        return "number-mixed"
    return "text"


def _top_values(values: list[Any], limit: int = 5) -> list[dict]:
    counts: dict[str, int] = {}
    for value in values:
        if value in (None, ""):
            continue
        key = _cell_text(value)
        counts[key] = counts.get(key, 0) + 1
    ordered = sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))[:limit]
    return [{"value": k, "count": v} for k, v in ordered]


def _trim_rows(rows: list[list[Any]]) -> list[list[Any]]:
    while rows and all(v in (None, "") for v in rows[-1]):
        rows.pop()
    return rows


def _table_from_rows(name: str, rows: list[list[Any]], source: str, max_rows: int, meta: dict | None = None) -> dict:
    rows = _trim_rows([list(r) for r in rows])
    total_rows = len(rows)
    truncated = total_rows > max_rows
    rows = rows[:max_rows]
    if not rows:
        return {"name": name, "source": source, "rows": 0, "cols": 0, "empty": True}

    header_index = 0
    for idx, row in enumerate(rows[:10]):
        if sum(1 for v in row if v not in (None, "")) >= 2:
            header_index = idx
            break
    header = rows[header_index]
    width = max(len(r) for r in rows)
    headers = []
    for idx in range(width):
        raw = header[idx] if idx < len(header) else None
        text = _cell_text(raw).strip()
        headers.append(text or f"col_{idx + 1}")
    headers = _dedupe(headers)

    data_rows = rows[header_index + 1:]
    columns = []
    col_values = {i: [] for i in range(width)}
    for row in data_rows:
        for i in range(width):
            col_values[i].append(row[i] if i < len(row) else None)
    for i in range(width):
        values = col_values[i]
        stats = _stats(values)
        columns.append({
            "column": headers[i],
            "position": i + 1,
            "inferred_type": _infer_type(values),
            "non_empty": stats["non_empty"],
            "missing_rate": stats["missing_rate"],
            "unique": stats["unique"],
            "numeric": stats,
            "top_values": _top_values(values) if stats["unique"] <= 50 else [],
            "sample": [_cell_text(v) for v in values[:5]],
        })

    duplicate_rows = 0
    seen = set()
    for row in data_rows:
        key = tuple(_cell_text(v) for v in row)
        if key in seen:
            duplicate_rows += 1
        else:
            seen.add(key)

    result = {
        "name": name,
        "source": source,
        "rows": len(data_rows),
        "cols": width,
        "total_rows_before_header": total_rows,
        "truncated": truncated,
        "header_row": header_index + 1,
        "headers": headers,
        "columns": columns,
        "duplicate_rows": duplicate_rows,
        "sample_rows": [
            {headers[i]: _cell_text(row[i]) if i < len(row) else "" for i in range(width)}
            for row in data_rows[:5]
        ],
    }
    if meta:
        result.update(meta)
    return result


def _dedupe(headers: list[str]) -> list[str]:
    seen: dict[str, int] = {}
    result = []
    for header in headers:
        if header not in seen:
            seen[header] = 1
            result.append(header)
        else:
            seen[header] += 1
            result.append(f"{header}_{seen[header]}")
    return result


def profile_xlsx(path: Path, max_rows: int) -> dict:
    try:
        import openpyxl
    except ImportError as exc:
        raise ToolError("缺少 openpyxl，无法解析 xlsx") from exc

    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    sheets = []
    for sheet in workbook.worksheets:
        rows = []
        for row in sheet.iter_rows(values_only=True):
            rows.append(list(row))
        sheets.append(_table_from_rows(sheet.title, rows, path.name, max_rows, {"sheet": sheet.title}))
    workbook.close()
    return {"kind": "xlsx", "sheets": sheets}


def profile_csv(path: Path, max_rows: int) -> dict:
    rows: list[list[Any]] = []
    encodings = ["utf-8-sig", "gb18030", "utf-8"]
    last_error = None
    for encoding in encodings:
        try:
            with path.open("r", encoding=encoding, newline="") as fh:
                sample = fh.read(4096)
                fh.seek(0)
                try:
                    dialect = csv.Sniffer().sniff(sample, delimiters=",;\t|")
                except csv.Error:
                    dialect = csv.excel
                reader = csv.reader(fh, dialect)
                for idx, row in enumerate(reader):
                    if idx > max_rows + 10:
                        break
                    rows.append(list(row))
            return {"kind": "csv", "sheets": [_table_from_rows(path.name, rows, path.name, max_rows)]}
        except UnicodeDecodeError as exc:
            last_error = exc
            rows = []
    raise ToolError(f"CSV 解码失败: {last_error}")


def _json_summary(value: Any, depth: int = 0) -> dict:
    if depth > 4:
        return {"type": "truncated"}
    if isinstance(value, dict):
        return {
            "type": "object",
            "keys": list(value.keys())[:30],
            "length": len(value),
            "children": {k: _json_summary(v, depth + 1) for k, v in list(value.items())[:10]},
        }
    if isinstance(value, list):
        numbers = [n for n in (_to_number(v) for v in value) if n is not None]
        return {
            "type": "array",
            "length": len(value),
            "item_types": sorted({type(v).__name__ for v in value[:200]}),
            "numeric_stats": _stats(value) if numbers else None,
            "sample": [_json_summary(v, depth + 1) for v in value[:3]],
        }
    return {"type": type(value).__name__, "value": value if isinstance(value, (int, float, str, bool)) else None}


def profile_json(path: Path) -> dict:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ToolError(f"JSON 解析失败: {exc}") from exc
    return {"kind": "json", "summary": _json_summary(data)}


def profile_file(path: str | Path, max_rows: int = 100000) -> dict:
    path = Path(path).resolve()
    if not path.exists():
        raise ToolError(f"附件不存在: {path}")
    suffix = path.suffix.lower()
    if suffix in (".xlsx", ".xlsm"):
        result = profile_xlsx(path, max_rows)
    elif suffix == ".csv":
        result = profile_csv(path, max_rows)
    elif suffix == ".json":
        result = profile_json(path)
    else:
        raise ToolError(f"不支持的附件类型: {suffix}（支持 xlsx/xlsm/csv/json）")
    result.update({
        "path": path.as_posix(),
        "name": path.name,
        "bytes": path.stat().st_size,
        "sha256": sha256_file(path),
    })
    return result


def write_data_dictionary(profile: dict, out_csv: str | Path) -> Path:
    rows = []
    for file_info in profile["files"]:
        for sheet in file_info.get("sheets", []):
            for col in sheet.get("columns", []):
                numeric = col.get("numeric", {})
                rows.append({
                    "file": file_info["name"],
                    "sheet": sheet["name"],
                    "column": col["column"],
                    "position": col["position"],
                    "inferred_type": col["inferred_type"],
                    "non_empty": col["non_empty"],
                    "missing_rate": col["missing_rate"],
                    "unique": col["unique"],
                    "min": numeric.get("min", ""),
                    "max": numeric.get("max", ""),
                    "mean": numeric.get("mean", ""),
                    "sum": numeric.get("sum", ""),
                    "zeros": numeric.get("zeros", ""),
                    "sample": " | ".join(col.get("sample", [])[:3]),
                    "note": "已截断" if sheet.get("truncated") else "",
                })
    out_csv = Path(out_csv)
    out_csv.parent.mkdir(parents=True, exist_ok=True)
    fieldnames = list(rows[0].keys()) if rows else [
        "file", "sheet", "column", "position", "inferred_type", "non_empty",
        "missing_rate", "unique", "min", "max", "mean", "sum", "zeros", "sample", "note",
    ]
    with out_csv.open("w", encoding="utf-8-sig", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(rows)
    return out_csv


def profile_attachments(paths: list[str | Path], out_json: str | Path, out_csv: str | Path, max_rows: int = 100000) -> dict:
    files = []
    errors = []
    for path in paths:
        try:
            files.append(profile_file(path, max_rows=max_rows))
        except ToolError as exc:
            errors.append({"path": str(path), "error": str(exc)})
    summary = {
        "schema_version": "1.0",
        "generated_at": now_iso(),
        "files": files,
        "errors": errors,
        "totals": {
            "files": len(files),
            "sheets": sum(len(f.get("sheets", [])) for f in files),
            "tables": sum(len(f.get("sheets", [])) for f in files),
            "rows": sum(s.get("rows", 0) for f in files for s in f.get("sheets", [])),
            "cells": sum(s.get("rows", 0) * s.get("cols", 0) for f in files for s in f.get("sheets", [])),
        },
    }
    atomic_write_json(out_json, summary)
    write_data_dictionary(summary, out_csv)
    return summary


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="附件数据画像")
    parser.add_argument("attachments", nargs="*", help="附件路径，可多个")
    parser.add_argument("--run", help="运行目录；提供后使用默认输出路径")
    parser.add_argument("--out-json", default=None)
    parser.add_argument("--out-csv", default=None)
    parser.add_argument("--max-rows", type=int, default=100000)
    parser.add_argument("--json", action="store_true", help="打印摘要 JSON")
    args = parser.parse_args(argv)

    paths = list(args.attachments)
    if args.run:
        run = Path(args.run).resolve()
        paths = paths or [
            str(p) for p in sorted((run / "inputs").glob("*")) if p.is_file()
        ] if (run / "inputs").exists() else paths
        out_json = Path(args.out_json) if args.out_json else run / "解析" / "attachments_profile.json"
        out_csv = Path(args.out_csv) if args.out_csv else run / "解析" / "data_dictionary.csv"
    else:
        if not paths:
            parser.error("需要至少一个附件路径，或使用 --run")
        out_json = Path(args.out_json) if args.out_json else Path("attachments_profile.json")
        out_csv = Path(args.out_csv) if args.out_csv else Path("data_dictionary.csv")

    try:
        summary = profile_attachments(paths, out_json, out_csv, max_rows=args.max_rows)
    except ToolError as exc:
        print(f"错误: {exc}", file=sys.stderr)
        return 2

    if args.json:
        print(json.dumps(summary["totals"], ensure_ascii=False, indent=2))
    else:
        print(f"已画像 {summary['totals']['files']} 个文件 / {summary['totals']['sheets']} 张表 / {summary['totals']['rows']} 行")
        for error in summary["errors"]:
            print(f"  跳过 {error['path']}: {error['error']}", file=sys.stderr)
        print(f"输出: {out_json} / {out_csv}")
    return 0 if not summary["errors"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
