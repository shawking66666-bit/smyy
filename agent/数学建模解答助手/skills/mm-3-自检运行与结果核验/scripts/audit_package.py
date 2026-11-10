#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""L0 交付前反模式审计（静态，不执行题目程序）。

把「代码能跑但结论不可用」这一类问题变成机器可判的规则。审计对象是
`quality_contract.json` + `expected_outputs.json` + 源码，规则编号与
`references/反模式审计清单.md` 一一对应。

用法：
    python audit_package.py --package <code目录> --out <audit.json> [--facts <facts.json>]

退出码：0 = 无 FAIL（PASS 或仅有 WARN）；2 = 至少一条 FAIL；3 = 包结构不可读。

设计原则：
1. 台账缺失 = FAIL，而不是跳过——没有台账就无法证明口径；
2. 能从源码直接看出的坏模式（硬编码日期、占位符、价格量求和、比率区间判据）
   即使台账写得漂亮也要独立再抓一遍；
3. 每条结论都带 rule / severity / detail / evidence（文件与行号），不写“疑似”。
"""
from __future__ import annotations

import argparse
import ast
import json
import re
import sys
from pathlib import Path

# ---------------------------------------------------------------- 常量

DATE_RE = re.compile(r"(?:19|20)\d{2}[-/年]\d{1,2}[-/月]\d{1,2}日?")
RATIO_NAME_RE = re.compile(r"(coverage|cov|覆盖|比率|比例|ratio|pct|percent|率)")
PRICE_NAME_RE = re.compile(r"(竞价|cpc|cpm|单价|价格|均价|rate|率|占比|ctr|cvr|转化率|期望单价)", re.I)
PLACEHOLDER_RE = re.compile(
    r"(【\s*待|待投放|待补|待填|待回填|(?<!非)(?<!无)占位|placeholder|TODO|FIXME|XXX|示例文本|此处填写)")
# 包内工具脚本（自检/盘点/外部复核）不参与“结果代码”规则
TOOL_FILE = re.compile(r"^(?:qa_verify|probe|digest|static_check|check_\w+|validate_\w+|"
                       r"selftest\w*|audit_\w*|run_\w+)\.py$", re.I)
GLOBAL_PARAM_NAMES = {"rho", "eta", "ctr", "top_share", "topshere", "cvr", "cpc"}
AGG_ALLOWED = {
    "sum", "mean", "weighted_mean", "ratio", "quantile", "count", "level",
    "min", "max", "delta", "median", "share",
}
LEVEL_ALLOWED = {"global", "unit", "keyword", "day", "scenario", "plan", "region"}
ESTIMATOR_ALLOWED = {
    "deterministic", "mc_mean", "mc_median", "mc_quantile", "observed",
    "fitted_mean", "ratio_of_sums",
}
ZERO_POLICY_ALLOWED = {"smoothing", "floor", "equal_split", "explicit_skip", "carry_forward"}

CORE_RULES = [
    "Q00_quality_contract", "Q00_window",
    "P01_budget", "P01_budget_scale", "P01_constants_registered", "P01b_hardcoded_date",
    "P01_large_budget_literal", "P01_budget_consistency",
    "P02_constraints", "P02_vacuous_constraint", "P02_big_m_proof", "P02_min_count_degenerate",
    "P03_acceptance_satisfiable", "P03_ratio_range",
    "P04_sample_rule", "P04_extrapolation_guard",
    "P05_zero_history", "P05_output_coverage", "P05_zero_weight",
    "P06_aggregation", "P06_price_sum", "P06_expected_outputs",
    "P07_chance_constraint", "P08_parameter_level", "P09_estimator",
    "P10_placeholder", "P11_metric_granularity", "P12_test_circularity",
    "P13_deliverable_matrix", "P14_algorithm_fidelity", "P15_mixed_population",
    "P16_tautological_budget",
    "V01_validation_plan", "V01_validation_module", "V01_validation_calls",
    "V02_template_header",
]

FAIL, WARN, PASS, NA = "FAIL", "WARN", "PASS", "NA"

EXCLUDE_PARTS = {".venv", "venv", "__pycache__", "selftest", ".git", "tests", "_original", "_backup"}


# ---------------------------------------------------------------- 基础工具

def read_text(path: Path) -> str:
    for enc in ("utf-8-sig", "utf-8", "gbk"):
        try:
            return path.read_text(encoding=enc)
        except (UnicodeDecodeError, LookupError):
            continue
    return path.read_text(encoding="utf-8", errors="replace")


def load_json(path: Path):
    if not path.is_file():
        return None
    try:
        return json.loads(read_text(path))
    except (json.JSONDecodeError, ValueError):
        return None


def norm(name: str) -> str:
    return re.sub(r"[^a-z0-9_一-鿿]", "", str(name).lower().replace("-", "_"))


def not_applicable_reason(section) -> str:
    if isinstance(section, dict) and section.keys() == {"not_applicable_reason"}:
        reason = section["not_applicable_reason"]
        if isinstance(reason, str):
            return reason.strip()
    return ""


class Audit:
    def __init__(self) -> None:
        self.items: list[dict] = []

    def add(self, rule: str, status: str, detail: str, **evidence) -> None:
        rec = {"rule": rule, "status": status, "detail": detail}
        if evidence:
            rec["evidence"] = evidence
        self.items.append(rec)

    def has(self, rule: str) -> bool:
        return any(i["rule"] == rule for i in self.items)

    def worst(self, rule: str) -> str:
        got = [i["status"] for i in self.items if i["rule"] == rule]
        for s in (FAIL, WARN, PASS, NA):
            if s in got:
                return s
        return NA

    @property
    def status(self) -> str:
        states = [i["status"] for i in self.items]
        if FAIL in states:
            return FAIL
        if WARN in states:
            return WARN
        return PASS


def iter_py(pkg: Path, subdir: str | None = None):
    root = pkg / subdir if subdir else pkg
    if not root.is_dir():
        return
    for p in sorted(root.rglob("*.py")):
        rel_parts = p.relative_to(root).parts
        if any(part in EXCLUDE_PARTS for part in rel_parts[:-1]):
            continue
        yield p


def module_constants(tree: ast.Module):
    """返回 {name: (value_repr, lineno, kind)}，只收模块级大写常量。"""
    out = {}
    for node in tree.body:
        if not isinstance(node, ast.Assign):
            continue
        for target in node.targets:
            if not isinstance(target, ast.Name) or not target.id.isupper():
                continue
            value = None
            kind = "other"
            try:
                value = ast.literal_eval(node.value)
            except (ValueError, SyntaxError):
                kind = "expr"
            if isinstance(value, bool):
                kind = "bool"
            elif isinstance(value, (int, float)):
                kind = "number"
            elif isinstance(value, str):
                kind = "string"
            elif isinstance(value, (list, tuple)):
                if value and all(isinstance(x, (int, float)) and not isinstance(x, bool) for x in value):
                    kind = "number_list"
                elif value and all(isinstance(x, str) for x in value):
                    kind = "string_list"
            out[target.id] = (value, node.lineno, kind)
    return out


def docstring_ids(tree: ast.Module) -> set[int]:
    ids = set()
    for node in ast.walk(tree):
        if isinstance(node, (ast.Module, ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            body = getattr(node, "body", None)
            if body and isinstance(body[0], ast.Expr) and isinstance(body[0].value, ast.Constant) \
                    and isinstance(body[0].value.value, str):
                ids.add(id(body[0].value))
    return ids


def parse_quality_contract(pkg: Path, audit: Audit) -> dict:
    path = pkg / "quality_contract.json"
    data = load_json(path)
    if not isinstance(data, dict):
        audit.add("Q00_quality_contract", FAIL,
                  "缺少或无法解析 quality_contract.json。没有它，预算口径、参数层级、"
                  "约束有效性、接受判据、交付覆盖都无从审计。")
        return {}
    required = ["case_id", "window", "budget", "parameters", "constraints",
                "metrics", "tests", "algorithms", "data_rules", "estimators",
                "deliverables", "validation_plan"]
    missing = [k for k in required if k not in data]
    if missing:
        audit.add("Q00_quality_contract", FAIL,
                  "quality_contract.json 缺少顶层字段：" + ", ".join(missing))
    else:
        audit.add("Q00_quality_contract", PASS, "质量台账字段齐全")
    win = data.get("window") if isinstance(data.get("window"), dict) else {}
    reason = not_applicable_reason(win)
    if reason:
        audit.add("Q00_window", NA, reason)
    elif win:
        days = window_days(win)
        if days is None:
            audit.add("Q00_window", FAIL,
                      "window 缺少可解析的 start/end（或 days 与 start/end 不一致）")
        elif win.get("days") is not None and int(win["days"]) != days:
            audit.add("Q00_window", FAIL,
                      f"window.days={win['days']} 与 start/end 推算的 {days} 天不一致")
        else:
            audit.add("Q00_window", PASS, f"窗口 {days} 天，days 字段一致")
        if not str(win.get("time_basis") or "").strip():
            audit.add("Q00_window", FAIL, "window.time_basis 缺失（annual/window/daily）")
        if not str(win.get("source_anchor") or "").strip():
            audit.add("Q00_window", WARN, "window.source_anchor 缺失：窗口无法追溯到题面")
    return data


def window_days(win: dict) -> int | None:
    try:
        from datetime import date
        s = _parse_date(win.get("start"))
        e = _parse_date(win.get("end"))
        if s is None or e is None:
            return None
        d = (e - s).days + 1
        return d if d > 0 else None
    except Exception:
        return None


def _parse_date(value):
    if not isinstance(value, str):
        return None
    from datetime import date
    m = re.match(r"^(\d{4})[-/](\d{1,2})[-/](\d{1,2})", value.strip())
    if not m:
        return None
    try:
        return date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
    except ValueError:
        return None


# ---------------------------------------------------------------- 代码级独立检查

def audit_source(pkg: Path, qc: dict, audit: Audit) -> dict:
    files = []
    constants = {}
    for p in iter_py(pkg):
        rel = p.relative_to(pkg).as_posix()
        if rel.startswith("common/") and "validate" in rel:
            continue
        try:
            tree = ast.parse(read_text(p), filename=str(p))
        except SyntaxError as exc:
            audit.add("A00_parse", FAIL, f"{rel} 语法错误 line {exc.lineno}: {exc.msg}")
            continue
        files.append(p)
        consts = module_constants(tree)
        is_tool = bool(TOOL_FILE.match(p.name))
        if is_tool:
            # 包内自检/盘点/复核脚本不是交付代码，不参与结果口径规则
            continue
        constants[rel] = consts

        doc_ids = docstring_ids(tree)
        is_problem = rel.startswith(("problems/", "src/problems/")) or bool(
            re.fullmatch(r"src/run_q\d{2,}(?:_[^/.]+)?\.py", rel))

        # ---- 硬编码日期（问题模块）与占位符（全包）
        for node in ast.walk(tree):
            if not (isinstance(node, ast.Constant) and isinstance(node.value, str)):
                continue
            text = node.value
            if id(node) in doc_ids:
                continue
            if is_problem and DATE_RE.search(text):
                audit.add("P01b_hardcoded_date", FAIL,
                          f"{rel}:{node.lineno} 问题模块里硬编码日期 {text[:40]!r}；"
                          "窗口日期只能来自 quality_contract.window 或 config/params",
                          file=rel, line=node.lineno)
            if PLACEHOLDER_RE.search(text) and not is_tool:
                audit.add("P10_placeholder", FAIL,
                          f"{rel}:{node.lineno} 结果代码里出现占位文本 {text[:60]!r}；"
                          "交付结果不允许占位，必须由数据计算或显式标 DEFERRED",
                          file=rel, line=node.lineno)

        # ---- 模块级数值常量是否登记
        for name, (value, line, kind) in consts.items():
            if is_tool:
                continue
            if kind not in {"number", "number_list"}:
                continue
            if name.endswith("_COLUMNS") or name in {"__ALL__"}:
                continue
            reg = _param_names(qc)
            if norm(name) not in reg:
                sev = FAIL if re.search(r"(RHO|ETA|CTR|TOP|SHARE|BUDGET|WINDOW|MIN_|MAX_|"
                                        r"ALPHA|N_SIM|SEED|CAP|RATE|FACTOR)", name) else WARN
                audit.add("P01_constants_registered", sev,
                          f"{rel}:{line} 模块级常量 {name}={value!r} 未登记进 "
                          "quality_contract.parameters（名称或台账缺失）",
                          file=rel, line=line, constant=name)

        # ---- MIN_WORDS / MIN_COUNT = 1 的退化风险
        for name, (value, line, kind) in consts.items():
            if kind == "number" and re.search(r"(MIN_WORDS|MIN_COUNT|MIN_K|MIN_ITEMS)", name) \
                    and value == 1:
                audit.add("P02_min_count_degenerate", WARN,
                          f"{rel}:{line} {name}=1：结构约束会退化为“每单元只投一个”，"
                          "请证明这是题目要求，否则至少 2~3",
                          file=rel, line=line)

        # ---- 大额预算常量未声明时间口径
        for name, (value, line, kind) in consts.items():
            if kind == "number" and re.search(r"BUDGET|BUD_", name) and value and value > 1e5:
                audit.add("P01_large_budget_literal", WARN,
                          f"{rel}:{line} {name}={value!r} 是五位数以上预算常量；"
                          "必须由 quality_contract.budget 声明 time_basis 与推导，"
                          "不得把年度总量直接当窗口预算",
                          file=rel, line=line)

        # ---- 价格量被 += 求和
        for node in ast.walk(tree):
            if not isinstance(node, ast.For) or not isinstance(node.iter, ast.Name):
                continue
            lst = consts.get(node.iter.id)
            if not lst or lst[2] != "string_list" or not isinstance(lst[0], list):
                continue
            if not any(PRICE_NAME_RE.search(str(x)) for x in lst[0]):
                continue
            for sub in ast.walk(node):
                if isinstance(sub, ast.AugAssign) and isinstance(sub.op, ast.Add) \
                        and isinstance(sub.target, ast.Subscript):
                    audit.add("P06_price_sum", FAIL,
                              f"{rel}:{sub.lineno} 对含价格/比率字段的集合 {node.iter.id} "
                              "做 += 求和；累计量可求和，价格与比率必须加权平均",
                              file=rel, line=sub.lineno)
                    break

        # ---- 覆盖率/比率连续区间判据
        ratio_vars = _assigned_ratio_vars(tree)
        for node in ast.walk(tree):
            if not isinstance(node, ast.Compare) or len(node.ops) != 2:
                continue
            if not all(isinstance(op, (ast.Lt, ast.LtE, ast.Gt, ast.GtE)) for op in node.ops):
                continue
            try:
                a = ast.literal_eval(node.left)
                b = ast.literal_eval(node.comparators[1])
            except (ValueError, SyntaxError):
                continue
            if not (isinstance(a, (int, float)) and isinstance(b, (int, float))):
                continue
            lo, hi = min(a, b), max(a, b)
            if not (0.5 < lo and hi < 1.0):
                continue
            mid = node.comparators[0]
            name = getattr(mid, "id", None) or getattr(getattr(mid, "func", None), "id", None) or ""
            if RATIO_NAME_RE.search(str(name)) or name in ratio_vars or not name:
                audit.add("P03_ratio_range", WARN,
                          f"{rel}:{node.lineno} 出现连续区间比率判据 [{lo}, {hi}]；"
                          "若回测项数 n 有限，覆盖率只能取 k/n，可能恒不可满足。"
                          "请改成 hits >= ceil(threshold*n) 并在 expected_outputs 里声明 basis.n_items",
                          file=rel, line=node.lineno)
                break

        # ---- 零历史权重直接归零（分配函数）
        for node in ast.walk(tree):
            if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                continue
            seg = ast.get_source_segment(read_text(p), node) or ""
            if re.search(r"\.sum\(\)", seg) and re.search(r"/\s*\w+\.sum\(\)", seg) \
                    and not re.search(r"(np\.maximum|np\.clip|clip\(|\+\s*[0-9.]+|smooth|floor|epsilon|1e-)", seg):
                if re.search(r"(weight|份额|权重|alloc)", node.name + seg[:120], re.I):
                    audit.add("P05_zero_weight", WARN,
                              f"{rel}:{node.lineno} 函数 {node.name} 按历史份额归一化且无平滑；"
                              "历史为 0 的日期权重会变成 0，永远分不到预算。"
                              "请用 0.5*历史份额+0.5*均匀 或给零历史日保底，并输出全窗口日历",
                              file=rel, line=node.lineno)
                    break
    return {"files": [p.relative_to(pkg).as_posix() for p in files],
            "constants": {k: {n: {"value": repr(v[0]), "line": v[1], "kind": v[2]}
                              for n, v in consts.items()} for k, consts in constants.items()}}


def _param_names(qc: dict) -> set[str]:
    names = set()
    for item in qc.get("parameters") or []:
        if isinstance(item, dict):
            for key in ("name", "symbol", "id", "constant"):
                if item.get(key):
                    names.add(norm(item[key]))
    return names


def _assigned_ratio_vars(tree: ast.Module) -> set[str]:
    out = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Assign):
            for t in node.targets:
                if isinstance(t, ast.Name) and RATIO_NAME_RE.search(t.id):
                    out.add(t.id)
        elif isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name) \
                and RATIO_NAME_RE.search(node.target.id):
            out.add(node.target.id)
    return out


# ---------------------------------------------------------------- 台账级逐条规则

def audit_budget(qc: dict, audit: Audit) -> None:
    budget = qc.get("budget")
    reason = not_applicable_reason(budget)
    if reason:
        constraints = qc.get("constraints")
        if isinstance(constraints, list) and any(
                isinstance(c, dict) and c.get("type") == "budget" for c in constraints):
            audit.add("P01_budget", FAIL, "已登记预算约束，budget 不可标记为不适用")
        else:
            for rule in ("P01_budget", "P01_budget_scale", "P16_tautological_budget"):
                audit.add(rule, NA, reason)
        return
    win = qc.get("window") if isinstance(qc.get("window"), dict) else {}
    days = window_days(win) if win else None
    if not isinstance(budget, dict) or not budget:
        audit.add("P01_budget", FAIL, "quality_contract.budget 缺失或为空")
        return
    amount = budget.get("amount")
    tb = str(budget.get("time_basis") or "").strip()
    if not isinstance(amount, (int, float)) or amount < 0:
        audit.add("P01_budget", FAIL, f"budget.amount 非法：{amount!r}")
        return
    if tb not in {"annual", "window", "daily", "per_unit", "monthly"}:
        audit.add("P01_budget", FAIL,
                  f"budget.time_basis={tb!r} 非法；必须显式声明 annual/window/daily")
    if not str(budget.get("source_anchor") or "").strip():
        audit.add("P01_budget", FAIL, "budget.source_anchor 缺失：预算没有题面/数据出处")
    if not str(budget.get("derivation") or "").strip():
        audit.add("P01_budget", WARN, "budget.derivation 缺失：没有说明从哪个量换算到窗口")
    if budget.get("is_exogenous") is False:
        audit.add("P16_tautological_budget", FAIL,
                  "budget.is_exogenous=false：预算等于被优化的实际花费，"
                  "“不超过预算”退化为同义反复，优化空间被定义掉")

    anchors = qc.get("data_anchors") if isinstance(qc.get("data_anchors"), dict) else {}
    annual_spend = _first_number(anchors, ("annual_spend", "year_spend", "全年消费", "annual_cost"))
    if days and days <= 90 and tb in {"window", "daily"}:
        if annual_spend and amount > 0.5 * annual_spend:
            audit.add("P01_budget_scale", FAIL,
                      f"窗口仅 {days} 天，但 budget.amount={amount:.2f} 已达全年消费 "
                      f"{annual_spend:.2f} 的 {amount / annual_spend:.1%}；"
                      "高度疑似把年度总量直接当窗口预算（E 题实测 52.1 倍事故）")
        if tb == "annual":
            audit.add("P01_budget_scale", FAIL,
                      f"budget.time_basis=annual 但直接被当作 {days} 天窗口预算；"
                      "必须换算出窗口额度，年度上限另立一条约束")
    if tb == "annual" and days and days >= 300:
        audit.add("P01_budget_scale", PASS, f"年度预算与 {days} 天窗口匹配")

    hist = anchors.get("window_history")
    if isinstance(hist, dict) and hist and amount:
        spends = []
        for _label, rec in hist.items():
            if isinstance(rec, dict):
                v = _first_number(rec, ("spend", "消费", "cost"))
                if isinstance(v, (int, float)) and v > 0:
                    spends.append(v)
            elif isinstance(rec, (int, float)) and rec > 0:
                spends.append(float(rec))
        if spends:
            ref = max(spends)
            if amount > 3.0 * ref:
                audit.add("P01_budget_scale", FAIL,
                          f"budget.amount={amount:.2f} 是历史同窗消费 {ref:.2f} 的 "
                          f"{amount / ref:.2f} 倍，超出 3 倍护栏")
            elif amount > 1.5 * ref:
                audit.add("P01_budget_scale", WARN,
                          f"budget.amount={amount:.2f} 是历史同窗消费 {ref:.2f} 的 "
                          f"{amount / ref:.2f} 倍，请说明增长依据")
            else:
                audit.add("P01_budget_scale", PASS,
                          f"窗口预算 {amount:.2f} 与历史同窗 {ref:.2f} 同量级")
    if not audit.has("P01_budget_scale") and days:
        audit.add("P01_budget_scale", WARN,
                  "quality_contract.data_anchors 缺少年度/同窗消费锚点，无法对账预算量级")


def _first_number(obj: dict, keys) -> float | None:
    if not isinstance(obj, dict):
        return None
    for key in keys:
        v = obj.get(key)
        if isinstance(v, (int, float)) and not isinstance(v, bool):
            return float(v)
        if isinstance(v, str):
            try:
                return float(v.replace(",", "").strip())
            except ValueError:
                continue
    return None


def audit_parameters(qc: dict, audit: Audit) -> None:
    params = qc.get("parameters")
    if not isinstance(params, list) or not params:
        audit.add("P08_parameter_level", FAIL, "quality_contract.parameters 为空："
                  "所有模型参数都必须登记层级、来源与离散度")
        return
    for i, p in enumerate(params):
        if not isinstance(p, dict):
            audit.add("P08_parameter_level", FAIL, f"parameters[{i}] 不是对象")
            continue
        name = p.get("name") or p.get("symbol") or f"parameters[{i}]"
        level = str(p.get("level") or "").strip()
        if level not in LEVEL_ALLOWED:
            audit.add("P08_parameter_level", FAIL,
                      f"参数 {name} 的 level={level!r} 非法；必须声明 global/unit/keyword/day")
            continue
        disp = p.get("dispersion") if isinstance(p.get("dispersion"), dict) else {}
        ratio = disp.get("ratio")
        if level == "global":
            if isinstance(ratio, (int, float)) and ratio > 3.0 and not str(p.get("pooling_reason") or "").strip():
                audit.add("P08_parameter_level", FAIL,
                          f"参数 {name} 用全局值，但实测单元间极差 {ratio:.2f} 倍 > 3，"
                          "且没有 pooling_reason；必须改为单元级或做贝叶斯收缩")
            elif norm(name) in GLOBAL_PARAM_NAMES and not str(p.get("pooling_reason") or "").strip():
                audit.add("P08_parameter_level", WARN,
                          f"关键效率参数 {name} 用全局值且未写 pooling_reason；"
                          "请给出单元级离散度或收缩依据")
        if not str(p.get("source_anchor") or "").strip():
            audit.add("P08_parameter_level", WARN, f"参数 {name} 缺少 source_anchor")
        if not isinstance(p.get("value"), (int, float, str, list, dict)):
            audit.add("P08_parameter_level", WARN, f"参数 {name} 缺少 value 或取值规则")


def audit_constraints(qc: dict, audit: Audit) -> None:
    cons = qc.get("constraints")
    if not isinstance(cons, list) or not cons:
        audit.add("P02_constraints", FAIL, "quality_contract.constraints 为空："
                  "模型约束必须逐条登记并给出实现位置与有效性检查")
        return
    for i, c in enumerate(cons):
        if not isinstance(c, dict):
            audit.add("P02_constraints", FAIL, f"constraints[{i}] 不是对象")
            continue
        cid = c.get("id") or f"constraints[{i}]"
        ctype = str(c.get("type") or "").strip()
        for key in ("expression", "source_anchor", "implementation", "bound_source"):
            if not str(c.get(key) or "").strip():
                audit.add("P02_constraints", FAIL, f"约束 {cid} 缺少 {key}")
        binding = str(c.get("binding_check") or "").strip()
        if ctype in {"budget", "capacity", "min_count", "min_words", "big_m", "upper_bound"} \
                and not binding:
            audit.add("P02_vacuous_constraint", FAIL,
                      f"约束 {cid} 没有 binding_check：无法证明它不是空约束。"
                      "请登记活动度（如 spend/bound ≥ 0.99、每个词的日上限是否小于当日预算）")
        if ctype == "chance" or c.get("chance"):
            chance = c.get("chance") if isinstance(c.get("chance"), dict) else {}
            method = str(chance.get("method") or "").strip()
            if method in {"", "budget_discount", "discount"}:
                audit.add("P07_chance_constraint", FAIL,
                          f"约束 {cid} 标为机会约束，但 method={method!r}："
                          "“预算×95%”不是机会约束。必须用场景/分位/解析等价并报告满足率")
            elif not str(chance.get("satisfaction_check") or "").strip():
                audit.add("P07_chance_constraint", FAIL,
                          f"约束 {cid} 的机会约束缺少 satisfaction_check（实测满足率）")
        if ctype == "big_m" or c.get("big_m"):
            bm = c.get("big_m") if isinstance(c.get("big_m"), dict) else {}
            if not str(bm.get("upper_bound_proof") or "").strip():
                audit.add("P02_big_m_proof", FAIL,
                          f"约束 {cid} 的 Big-M 没有可证明的紧上界（upper_bound_proof）；"
                          "下限被钳到 1 会让约束恒松弛")
        if ctype == "budget":
            src = str(c.get("bound_source") or "")
            if re.search(r"(自身|同窗实际|实际消费|actual_spend|historical_actual)", src) \
                    and c.get("is_exogenous") is not False and not str(c.get("optimization_space_note") or "").strip():
                audit.add("P16_tautological_budget", WARN,
                          f"约束 {cid} 的预算上界来自自身历史实际消费，且未说明优化空间；"
                          "请在论文与台账里写清“预算=外生给定”或给出优化空间")


def audit_metrics_tests_algorithms(qc: dict, audit: Audit) -> None:
    metrics = qc.get("metrics")
    if not isinstance(metrics, list) or not metrics:
        audit.add("P11_metric_granularity", FAIL, "quality_contract.metrics 为空")
    else:
        seen = {}
        for m in metrics:
            if not isinstance(m, dict):
                continue
            mid = m.get("id") or m.get("name") or "metric"
            gran = str(m.get("source_granularity") or "").strip()
            tb = str(m.get("time_basis") or "").strip()
            driver = str(m.get("time_varying_driver") or "").strip()
            if not gran or not tb:
                audit.add("P11_metric_granularity", FAIL,
                          f"指标 {mid} 缺少 source_granularity/time_basis")
            if gran in {"annual", "unit_annual", "year"} and tb == "daily" \
                    and not str(m.get("decomposition") or "").strip() \
                    and not str(m.get("limitation_note") or "").strip():
                audit.add("P11_metric_granularity", FAIL,
                          f"指标 {mid} 的源数据是年度粒度，却输出日度值；"
                          "日度变化只能来自权重。必须输出结构/水平分解，或显式声明限制")
            if not driver:
                audit.add("P11_metric_granularity", WARN, f"指标 {mid} 缺少 time_varying_driver")
            pop = str(m.get("population") or "").strip()
            if pop:
                key = norm(m.get("name") or mid)
                if key in seen and seen[key] != pop:
                    audit.add("P15_mixed_population", FAIL,
                              f"指标 {mid} 同名但 population 不一致：{seen[key]!r} vs {pop!r}")
                seen[key] = pop
            elif tb in {"daily", "window"}:
                audit.add("P15_mixed_population", WARN,
                          f"指标 {mid} 未声明 population（同一指标两套分母是 P15 型问题）")

    tests = qc.get("tests")
    if not isinstance(tests, list) or not tests:
        audit.add("P12_test_circularity", WARN, "quality_contract.tests 为空；若做统计检验，必须登记")
    else:
        for t in tests:
            if not isinstance(t, dict):
                continue
            tid = t.get("id") or t.get("purpose") or "test"
            stat = str(t.get("statistic") or "").strip()
            grouping = str(t.get("grouping_variable") or "").strip()
            uses = t.get("statistic_uses_grouping")
            if not stat or not grouping:
                audit.add("P12_test_circularity", FAIL,
                          f"检验 {tid} 缺少 statistic/grouping_variable")
            if uses is True:
                audit.add("P12_test_circularity", FAIL,
                          f"检验 {tid} 的统计量含分组变量（循环检验）："
                          "用吃进星期信息的指标再去检验星期效应，p 值没有意义")
            elif uses is None:
                audit.add("P12_test_circularity", FAIL,
                          f"检验 {tid} 未声明 statistic_uses_grouping；必须显式填 false 并说明")
            if grouping and grouping.lower() in stat.lower() and grouping.lower() not in {"", "none"}:
                audit.add("P12_test_circularity", WARN,
                          f"检验 {tid} 的统计量名称包含分组变量 {grouping!r}，请人工复核循环性")

    algos = qc.get("algorithms")
    if not isinstance(algos, list) or not algos:
        audit.add("P14_algorithm_fidelity", WARN, "quality_contract.algorithms 为空")
    else:
        for a in algos:
            if not isinstance(a, dict):
                continue
            aid = a.get("id") or a.get("name") or "algorithm"
            declared = str(a.get("declared_method") or "").strip()
            impl = str(a.get("implementation_method") or "").strip()
            if not declared or not impl:
                audit.add("P14_algorithm_fidelity", FAIL,
                          f"算法 {aid} 缺少 declared_method/implementation_method")
                continue
            if ("epsilon" in declared or "ε" in declared) and "epsilon" not in impl and "ε" not in impl:
                audit.add("P14_algorithm_fidelity", FAIL,
                          f"算法 {aid} 声称 ε-约束，实际实现 {impl!r}；"
                          "不许把贪心扫描写成 ε-约束")
            if "pareto" in (declared + impl).lower():
                if a.get("dominance_check") is not True:
                    audit.add("P14_algorithm_fidelity", FAIL,
                              f"Pareto 算法 {aid} 没有 dominance_check：前沿点可能互相支配")
                if a.get("truncation_check") is not True:
                    audit.add("P14_algorithm_fidelity", FAIL,
                              f"Pareto 算法 {aid} 没有 truncation_check：前沿顶部可能被 Big-M 截断")


def audit_data_rules(qc: dict, audit: Audit) -> None:
    rules = qc.get("data_rules")
    if not isinstance(rules, dict) or not rules:
        audit.add("P04_sample_rule", FAIL, "quality_contract.data_rules 为空")
        return
    reason = not_applicable_reason(rules)
    if reason:
        for rule in ("P04_sample_rule", "P05_zero_history", "P04_extrapolation_guard"):
            audit.add(rule, NA, reason)
        return

    cf = rules.get("candidate_filter") if isinstance(rules.get("candidate_filter"), dict) else {}
    reason = not_applicable_reason(cf)
    if reason:
        audit.add("P04_sample_rule", NA, reason)
    else:
        has_threshold = any(isinstance(cf.get(k), (int, float)) and cf.get(k) > 0
                            for k in ("min_clicks", "min_impressions", "min_sample", "min_obs"))
        if not has_threshold:
            audit.add("P04_sample_rule", FAIL, "candidate_filter 没有最小样本门槛")
        if rules.get("shrinkage") in (None, {}, ""):
            audit.add("P04_sample_rule", WARN, "未声明小样本处理方法（shrinkage）")

    zero_history = rules.get("zero_history_policy")
    reason = not_applicable_reason(zero_history)
    policy = str(zero_history or "").strip()
    if reason:
        audit.add("P05_zero_history", NA, reason)
    elif policy not in ZERO_POLICY_ALLOWED:
        audit.add("P05_zero_history", FAIL,
                  f"zero_history_policy={policy!r} 非法；历史为 0 的日期必须有平滑/保底策略")
    elif policy == "explicit_skip" and rules.get("explicit_skip_approved_by_user") is not True:
        audit.add("P05_zero_history", FAIL,
                  "zero_history_policy=explicit_skip 但未经用户确认：这些日期会被静默丢掉")
    guard = rules.get("extrapolation_guard")
    reason = not_applicable_reason(guard)
    if reason:
        audit.add("P04_extrapolation_guard", NA, reason)
    elif not isinstance(guard, dict) or not isinstance(guard.get("max_plan_to_history_ratio"), (int, float)):
        audit.add("P04_extrapolation_guard", FAIL,
                  "缺少 extrapolation_guard.max_plan_to_history_ratio；"
                  "计划投入/历史同口径投入超过护栏必须降级并报告")
    elif not str(guard.get("action") or "").strip():
        audit.add("P04_extrapolation_guard", FAIL, "extrapolation_guard 缺少 action（cap/report/block）")


def audit_estimators(qc: dict, audit: Audit) -> None:
    est = qc.get("estimators")
    if not isinstance(est, list) or not est:
        audit.add("P09_estimator", FAIL, "quality_contract.estimators 为空")
        return
    by_metric: dict[str, list[dict]] = {}
    for e in est:
        if not isinstance(e, dict):
            continue
        mid = str(e.get("metric_id") or e.get("metric") or "metric")
        kind = str(e.get("estimator") or "").strip()
        if kind not in ESTIMATOR_ALLOWED:
            audit.add("P09_estimator", FAIL, f"估计口径 {mid} 的 estimator={kind!r} 非法")
        by_metric.setdefault(mid, []).append(e)
    for mid, items in by_metric.items():
        kinds = {str(i.get("estimator")) for i in items}
        if len(kinds) > 1:
            rec = next((i.get("reconciliation") for i in items
                        if isinstance(i.get("reconciliation"), dict)), None)
            if not rec:
                audit.add("P09_estimator", FAIL,
                          f"指标 {mid} 同时存在多套估计口径 {sorted(kinds)}，但没有 reconciliation；"
                          "论文报哪个数都会对不上另一个")
                continue
            rd = rec.get("rel_diff")
            if isinstance(rd, (int, float)) and abs(rd) > 0.05 \
                    and not (str(rec.get("chosen") or "").strip()
                             and str(rec.get("explanation") or "").strip()):
                audit.add("P09_estimator", FAIL,
                          f"指标 {mid} 确定性期望与 MC 期望相差 {rd:.1%} > 5%，"
                          "且未声明 chosen/explanation")
            else:
                audit.add("P09_estimator", PASS,
                          f"指标 {mid} 的多口径已对账（rel_diff={rd!r}）")


def audit_deliverables(qc: dict, expected: dict, audit: Audit) -> None:
    ds = qc.get("deliverables")
    if not isinstance(ds, list) or not ds:
        audit.add("P13_deliverable_matrix", FAIL,
                  "quality_contract.deliverables 为空：分析里的验收要求没有逐条映射到输出")
        return
    out_paths = {str(o.get("path")) for o in (expected.get("outputs") or [])
                 if isinstance(o, dict)}
    for d in ds:
        if not isinstance(d, dict):
            continue
        did = d.get("id") or d.get("requirement_anchor") or "deliverable"
        status = str(d.get("status") or "").strip().upper()
        anchor = str(d.get("requirement_anchor") or "").strip()
        path = str(d.get("output_path") or "").strip()
        if not anchor:
            audit.add("P13_deliverable_matrix", FAIL, f"交付项 {did} 缺少 requirement_anchor")
        if status in {"MISSING", ""}:
            audit.add("P13_deliverable_matrix", FAIL,
                      f"交付项 {did} 状态={status or '未填'}：分析要求未交付")
        elif status == "DEFERRED":
            if not str(d.get("reason") or "").strip():
                audit.add("P13_deliverable_matrix", FAIL, f"交付项 {did} DEFERRED 但没写原因")
            if d.get("approved_by_user") is not True:
                audit.add("P13_deliverable_matrix", FAIL,
                          f"交付项 {did} DEFERRED 但未经用户确认")
        elif status == "DELIVERED":
            if path and out_paths and path not in out_paths:
                audit.add("P13_deliverable_matrix", FAIL,
                          f"交付项 {did} 声称 DELIVERED，但 {path!r} 不在 expected_outputs.outputs 里")
        else:
            audit.add("P13_deliverable_matrix", FAIL,
                      f"交付项 {did} 状态={status!r} 非法（DELIVERED/DEFERRED/MISSING）")


def declared_windows(qc: dict) -> list[tuple[str, str]]:
    """quality_contract 声明的一个或多个窗口；支持多窗口题目。"""
    out = []
    win = qc.get("window") if isinstance(qc.get("window"), dict) else {}
    if win.get("start") and win.get("end"):
        out.append((str(win["start"]), str(win["end"])))
    for w in qc.get("windows") or []:
        if isinstance(w, dict) and w.get("start") and w.get("end"):
            out.append((str(w["start"]), str(w["end"])))
    return out


def audit_expected_outputs(expected: dict, qc: dict, audit: Audit) -> None:
    outputs = expected.get("outputs")
    if not isinstance(outputs, list) or not outputs:
        audit.add("P06_expected_outputs", FAIL, "expected_outputs.outputs 为空")
        return
    win = qc.get("window") if isinstance(qc.get("window"), dict) else {}
    days = window_days(win) if win else None
    for i, item in enumerate(outputs):
        if not isinstance(item, dict):
            continue
        path = str(item.get("path") or f"outputs[{i}]")
        kind = str(item.get("kind") or "")
        fields = item.get("fields") or []
        for f in fields:
            if not isinstance(f, dict):
                continue
            fname = str(f.get("name") or "")
            agg = str(f.get("aggregation") or "").strip()
            if kind in {"json", "csv", "xlsx"}:
                if agg not in AGG_ALLOWED:
                    audit.add("P06_aggregation", FAIL,
                              f"{path} 字段 {fname!r} 的 aggregation={agg!r} 非法或缺失；"
                              "每个数值字段必须声明 sum/mean/weighted_mean/... ")
                if PRICE_NAME_RE.search(fname) and agg == "sum":
                    audit.add("P06_price_sum", FAIL,
                              f"{path} 字段 {fname!r} 是价格/比率，却声明 aggregation=sum；"
                              "必须 weighted_mean 或 ratio")
            if not str(f.get("unit") or "").strip():
                audit.add("P06_aggregation", FAIL, f"{path} 字段 {fname!r} 缺少 unit")
        # 日度输出必须有日期覆盖断言
        is_daily = str(item.get("time_basis") or "").lower() == "daily" \
            or re.search(r"(daily|日|day)", path, re.I)
        coverage = [c for c in (item.get("checks") or [])
                    if isinstance(c, dict) and c.get("type") == "date_coverage"]
        if is_daily or (days and re.search(r"(日|daily)", path, re.I)):
            if not coverage:
                audit.add("P05_output_coverage", FAIL,
                          f"{path} 是日度输出，但 expected_outputs 没有 date_coverage 断言；"
                          "窗口内每一天都必须在结果里有行（不投也要 0 行或备注）")
            else:
                declared = declared_windows(qc)
                bad_specs = []
                for c in coverage:
                    specs = c.get("windows") or [{"start": c.get("start"), "end": c.get("end")}]
                    for spec in specs:
                        if not isinstance(spec, dict):
                            bad_specs.append(repr(spec))
                            continue
                        pair = (str(spec.get("start")), str(spec.get("end")))
                        if declared and pair not in declared:
                            bad_specs.append(pair)
                if bad_specs:
                    audit.add("P05_output_coverage", FAIL,
                              f"{path} 的 date_coverage 窗口 {bad_specs[:3]} "
                              f"不在 quality_contract 声明的窗口 {declared} 内")
                else:
                    audit.add("P05_output_coverage", PASS,
                              f"{path} 声明了全窗口日期覆盖（{len(coverage)} 条断言）")
        # 接受判据可满足性（range 与 json_path 都查）
        for c in item.get("checks") or []:
            if not isinstance(c, dict) or c.get("type") not in {"range", "json_path"}:
                continue
            col = str(c.get("col") or c.get("path") or "")
            lo, hi = c.get("min"), c.get("max")
            if not (isinstance(lo, (int, float)) and isinstance(hi, (int, float))):
                continue
            if not (RATIO_NAME_RE.search(col) or (0.5 < lo and hi <= 1.0)):
                continue
            basis = c.get("basis") if isinstance(c.get("basis"), dict) else \
                (item.get("basis") if isinstance(item.get("basis"), dict) else {})
            n = basis.get("n_items")
            if not isinstance(n, int) or n <= 0:
                audit.add("P03_acceptance_satisfiable", FAIL,
                          f"{path} 的比率判据 {col!r} [{lo}, {hi}] 没有 basis.n_items；"
                          "无法证明存在 k 使 k/n 落在区间内")
                continue
            attainable = [k / n for k in range(n + 1)]
            if not any(lo <= x <= hi for x in attainable):
                audit.add("P03_acceptance_satisfiable", FAIL,
                          f"{path} 的比率判据 {col!r} [{lo}, {hi}] 在 n={n} 时恒不可满足"
                          f"（可取值为 {sorted(set(attainable))[:8]}…）；"
                          "请改判据或改回测项数")
            else:
                audit.add("P03_acceptance_satisfiable", PASS,
                          f"{path} 的比率判据 {col!r} 在 n={n} 时存在可取命中数")


def audit_validation(qc: dict, pkg: Path, audit: Audit) -> None:
    plan = qc.get("validation_plan")
    if not isinstance(plan, list) or not plan:
        audit.add("V01_validation_plan", FAIL, "quality_contract.validation_plan 为空：零校验")
    else:
        for i, v in enumerate(plan):
            if not isinstance(v, dict) or not str(v.get("check") or "").strip() \
                    or not str(v.get("implementation") or "").strip():
                audit.add("V01_validation_plan", FAIL,
                          f"validation_plan[{i}] 缺少 check/implementation")
    validate = None
    for cand in ("src/common/validate.py", "common/validate.py"):
        if (pkg / cand).is_file():
            validate = pkg / cand
            break
    entries = [p for p in sorted((pkg / "src").glob("run_q*.py"))
               if p.is_file() and re.fullmatch(r"run_q\d{2,}(?:_[^/.]+)?\.py", p.name)]
    if validate is not None:
        audit.add("V01_validation_module", PASS, f"校验模块存在：{validate.relative_to(pkg).as_posix()}")
    elif not entries or (pkg / "main.py").is_file():
        audit.add("V01_validation_module", FAIL, "缺少 src/common/validate.py 或含校验逻辑的逐问脚本")

    problem_modules = list(iter_py(pkg, "src/problems"))
    for p in (problem_modules if (pkg / "main.py").is_file() and problem_modules else entries):
        if p.name == "__init__.py":
            continue
        rel = p.relative_to(pkg).as_posix()
        try:
            tree = ast.parse(read_text(p), filename=str(p))
        except SyntaxError:
            continue
        calls = 0
        for node in ast.walk(tree):
            if isinstance(node, ast.Call):
                name = node.func.id if isinstance(node.func, ast.Name) else getattr(node.func, "attr", "")
                calls += bool(re.fullmatch(r"(?:check|require|validate|assert)_\w+", name))
        if calls == 0:
            audit.add("V01_validation_calls", FAIL,
                      f"{rel} 没有任何校验函数调用；每个问题模块至少要对表头、值域、"
                      "有限性、守恒、日历覆盖做检查")
        elif calls < 2:
            audit.add("V01_validation_calls", WARN,
                      f"{rel} 只有 {calls} 处校验调用，覆盖不足")


def audit_template(pkg: Path, expected: dict, audit: Audit) -> None:
    templates = [p for p in pkg.rglob("*.xlsx")
                 if re.search(r"(模板|template)", p.name, re.I)] if pkg.is_dir() else []
    for item in expected.get("outputs") or []:
        if not isinstance(item, dict) or item.get("kind") != "xlsx":
            continue
        path = item.get("path")
        tpl = item.get("template")
        checks = item.get("checks") or []
        has_header = any(isinstance(c, dict) and c.get("type") == "header_equals" for c in checks)
        if templates and not tpl:
            audit.add("V02_template_header", WARN,
                      f"{path} 是 xlsx 且包内有模板 {templates[0].name}，但契约没有声明 template")
        if tpl and not has_header:
            audit.add("V02_template_header", FAIL,
                      f"{path} 声明了模板 {tpl}，但没有 header_equals 断言：表头可能被改")
    if templates and not any(isinstance(i, dict) and i.get("kind") == "xlsx"
                             for i in expected.get("outputs") or []):
        audit.add("V02_template_header", WARN, "包内有模板文件，但没有任何 xlsx 输出契约")


# ---------------------------------------------------------------- 主流程

def run_audit(pkg: Path, facts_path: Path | None = None) -> dict:
    audit = Audit()
    qc = parse_quality_contract(pkg, audit)
    expected = load_json(pkg / "expected_outputs.json")
    if not isinstance(expected, dict):
        audit.add("P06_expected_outputs", FAIL, "缺少或无法解析 expected_outputs.json")
        expected = {}

    src_info = audit_source(pkg, qc, audit)

    if qc:
        audit_budget(qc, audit)
        audit_parameters(qc, audit)
        audit_constraints(qc, audit)
        audit_metrics_tests_algorithms(qc, audit)
        audit_data_rules(qc, audit)
        audit_estimators(qc, audit)
        audit_deliverables(qc, expected, audit)
        audit_validation(qc, pkg, audit)
    else:
        for rule in ("P01_budget", "P08_parameter_level", "P02_constraints",
                     "P07_chance_constraint", "P11_metric_granularity",
                     "P12_test_circularity", "P14_algorithm_fidelity",
                     "P04_sample_rule", "P05_zero_history", "P09_estimator",
                     "P13_deliverable_matrix", "V01_validation_plan"):
            if not audit.has(rule):
                audit.add(rule, NA, "quality_contract 缺失，无法审计")

    audit_expected_outputs(expected, qc, audit)
    audit_template(pkg, expected, audit)

    # 代码常量与台账冲突（BUDGET_TOTAL 等）
    if qc and isinstance(qc.get("budget"), dict):
        amount = qc["budget"].get("amount")
        for rel, consts in (src_info.get("constants") or {}).items():
            for name, rec in consts.items():
                if re.search(r"BUDGET|BUD_", name) and rec.get("kind") == "number" \
                        and isinstance(amount, (int, float)):
                    try:
                        val = ast.literal_eval(rec["value"])
                    except (ValueError, SyntaxError):
                        continue
                    if isinstance(val, (int, float)) and abs(val - amount) > max(1.0, 0.01 * amount):
                        audit.add("P01_budget_consistency", WARN,
                                  f"{rel}:{rec['line']} {name}={val} 与 quality_contract.budget.amount="
                                  f"{amount} 不一致")

    # 可选的 facts.json 交叉核对：找全年消费/注册等锚点
    facts_note = None
    if facts_path and facts_path.is_file():
        facts = load_json(facts_path)
        if isinstance(facts, dict):
            annual = _find_anchor(facts, ("annual_spend", "全年消费", "年消费", "total_spend"))
            qc_annual = _first_number(qc.get("data_anchors") or {}, ("annual_spend",))
            if annual is not None and qc_annual is not None and abs(annual - qc_annual) > 0.01 * max(annual, 1):
                audit.add("P01_facts_mismatch", FAIL,
                          f"quality_contract.data_anchors.annual_spend={qc_annual} 与 facts.json "
                          f"实测 {annual} 不一致")
            facts_note = {"annual_spend": annual}
        else:
            facts_note = {"error": "facts.json 不是对象"}

    # 每条规则都要留痕：没触发问题也要写 PASS，不能只报错不报“已检查”
    for rule in CORE_RULES:
        if not audit.has(rule):
            audit.add(rule, PASS, "已检查，未触发问题")

    summary = {
        "layer": "L0_audit",
        "package": str(pkg),
        "status": audit.status,
        "generated_at": __import__("time").strftime("%Y-%m-%dT%H:%M:%S"),
        "counts": {s: sum(1 for i in audit.items if i["status"] == s)
                   for s in (FAIL, WARN, PASS, NA)},
        "rules": audit.items,
        "facts": facts_note,
        "note": "反模式审计只证明台账与代码没有明显自相矛盾；不证明数学模型正确。",
    }
    return summary


def _find_anchor(obj, key_tokens, depth=0):
    if depth > 6:
        return None
    if isinstance(obj, dict):
        for k, v in obj.items():
            text = str(k)
            if any(t.lower() in text.lower() for t in key_tokens):
                if isinstance(v, (int, float)) and not isinstance(v, bool):
                    return float(v)
                if isinstance(v, str):
                    try:
                        return float(v.replace(",", "").strip())
                    except ValueError:
                        pass
            got = _find_anchor(v, key_tokens, depth + 1)
            if got is not None:
                return got
    elif isinstance(obj, list):
        for v in obj[:50]:
            got = _find_anchor(v, key_tokens, depth + 1)
            if got is not None:
                return got
    return None


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="L0 交付前反模式审计（静态）")
    ap.add_argument("--package", required=True, help="code 包目录")
    ap.add_argument("--out", required=True, help="输出 audit.json")
    ap.add_argument("--facts", default=None, help="可选：S1 的 facts.json，用于交叉核对年度锚点")
    args = ap.parse_args(argv)

    pkg = Path(args.package).resolve()
    if not pkg.is_dir():
        print(json.dumps({"layer": "L0_audit", "status": FAIL,
                          "error": f"包目录不存在：{pkg}"}, ensure_ascii=True))
        return 3
    report = run_audit(pkg, Path(args.facts).resolve() if args.facts else None)
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({"layer": "L0_audit", "status": report["status"],
                      "counts": report["counts"], "out": str(out)}, ensure_ascii=True))
    for rec in report["rules"]:
        if rec["status"] == FAIL:
            print(json.dumps({"FAIL": rec["rule"], "detail": rec["detail"]},
                             ensure_ascii=True))
    return 0 if report["status"] != FAIL else 2


if __name__ == "__main__":
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass
    raise SystemExit(main())
