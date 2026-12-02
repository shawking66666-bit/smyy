"""Validate a visual lesson fixture and build standalone HTML sections."""

from __future__ import annotations

import argparse
from html import escape
import json
from pathlib import Path
import re


ROOT = Path(__file__).resolve().parents[1]
# 每段可用场景类型与必需类型；幕数不设上限，顺序由教学内容决定。
SCENE_KINDS = {
    "global": ("system", "roadmap", "trace"),
    "problem1": ("union_rule", "process", "scatter", "constraint", "compare", "result"),
    "problem2": ("span_rule", "coexist", "order_change", "batch_effect", "boundary"),
    "problem3": ("worker_goal", "marginal_replay", "lpt_replay", "final_routes", "makespan_scatter"),
    "problem4": ("order_review", "evidence_chain", "assumption_map", "fact_check"),
}
REQUIRED_KINDS = {
    "global": ("system", "roadmap"),
    "problem1": ("union_rule", "process", "scatter", "result"),
    "problem2": ("span_rule", "coexist", "order_change", "batch_effect", "boundary"),
    "problem3": ("worker_goal", "marginal_replay", "lpt_replay", "final_routes", "makespan_scatter"),
    "problem4": ("order_review", "evidence_chain", "assumption_map", "fact_check"),
}


def validate_scenes(section: str, data: dict, refs: dict) -> None:
    scenes = data.get("scenes")
    if not isinstance(scenes, list) or len(scenes) < 3:
        raise ValueError(f"{section}.scenes 每段至少需要三幕（当前 {len(scenes) if isinstance(scenes, list) else 0} 幕）")
    known = SCENE_KINDS[section]
    kinds_seen = []
    for i, scene in enumerate(scenes):
        if not isinstance(scene, dict):
            raise ValueError(f"{section}.scenes[{i}] 必须是对象")
        kind = scene.get("kind") or scene.get("id")
        if kind not in known:
            raise ValueError(f"{section}.scenes[{i}] 的场景类型 {kind!r} 不在可用类型 {', '.join(known)} 中")
        kinds_seen.append(kind)
        if not all(isinstance(scene.get(key), str) and scene[key].strip() for key in ("id", "title", "question")):
            raise ValueError(f"{section}.scenes[{i}] 缺少标题或教学问题")
        if not isinstance(scene.get("sources"), list) or not scene["sources"] or any(source not in refs for source in scene["sources"]):
            raise ValueError(f"{section}.scenes[{i}].sources 缺少有效来源")
    if len({scene["id"] for scene in scenes}) != len(scenes):
        raise ValueError(f"{section}.scenes 的 id 存在重复")
    for kind in REQUIRED_KINDS[section]:
        if kind not in kinds_seen:
            raise ValueError(f"{section}.scenes 缺少必需场景类型 {kind}")


def validate_union_rule(rule: dict, facts: dict) -> None:
    if not isinstance(rule, dict) or not isinstance(rule.get("batch"), int) or rule["batch"] < 1:
        raise ValueError("problem1.union_rule.batch 缺失")
    for key in ("order_a", "order_b", "note"):
        if not isinstance(rule.get(key), str) or not rule[key].strip():
            raise ValueError(f"problem1.union_rule.{key} 缺失")
    for key in ("kinds_a", "kinds_b", "union_kinds"):
        if not isinstance(rule.get(key), int) or rule[key] < 0:
            raise ValueError(f"problem1.union_rule.{key} 必须是非负整数")
    shared = rule.get("shared")
    if not isinstance(shared, list) or not shared or not all(isinstance(item, str) and item.strip() for item in shared):
        raise ValueError("problem1.union_rule.shared 需要非空货品编号列表")
    if rule["union_kinds"] != rule["kinds_a"] + rule["kinds_b"] - len(shared):
        raise ValueError("problem1.union_rule 必须满足 union = kinds_a + kinds_b - len(shared)")
    if rule["union_kinds"] > facts["capacity"]:
        raise ValueError("problem1.union_rule 并集不得超过容量上限")


def validate_process(process: dict, facts: dict) -> None:
    if not isinstance(process, dict) or not isinstance(process.get("batch"), int) or process["batch"] < 1:
        raise ValueError("problem1.process.batch 缺失")
    for key in ("sequence", "kinds", "cum_sum", "cum_union"):
        value = process.get(key)
        if not isinstance(value, list) or len(value) < 3 or len(value) != len(process["sequence"]):
            raise ValueError(f"problem1.process.{key} 必须与回放序列等长且至少三步")
    if not all(isinstance(item, str) and item.strip() for item in process["sequence"]):
        raise ValueError("problem1.process.sequence 必须是订单号列表")
    if any(not isinstance(v, int) or v < 0 for v in process["kinds"] + process["cum_sum"] + process["cum_union"]):
        raise ValueError("problem1.process 数值必须是非负整数")
    if any(b <= a for a, b in zip(process["cum_sum"], process["cum_sum"][1:])):
        raise ValueError("problem1.process 的逐单相加累计必须严格递增")
    if any(b < a for a, b in zip(process["cum_union"], process["cum_union"][1:])):
        raise ValueError("problem1.process 的并集累计必须单调不减")
    if max(process["cum_union"]) > facts["capacity"]:
        raise ValueError("problem1.process 的并集累计不得超过容量上限")
    if not isinstance(process.get("marker_full_at"), int) or not 1 <= process["marker_full_at"] <= len(process["sequence"]):
        raise ValueError("problem1.process.marker_full_at 必须是有效的单序号")
    if process["cum_union"][process["marker_full_at"] - 1] != facts["capacity"]:
        raise ValueError("problem1.process.marker_full_at 应指向并集首次达到容量的那一单")
    if any(value - process["cum_union"][process["marker_full_at"] - 1] != 0 for value in process["cum_union"][process["marker_full_at"]:]):
        raise ValueError("problem1.process 并集达容量后不应再有新增")
    for key in ("marker_end_at", "end_sum", "end_union", "end_duplicates"):
        if not isinstance(process.get(key), int) or process[key] < 0:
            raise ValueError(f"problem1.process.{key} 必须是非负整数")
    if process["marker_end_at"] != len(process["sequence"]):
        raise ValueError("problem1.process.marker_end_at 必须等于最后一单序号")
    if (process["end_sum"], process["end_union"]) != (process["cum_sum"][-1], process["cum_union"][-1]):
        raise ValueError("problem1.process 端点必须等于累计曲线末值")
    if process["end_sum"] - process["end_union"] != process["end_duplicates"]:
        raise ValueError("problem1.process 重复计数必须满足 end_sum - end_union")
    if not isinstance(process.get("replay_note"), str) or "回放" not in process["replay_note"]:
        raise ValueError("problem1.process.replay_note 必须明示这是已算结果的回放")


def validate_scatter(points: list, facts: dict) -> None:
    if not isinstance(points, list) or len(points) != facts["batch_count"]:
        raise ValueError(f"problem1.scatter 必须包含全部 {facts['batch_count']} 批")
    seen = set()
    for i, point in enumerate(points):
        if not isinstance(point, dict) or not isinstance(point.get("group"), int):
            raise ValueError(f"problem1.scatter[{i}] 缺少批号")
        if point["group"] in seen:
            raise ValueError(f"problem1.scatter 批号 {point['group']} 重复")
        seen.add(point["group"])
        for key in ("orders", "summed_kinds", "union_kinds", "duplicate_mentions"):
            if not isinstance(point.get(key), int) or point[key] < 0:
                raise ValueError(f"problem1.scatter[{i}].{key} 必须是非负整数")
        if point["union_kinds"] > facts["capacity"]:
            raise ValueError(f"problem1.scatter 第 {point['group']} 批并集超过容量上限")
        if point["duplicate_mentions"] != point["summed_kinds"] - point["union_kinds"]:
            raise ValueError(f"problem1.scatter 第 {point['group']} 批重复计数不一致")
    if sum(1 for point in points if point["union_kinds"] == facts["capacity"]) != facts["full_batches"]:
        raise ValueError("problem1.scatter 顶满批数必须等于 facts.full_batches")


def validate_span_rule(data: dict, facts: dict) -> None:
    if not isinstance(data, dict):
        raise ValueError("problem2.span_rule 缺失")
    cases = data.get("cases")
    if not isinstance(cases, list) or len(cases) < 2:
        raise ValueError("problem2.span_rule.cases 需要至少两个真实样例")
    seen = set()
    for i, case in enumerate(cases):
        if not isinstance(case, dict) or not isinstance(case.get("order"), str) or not case["order"].strip():
            raise ValueError(f"problem2.span_rule.cases[{i}].order 缺失")
        if case["order"] in seen:
            raise ValueError(f"problem2.span_rule 样例订单 {case['order']} 重复")
        seen.add(case["order"])
        for key in ("batch", "kinds", "min_shelf", "max_shelf", "span"):
            if not isinstance(case.get(key), int) or case[key] < 0:
                raise ValueError(f"problem2.span_rule.cases[{i}].{key} 必须是非负整数")
        if case["kinds"] < 1 or case["batch"] < 1:
            raise ValueError(f"problem2.span_rule.cases[{i}] 的 batch 与 kinds 必须为正")
        if case["span"] != case["max_shelf"] - case["min_shelf"]:
            raise ValueError(f"problem2.span_rule 第 {case['order']} 单必须满足 span = max_shelf − min_shelf")
        if case["min_shelf"] < 1 or case["max_shelf"] > facts["capacity"]:
            raise ValueError(f"problem2.span_rule 第 {case['order']} 单端点超出货架范围")
    if not isinstance(data.get("note"), str) or not data["note"].strip():
        raise ValueError("problem2.span_rule.note 缺失")


def validate_coexist(data: dict, facts: dict) -> None:
    if not isinstance(data, dict) or not isinstance(data.get("batch"), int) or data["batch"] < 1:
        raise ValueError("problem2.coexist.batch 缺失")
    pairs = data.get("pairs")
    if not isinstance(pairs, list) or len(pairs) < 2:
        raise ValueError("problem2.coexist.pairs 需要至少两对真实货品")
    for i, pair in enumerate(pairs):
        if not isinstance(pair, dict):
            raise ValueError(f"problem2.coexist.pairs[{i}] 必须是对象")
        for key in ("item_a", "item_b"):
            if not isinstance(pair.get(key), str) or not pair[key].strip():
                raise ValueError(f"problem2.coexist.pairs[{i}].{key} 缺失")
        if pair["item_a"] == pair["item_b"]:
            raise ValueError(f"problem2.coexist.pairs[{i}] 两件货品相同")
        if pair["base_a"] == pair["base_b"] or pair["opt_a"] == pair["opt_b"]:
            raise ValueError(f"problem2.coexist.pairs[{i}] 两件不同货品不能占同一架位")
        if not isinstance(pair.get("co_orders"), int) or pair["co_orders"] < 1:
            raise ValueError(f"problem2.coexist.pairs[{i}].co_orders 必须为正整数")
        for key in ("base_a", "base_b", "opt_a", "opt_b"):
            if not isinstance(pair.get(key), int) or not 1 <= pair[key] <= facts["capacity"]:
                raise ValueError(f"problem2.coexist.pairs[{i}].{key} 必须在 1..{facts['capacity']}")
    for key in ("mechanism", "caveat"):
        if not isinstance(data.get(key), str) or not data[key].strip():
            raise ValueError(f"problem2.coexist.{key} 缺失")


def validate_order_change(data: dict, facts: dict) -> None:
    if not isinstance(data, dict) or not isinstance(data.get("batch"), int) or data["batch"] < 1:
        raise ValueError("problem2.order_change.batch 缺失")
    orders = data.get("orders")
    if not isinstance(orders, list) or len(orders) < 3:
        raise ValueError("problem2.order_change.orders 需要至少三笔真实订单")
    seen = set()
    base_sum = opt_sum = 0
    for i, row in enumerate(orders):
        if not isinstance(row, dict) or not isinstance(row.get("order"), str) or not row["order"].strip():
            raise ValueError(f"problem2.order_change.orders[{i}].order 缺失")
        if row["order"] in seen:
            raise ValueError(f"problem2.order_change 订单 {row['order']} 重复")
        seen.add(row["order"])
        for key in ("base_min", "base_max", "base_span", "opt_min", "opt_max", "opt_span"):
            if not isinstance(row.get(key), int) or row[key] < 0:
                raise ValueError(f"problem2.order_change.orders[{i}].{key} 必须是非负整数")
        if row["base_span"] != row["base_max"] - row["base_min"] or row["opt_span"] != row["opt_max"] - row["opt_min"]:
            raise ValueError(f"problem2.order_change 订单 {row['order']} 必须满足 span = max − min")
        if row["base_min"] < 1 or row["opt_min"] < 1 or row["base_max"] > facts["capacity"] or row["opt_max"] > facts["capacity"]:
            raise ValueError(f"problem2.order_change 订单 {row['order']} 端点超出货架范围")
        base_sum += row["base_span"]
        opt_sum += row["opt_span"]
    if data.get("batch_base_span") != base_sum or data.get("batch_opt_span") != opt_sum:
        raise ValueError("problem2.order_change 批次合计必须等于逐单跨度之和")
    if not isinstance(data.get("default_order"), str) or data["default_order"] not in seen:
        raise ValueError("problem2.order_change.default_order 必须是订单列表中的一笔")
    if not isinstance(data.get("note"), str) or not data["note"].strip():
        raise ValueError("problem2.order_change.note 缺失")


def validate_batches_p2(data: list, facts: dict) -> None:
    if not isinstance(data, list) or len(data) != facts["batch_count"]:
        raise ValueError(f"problem2.batches 必须包含全部 {facts['batch_count']} 批")
    seen = set()
    for i, row in enumerate(data):
        if not isinstance(row, dict) or not isinstance(row.get("group"), int):
            raise ValueError(f"problem2.batches[{i}] 缺少批号")
        if row["group"] in seen:
            raise ValueError(f"problem2.batches 批号 {row['group']} 重复")
        seen.add(row["group"])
        for key in ("orders", "baseline_span", "optimized_span", "improvement"):
            if not isinstance(row.get(key), int) or row[key] < 0:
                raise ValueError(f"problem2.batches[{i}].{key} 必须是非负整数")
        if row["improvement"] != row["baseline_span"] - row["optimized_span"]:
            raise ValueError(f"problem2.batches 第 {row['group']} 批必须满足 improvement = baseline − optimized")


def validate_order_outcomes(data: dict, facts: dict) -> None:
    if not isinstance(data, dict):
        raise ValueError("problem2.order_outcomes 缺失")
    for key in ("total", "improved", "unchanged", "worse"):
        if not isinstance(data.get(key), int) or data[key] < 0:
            raise ValueError(f"problem2.order_outcomes.{key} 必须是非负整数")
    if data["total"] != facts["orders"]:
        raise ValueError(f"problem2.order_outcomes.total 必须等于 facts.orders（{facts['orders']}）")
    if data["improved"] + data["unchanged"] + data["worse"] != data["total"]:
        raise ValueError("problem2.order_outcomes 三类计数之和必须等于总单数")


def validate_problem2(p2: dict, facts: dict) -> None:
    for key in ("definition", "boundary", "judgment", "reveal", "replay_note"):
        if not isinstance(p2.get(key), str) or not p2[key].strip():
            raise ValueError(f"problem2.{key} 缺失")
    for key in ("span_rule", "coexist", "order_change", "batches", "order_outcomes"):
        if p2.get(key) is None:
            raise ValueError(f"含 problem2 幕时必须提供 problem2.{key}")
    validate_span_rule(p2["span_rule"], facts)
    validate_coexist(p2["coexist"], facts)
    validate_order_change(p2["order_change"], facts)
    validate_batches_p2(p2["batches"], facts)
    validate_order_outcomes(p2["order_outcomes"], facts)
    for key in ("baseline_total", "optimized_total", "improvement_total", "improvement_pct"):
        if not isinstance(p2.get(key), (int, float)) or p2[key] < 0:
            raise ValueError(f"problem2.{key} 必须是非负数")
    if p2["improvement_total"] != p2["baseline_total"] - p2["optimized_total"]:
        raise ValueError("problem2.improvement_total 必须等于 baseline_total − optimized_total")
    if p2["baseline_total"] != sum(row["baseline_span"] for row in p2["batches"]):
        raise ValueError("problem2.baseline_total 必须等于逐批基线跨度之和")
    if p2["optimized_total"] != sum(row["optimized_span"] for row in p2["batches"]):
        raise ValueError("problem2.optimized_total 必须等于逐批优化跨度之和")
    if abs(p2["improvement_pct"] - round(100.0 * p2["improvement_total"] / p2["baseline_total"], 1)) > 1e-9:
        raise ValueError("problem2.improvement_pct 必须等于降幅百分比（保留一位小数）")
    counter = p2.get("counterexample")
    if not isinstance(counter, dict) or not isinstance(counter.get("order"), str) or not counter["order"].strip():
        raise ValueError("problem2.counterexample 需要一笔真实变差订单")
    for key in ("base_span", "opt_span"):
        if not isinstance(counter.get(key), int) or counter[key] < 0:
            raise ValueError(f"problem2.counterexample.{key} 必须是非负整数")
    if counter["opt_span"] <= counter["base_span"]:
        raise ValueError("problem2.counterexample 必须是优化后变差的订单（opt_span > base_span）")


def _int_list(value, length: int, label: str) -> None:
    if not isinstance(value, list) or len(value) != length or any(not isinstance(v, int) or v < 0 for v in value):
        raise ValueError(f"{label} 必须是长度 {length} 的非负整数列表")


def _replay_common(data: dict, facts: dict, batch_orders: int, label: str):
    if not isinstance(data, dict) or not isinstance(data.get("batch"), int) or data["batch"] < 1:
        raise ValueError(f"{label}.batch 缺失")
    steps = data.get("steps")
    if not isinstance(steps, list) or len(steps) != batch_orders:
        raise ValueError(f"{label}.steps 必须逐步覆盖 {batch_orders} 单")
    sequence = data.get("sequence")
    if not isinstance(sequence, list) or len(sequence) != len(steps) or any(not isinstance(o, str) or not o.strip() for o in sequence):
        raise ValueError(f"{label}.sequence 必须与 steps 等长的订单号列表")
    if not isinstance(data.get("replay_note"), str) or "回放" not in data["replay_note"]:
        raise ValueError(f"{label}.replay_note 必须明示这是已算结果的回放")
    seen = set()
    for i, step in enumerate(steps):
        if not isinstance(step, dict) or not isinstance(step.get("order"), str) or not step["order"].strip():
            raise ValueError(f"{label}.steps[{i}] 缺少订单号")
        if step["order"] in seen:
            raise ValueError(f"{label}.steps[{i}] 订单 {step['order']} 重复")
        seen.add(step["order"])
        if sequence[i] != step["order"]:
            raise ValueError(f"{label}.steps[{i}] 与 sequence 顺序不一致")
        if not isinstance(step.get("worker"), int) or not 1 <= step["worker"] <= facts["workers"]:
            raise ValueError(f"{label}.steps[{i}].worker 必须在 1..{facts['workers']}")
    return seen


def validate_marginal(data: dict, facts: dict, batch_orders: int) -> set:
    seen = _replay_common(data, facts, batch_orders, "problem3.marginal")
    running = [0] * facts["workers"]
    for i, step in enumerate(data["steps"]):
        worker_idx = step["worker"] - 1
        for key in ("dists", "deltas"):
            _int_list(step.get(key), facts["workers"], f"problem3.marginal.steps[{i}].{key}")
        dists, deltas = step["dists"], step["deltas"]
        if dists[worker_idx] - running[worker_idx] != deltas[worker_idx]:
            raise ValueError(f"problem3.marginal.steps[{i}] 被选工人的增量必须等于路线距离差")
        if deltas[worker_idx] != min(deltas):
            raise ValueError(f"problem3.marginal.steps[{i}] 被选工人必须是增量最小者")
        for k in range(facts["workers"]):
            if dists[k] < running[k]:
                raise ValueError(f"problem3.marginal.steps[{i}] 工人路线距离必须单调不减")
            if k != worker_idx and dists[k] != running[k]:
                raise ValueError(f"problem3.marginal.steps[{i}] 未选工人的路线距离不应变化")
        running = list(dists)
    if data.get("end_dists") != running:
        raise ValueError("problem3.marginal.end_dists 必须等于最后一步的五人路线距离")
    if not isinstance(data.get("end_makespan"), int) or data["end_makespan"] != max(running):
        raise ValueError("problem3.marginal.end_makespan 必须等于终点最大距离")
    return seen


def validate_lpt(data: dict, facts: dict, batch_orders: int) -> set:
    seen = _replay_common(data, facts, batch_orders, "problem3.lpt")
    running = [0] * facts["workers"]
    load_sum = 0
    for i, step in enumerate(data["steps"]):
        worker_idx = step["worker"] - 1
        if not isinstance(step.get("far_shelf"), int) or not 1 <= step["far_shelf"] <= facts["capacity"]:
            raise ValueError(f"problem3.lpt.steps[{i}].far_shelf 必须在 1..{facts['capacity']}")
        if not isinstance(step.get("load"), int) or step["load"] < 1:
            raise ValueError(f"problem3.lpt.steps[{i}].load 必须是正整数")
        _int_list(step.get("loads"), facts["workers"], f"problem3.lpt.steps[{i}].loads")
        loads = step["loads"]
        previous = list(running)
        if loads[worker_idx] - previous[worker_idx] != step["load"]:
            raise ValueError(f"problem3.lpt.steps[{i}] 被选工人的估算负载增量必须等于该单独立负载")
        if previous[worker_idx] != min(previous):
            raise ValueError(f"problem3.lpt.steps[{i}] 必须选择此前累计估算负载最小的工人")
        for k in range(facts["workers"]):
            if loads[k] < previous[k]:
                raise ValueError(f"problem3.lpt.steps[{i}] 工人估算负载必须单调不减")
            if k != worker_idx and loads[k] != previous[k]:
                raise ValueError(f"problem3.lpt.steps[{i}] 未选工人的估算负载不应变化")
        running = list(loads)
        load_sum += step["load"]
    if data.get("end_loads") != running:
        raise ValueError("problem3.lpt.end_loads 必须等于最后一步的五人估算负载")
    if sum(running) != load_sum:
        raise ValueError("problem3.lpt 终点估算负载合计必须等于各单独立负载之和")
    if not isinstance(data.get("load_note"), str) or "实际行走距离" not in data["load_note"]:
        raise ValueError("problem3.lpt.load_note 必须说明估算负载不是最终实际行走距离")
    return seen


def validate_final_routes(data: dict, facts: dict) -> None:
    if not isinstance(data, dict):
        raise ValueError("problem3.final 缺失")
    for key in ("lpt_before", "lpt_after", "degenerate"):
        _int_list(data.get(key), facts["workers"], f"problem3.final.{key}")
    if any(a > b for a, b in zip(data["lpt_after"], data["lpt_before"])):
        raise ValueError("problem3.final 每名工人的 2-opt 后距离不得超过 2-opt 前")
    for prefix, values in (("makespan_degenerate", data["degenerate"]), ("makespan_lpt", data["lpt_after"])):
        if not isinstance(data.get(prefix), int) or data[prefix] != max(values):
            raise ValueError(f"problem3.final.{prefix} 必须等于对应方案的最大距离")
    for prefix, values in (("spread_degenerate", data["degenerate"]), ("spread_lpt", data["lpt_after"])):
        if not isinstance(data.get(prefix), int) or data[prefix] != max(values) - min(values):
            raise ValueError(f"problem3.final.{prefix} 必须等于对应方案的极差")
    if data.get("degenerate_total") != sum(data["degenerate"]) or data.get("lpt_total") != sum(data["lpt_after"]):
        raise ValueError("problem3.final 合计必须等于五人距离之和")
    if not isinstance(data.get("before_note"), str) or not data["before_note"].strip():
        raise ValueError("problem3.final.before_note 缺失")


def validate_batches_p3(data: list, facts: dict) -> None:
    if not isinstance(data, list) or len(data) != facts["batch_count"]:
        raise ValueError(f"problem3.batches 必须包含全部 {facts['batch_count']} 批")
    seen = set()
    for i, row in enumerate(data):
        if not isinstance(row, dict) or not isinstance(row.get("group"), int):
            raise ValueError(f"problem3.batches[{i}] 缺少批号")
        if row["group"] in seen:
            raise ValueError(f"problem3.batches 批号 {row['group']} 重复")
        seen.add(row["group"])
        for key in ("orders", "degenerate_makespan", "lpt_makespan"):
            if not isinstance(row.get(key), int) or row[key] < 0:
                raise ValueError(f"problem3.batches[{i}].{key} 必须是非负整数")
        if row["orders"] < 1 or row["lpt_makespan"] > row["degenerate_makespan"]:
            raise ValueError(f"problem3.batches 第 {row['group']} 批订单数与两方案最大距离不合理")


def validate_problem3(p3: dict, facts: dict) -> None:
    for key in ("definition", "boundary", "replay_note"):
        if not isinstance(p3.get(key), str) or not p3[key].strip():
            raise ValueError(f"problem3.{key} 缺失")
    for key in ("batch", "batch_orders"):
        if not isinstance(p3.get(key), int) or p3[key] < 1:
            raise ValueError(f"problem3.{key} 必须是正整数")
    for key in ("workers", "marginal", "lpt", "final", "batches", "global"):
        if p3.get(key) is None:
            raise ValueError(f"含 problem3 幕时必须提供 problem3.{key}")
    workers = p3["workers"]
    if not isinstance(workers, list) or len(workers) != facts["workers"]:
        raise ValueError(f"problem3.workers 需要与分拣工人数一致（{facts['workers']} 项）")
    seen_workers = set()
    total_orders = 0
    for i, item in enumerate(workers):
        if not isinstance(item, dict) or not isinstance(item.get("worker"), int) or not 1 <= item["worker"] <= facts["workers"]:
            raise ValueError(f"problem3.workers[{i}].worker 无效")
        if item["worker"] in seen_workers:
            raise ValueError(f"problem3.workers 工人编号 {item['worker']} 重复")
        seen_workers.add(item["worker"])
        if not isinstance(item.get("distance"), int) or item["distance"] <= 0:
            raise ValueError(f"problem3.workers[{i}].distance 必须是正整数")
        if not isinstance(item.get("orders"), int) or item["orders"] < 1:
            raise ValueError(f"problem3.workers[{i}].orders 必须是正整数")
        task_order = item.get("task_order")
        if not isinstance(task_order, list) or len(task_order) != item["orders"] or any(not isinstance(o, str) or not o.strip() for o in task_order):
            raise ValueError(f"problem3.workers[{i}].task_order 必须是与订单数等长的订单号列表")
        total_orders += item["orders"]
    if seen_workers != set(range(1, facts["workers"] + 1)):
        raise ValueError("problem3.workers 工人编号不完整")
    if total_orders != p3["batch_orders"]:
        raise ValueError("problem3.workers 订单数合计必须等于 problem3.batch_orders")
    if not isinstance(p3.get("batch_makespan"), int) or p3["batch_makespan"] != max(item["distance"] for item in workers):
        raise ValueError("problem3.batch_makespan 必须等于工人实际距离的最大值")
    if not isinstance(p3.get("batch_total"), int) or p3["batch_total"] != sum(item["distance"] for item in workers):
        raise ValueError("problem3.batch_total 必须等于工人实际距离之和")
    seen_marginal = validate_marginal(p3["marginal"], facts, p3["batch_orders"])
    seen_lpt = validate_lpt(p3["lpt"], facts, p3["batch_orders"])
    if seen_marginal != seen_lpt:
        raise ValueError("problem3 两幕回放必须复用同一份订单顺序")
    validate_final_routes(p3["final"], facts)
    if p3["final"]["lpt_after"] != [item["distance"] for item in workers]:
        raise ValueError("problem3.final.lpt_after 必须与 workers 的实际距离一致")
    if p3["final"]["degenerate"] != p3["marginal"]["end_dists"]:
        raise ValueError("problem3.final.degenerate 必须与边际增量回放终点一致")
    validate_batches_p3(p3["batches"], facts)
    global_p3 = p3["global"]
    for key in ("max_degenerate", "max_lpt", "improved", "deg_total_dist", "lpt_total_dist"):
        if not isinstance(global_p3.get(key), int) or global_p3[key] < 0:
            raise ValueError(f"problem3.global.{key} 必须是非负整数")
    if global_p3["max_degenerate"] != max(row["degenerate_makespan"] for row in p3["batches"]):
        raise ValueError("problem3.global.max_degenerate 必须等于逐批退化最大距离的最大值")
    if global_p3["max_lpt"] != max(row["lpt_makespan"] for row in p3["batches"]):
        raise ValueError("problem3.global.max_lpt 必须等于逐批 LPT 最大距离的最大值")
    if global_p3["improved"] != sum(1 for row in p3["batches"] if row["lpt_makespan"] < row["degenerate_makespan"]):
        raise ValueError("problem3.global.improved 必须等于改善批数")


def validate_problem4(p4: dict, facts: dict) -> None:
    for key in ("definition", "judgment", "final_note", "replay_note", "orders_note", "chain_note", "assume_note"):
        if not isinstance(p4.get(key), str) or not p4[key].strip():
            raise ValueError(f"problem4.{key} 缺失")
    if "回放" not in p4["replay_note"] and "复核" not in p4["replay_note"]:
        raise ValueError("problem4.replay_note 必须明示这是已算结果的查看与复核")
    orders = p4.get("orders")
    if not isinstance(orders, list) or len(orders) < 2:
        raise ValueError("problem4.orders 需要至少两笔真实追踪订单")
    seen = set()
    for i, row in enumerate(orders):
        if not isinstance(row, dict) or not isinstance(row.get("order"), str) or not row["order"].strip():
            raise ValueError(f"problem4.orders[{i}].order 缺失")
        if row["order"] in seen:
            raise ValueError(f"problem4.orders 追踪订单 {row['order']} 重复")
        seen.add(row["order"])
        for key in ("batch", "kinds", "min_shelf", "max_shelf", "span", "worker", "task", "batch_orders", "batch_makespan"):
            if not isinstance(row.get(key), int) or row[key] < 0:
                raise ValueError(f"problem4.orders[{i}].{key} 必须是非负整数")
        if row["kinds"] < 1 or row["task"] < 1 or row["batch_orders"] < 1 or row["batch_makespan"] <= 0:
            raise ValueError(f"problem4.orders[{i}] 的 kinds/task/batch_orders/batch_makespan 必须为正")
        if row["batch"] < 1 or row["worker"] < 1 or row["worker"] > facts["workers"]:
            raise ValueError(f"problem4.orders[{i}] 的 batch 与 worker 必须有效（worker 在 1..{facts['workers']}）")
        if row["min_shelf"] < 1 or row["max_shelf"] > facts["capacity"] or row["span"] != row["max_shelf"] - row["min_shelf"]:
            raise ValueError(f"problem4.orders[{i}] 必须满足 span = max_shelf − min_shelf 且端点在 1..{facts['capacity']}")
    if not isinstance(p4.get("default_order"), str) or p4["default_order"] not in seen:
        raise ValueError("problem4.default_order 必须是追踪订单之一")
    chain = p4.get("chain")
    if not isinstance(chain, list) or len(chain) != 3:
        raise ValueError("problem4.chain 必须是相连的三段（分批/摆放/指派）")
    for i, seg in enumerate(chain):
        if not isinstance(seg, dict):
            raise ValueError(f"problem4.chain[{i}] 必须是对象")
        for key in ("id", "label", "name", "metric", "goal", "method", "result_note", "baseline_note", "files"):
            if not isinstance(seg.get(key), str) or not seg[key].strip():
                raise ValueError(f"problem4.chain[{i}].{key} 缺失")
        # link 是「本段结果作为下一段输入」的连接语：末段没有下一段，允许为空
        if i < 2 and (not isinstance(seg.get("link"), str) or not seg["link"].strip()):
            raise ValueError(f"problem4.chain[{i}].link 缺失（末段除外）")
        if not isinstance(seg.get("result"), int) or seg["result"] <= 0 or seg.get("result_unit") is None:
            raise ValueError(f"problem4.chain[{i}].result 必须是正整数且带 result_unit")
        if seg.get("baseline") is not None and (not isinstance(seg["baseline"], int) or seg["baseline"] < 0):
            raise ValueError(f"problem4.chain[{i}].baseline 必须是非负整数或 null（无对照基线时）")
    if len({seg["id"] for seg in chain}) != 3:
        raise ValueError("problem4.chain 的 id 必须互不相同")
    if chain[0]["result"] != facts["batch_count"]:
        raise ValueError("problem4.chain[0].result（分批批数）必须等于 facts.batch_count")
    if facts["full_batches"] > facts["batch_count"] and str(facts["full_batches"]) not in chain[0]["result_note"]:
        raise ValueError("problem4.chain[0].result_note 必须给出顶满批数")
    p2 = p3 = None
    assumptions = p4.get("assumptions")
    if not isinstance(assumptions, list) or len(assumptions) < 3:
        raise ValueError("problem4.assumptions 需要至少三条口径依赖")
    stages = ("batch", "place", "assign")
    seen_assume = set()
    for i, item in enumerate(assumptions):
        if not isinstance(item, dict):
            raise ValueError(f"problem4.assumptions[{i}] 必须是对象")
        for key in ("id", "label", "detail"):
            if not isinstance(item.get(key), str) or not item[key].strip():
                raise ValueError(f"problem4.assumptions[{i}].{key} 缺失")
        if item["id"] in seen_assume:
            raise ValueError(f"problem4.assumptions 口径 {item['id']} 重复")
        seen_assume.add(item["id"])
        affects = item.get("affects")
        if not isinstance(affects, list) or not affects:
            raise ValueError(f"problem4.assumptions[{i}].affects 不能为空")
        for note in affects:
            if not isinstance(note, dict) or note.get("stage") not in stages or not isinstance(note.get("note"), str) or not note["note"].strip():
                raise ValueError(f"problem4.assumptions[{i}].affects 每项需要 stage（batch/place/assign）与 note")
    statements = p4.get("statements")
    if not isinstance(statements, list) or len(statements) < 4:
        raise ValueError("problem4.statements 需要至少四条判断陈述")
    seen_stmt = set()
    answers = set()
    for i, stmt in enumerate(statements):
        if not isinstance(stmt, dict):
            raise ValueError(f"problem4.statements[{i}] 必须是对象")
        for key in ("id", "text", "explain", "evidence"):
            if not isinstance(stmt.get(key), str) or not stmt[key].strip():
                raise ValueError(f"problem4.statements[{i}].{key} 缺失")
        if stmt["id"] in seen_stmt:
            raise ValueError(f"problem4.statements 陈述 {stmt['id']} 重复")
        seen_stmt.add(stmt["id"])
        if stmt.get("answer") not in ("fact", "limit"):
            raise ValueError(f"problem4.statements[{i}].answer 必须是 fact 或 limit")
        answers.add(stmt["answer"])
    if answers != {"fact", "limit"}:
        raise ValueError("problem4.statements 的答案必须同时覆盖 fact 与 limit")


def validate_trace(trace: dict, facts: dict) -> None:
    if not isinstance(trace, dict):
        raise ValueError("global.trace 缺失")
    if not isinstance(trace.get("order"), str) or not trace["order"].strip():
        raise ValueError("global.trace.order 缺失")
    for key in ("order_kinds", "batch_makespan"):
        if not isinstance(trace.get(key), int) or trace[key] <= 0:
            raise ValueError(f"global.trace.{key} 必须是正整数")
    batch = trace.get("batch")
    if not isinstance(batch, dict) or not isinstance(batch.get("group"), int) or batch["group"] < 1 or not isinstance(batch.get("order_count"), int) or batch["order_count"] < 1:
        raise ValueError("global.trace.batch 需要 group 与 order_count")
    span = trace.get("span")
    if not isinstance(span, dict) or not all(isinstance(span.get(k), int) for k in ("min_shelf", "max_shelf", "distance")):
        raise ValueError("global.trace.span 需要 min_shelf / max_shelf / distance")
    if span["min_shelf"] < 1 or span["max_shelf"] < span["min_shelf"] or span["distance"] != span["max_shelf"] - span["min_shelf"]:
        raise ValueError("global.trace.span 必须满足 distance = max_shelf - min_shelf 且端点有效")
    assign = trace.get("assign")
    if not isinstance(assign, dict) or not isinstance(assign.get("worker"), int) or not 1 <= assign["worker"] <= facts["workers"] or not isinstance(assign.get("task"), int) or assign["task"] < 1:
        raise ValueError(f"global.trace.assign 的 worker 必须在 1..{facts['workers']} 且 task 为正整数")
    workers = trace.get("workers")
    if not isinstance(workers, list) or len(workers) != facts["workers"]:
        raise ValueError(f"global.trace.workers 需要与分拣工人数一致（{facts['workers']} 项）")
    for i, item in enumerate(workers):
        if not isinstance(item, dict) or not isinstance(item.get("worker"), int) or not 1 <= item["worker"] <= facts["workers"] or not isinstance(item.get("distance"), int) or item["distance"] <= 0 or not isinstance(item.get("orders"), int) or item["orders"] < 0:
            raise ValueError(f"global.trace.workers[{i}] 需要 worker / distance / orders")
    if {item["worker"] for item in workers} != set(range(1, facts["workers"] + 1)):
        raise ValueError("global.trace.workers 的工人编号不完整")
    if max(item["distance"] for item in workers) != trace["batch_makespan"]:
        raise ValueError("global.trace.batch_makespan 必须等于 workers 中最大的 distance")
    if sum(item["orders"] for item in workers) != batch["order_count"]:
        raise ValueError("global.trace.workers 的订单数合计必须等于 batch.order_count")
    for key in ("replay_note", "boundary_note"):
        if not isinstance(trace.get(key), str) or not trace[key].strip():
            raise ValueError(f"global.trace.{key} 缺失")


def validate(config: dict) -> None:
    if config.get("schema_version") != 1 or not isinstance(config.get("case_id"), str) or not re.fullmatch(r"[a-z0-9_-]+", config["case_id"]):
        raise ValueError("schema_version 或 case_id 无效")
    if not isinstance(config.get("title"), str) or not config["title"].strip():
        raise ValueError("title 缺失")
    facts = config.get("facts")
    for key in ("orders", "detail_rows", "item_kinds", "capacity", "workers", "batch_count", "full_batches"):
        if not isinstance(facts, dict) or not isinstance(facts.get(key), int) or facts[key] < 0:
            raise ValueError(f"facts.{key} 必须是非负整数")
    if facts["capacity"] < 1 or facts["batch_count"] < 1:
        raise ValueError("facts.capacity 和 facts.batch_count 必须大于零")
    refs = config.get("source_refs")
    if not isinstance(refs, dict):
        raise ValueError("source_refs 缺失")
    for key, ref in refs.items():
        if not isinstance(ref, dict) or not all(isinstance(ref.get(k), str) and ref[k].strip() for k in ("file", "field", "method")):
            raise ValueError(f"source_refs.{key} 缺少文件、字段或方法")
    samples = config.get("samples")
    if not isinstance(samples, list) or len(samples) < 2:
        raise ValueError("samples 至少需要两批真实数据")
    groups = set()
    for i, sample in enumerate(samples):
        if not isinstance(sample, dict):
            raise ValueError(f"samples[{i}] 必须是对象")
        for key in ("group", "orders", "summed_kinds", "union_kinds", "duplicate_mentions"):
            if not isinstance(sample.get(key), int) or sample[key] < 0:
                raise ValueError(f"samples[{i}].{key} 必须是非负整数")
        if sample["group"] in groups or sample["summed_kinds"] - sample["union_kinds"] != sample["duplicate_mentions"]:
            raise ValueError(f"samples[{i}] 的批号或重复计数不一致")
        if sample["union_kinds"] > facts["capacity"]:
            raise ValueError(f"samples[{i}] 超过货架容量")
        groups.add(sample["group"])
    for section in SCENE_KINDS:
        data = config.get(section)
        if not isinstance(data, dict) or not isinstance(data.get("title"), str):
            raise ValueError(f"{section}.title 缺失")
        validate_scenes(section, data, refs)
    if len(config["global"].get("objects", [])) != 4 or len(config["global"].get("questions", [])) != 3:
        raise ValueError("global.objects 需要四项且 global.questions 需要三项")
    for i, obj in enumerate(config["global"]["objects"]):
        if obj.get("fact") not in facts or not all(isinstance(obj.get(k), str) and obj[k].strip() for k in ("id", "label", "detail", "unit")):
            raise ValueError(f"global.objects[{i}] 无效")
    for i, item in enumerate(config["global"]["questions"]):
        if not all(isinstance(item.get(k), str) and item[k].strip() for k in ("id", "label", "action", "output", "file")):
            raise ValueError(f"global.questions[{i}] 无效")
    if any((scene.get("kind") or scene.get("id")) == "trace" for scene in config["global"]["scenes"]):
        validate_trace(config["global"].get("trace"), facts)
    for kind in ("union_rule", "process", "scatter"):
        if any((scene.get("kind") or scene.get("id")) == kind for scene in config["problem1"]["scenes"]):
            validator = {"union_rule": validate_union_rule, "process": validate_process, "scatter": validate_scatter}[kind]
            data = config["problem1"].get(kind)
            if data is None:
                raise ValueError(f"含 {kind} 幕时必须提供 problem1.{kind}")
            validator(data, facts)
    if "problem2" in SCENE_KINDS:
        p2 = config.get("problem2")
        if not isinstance(p2, dict):
            raise ValueError("problem2 段缺失")
        validate_problem2(p2, facts)
    if "problem3" in SCENE_KINDS:
        p3 = config.get("problem3")
        if not isinstance(p3, dict):
            raise ValueError("problem3 段缺失")
        validate_problem3(p3, facts)
    if "problem4" in SCENE_KINDS:
        p4 = config.get("problem4")
        if not isinstance(p4, dict):
            raise ValueError("problem4 段缺失")
        validate_problem4(p4, facts)
        chain = p4["chain"]
        if chain[1]["result"] != config["problem2"]["optimized_total"] or chain[1]["baseline"] != config["problem2"]["baseline_total"]:
            raise ValueError("problem4.chain[1] 必须与 problem2 的基线/优化合计勾稽一致")
        if chain[2]["result"] != config["problem3"]["global"]["max_lpt"] or chain[2]["baseline"] != config["problem3"]["global"]["max_degenerate"]:
            raise ValueError("problem4.chain[2] 必须与 problem3 的全局口径勾稽一致")
    for key in ("definition", "limit_note", "result_note", "boundary", "judgment", "reveal"):
        if not isinstance(config["problem1"].get(key), str) or not config["problem1"][key].strip():
            raise ValueError(f"problem1.{key} 缺失")


def render(config: dict, section: str) -> str:
    validate(config)
    shell = (ROOT / "src" / "shell.html").read_text(encoding="utf-8")
    css = (ROOT / "src" / "theme.css").read_text(encoding="utf-8")
    js = (ROOT / "src" / "lesson.js").read_text(encoding="utf-8")
    data = json.dumps(config, ensure_ascii=False, separators=(",", ":"))
    data = data.replace("<", "\\u003c").replace("&", "\\u0026")
    html = (
        shell.replace("__PAGE_TITLE__", escape(config[section]["title"]))
        .replace("__SECTION__", section)
        .replace("/* __STYLE__ */", css)
        .replace("/* __SCRIPT__ */", js)
        .replace("__DATA__", data)
    )
    if "__STYLE__" in html or "__SCRIPT__" in html or "__DATA__" in html or "http://" in html or "https://" in html:
        raise ValueError("生成文件仍有占位符或外链")
    return html


def preview_host(html: str, title: str) -> str:
    return (
        '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1">'
        f'<title>{escape(title)} · iframe 预览</title>'
        '<style>body{margin:0;background:#eaf0ef;font:15px system-ui;color:#173238}'
        'header{height:48px;display:flex;align-items:center;justify-content:space-between;padding:0 18px}'
        'button{padding:6px 14px;cursor:pointer}iframe{display:block;width:min(100%,1480px);height:clamp(480px,calc(100dvh - 210px),1040px);margin:auto;border:1px solid #cbdcda;background:white}'
        'body.full header{display:none}body.full iframe{width:100%;height:100dvh;border:0}</style></head><body>'
        f'<header><span>{escape(title)} · 模拟平台容器</span><button id="full" onclick="document.body.classList.toggle(\'full\')">全屏 / 返回</button></header>'
        '<iframe title="可视化演示" sandbox="allow-scripts allow-forms allow-downloads" '
        f'srcdoc="{escape(html, quote=True)}"></iframe></body></html>'
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", type=Path, default=ROOT / "fixtures" / "p14.json")
    parser.add_argument("--out-dir", type=Path, default=ROOT / ".artifacts")
    args = parser.parse_args()
    config = json.loads(args.config.read_text(encoding="utf-8"))
    validate(config)
    args.out_dir.mkdir(parents=True, exist_ok=True)
    for section in SCENE_KINDS:
        html = render(config, section)
        target = args.out_dir / f"{config['case_id']}-{section}.html"
        target.write_text(html, encoding="utf-8")
        (args.out_dir / f"preview-{section}.html").write_text(preview_host(html, config[section]["title"]), encoding="utf-8")
        print(f"已生成：{target}")


if __name__ == "__main__":
    main()
