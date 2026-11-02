# -*- coding: utf-8 -*-
"""通用校验模块模板（复制到源码包 src/common/validate.py）。

数学建模代码最常见的事故不是“跑不起来”，而是“跑起来了但数字不可用”：
表头错位、负值/NaN、窗口缺天、价格被求和、预算量级失控、约束形同虚设。
本模块把这些检查做成可复用函数；每个问题模块在读取、求解、写出三个节点调用。

纪律：
1. 校验失败一律抛 ValidationError，由 main 以非零码退出；禁止 except 后继续写出；
2. 每条校验都要能一句话说出依据（题面/物理/守恒/模板），不写“这次跑出来是多少”；
3. 运行结束调用 `write_report` 把检查结果写到 results/validation.json。
"""
from __future__ import annotations

import json
import math
from datetime import date, timedelta
from pathlib import Path
from typing import Iterable, Mapping, Sequence

ALLOWED_AGGREGATIONS = {
    "sum", "mean", "weighted_mean", "ratio", "quantile", "count", "level",
    "min", "max", "delta", "median", "share",
}
PRICE_FIELD_TOKENS = ("竞价", "cpc", "cpm", "单价", "价格", "均价", "rate", "率",
                      "占比", "ctr", "cvr", "转化率", "期望单价")


class ValidationError(RuntimeError):
    """输入、模型或输出不满足可证明的约束。"""


class Validator:
    """收集检查结果；任何 FAIL 都会让进程以非零码结束。"""

    def __init__(self) -> None:
        self.records: list[dict] = []

    def record(self, name: str, ok: bool, detail: str = "") -> bool:
        self.records.append({"name": name, "status": "PASS" if ok else "FAIL",
                             "detail": detail})
        return ok

    def require(self, name: str, ok: bool, detail: str = "") -> None:
        if not self.record(name, ok, detail):
            raise ValidationError(f"[{name}] {detail}")

    def write_report(self, path: str | Path, extra: Mapping | None = None) -> None:
        failed = [r for r in self.records if r["status"] == "FAIL"]
        payload = {"status": "FAIL" if failed else "PASS",
                   "checks": self.records}
        if extra:
            payload.update(dict(extra))
        out = Path(path)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


def fail(message: str) -> None:
    raise ValidationError(message)


# ---------------------------------------------------------------- 输入与表格

def require_columns(frame, columns: Sequence[str], name: str = "table") -> None:
    """表头必须逐字包含全部必需列。"""
    got = [str(c).strip() for c in getattr(frame, "columns", [])]
    missing = [c for c in columns if c not in got]
    if missing:
        fail(f"{name} 缺少必需列 {missing}；实际表头={got}")


def require_unique(frame, column: str, name: str = "table") -> None:
    values = list(getattr(frame, column))
    dup = len(values) - len(set(map(str, values)))
    if dup:
        fail(f"{name} 的 {column!r} 有 {dup} 个重复值；主键必须唯一")


def require_finite(frame, columns: Sequence[str], name: str = "table") -> None:
    bad = []
    for col in columns:
        for i, v in enumerate(getattr(frame, col)):
            if v is None:
                continue
            try:
                num = float(v)
            except (TypeError, ValueError):
                continue
            if not math.isfinite(num):
                bad.append((col, i, v))
    if bad:
        fail(f"{name} 含非有限值 {bad[:5]}；NaN/Inf 不得进入求解或输出")


def require_range(frame, column: str, lo: float | None, hi: float | None,
                  name: str = "table", allow_null: bool = False) -> None:
    values = []
    for i, v in enumerate(getattr(frame, column)):
        if v is None or (isinstance(v, str) and not v.strip()):
            if allow_null:
                continue
            fail(f"{name} 的 {column!r} 第 {i} 行为空")
        try:
            values.append((i, float(v)))
        except (TypeError, ValueError):
            continue
    bad = [(i, v) for i, v in values
           if (lo is not None and v < lo) or (hi is not None and v > hi)]
    if bad:
        fail(f"{name} 的 {column!r} 有 {len(bad)} 个值越界（例 {bad[:3]}），要求 [{lo}, {hi}]")


def require_nonnegative(frame, columns: Sequence[str], name: str = "table") -> None:
    for col in columns:
        require_range(frame, col, 0.0, None, name=name)


def require_sum(parts, total, tol: float, name: str = "conservation") -> None:
    """守恒/对账：分量之和必须等于总量（相对容差）。"""
    s = float(sum(parts))
    t = float(total)
    scale = max(abs(t), 1.0)
    if abs(s - t) > tol * scale:
        fail(f"{name} 不守恒：分量和={s}，总量={t}，相对误差={abs(s - t) / scale:.3%}")


# ---------------------------------------------------------------- 时间与窗口

def _as_date(value) -> date:
    if hasattr(value, "date"):
        try:
            return value.date()
        except (TypeError, ValueError):
            pass
    text = str(value).strip()[:10].replace("/", "-").replace("年", "-").replace("月", "-").rstrip("日")
    y, m, d = (int(x) for x in text.split("-")[:3])
    return date(y, m, d)


def require_full_calendar(values: Iterable, start: str, end: str,
                          name: str = "calendar", allow_missing: Sequence[str] = ()) -> None:
    """窗口内每个日期都必须出现（不投的日期也要有 0 行或显式停投备注）。"""
    got = set()
    for v in values:
        try:
            got.add(_as_date(v).strftime("%Y-%m-%d"))
        except (TypeError, ValueError):
            continue
    cur, stop = _as_date(start), _as_date(end)
    expected = []
    while cur <= stop:
        expected.append(cur.strftime("%Y-%m-%d"))
        cur += timedelta(days=1)
    missing = [d for d in expected if d not in got and d not in set(allow_missing)]
    if missing:
        fail(f"{name} 缺 {len(missing)}/{len(expected)} 天：{missing[:8]}"
             "（历史消费为 0 的日期也要有保底策略或显式停投行）")


def require_positive_weights(weights: Sequence[float], days: Sequence[str],
                             policy: str = "smoothing", floor: float = 1e-3) -> None:
    """预算日权重不得有 0：零权重会让这些天永远不投（P5 型事故）。"""
    bad = [days[i] for i, w in enumerate(weights) if float(w) <= 0]
    if bad:
        fail(f"日预算权重为 0 的日期 {bad[:6]}；policy={policy!r}。"
             "请用 0.5*历史份额+0.5*均匀，或给零历史日保底预算，并显式输出停投行")
    total = float(sum(weights))
    if abs(total - 1.0) > 1e-6:
        fail(f"日预算权重和={total}，应为 1")


# ---------------------------------------------------------------- 模型与量纲

def require_aggregation(field_name: str, aggregation: str) -> None:
    """价格/比率字段不得用求和聚合。"""
    agg = str(aggregation or "").strip()
    if agg not in ALLOWED_AGGREGATIONS:
        fail(f"字段 {field_name!r} 的 aggregation={agg!r} 非法；"
             f"允许值={sorted(ALLOWED_AGGREGATIONS)}")
    low = field_name.lower()
    if agg == "sum" and any(tok in low for tok in PRICE_FIELD_TOKENS):
        fail(f"字段 {field_name!r} 是价格/比率，却用 aggregation='sum'；"
             "必须 weighted_mean（按点击/预算加权）或 ratio")


def check_binding(lhs: float, bound: float, name: str, min_ratio: float = 0.99,
                  max_vacuous_ratio: float = 5.0) -> dict:
    """约束有效性诊断：约束左端/右端比。

    返回 {ratio, binding, vacuous}；
    - binding=True 表示约束确实在起作用（ratio ≥ min_ratio）；
    - vacuous=True 表示上界远大于左端（ratio > max_vacuous_ratio），约束等于没写。
    """
    b = float(bound)
    if b <= 0:
        return {"name": name, "ratio": None, "binding": False, "vacuous": True,
                "detail": "上界 ≤ 0"}
    ratio = float(lhs) / b
    rec = {"name": name, "lhs": float(lhs), "bound": b, "ratio": ratio,
           "binding": ratio >= min_ratio, "vacuous": ratio > max_vacuous_ratio}
    if rec["vacuous"]:
        rec["detail"] = (f"上界是左端的 {ratio:.2f} 倍，约束形同虚设；"
                         "请检查 Big-M 下界、单词日上限与预算比例")
    return rec


def check_extrapolation(planned: float, historical: float, max_ratio: float,
                        name: str, action: str = "report") -> dict:
    """外推护栏：计划量不得超过历史同口径量的 max_ratio 倍。"""
    h = float(historical)
    p = float(planned)
    ratio = p / h if h > 0 else float("inf")
    rec = {"name": name, "planned": p, "historical": h, "ratio": ratio,
           "max_ratio": float(max_ratio), "exceeded": ratio > float(max_ratio)}
    if rec["exceeded"]:
        msg = (f"{name} 计划量 {p} 是历史 {h} 的 {ratio:.2f} 倍，超过护栏 {max_ratio}；"
               "多半是候选样本太小（如 1 次点击的 CPC）")
        if action == "block":
            fail(msg)
        rec["detail"] = msg
    return rec


def require_min_sample(frame, filters: Mapping[str, float], name: str = "candidates",
                       min_rows: int = 1) -> None:
    """候选集必须同时满足最小样本门槛且非空。"""
    kept = frame
    for col, threshold in filters.items():
        if col not in getattr(frame, "columns", []):
            fail(f"{name} 缺少样本门槛列 {col!r}")
        kept = kept[kept[col] >= threshold]
    if len(kept) < min_rows:
        fail(f"{name} 在门槛 {dict(filters)} 下只剩 {len(kept)} 行（要求 ≥ {min_rows}）；"
             "门槛过严或数据不足，应降低门槛并做收缩，而不是用极小样本外推")


def require_parameter_level(params: Sequence[Mapping], max_global_ratio: float = 3.0) -> None:
    """参数层级检查：全局参数若单元间极差 > max_global_ratio，必须降级或说明。"""
    bad = []
    for p in params:
        if str(p.get("level")) != "global":
            continue
        disp = p.get("dispersion") or {}
        ratio = disp.get("ratio")
        if isinstance(ratio, (int, float)) and ratio > max_global_ratio \
                and not str(p.get("pooling_reason") or "").strip():
            bad.append((p.get("name"), ratio))
    if bad:
        fail(f"全局参数单元间极差过大且无 pooling_reason：{bad[:5]}；"
             "请改为单元级或贝叶斯收缩")


def require_single_estimator(estimators: Sequence[Mapping], metric_id: str,
                             max_rel_diff: float = 0.05) -> str:
    """同一指标若同时有确定性与 MC 估计，必须对账并选一个口径。"""
    items = [e for e in estimators if str(e.get("metric_id")) == metric_id]
    kinds = {str(e.get("estimator")) for e in items}
    if len(kinds) <= 1:
        return next(iter(kinds), "unknown")
    rec = next((e.get("reconciliation") for e in items
                if isinstance(e.get("reconciliation"), dict)), None)
    if not rec:
        fail(f"指标 {metric_id} 同时存在多套估计口径 {sorted(kinds)}，没有 reconciliation")
    rd = rec.get("rel_diff")
    if isinstance(rd, (int, float)) and abs(rd) > max_rel_diff \
            and not (rec.get("chosen") and rec.get("explanation")):
        fail(f"指标 {metric_id} 确定性期望与 MC 期望相差 {rd:.1%}，"
             "必须选定一个口径并写明原因")
    return str(rec.get("chosen") or next(iter(kinds), "unknown"))