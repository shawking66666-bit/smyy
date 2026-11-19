# -*- coding: utf-8 -*-
"""D 题共享核心：参数装载、附件读取、占用格与冲突判定、模板写出。

本模块只放与具体小问无关的公共动作；四个小问脚本各自负责建模与求解。
"""
from __future__ import annotations

import json
import os
import re
from pathlib import Path

from .validate import (ValidationError, fail, require_columns, require_finite,
                       require_nonnegative, require_range, require_unique)

PACKAGE_ROOT = Path(__file__).resolve().parents[2]
PARAMS_PATH = PACKAGE_ROOT / "config" / "params.json"
CONTRACT_PATH = PACKAGE_ROOT / "quality_contract.json"

INTERVAL_RE = re.compile(r"^\s*\[\s*(-?\d+)\s*,\s*(-?\d+)\s*\)\s*$")

RESULT_FILES = {
    "q01": "result1.xlsx",
    "q02": "result2.xlsx",
    "q03": "result3.xlsx",
    "q04": "result4.xlsx",
}

VALIDATION_LOG_NAME = "运行校验报告.json"

PLAN_COLUMNS = ["用频装备编号", "频段区间", "时间区间", "间隔时长", "使用次数"]


# ------------------------------------------------------------------ 路径

def workspace_root() -> Path:
    env = os.environ.get("SMYY_WORKSPACE")
    return Path(env).resolve() if env else PACKAGE_ROOT


def data_dir() -> Path:
    return workspace_root() / "data"


def output_dir() -> Path:
    return workspace_root() / "output"


def log_dir(question_id: str) -> Path:
    return output_dir() / "logs" / question_id


# ------------------------------------------------------------------ 参数与契约

def load_params() -> dict:
    if not PARAMS_PATH.is_file():
        fail(f"缺少配置文件 {PARAMS_PATH}")
    params = json.loads(PARAMS_PATH.read_text(encoding="utf-8"))
    required = ["freq_bands", "freq_shift_limit", "time_shift_limit",
                "priority_weight", "solver", "time_horizon_expected"]
    missing = [k for k in required if k not in params]
    if missing:
        fail(f"config/params.json 缺少字段 {missing}；不得用默认值兜底")
    return params


def load_contract() -> dict:
    if not CONTRACT_PATH.is_file():
        fail(f"缺少质量台账 {CONTRACT_PATH}")
    return json.loads(CONTRACT_PATH.read_text(encoding="utf-8"))


# ------------------------------------------------------------------ 附件读取

def find_attachment() -> Path:
    root = data_dir()
    if not root.is_dir():
        fail(f"找不到数据目录 {root}；请把 附件1.xlsx 放到工作区 data/ 下")
    names = ["附件1.xlsx", "附件1.xls", "attachment1.xlsx"]
    for name in names:
        cand = root / name
        if cand.is_file():
            return cand
    for pattern in ("*附件1*.xlsx", "*附件1*.xls", "*attachment1*.xlsx"):
        hits = sorted(root.glob(pattern))
        if hits:
            return hits[0]
    others = [p for p in sorted(root.glob("*.xlsx"))
              if not re.search(r"result\s*[1-4]", p.name, re.I)]
    if len(others) == 1:
        return others[0]
    fail(f"在 {root} 下无法唯一确定附件1（候选：{[p.name for p in others]}）；"
         "请把用频计划文件命名为 附件1.xlsx")


def parse_interval(text, field: str = "区间"):
    match = INTERVAL_RE.match(str(text))
    if not match:
        fail(f"{field}: 无法解析半开区间 {text!r}；期望形如 [80,90)")
    lo, hi = int(match.group(1)), int(match.group(2))
    if hi <= lo:
        fail(f"{field}: 区间 {text!r} 的上端点不大于下端点")
    return lo, hi


def format_interval(lo: int, hi: int) -> str:
    """Render a half-open interval exactly in the 附件1 style ``[a,b)``."""
    return f"[{int(lo)},{int(hi)})"


def load_plans(path: Path | None = None) -> list[dict]:
    """Read 附件1 into plan records; columns are checked verbatim."""
    from openpyxl import load_workbook

    src = Path(path) if path else find_attachment()
    book = load_workbook(src, data_only=True, read_only=True)
    sheet = book[book.sheetnames[0]]
    rows = list(sheet.iter_rows(values_only=True))
    book.close()
    if not rows:
        fail(f"{src.name}: 工作表为空")
    header = ["" if v is None else str(v).strip() for v in rows[0]]
    idx = {}
    for name in PLAN_COLUMNS:
        if name not in header:
            fail(f"{src.name}: 表头缺少列 {name!r}；实际表头 = {header}")
        idx[name] = header.index(name)

    records = []
    for line_no, row in enumerate(rows[1:], start=2):
        if row is None or all(v is None or str(v).strip() == "" for v in row):
            continue
        pid = str(row[idx["用频装备编号"]]).strip()
        if not pid:
            fail(f"{src.name}: 第 {line_no} 行缺少用频装备编号")
        b_lo, b_hi = parse_interval(row[idx["频段区间"]], f"第 {line_no} 行频段区间")
        t_lo, t_hi = parse_interval(row[idx["时间区间"]], f"第 {line_no} 行时间区间")
        records.append({
            "pid": pid,
            "cls": pid[0].upper(),
            "b": b_lo,
            "w": b_hi - b_lo,
            "tau": t_lo,
            "d": t_hi - t_lo,
            "g": int(row[idx["间隔时长"]]),
            "n": int(row[idx["使用次数"]]),
        })
    require_columns(records, ["pid", "cls", "b", "w", "tau", "d", "g", "n"],
                    name=f"{src.name} 主体")
    require_unique(records, "pid", name=src.name)
    require_finite(records, ["b", "w", "tau", "d", "g", "n"], name=src.name)
    require_range(records, "w", lo=1, name=src.name)
    require_range(records, "d", lo=1, name=src.name)
    require_range(records, "n", lo=1, name=src.name)
    require_nonnegative(records, ["b", "tau", "g"], name=src.name)
    return records


# ------------------------------------------------------------------ 计划几何

def plan_span(plan: dict, gap_delta: int = 0) -> int:
    """Span from the first use start to the last use end."""
    period = plan["d"] + plan["g"] + gap_delta
    return (plan["n"] - 1) * period + plan["d"]


def use_intervals(plan: dict, time_shift: int = 0, gap_delta: int = 0):
    """Yield (start, end) of every use of a plan (half-open intervals)."""
    period = plan["d"] + plan["g"] + gap_delta
    start0 = plan["tau"] + time_shift
    for k in range(plan["n"]):
        start = start0 + k * period
        yield start, start + plan["d"]


def plan_end(plan: dict, time_shift: int = 0, gap_delta: int = 0) -> int:
    return plan["tau"] + time_shift + plan_span(plan, gap_delta)


def time_horizon(plans: list[dict]) -> int:
    """Occupied envelope end over all plans (confirmed q03 horizon)."""
    return max(plan_end(p) for p in plans)


def option_cells(plan: dict, band_shift: int = 0, time_shift: int = 0,
                 gap_delta: int = 0):
    """Cells (band, time) occupied by one configuration of a plan."""
    band_lo = plan["b"] + band_shift
    cells = []
    for start, end in use_intervals(plan, time_shift, gap_delta):
        for t in range(start, end):
            for f in range(band_lo, band_lo + plan["w"]):
                cells.append((f, t))
    return cells


def occupancy_cells(plans: list[dict]) -> set:
    """Cell set of a plan list (unshifted)."""
    used = set()
    for plan in plans:
        used.update(option_cells(plan))
    return used


# ------------------------------------------------------------------ 冲突检测

def pairs_from_cells(cells_by_plan: dict) -> set:
    """Merge cell sharing into plan-level conflict pairs."""
    owners = {}
    for pid, cells in cells_by_plan.items():
        for cell in cells:
            owners.setdefault(cell, []).append(pid)
    pairs = set()
    for cell, who in owners.items():
        if len(who) < 2:
            continue
        who = sorted(set(who))
        for i in range(len(who)):
            for j in range(i + 1, len(who)):
                pairs.add((who[i], who[j]))
    return pairs


def conflict_pairs_grid(plans: list[dict]) -> set:
    """Implementation A: discrete cell occupancy, then plan-level merge."""
    cells_by_plan = {p["pid"]: option_cells(p) for p in plans}
    return pairs_from_cells(cells_by_plan)


def conflict_pairs_scanline(plans: list[dict]) -> set:
    """Implementation B (independent cross-check): analytic interval test.

    No cell grid at all: prune by the frequency interval, then test the
    arithmetic use sequences pairwise with a two-pointer sweep.
    """
    order = sorted(plans, key=lambda p: p["b"])
    pairs = set()
    for i in range(len(order)):
        pi = order[i]
        bi_lo, bi_hi = pi["b"], pi["b"] + pi["w"]
        for j in range(i + 1, len(order)):
            pj = order[j]
            if pj["b"] >= bi_hi:
                break
            if pj["b"] + pj["w"] <= bi_lo:
                continue
            if _has_time_overlap(pi, pj):
                pid_a, pid_b = sorted((pi["pid"], pj["pid"]))
                pairs.add((pid_a, pid_b))
    return pairs


def _has_time_overlap(pi: dict, pj: dict) -> bool:
    left = sorted(use_intervals(pi))
    right = sorted(use_intervals(pj))
    a = b = 0
    while a < len(left) and b < len(right):
        s1, e1 = left[a]
        s2, e2 = right[b]
        if s1 < e2 and s2 < e1:
            return True
        if e1 <= s2:
            a += 1
        else:
            b += 1
    return False


def conflict_degrees(pairs: set) -> dict:
    degree = {}
    for a, b in pairs:
        degree[a] = degree.get(a, 0) + 1
        degree[b] = degree.get(b, 0) + 1
    return degree


def class_combo(pid_a: str, pid_b: str) -> str:
    return "".join(sorted((pid_a[0].upper(), pid_b[0].upper())))


# ------------------------------------------------------------------ 结果写出

def find_template(question_id: str) -> Path | None:
    root = data_dir()
    names = [f"result{question_id[-1]}.xlsx"]
    for sub in ("templates", "", "template", "模板"):
        base = root / sub if sub else root
        if not base.is_dir():
            continue
        for name in names:
            cand = base / name
            if cand.is_file():
                return cand
        hits = sorted(base.glob(f"*result{question_id[-1]}*.xlsx"))
        if hits:
            return hits[0]
    return None


def template_header(question_id: str, contract: dict) -> list:
    headers = contract.get("template_headers") or {}
    header = headers.get(question_id)
    if not header:
        fail(f"质量台账缺少 template_headers.{question_id}，无法核对表头")
    return list(header)


def write_result(question_id: str, rows: list[list], contract: dict) -> Path:
    """Fill a copy of the result template, keeping its header verbatim."""
    from openpyxl import Workbook, load_workbook

    expected_header = template_header(question_id, contract)
    template = find_template(question_id)
    target = output_dir() / RESULT_FILES[question_id]
    target.parent.mkdir(parents=True, exist_ok=True)

    if template is not None:
        book = load_workbook(template)
        sheet = book[book.sheetnames[0]]
        got = [sheet.cell(row=1, column=c + 1).value for c in range(len(expected_header))]
        got = ["" if v is None else str(v) for v in got]
        if got != [str(h) for h in expected_header]:
            fail(f"{template.name} 的表头 {got} 与台账声明 {expected_header} 不一致")
        for r, row in enumerate(rows, start=2):
            for c, value in enumerate(row, start=1):
                if value is not None:
                    sheet.cell(row=r, column=c, value=value)
    else:
        book = Workbook()
        sheet = book.active
        sheet.title = "Sheet1"
        for c, name in enumerate(expected_header, start=1):
            sheet.cell(row=1, column=c, value=name)
        for r, row in enumerate(rows, start=2):
            for c, value in enumerate(row, start=1):
                if value is not None:
                    sheet.cell(row=r, column=c, value=value)
    book.save(target)
    book.close()
    return target


def read_result_rows(question_id: str) -> list[list]:
    """Read back a previously written result table (cross-question input)."""
    from openpyxl import load_workbook

    path = output_dir() / RESULT_FILES[question_id]
    if not path.is_file():
        fail(f"缺少上游结果 {path}；请先运行对应的小问脚本")
    book = load_workbook(path, data_only=True)
    sheet = book[book.sheetnames[0]]
    rows = [list(r) for r in sheet.iter_rows(values_only=True)]
    book.close()
    return rows


def write_validation_report(question_id: str, payload: dict) -> Path:
    target = log_dir(question_id) / VALIDATION_LOG_NAME
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return target


def banner(question_id: str, title: str) -> None:
    print(f"[{question_id}] {title}")
