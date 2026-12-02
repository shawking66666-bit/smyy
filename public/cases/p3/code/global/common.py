"""公共数据读取、LP 求解与结果装配工具。

所有分问脚本通过本文件调用统一的数据口径与成本引擎，避免各问公式分裂。
路径配置只在 case_config.py 中维护。
"""

from __future__ import annotations

import math
from datetime import date, datetime, time, timedelta

import numpy as np
from openpyxl import load_workbook
from openpyxl.utils.datetime import from_excel
from scipy.optimize import linprog
from scipy.sparse import csr_matrix, lil_matrix

import case_config as cfg

T = 144
BLOCKS = 6


# ---------------------------------------------------------------------------
# 数据读取
# ---------------------------------------------------------------------------
def read_typical_day() -> dict[str, np.ndarray]:
    """读取附件 1：典型日 144 个 10 分钟时段的电价、负载、光伏预测。"""
    ws = load_workbook(cfg.FILE_A1, data_only=True).active
    rows = list(ws.iter_rows(min_row=2, max_row=1 + T, values_only=True))
    if len(rows) != T:
        raise ValueError(f"附件1 应有 {T} 行数据，实际 {len(rows)} 行")
    price = np.array([float(r[1]) for r in rows], dtype=float)
    load = np.array([float(r[2]) for r in rows], dtype=float)
    pv = np.array([float(r[3]) for r in rows], dtype=float)
    return {"price": price, "load_kw": load, "pv_kw": pv}


def _to_date(value):
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, (int, float)):
        return from_excel(value).date()
    if hasattr(value, "date"):
        return value.date()
    if isinstance(value, str):
        parts = value.strip().split("-")
        if len(parts) == 3:
            return date(int(parts[0]), int(parts[1]), int(parts[2]))
    raise ValueError(f"无法解析日期: {value!r}")


def read_year_matrix(path, sheet_name: str) -> tuple[list, np.ndarray]:
    """读取附件 2/4：365 天 × 144 时段的日期-时刻矩阵。"""
    wb = load_workbook(path, data_only=True)
    ws = wb[sheet_name]
    dates: list = []
    data: list[list[float]] = []
    for row in ws.iter_rows(min_row=2, max_col=1 + T, values_only=True):
        if row[0] in (None, ""):
            continue
        dates.append(_to_date(row[0]))
        data.append([0.0 if v is None else float(v) for v in row[1 : 1 + T]])
    if len(dates) != 365:
        raise ValueError(f"{path.name}/{sheet_name} 应有 365 天，实际 {len(dates)} 天")
    return dates, np.asarray(data, dtype=float)


def read_forecast() -> dict[tuple, np.ndarray]:
    """读取附件 3：每日 0/6/12/18 时发布的未来 24 小时整点预报。

    日期列仅在每天首行填写，后续三行留空，这里向下填充。
    """
    ws = load_workbook(cfg.FILE_A3, data_only=True).active
    result: dict[tuple, np.ndarray] = {}
    current_date = None
    for row in ws.iter_rows(min_row=2, max_col=26, values_only=True):
        if row[0] not in (None, ""):
            current_date = _to_date(row[0])
        hour_text = str(row[1]).strip()
        hour = int(hour_text.split(":")[0])
        values = np.array([0.0 if v is None else float(v) for v in row[2:26]], dtype=float)
        if len(values) != 24:
            raise ValueError("附件3 预报行应有 24 个数值")
        result[(current_date, hour)] = values
    if len(result) != 1460:
        raise ValueError(f"附件3 应有 1460 条预报，实际 {len(result)} 条")
    return result


def expand_hourly_forecast(hourly: np.ndarray, issue_hour: int) -> np.ndarray:
    """把整点预报展开到 10 分钟粒度。

    第 k 个预报值覆盖 [issue_hour+k-1, issue_hour+k) 这一小时。
    发布时刻之前的时段返回 NaN，由调用方保留上一阶段已冻结的购电量。
    """
    out = np.full(T, np.nan, dtype=float)
    for t in range(T):
        hour = t // 6
        if hour < issue_hour:
            continue
        k = hour - issue_hour + 1
        if k <= 24:
            out[t] = hourly[k - 1]
    return out


# ---------------------------------------------------------------------------
# 统一 LP 引擎
# ---------------------------------------------------------------------------
def solve_day(
    price: np.ndarray,
    load: np.ndarray,
    pv: np.ndarray,
    soc0: float,
    *,
    terminal_eq: float | None = None,
    terminal_min: float | None = None,
    fixed_b: np.ndarray | None = None,
    penalty_ref: np.ndarray | None = None,
    penalty_weight: float | None = None,
    allow_emergency: bool = False,
) -> dict:
    """单日购电与储能联合调度 LP。

    变量顺序: b(购电), c(充电), d(放电), s(期末储电量), [e(紧急购电)], [z(偏差绝对值)]。
    功率 kW 已由调用方乘 Δt 转为电量 kWh。本函数不直接返回最优性证明，
    只返回 HiGHS 求得的线性规划最优解及成本分解。
    """
    price = np.asarray(price, dtype=float)
    load = np.asarray(load, dtype=float)
    pv = np.asarray(pv, dtype=float)
    if not (len(price) == len(load) == len(pv) == T):
        raise ValueError("输入序列长度必须为 144")

    n_base = 4 * T
    has_e = allow_emergency
    has_z = penalty_ref is not None
    n = n_base + (T if has_e else 0) + (T if has_z else 0)
    ib, ic, id_, iss = 0, T, 2 * T, 3 * T
    ie = n_base if has_e else None
    iz = n_base + (T if has_e else 0) if has_z else None

    obj = np.zeros(n)
    obj[ib : ib + T] = price
    obj[ic : ic + T] = 1e-8       # 轻微平局打破，避免无意义的同时充放
    obj[id_ : id_ + T] = 1e-8
    if has_e:
        obj[ie : ie + T] = cfg.EMERGENCY_FACTOR * price
    if has_z:
        pw = cfg.ADJUST_PENALTY if penalty_weight is None else penalty_weight
        obj[iz : iz + T] = pw * price

    bounds: list[tuple[float, float | None]] = []
    if fixed_b is None:
        bounds.extend([(0.0, None)] * T)
    else:
        # NaN 表示该时段尚未冻结，仍由优化器决定；有限值表示已承诺的购电量
        for v in np.asarray(fixed_b, dtype=float):
            if np.isfinite(v):
                bounds.append((float(v), float(v)))
            else:
                bounds.append((0.0, None))
    bounds.extend([(0.0, cfg.ENERGY_MAX)] * T)   # 充电
    bounds.extend([(0.0, cfg.ENERGY_MAX)] * T)   # 放电
    bounds.extend([(cfg.SOC_MIN, cfg.SOC_MAX)] * T)
    if has_e:
        # 紧急购电只补足负载缺口，单时段不超过负载电量，禁止用于套利充电
        bounds.extend([(0.0, float(v)) for v in load])
    if has_z:
        bounds.extend([(0.0, None)] * T)

    rows_ub: list[int] = []
    cols_ub: list[int] = []
    vals_ub: list[float] = []
    rhs_ub: list[float] = []

    def add_ub(entries: list[tuple[int, float]], rhs: float):
        r = len(rhs_ub)
        for col, val in entries:
            rows_ub.append(r)
            cols_ub.append(col)
            vals_ub.append(val)
        rhs_ub.append(rhs)

    # 电量平衡: b + d + e - c >= load - pv  →  -b -d -e +c <= pv-load
    for t in range(T):
        entries = [(ib + t, -1.0), (ic + t, 1.0), (id_ + t, -1.0)]
        if has_e:
            entries.append((ie + t, -1.0))
        add_ub(entries, float(pv[t] - load[t]))

    # 调整偏差绝对值: z >= b-ref 且 z >= ref-b
    if has_z:
        ref = np.asarray(penalty_ref, dtype=float)
        for t in range(T):
            add_ub([(ib + t, 1.0), (iz + t, -1.0)], float(ref[t]))
            add_ub([(ib + t, -1.0), (iz + t, -1.0)], float(-ref[t]))

    rows_eq: list[int] = []
    cols_eq: list[int] = []
    vals_eq: list[float] = []
    rhs_eq: list[float] = []

    def add_eq(entries: list[tuple[int, float]], rhs: float):
        r = len(rhs_eq)
        for col, val in entries:
            rows_eq.append(r)
            cols_eq.append(col)
            vals_eq.append(val)
        rhs_eq.append(rhs)

    # SOC 递推: s_t - eta*c_t + d_t/eta - s_{t-1} = 0
    for t in range(T):
        entries = [(iss + t, 1.0), (ic + t, -cfg.ETA), (id_ + t, 1.0 / cfg.ETA)]
        if t > 0:
            entries.append((iss + t - 1, -1.0))
        add_eq(entries, float(soc0) if t == 0 else 0.0)

    if terminal_eq is not None:
        add_eq([(iss + T - 1, 1.0)], float(terminal_eq))
    if terminal_min is not None:
        add_ub([(iss + T - 1, -1.0)], -float(terminal_min))

    A_ub = csr_matrix((vals_ub, (rows_ub, cols_ub)), shape=(len(rhs_ub), n)) if rhs_ub else None
    A_eq = csr_matrix((vals_eq, (rows_eq, cols_eq)), shape=(len(rhs_eq), n)) if rhs_eq else None

    res = linprog(
        obj,
        A_ub=A_ub, b_ub=np.asarray(rhs_ub, dtype=float) if rhs_ub else None,
        A_eq=A_eq, b_eq=np.asarray(rhs_eq, dtype=float) if rhs_eq else None,
        bounds=bounds, method="highs",
    )
    if not res.success:
        return {"success": False, "message": str(res.message)}

    x = res.x
    out = {
        "success": True,
        "b": x[ib : ib + T].copy(),
        "c": x[ic : ic + T].copy(),
        "d": x[id_ : id_ + T].copy(),
        "s": x[iss : iss + T].copy(),
        "buy_cost": float(np.dot(price, x[ib : ib + T])),
    }
    if has_e:
        out["e"] = x[ie : ie + T].copy()
        out["emergency_cost"] = float(cfg.EMERGENCY_FACTOR * np.dot(price, out["e"]))
    else:
        out["e"] = np.zeros(T)
        out["emergency_cost"] = 0.0
    if has_z:
        out["z"] = x[iz : iz + T].copy()
        out["adjust_cost"] = float(
            (cfg.ADJUST_PENALTY if penalty_weight is None else penalty_weight)
            * np.dot(price, out["z"])
        )
    else:
        out["z"] = np.zeros(T)
        out["adjust_cost"] = 0.0
    out["terminal_soc"] = float(out["s"][-1])
    return out


def solve_day_scenarios(
    price: np.ndarray,
    load_scenarios: list[np.ndarray] | np.ndarray,
    pv_scenarios: list[np.ndarray] | np.ndarray,
    soc0: float,
    weights: list[float] | np.ndarray | None = None,
    *,
    terminal_min: float | None = None,
) -> dict:
    """两阶段随机规划：第一阶段购电 b 对全部场景共用，第二阶段允许紧急购电。

    load_scenarios / pv_scenarios 为 (S,T) 数组，单位为 kWh。
    目标 = Σ p b + Σ_s w_s·5p·e_s，e_s 为场景 s 的紧急购电量。
    """
    L = np.atleast_2d(np.asarray(load_scenarios, dtype=float))
    G = np.atleast_2d(np.asarray(pv_scenarios, dtype=float))
    S, T_ = L.shape
    if T_ != T or G.shape != L.shape:
        raise ValueError("场景数组形状必须为 (S,144)")
    if weights is None:
        w = np.full(S, 1.0 / S)
    else:
        w = np.asarray(weights, dtype=float)
        if len(w) != S or abs(w.sum() - 1.0) > 1e-8:
            raise ValueError("场景权重长度需与场景数一致且和为 1")

    n = T + S * 4 * T
    ib = 0
    ic = lambda s: T + s * 4 * T
    id_ = lambda s: T + s * 4 * T + T
    iss = lambda s: T + s * 4 * T + 2 * T
    ie = lambda s: T + s * 4 * T + 3 * T

    obj = np.zeros(n)
    obj[:T] = price
    for s in range(S):
        obj[ic(s):ic(s) + T] = 1e-8
        obj[id_(s):id_(s) + T] = 1e-8
        obj[ie(s):ie(s) + T] = w[s] * cfg.EMERGENCY_FACTOR * price

    bounds: list[tuple[float, float | None]] = [(0.0, None)] * T
    for s in range(S):
        bounds.extend([(0.0, cfg.ENERGY_MAX)] * T)
        bounds.extend([(0.0, cfg.ENERGY_MAX)] * T)
        bounds.extend([(cfg.SOC_MIN, cfg.SOC_MAX)] * T)
        bounds.extend([(0.0, float(v)) for v in L[s]])

    rows_ub, cols_ub, vals_ub, rhs_ub = [], [], [], []

    def add_ub(entries, rhs):
        r = len(rhs_ub)
        for col, val in entries:
            rows_ub.append(r); cols_ub.append(col); vals_ub.append(val)
        rhs_ub.append(rhs)

    rows_eq, cols_eq, vals_eq, rhs_eq = [], [], [], []

    def add_eq(entries, rhs):
        r = len(rhs_eq)
        for col, val in entries:
            rows_eq.append(r); cols_eq.append(col); vals_eq.append(val)
        rhs_eq.append(rhs)

    for s in range(S):
        for t in range(T):
            add_ub([(ib + t, -1.0), (ic(s) + t, 1.0), (id_(s) + t, -1.0),
                    (ie(s) + t, -1.0)], float(G[s, t] - L[s, t]))
        for t in range(T):
            entries = [(iss(s) + t, 1.0), (ic(s) + t, -cfg.ETA),
                       (id_(s) + t, 1.0 / cfg.ETA)]
            if t > 0:
                entries.append((iss(s) + t - 1, -1.0))
            add_eq(entries, float(soc0) if t == 0 else 0.0)
        if terminal_min is not None:
            add_ub([(iss(s) + T - 1, -1.0)], -float(terminal_min))

    A_ub = csr_matrix((vals_ub, (rows_ub, cols_ub)), shape=(len(rhs_ub), n))
    A_eq = csr_matrix((vals_eq, (rows_eq, cols_eq)), shape=(len(rhs_eq), n))
    res = linprog(obj, A_ub=A_ub, b_ub=np.asarray(rhs_ub),
                  A_eq=A_eq, b_eq=np.asarray(rhs_eq), bounds=bounds, method="highs")
    if not res.success:
        return {"success": False, "message": str(res.message)}
    x = res.x
    return {
        "success": True,
        "b": x[:T].copy(),
        "buy_cost": float(np.dot(price, x[:T])),
        "expected_emergency_cost": float(sum(
            w[s] * cfg.EMERGENCY_FACTOR * np.dot(price, x[ie(s):ie(s) + T])
            for s in range(S)
        )),
    }


# ---------------------------------------------------------------------------
# 汇总工具
# ---------------------------------------------------------------------------
def blocks(values: np.ndarray) -> np.ndarray:
    """144 个 10 分钟电量汇总为 6 个 4 小时电量。"""
    return np.asarray(values, dtype=float).reshape(BLOCKS, 24).sum(axis=1)


def hhmm(minute: int) -> str:
    return f"{minute // 60:02d}:{minute % 60:02d}"


def emergency_segments(e: np.ndarray) -> list[tuple[str, str, float]]:
    """把紧急购电序列压缩为连续时间段列表。"""
    segs: list[tuple[str, str, float]] = []
    start = None
    total = 0.0
    for t, val in enumerate(e):
        if val > cfg.EPS:
            if start is None:
                start = t
                total = 0.0
            total += float(val)
        elif start is not None:
            segs.append((hhmm(start * 10), hhmm((t) * 10), total))
            start = None
            total = 0.0
    if start is not None:
        segs.append((hhmm(start * 10), hhmm(T * 10), total))
    return segs


def date_range_for_output(dates: list):
    """附件日期 → result2/3 模板要求的 2025-02-01 至 2025-12-31。"""
    begin = datetime(2025, 2, 1).date()
    end = datetime(2025, 12, 31).date()
    return [d for d in dates if begin <= d <= end]


SPECIFIED_DATES = [datetime(2025, m, d).date() for m, d in [(3, 20), (6, 21), (9, 23), (12, 21)]]
