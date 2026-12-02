"""按附件 5 模板填写 result*.xlsx。

只负责把已冻结的结果写入模板，不参与任何求解计算。
"""

from __future__ import annotations

import re
import shutil
import zipfile
from datetime import datetime
from pathlib import Path

import numpy as np
from openpyxl import load_workbook

import case_config as cfg

_FIXED_TIME = datetime(2025, 1, 1, 0, 0, 0)
_FIXED_ZIP_TIME = (2025, 1, 1, 0, 0, 0)


def _save_deterministic(wb, path: Path) -> None:
    """固定 Excel 内部时间戳与 zip 条目时间，使同一输入逐字节可复跑。"""
    wb.properties.created = _FIXED_TIME
    wb.properties.modified = _FIXED_TIME
    wb.save(path)
    with zipfile.ZipFile(path, "r") as zin:
        items = [(info, zin.read(info.filename)) for info in zin.infolist()]
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as zout:
        for info, data in items:
            if info.filename == "docProps/core.xml":
                data = re.sub(rb"(<dcterms:modified[^>]*>)[^<]*(</dcterms:modified>)",
                              rb"\g<1>2025-01-01T00:00:00Z\g<2>", data)
            entry = zipfile.ZipInfo(info.filename, date_time=_FIXED_ZIP_TIME)
            entry.compress_type = info.compress_type
            entry.external_attr = info.external_attr
            entry.internal_attr = info.internal_attr
            entry.create_system = info.create_system
            zout.writestr(entry, data)


def _copy_template(name: str, out_dir: Path) -> Path:
    target = Path(out_dir) / name
    shutil.copyfile(cfg.TEMPLATE_DIR / name, target)
    return target


def _clear_data(ws):
    if ws.max_row > 1:
        ws.delete_rows(2, ws.max_row - 1)


def write_result1(out_dir: Path, b: np.ndarray, c: np.ndarray, d: np.ndarray,
                  soc0: float, soc24: float) -> Path:
    path = _copy_template("result1.xlsx", out_dir)
    wb = load_workbook(path)
    ws = wb["计划购电量"]
    for t, val in enumerate(b):
        ws.cell(t + 2, 2, float(val))
    ws = wb["充放电量"]
    cb = np.asarray(c).reshape(6, 24).sum(axis=1)
    db = np.asarray(d).reshape(6, 24).sum(axis=1)
    time_labels = ["0:00-4:00", "4:00-8:00", "8:00-12:00",
                   "12:00-16:00", "16:00-20:00", "20:00-24:00"]
    for k in range(6):
        ws.cell(k + 2, 2, float(cb[k]))
        ws.cell(k + 2, 3, float(db[k]))
    ws.cell(2, 5, float(soc0))
    ws.cell(3, 5, float(soc24))
    _save_deterministic(wb, path)
    return path


def write_daily_result(
    out_dir: Path,
    template_name: str,
    dates: list,
    plan: np.ndarray,
    daily: list[dict],
    emergency: dict,
    *,
    adjust: np.ndarray | None = None,
) -> Path:
    """写入 result2/3/4-2/4-3。

    plan/adjust 形状为 (n_days, 144)；daily 为逐日汇总字典列表；
    emergency 为 {date: [(start, end, kwh), ...]}。
    """
    path = _copy_template(template_name, out_dir)
    wb = load_workbook(path)
    n = len(dates)

    ws = wb["计划购电量"]
    _clear_data(ws)
    for i, dt in enumerate(dates):
        ws.cell(i + 2, 1, dt)
        for t, val in enumerate(plan[i]):
            ws.cell(i + 2, t + 2, float(val))
        ws.cell(i + 2, 146, float(daily[i]["plan_total"]))
        ws.cell(i + 2, 147, float(daily[i]["plan_cost"]))

    if adjust is not None:
        ws = wb["调整购电量"]
        _clear_data(ws)
        for i, dt in enumerate(dates):
            ws.cell(i + 2, 1, dt)
            for t, val in enumerate(adjust[i]):
                ws.cell(i + 2, t + 2, float(val))
            ws.cell(i + 2, 146, float(daily[i]["adjust_total"]))
            ws.cell(i + 2, 147, float(daily[i]["adjust_cost"]))

    ws = wb["充放电量"]
    _clear_data(ws)
    blocks = ["0:00-4:00", "4:00-8:00", "8:00-12:00",
              "12:00-16:00", "16:00-20:00", "20:00-24:00"]
    row = 2
    for i, dt in enumerate(dates):
        for k in range(6):
            ws.cell(row, 1, dt if k == 0 else None)
            ws.cell(row, 2, blocks[k])
            ws.cell(row, 3, float(daily[i]["charge_blocks"][k]))
            ws.cell(row, 4, float(daily[i]["discharge_blocks"][k]))
            if k == 0:
                ws.cell(row, 5, "0:00")
                ws.cell(row, 6, float(daily[i]["soc0"]))
            elif k == 1:
                ws.cell(row, 5, "24:00")
                ws.cell(row, 6, float(daily[i]["soc24"]))
            row += 1

    ws = wb["紧急购电量"]
    _clear_data(ws)
    row = 2
    for dt in dates:
        segs = emergency.get(dt, [])
        if not segs:
            continue
        for j, (start, end, kwh) in enumerate(segs):
            ws.cell(row, 1, dt if j == 0 else None)
            ws.cell(row, 2, f"{start}-{end}")
            ws.cell(row, 3, float(kwh))
            row += 1

    _save_deterministic(wb, path)
    return path
