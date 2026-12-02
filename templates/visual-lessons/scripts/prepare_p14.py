"""Derive the P14 lesson fixture from the attachment and recorded outputs."""

from __future__ import annotations

import argparse
import csv
import json
from collections import defaultdict
from pathlib import Path


SMYY_ROOT = Path(__file__).resolve().parents[3]
TEMPLATE_ROOT = Path(__file__).resolve().parents[1]
DEFAULT_ORDERS = (
    SMYY_ROOT.parents[1]
    / "华中杯历届赛题和优秀作品"
    / "十四届"
    / "A题 分拣系统优化问题"
    / "A题 附件"
    / "附件1：订单信息.csv"
)
DEFAULT_RESULTS = SMYY_ROOT / "public" / "cases" / "p14" / "code" / "output"


def rows(path: Path) -> list[dict[str, str]]:
    with path.open("r", encoding="utf-8-sig", newline="") as stream:
        return list(csv.DictReader(stream))


def derive(orders_path: Path, results_dir: Path) -> dict:
    order_rows = rows(orders_path)
    assignments = rows(results_dir / "result1.csv")
    placements = rows(results_dir / "result2.csv")
    summaries = rows(results_dir / "batch_summary.csv")
    worker_rows = rows(results_dir / "result3.csv")
    assign_summaries = rows(results_dir / "assignment_summary.csv")
    trace_examples = rows(results_dir / "trace_examples.csv")
    baseline_rows = rows(results_dir / "placement_baseline.csv")
    placement_rows = rows(results_dir / "placement_summary.csv")
    assign_baseline_rows = rows(results_dir / "assignment_baseline.csv")
    trace_assign_rows = rows(results_dir / "trace_assignment.csv")
    if not order_rows or not assignments or not placements or not summaries or not worker_rows or not assign_summaries:
        raise ValueError("P14 输入或结果 CSV 为空")
    if not baseline_rows or not placement_rows:
        raise ValueError("placement_baseline.csv 或 placement_summary.csv 为空")
    if not assign_baseline_rows or not trace_assign_rows:
        raise ValueError("assignment_baseline.csv 或 trace_assignment.csv 为空")

    order_items: dict[str, set[str]] = defaultdict(set)
    for row in order_rows:
        order_items[row["OrderNo"]].add(row["ItemNo"])

    order_to_group: dict[str, int] = {}
    group_orders: dict[int, list[str]] = defaultdict(list)
    for row in assignments:
        order, group = row["OrderNo"], int(row["GroupNo"])
        if order in order_to_group:
            raise ValueError(f"result1.csv 重复订单：{order}")
        order_to_group[order] = group
        group_orders[group].append(order)
    if set(order_to_group) != set(order_items):
        raise ValueError("原始订单与 result1.csv 订单集合不一致")

    group_items: dict[int, set[str]] = defaultdict(set)
    for row in placements:
        group_items[int(row["GroupNo"])].add(row["ItemNo"])
    if set(group_items) != set(group_orders):
        raise ValueError("result2.csv 与 result1.csv 的批次集合不一致")

    summary_by_group = {int(row["GroupNo"]): row for row in summaries}
    if set(summary_by_group) != set(group_orders):
        raise ValueError("batch_summary.csv 的批次集合不一致")

    unions: dict[int, set[str]] = {}
    for group, ids in group_orders.items():
        union = set().union(*(order_items[order] for order in ids))
        summary = summary_by_group[group]
        if union != group_items[group] or len(ids) != int(summary["OrderCount"]) or len(union) != int(summary["ItemKinds"]):
            raise ValueError(f"第 {group} 批与 result2.csv 或 batch_summary.csv 不一致")
        unions[group] = union

    samples = []
    for group in (1, 2):
        ids = group_orders[group]
        union = unions[group]
        summed = sum(len(order_items[order]) for order in ids)
        samples.append(
            {
                "group": group,
                "orders": len(ids),
                "summed_kinds": summed,
                "union_kinds": len(union),
                "duplicate_mentions": summed - len(union),
            }
        )

    batch_count = len(group_orders)
    full_batches = sum(len(union) == 200 for union in unions.values())
    facts = {
        "orders": len(order_items),
        "detail_rows": len(order_rows),
        "item_kinds": len({row["ItemNo"] for row in order_rows}),
        "capacity": 200,
        "workers": 5,
        "batch_count": batch_count,
        "full_batches": full_batches,
    }
    if (facts["orders"], facts["detail_rows"], facts["item_kinds"], batch_count) != (
        923,
        20340,
        1941,
        78,
    ):
        raise ValueError("P14 数据规模与已核验案例口径不一致")
    if (samples[0]["union_kinds"], samples[1]["orders"], samples[1]["summed_kinds"], samples[1]["union_kinds"]) != (198, 27, 608, 200):
        raise ValueError("P14 第 1/2 批关键示例值不一致")

    # ---- 全局第 3 幕：一条真实订单串起三问（已算结果的交互回放）
    TRACE_ORDER = "D0031"
    if TRACE_ORDER not in order_items:
        raise ValueError(f"追踪样例订单 {TRACE_ORDER} 不在附件 1 中")
    trace_group = order_to_group[TRACE_ORDER]
    trace_kinds = len(order_items[TRACE_ORDER])
    trace_order_count = len(group_orders[trace_group])
    assign_hits = [row for row in worker_rows if row["OrderNo"] == TRACE_ORDER]
    if len(assign_hits) != 1:
        raise ValueError(f"result3.csv 中 {TRACE_ORDER} 应恰好出现一次")
    worker_no, task_no = int(assign_hits[0]["WorkerNo"]), int(assign_hits[0]["TaskNo"])
    shelf_map = {row["ItemNo"]: int(row["ShelfNo"]) for row in placements if int(row["GroupNo"]) == trace_group}
    missing = order_items[TRACE_ORDER] - set(shelf_map)
    if missing:
        raise ValueError(f"追踪订单货品在 result2.csv 缺失货架号：{sorted(missing)[:3]}")
    trace_shelves = {shelf_map[item] for item in order_items[TRACE_ORDER]}
    min_shelf, max_shelf = min(trace_shelves), max(trace_shelves)
    summary_row = next((row for row in assign_summaries if int(row["GroupNo"]) == trace_group), None)
    if summary_row is None:
        raise ValueError(f"assignment_summary.csv 缺少第 {trace_group} 批")
    workers_list = [
        {"worker": w, "distance": int(summary_row[f"W{w}Dist"]), "orders": int(summary_row[f"W{w}Orders"])}
        for w in range(1, facts["workers"] + 1)
    ]
    makespan = int(summary_row["Makespan"])
    example_values = {row["环节"]: row["值"] for row in trace_examples}
    expected_examples = {
        "订单": TRACE_ORDER,
        "问题1 批次": str(trace_group),
        "问题2 拣选距离": str(max_shelf - min_shelf),
        "问题3 指派": f"工人{worker_no} 第{task_no}单",
        "该批完工距离": str(makespan),
    }
    for key, value in expected_examples.items():
        if example_values.get(key) != value:
            raise ValueError(f"trace_examples.csv 的「{key}」={example_values.get(key)!r} 与结果表复算 {value!r} 不一致")
    if (TRACE_ORDER, trace_kinds, trace_group, min_shelf, max_shelf, worker_no, task_no, makespan) != ("D0031", 109, 3, 1, 200, 1, 1, 828):
        raise ValueError("P14 追踪样例关键值与指导书已核验口径不一致")

    # ---- 问题一四幕：贪心复算模拟必须逐批还原 result1.csv，回放才是"已算结果的过程回放"
    greedy_order = sorted(order_items, key=lambda o: (-len(order_items[o]), o))
    simulated: list[dict] = []
    for oid in greedy_order:
        kinds = order_items[oid]
        best_idx, best_inc = None, None
        for i, batch in enumerate(simulated):
            inc = len(kinds - batch["items"])
            if batch["union_size"] + inc <= 200 and (best_inc is None or inc < best_inc or (inc == best_inc and i < best_idx)):
                best_idx, best_inc = i, inc
        if best_idx is None:
            simulated.append({"items": set(kinds), "orders": [oid], "union_size": len(kinds)})
        else:
            batch = simulated[best_idx]
            batch["items"] |= kinds
            batch["orders"].append(oid)
            batch["union_size"] = len(batch["items"])
    if len(simulated) != batch_count or any(
        sorted(batch["orders"]) != sorted(group_orders[group]) for group, batch in zip(range(1, batch_count + 1), simulated)
    ):
        raise ValueError("贪心复算模拟与 result1.csv 分组不一致，禁止生成回放数据")

    # 幕 1：第 2 批前两笔真实订单（贪心序）解释去重
    batch2_orders = simulated[1]["orders"]
    pair = batch2_orders[:2]
    kinds_a, kinds_b = order_items[pair[0]], order_items[pair[1]]
    shared = sorted(kinds_a & kinds_b)
    union_rule = {
        "batch": 2,
        "order_a": pair[0],
        "order_b": pair[1],
        "kinds_a": len(kinds_a),
        "kinds_b": len(kinds_b),
        "shared": shared,
        "union_kinds": len(kinds_a | kinds_b),
        "note": "同一种货品出现在两笔订单里，合批后只占一个货架位：相加时它被数了两次，并集里只数一次。",
    }
    if (union_rule["kinds_a"], union_rule["kinds_b"], len(shared), union_rule["union_kinds"]) != (118, 78, 3, 193):
        raise ValueError("P14 并集规则样例关键值与已核验口径不一致")
    if set(pair) - set(group_orders[2]):
        raise ValueError("并集规则样例订单不在第 2 批")

    # 幕 2：第 2 批 27 笔订单的滑杆回放（顺序 = 贪心赋单顺序）
    process_sequence = batch2_orders
    cum_sum: list[int] = []
    cum_union: list[int] = []
    running_sum = 0
    running_union: set[str] = set()
    for oid in process_sequence:
        running_sum += len(order_items[oid])
        running_union |= order_items[oid]
        cum_sum.append(running_sum)
        cum_union.append(len(running_union))
    full_at = next((i + 1 for i, value in enumerate(cum_union) if value == 200), None)
    process = {
        "batch": 2,
        "sequence": process_sequence,
        "kinds": [len(order_items[oid]) for oid in process_sequence],
        "cum_sum": cum_sum,
        "cum_union": cum_union,
        "marker_full_at": full_at,
        "marker_end_at": len(process_sequence),
        "end_sum": cum_sum[-1],
        "end_union": cum_union[-1],
        "end_duplicates": cum_sum[-1] - cum_union[-1],
        "replay_note": "滑杆是已算结果的过程回放：顺序与数值取自实跑分组（贪心赋单顺序），页面不重新分批。",
    }
    if len(set(process_sequence)) != 27 or set(process_sequence) != set(group_orders[2]):
        raise ValueError("回放序列与第 2 批订单集合不一致")
    if any(b <= a for a, b in zip(cum_sum, cum_sum[1:])) or any(b < a for a, b in zip(cum_union, cum_union[1:])):
        raise ValueError("回放累计曲线必须单调不减")
    if max(cum_union) != 200 or any(value > 200 for value in cum_union):
        raise ValueError("回放并集超过容量上限")
    if (process["end_sum"], process["end_union"], process["end_duplicates"], full_at) != (608, 200, 408, 20):
        raise ValueError("P14 回放端点与已核验口径不一致")
    if any(cum_union[i] - cum_union[i - 1] != 0 for i in range(full_at, len(cum_union))):
        raise ValueError("并集达容量后不应再有新增货品")

    # 幕 3：78 批散点（每批订单数 × 并集种类数）
    scatter = [
        {
            "group": group,
            "orders": len(ids),
            "summed_kinds": sum(len(order_items[oid]) for oid in ids),
            "union_kinds": len(unions[group]),
            "duplicate_mentions": sum(len(order_items[oid]) for oid in ids) - len(unions[group]),
        }
        for group, ids in sorted(group_orders.items())
    ]
    if len(scatter) != batch_count or any(
        point["union_kinds"] > 200 or point["duplicate_mentions"] != point["summed_kinds"] - point["union_kinds"] for point in scatter
    ):
        raise ValueError("散点数据与容量或重复计数口径不一致")
    if sum(1 for point in scatter if point["union_kinds"] == 200) != full_batches:
        raise ValueError("散点顶满批数与 facts.full_batches 不一致")

    # ---- 问题二五幕：摆放。基线货架号按 sorting_optimization.py 规则逐批重建（货品编号字典序 → 1..m 号架），
    #      逐批基线/优化跨度必须与 placement_baseline.csv / result2.csv 复算一致，才允许构建页面。
    opt_shelf: dict[int, dict[str, int]] = defaultdict(dict)
    for row in placements:
        opt_shelf[int(row["GroupNo"])][row["ItemNo"]] = int(row["ShelfNo"])
    base_shelf: dict[tuple[int, str], int] = {}
    for group in sorted(group_items):
        for rank, item in enumerate(sorted(group_items[group])):
            base_shelf[(group, item)] = rank + 1

    def _span(order: str, shelf_fn) -> tuple[int, int, int]:
        group = order_to_group[order]
        values = [shelf_fn(group, item) for item in order_items[order]]
        return min(values), max(values), max(values) - min(values)

    base_spans = {order: _span(order, lambda g, it: base_shelf[(g, it)]) for order in order_items}
    opt_spans = {order: _span(order, lambda g, it: opt_shelf[g][it]) for order in order_items}

    batches_p2 = []
    for group in sorted(group_orders):
        ids = group_orders[group]
        base_sum = sum(base_spans[o][2] for o in ids)
        opt_sum = sum(opt_spans[o][2] for o in ids)
        batches_p2.append({
            "group": group,
            "orders": len(ids),
            "baseline_span": base_sum,
            "optimized_span": opt_sum,
            "improvement": base_sum - opt_sum,
        })
    baseline_by_group = {int(r["GroupNo"]): r for r in baseline_rows if r["GroupNo"] != "合计"}
    if set(baseline_by_group) != set(group_orders):
        raise ValueError("placement_baseline.csv 与 result1.csv 的批次集合不一致")
    for row in batches_p2:
        ref = baseline_by_group[row["group"]]
        if (int(ref["OrderCount"]), int(ref["BaselineSpan"]), int(ref["OptimizedSpan"])) != (
            row["orders"], row["baseline_span"], row["optimized_span"]
        ):
            raise ValueError(f"第 {row['group']} 批基线复算与 placement_baseline.csv 不一致")
    total_row = next((r for r in baseline_rows if r["GroupNo"] == "合计"), None)
    baseline_total = sum(r["baseline_span"] for r in batches_p2)
    optimized_total = sum(r["optimized_span"] for r in batches_p2)
    if total_row is None or (baseline_total, optimized_total) != (int(total_row["BaselineSpan"]), int(total_row["OptimizedSpan"])):
        raise ValueError("问题二合计与 placement_baseline.csv 合计行不一致")
    placement_total = sum(int(r["PickupSpanSum"]) for r in placement_rows)
    if len(placement_rows) != batch_count or placement_total != optimized_total:
        raise ValueError("placement_summary.csv 的 PickupSpanSum 合计与 result2.csv 复算不一致")
    improvement_total = baseline_total - optimized_total
    improvement_pct = round(100.0 * improvement_total / baseline_total, 1)
    if (baseline_total, optimized_total, improvement_total, improvement_pct) != (154716, 83922, 70794, 45.8):
        raise ValueError("P14 问题二总量口径与已核验案例不一致")
    if any(r["improvement"] <= 0 for r in batches_p2):
        raise ValueError("placement_baseline.csv 口径下全部批次均应改善")

    # 幕 1：跨度只看端点（默认 D0031，可切换 D0243）
    span_cases = []
    for oid in ("D0031", "D0243"):
        if oid not in order_items:
            raise ValueError(f"跨度样例订单 {oid} 不在附件 1 中")
        mn, mx, sp = opt_spans[oid]
        span_cases.append({
            "order": oid, "batch": order_to_group[oid], "kinds": len(order_items[oid]),
            "min_shelf": mn, "max_shelf": mx, "span": sp,
        })
    if [(c["order"], c["batch"], c["kinds"], c["span"]) for c in span_cases] != [
        ("D0031", 3, 109, 199), ("D0243", 1, 1, 0),
    ]:
        raise ValueError("跨度端点样例与已核验口径不一致")

    # 幕 2：共现货品对（默认 P0489/P1820；含一对优化后距离反而变远的反例对）
    pair_group = 3
    pair_defs = [("P0489", "P1820"), ("P0489", "P1865"), ("P1071", "P1818"), ("P0812", "P1660"), ("P0275", "P0768")]
    coexist_pairs = []
    for item_a, item_b in pair_defs:
        for item in (item_a, item_b):
            if item not in group_items[pair_group]:
                raise ValueError(f"共现样例货品 {item} 不在第 {pair_group} 批")
        co = sum(1 for o in group_orders[pair_group] if item_a in order_items[o] and item_b in order_items[o])
        coexist_pairs.append({
            "item_a": item_a, "item_b": item_b, "co_orders": co,
            "base_a": base_shelf[(pair_group, item_a)], "base_b": base_shelf[(pair_group, item_b)],
            "opt_a": opt_shelf[pair_group][item_a], "opt_b": opt_shelf[pair_group][item_b],
        })
    first = coexist_pairs[0]
    if (first["item_a"], first["item_b"], first["co_orders"], first["base_a"], first["base_b"], first["opt_a"], first["opt_b"]) != (
        "P0489", "P1820", 4, 51, 189, 15, 16
    ):
        raise ValueError("共现样例对与已核验口径不一致")

    # 幕 3：一笔订单与一批的前后变化（第 3 批，默认 D0470）
    change_batch = 3
    change_orders = []
    for oid in sorted(group_orders[change_batch]):
        bmn, bmx, bsp = base_spans[oid]
        omn, omx, osp = opt_spans[oid]
        change_orders.append({
            "order": oid,
            "base_min": bmn, "base_max": bmx, "base_span": bsp,
            "opt_min": omn, "opt_max": omx, "opt_span": osp,
        })
    batch_base = sum(r["base_span"] for r in change_orders)
    batch_opt = sum(r["opt_span"] for r in change_orders)
    d0470 = next(r for r in change_orders if r["order"] == "D0470")
    if (len(change_orders), batch_base, batch_opt) != (29, 4151, 2748):
        raise ValueError("第 3 批前后跨度合计与已核验口径不一致")
    if (d0470["base_min"], d0470["base_max"], d0470["base_span"], d0470["opt_min"], d0470["opt_max"], d0470["opt_span"]) != (
        32, 200, 168, 70, 94, 24
    ):
        raise ValueError("D0470 前后区间与已核验口径不一致")

    # 幕 5：逐单结果计数与变差反例
    improved = sum(1 for o in order_items if opt_spans[o][2] < base_spans[o][2])
    unchanged = sum(1 for o in order_items if opt_spans[o][2] == base_spans[o][2])
    worse = sum(1 for o in order_items if opt_spans[o][2] > base_spans[o][2])
    counter = {"order": "D0031", "base_span": base_spans["D0031"][2], "opt_span": opt_spans["D0031"][2]}
    if (len(order_items), improved, unchanged, worse) != (923, 871, 29, 23):
        raise ValueError("逐单结果计数与已核验口径不一致")
    if (counter["base_span"], counter["opt_span"]) != (197, 199):
        raise ValueError("变差反例 D0031 的前后跨度与已核验口径不一致")

    problem2 = {
        "title": "问题二 · 货架摆放",
        "eyebrow": "问题二 · 摆放",
        "definition": "拣选距离 = 该订单货品货架号的 max − min；摆放目标是压低全部批次所有订单的跨度之和。",
        "boundary": "83922 是该算法在实跑中的可行结果，未证明理论最小；各批独立摆放，互不共享货架。",
        "judgment": "你的判断是？",
        "reveal": "按原始订单、字典序基线和 result2.csv 逐单复算：923 单中 871 单改善、29 单不变、23 单变差。D0031 就是反例——基线跨度 197，优化后 199。整体目标改善允许局部变差。",
        "replay_note": "本段交互是已算结果的查看和对照：数值全部来自实跑 CSV 复算，页面不做实时优化。",
        "span_rule": {
            "cases": span_cases,
            "note": "跨批查货架必须同时使用 GroupNo：同一种货品在不同批会占不同架位，仅按货号跨批关联会读出多个位置。",
        },
        "coexist": {
            "batch": pair_group,
            "pairs": coexist_pairs,
            "mechanism": "摆放算法：共现加权排序初始化 ＋ 定种子交换局部搜索。",
            "caveat": "货品对距离只是解释机制的例子，实际优化目标是全批订单跨度之和；不能把某一对的前后变化当成整体效果证明。",
        },
        "order_change": {
            "batch": change_batch,
            "orders": change_orders,
            "default_order": "D0470",
            "batch_base_span": batch_base,
            "batch_opt_span": batch_opt,
            "note": "可以切换查看第 3 批每笔真实订单的前后跨度；有的订单变化不大甚至变差，不能暗示每单都改善。",
        },
        "batches": batches_p2,
        "baseline_total": baseline_total,
        "optimized_total": optimized_total,
        "improvement_total": improvement_total,
        "improvement_pct": improvement_pct,
        "order_outcomes": {"total": len(order_items), "improved": improved, "unchanged": unchanged, "worse": worse},
        "counterexample": counter,
        "scenes": [
            {"id": "span-rule", "kind": "span_rule", "title": "跨度只看两端：max − min", "question": "为什么拣选距离只由区间端点决定？", "sources": ["orders", "assignments", "placements"]},
            {"id": "coexist", "kind": "coexist", "title": "共现为何影响摆放", "question": "经常同单出现的货品，摆放前后发生了什么变化？", "sources": ["orders", "placements", "placement_baseline"]},
            {"id": "order-change", "kind": "order_change", "title": "一笔订单与一批的前后变化", "question": "摆放优化后，订单和批次的跨度变成多少？", "sources": ["orders", "assignments", "placements", "placement_baseline"]},
            {"id": "batch-effect", "kind": "batch_effect", "title": "78 批的整体效果", "question": "优化在全部分批上省了多少拣选距离？", "sources": ["placement_baseline", "placement_summary", "placements"]},
            {"id": "boundary", "kind": "boundary", "title": "总跨度下降，每笔订单都变短了吗？", "question": "先给出你的判断，再核对逐单复算的结果。", "sources": ["orders", "assignments", "placements", "placement_baseline"]},
        ],
    }

    # ---- 问题三五幕：工人指派。按 assign_workers.py / sorting_optimization.py 的真实规则完整复算两套分配，
    #      复算结果必须与 assignment_baseline.csv / assignment_summary.csv / result3.csv / trace_assignment.csv 全量一致，才允许构建页面。
    N_WORKERS = facts["workers"]
    focus_batch = 15

    def _route_distance(seq, intervals, start=1):
        """与 assign_workers.route_distance 相同：从 start 出发，逐单覆盖区间，最后回 start。"""
        left = right = start
        cost_left = cost_right = 0
        for order in seq:
            lo, hi = intervals[order]
            width = hi - lo
            end_lo = min(cost_left + abs(left - hi), cost_right + abs(right - hi)) + width
            end_hi = min(cost_left + abs(left - lo), cost_right + abs(right - lo)) + width
            left, right, cost_left, cost_right = lo, hi, end_lo, end_hi
        return min(cost_left + abs(left - start), cost_right + abs(right - start))

    def _two_opt(seq, intervals):
        seq = list(seq)
        changed = True
        while changed:
            changed = False
            current = _route_distance(seq, intervals)
            for i in range(len(seq)):
                for j in range(i + 1, len(seq)):
                    candidate = seq[:i] + seq[i:j + 1][::-1] + seq[j + 1:]
                    value = _route_distance(candidate, intervals)
                    if value < current - 1e-9:
                        seq, current, changed = candidate, value, True
        return seq

    p3_intervals: dict[int, dict[str, tuple[int, int]]] = {}
    for group in sorted(group_orders):
        shelf = opt_shelf[group]
        p3_intervals[group] = {
            order: (min(shelf[item] for item in order_items[order]), max(shelf[item] for item in order_items[order]))
            for order in group_orders[group]
        }

    def _marginal_assign(group):
        """边际增量退化版（sorting_optimization.marginal_dists）：逐单交给「加入后增量」最小的工人，平手取编号小。"""
        intervals = p3_intervals[group]
        seqs: list[list[str]] = [[] for _ in range(N_WORKERS)]
        steps = []
        for order in sorted(group_orders[group], key=lambda x: (-intervals[x][1], x)):
            deltas = [_route_distance(seqs[k] + [order], intervals) - _route_distance(seqs[k], intervals) for k in range(N_WORKERS)]
            worker = min(range(N_WORKERS), key=lambda k: (deltas[k], k))
            seqs[worker].append(order)
            steps.append({
                "order": order,
                "far_shelf": intervals[order][1],
                "worker": worker + 1,
                "delta": deltas[worker],
                "deltas": deltas,
                "dists": [_route_distance(seq, intervals) for seq in seqs],
            })
        return steps, [_route_distance(seq, intervals) for seq in seqs]

    def _lpt_assign(group):
        """独立负载 LPT（负载 = 2×(最远货架−1)，累计负载最小者优先、平手取编号小）＋每工人内部 2-opt。"""
        intervals = p3_intervals[group]
        load = {order: 2 * (intervals[order][1] - 1) for order in group_orders[group]}
        seqs: list[list[str]] = [[] for _ in range(N_WORKERS)]
        loads = [0] * N_WORKERS
        steps = []
        for order in sorted(group_orders[group], key=lambda x: (-load[x], x)):
            worker = min(range(N_WORKERS), key=lambda k: (loads[k], k))
            seqs[worker].append(order)
            loads[worker] += load[order]
            steps.append({
                "order": order,
                "far_shelf": intervals[order][1],
                "load": load[order],
                "worker": worker + 1,
                "loads": list(loads),
            })
        before = [_route_distance(seq, intervals) for seq in seqs]
        final_seqs = [_two_opt(seq, intervals) for seq in seqs]
        after = [_route_distance(seq, intervals) for seq in final_seqs]
        assign: dict[str, tuple[int, int]] = {}
        for worker, seq in enumerate(final_seqs, 1):
            for task, order in enumerate(seq, 1):
                assign[order] = (worker, task)
        return steps, loads, before, after, assign

    baseline_by_group3 = {int(row["GroupNo"]): row for row in assign_baseline_rows}
    summary_by_group3 = {int(row["GroupNo"]): row for row in assign_summaries}
    if set(baseline_by_group3) != set(group_orders) or set(summary_by_group3) != set(group_orders):
        raise ValueError("assignment_baseline.csv 或 assignment_summary.csv 与 result1.csv 的批次集合不一致")
    result3_assign: dict[tuple[int, str], tuple[int, int]] = {}
    for row in worker_rows:
        result3_assign[(int(row["GroupNo"]), row["OrderNo"])] = (int(row["WorkerNo"]), int(row["TaskNo"]))
    if set(result3_assign) != {(group, order) for group in group_orders for order in group_orders[group]}:
        raise ValueError("result3.csv 与 result1.csv 的（批，订单）集合不一致")

    batches_p3 = []
    deg_total_dist = 0
    lpt_total_dist = 0
    marginal_focus = None
    lpt_focus = None
    for group in sorted(group_orders):
        marginal_steps, degenerate_dists = _marginal_assign(group)
        lpt_steps, end_loads, lpt_before, lpt_after, assign_map = _lpt_assign(group)
        reference = baseline_by_group3[group]
        summary = summary_by_group3[group]
        if degenerate_dists != [int(reference[f"DegW{w}"]) for w in range(1, N_WORKERS + 1)]:
            raise ValueError(f"第 {group} 批边际增量复算与 assignment_baseline.csv 的 DegW1..W5 不一致")
        if lpt_after != [int(summary[f"W{w}Dist"]) for w in range(1, N_WORKERS + 1)]:
            raise ValueError(f"第 {group} 批 LPT+2-opt 复算与 assignment_summary.csv 的 W1Dist..W5Dist 不一致")
        recorded = {order: result3_assign[(group, order)] for order in group_orders[group]}
        if assign_map != recorded:
            raise ValueError(f"第 {group} 批 LPT+2-opt 的（工人，任务序）与 result3.csv 不一致")
        deg_total_dist += sum(degenerate_dists)
        lpt_total_dist += int(summary["TotalDist"])
        batches_p3.append({
            "group": group,
            "orders": len(group_orders[group]),
            "degenerate_makespan": max(degenerate_dists),
            "lpt_makespan": max(lpt_after),
        })
        if group == focus_batch:
            marginal_focus = marginal_steps
            lpt_focus = (lpt_steps, end_loads, lpt_before, lpt_after, degenerate_dists)

    improved_batches = sum(1 for row in batches_p3 if row["lpt_makespan"] < row["degenerate_makespan"])
    max_degenerate = max(row["degenerate_makespan"] for row in batches_p3)
    max_lpt = max(row["lpt_makespan"] for row in batches_p3)
    if (max_degenerate, max_lpt, improved_batches, deg_total_dist, lpt_total_dist) != (3794, 870, 78, 107198, 149288):
        raise ValueError("P14 问题三总量口径与已核验案例不一致（3794/870/78/107198/149288）")
    if int(baseline_by_group3[focus_batch]["DegenerateMakespan"]) != max_degenerate:
        raise ValueError("第 15 批应为退化方案全局最大的批次")

    # 第 15 批：两幕回放逐步状态与幕 1/幕 4 的工人读数
    marginal_steps = marginal_focus
    lpt_steps, end_loads, lpt_before, lpt_after, degenerate_end = lpt_focus
    if len(group_orders[focus_batch]) != 27 or len(marginal_steps) != 27 or len(lpt_steps) != 27:
        raise ValueError("第 15 批应为 27 单且两幕回放逐步齐全")
    if degenerate_end != [3794, 0, 0, 0, 0]:
        raise ValueError("第 15 批边际增量回放终点应为 3794/0/0/0/0")
    if [s["order"] for s in marginal_steps] != [s["order"] for s in lpt_steps]:
        raise ValueError("两幕回放应复用同一份 27 单顺序（按最远货架降序、平手按单号）")
    for k in range(N_WORKERS):
        if any(b < a for a, b in zip((s["dists"][k] for s in marginal_steps), (s["dists"][k] for s in marginal_steps[1:]))):
            raise ValueError("边际增量回放的工人路线距离应单调不减")
        if any(b < a for a, b in zip((s["loads"][k] for s in lpt_steps), (s["loads"][k] for s in lpt_steps[1:]))):
            raise ValueError("LPT 回放的工人估算负载应单调不减")
    if end_loads != [1724, 1618, 1612, 1598, 1728] or sum(end_loads) != sum(s["load"] for s in lpt_steps):
        raise ValueError("第 15 批 LPT 终点估算负载与已核验口径不一致")
    if lpt_before != [920, 864, 742, 768, 842]:
        raise ValueError("第 15 批 LPT 分配序路线距离（2-opt 前）复算与已核验口径不一致")

    # 幕 1/幕 4：第 15 批五名工人的最终读数（trace_assignment.csv 与 assignment_summary.csv、result3.csv 三方核对）
    trace_focus = [row for row in trace_assign_rows if int(row["GroupNo"]) == focus_batch]
    if len(trace_focus) != N_WORKERS:
        raise ValueError(f"trace_assignment.csv 应包含第 {focus_batch} 批全部 {N_WORKERS} 名工人")
    summary_focus = summary_by_group3[focus_batch]
    workers_p3 = []
    for row in sorted(trace_focus, key=lambda r: int(r["WorkerNo"])):
        worker = int(row["WorkerNo"])
        task_order = [part.strip() for part in row["TaskOrder"].split("→")]
        if task_order != [order for (g, order), (w, t) in sorted(
                ((key, value) for key, value in result3_assign.items() if key[0] == focus_batch and value[0] == worker),
                key=lambda pair: pair[1][1])]:
            raise ValueError(f"trace_assignment.csv 第 {focus_batch} 批工人 {worker} 的任务顺序与 result3.csv 按 TaskNo 排序不一致")
        if (int(row["Distance"]), int(row["OrderCount"]), len(task_order)) != (
                int(summary_focus[f"W{worker}Dist"]), int(summary_focus[f"W{worker}Orders"]), int(summary_focus[f"W{worker}Orders"])):
            raise ValueError(f"trace_assignment.csv 与 assignment_summary.csv 的工人 {worker} 读数不一致")
        workers_p3.append({"worker": worker, "distance": int(row["Distance"]), "orders": int(row["OrderCount"]), "task_order": task_order})
    if [item["distance"] for item in workers_p3] != [870, 864, 742, 666, 774] or [item["orders"] for item in workers_p3] != [6, 5, 5, 5, 6]:
        raise ValueError("第 15 批工人读数与已核验口径不一致")
    if lpt_after != [item["distance"] for item in workers_p3]:
        raise ValueError("幕 4 最终路线应与工人实际距离一致")
    if sorted(order for item in workers_p3 for order in item["task_order"]) != sorted(group_orders[focus_batch]):
        raise ValueError("五名工人任务顺序合并后应恰为第 15 批全部订单")

    problem3 = {
        "title": "问题三 · 工人指派",
        "eyebrow": "问题三 · 指派",
        "definition": "每名分拣工从 1 号货架出发、按任务单逐单覆盖订单区间、做完回 1 号；五人并行，本批完工距离 = 五人实际行走距离的最大值。",
        "boundary": "LPT＋2-opt 是该数据和参数下的启发式实跑结果：78 批均较退化方案改善，但未证明全局最优。",
        "replay_note": "本段交互是已算结果的回放与对照：分配过程按实跑规则逐步预计算并核对，页面不实时求解。",
        "batch": focus_batch,
        "batch_orders": len(group_orders[focus_batch]),
        "batch_makespan": max(item["distance"] for item in workers_p3),
        "batch_total": sum(item["distance"] for item in workers_p3),
        "workers": workers_p3,
        "marginal": {
            "batch": focus_batch,
            "sequence": [s["order"] for s in marginal_steps],
            "steps": marginal_steps,
            "end_dists": degenerate_end,
            "end_makespan": max(degenerate_end),
            "replay_note": "滑杆是已算结果的回放：订单顺序与每步增量按实跑规则预计算并核对，页面不重新分配。",
        },
        "lpt": {
            "batch": focus_batch,
            "sequence": [s["order"] for s in lpt_steps],
            "steps": lpt_steps,
            "end_loads": end_loads,
            "load_note": "估算负载 = 2×(最远货架−1)：假设只做这一单、从 1 号架出发再回来的往返距离。它是分配时的排队依据，尚不是最终实际行走距离——分配后每人还要 2-opt 调整顺序。",
            "replay_note": "滑杆是已算结果的回放：独立负载与累计负载按实跑规则预计算并核对，页面不重新分配。",
        },
        "final": {
            "lpt_before": lpt_before,
            "lpt_after": [item["distance"] for item in workers_p3],
            "degenerate": degenerate_end,
            "makespan_degenerate": max(degenerate_end),
            "makespan_lpt": max(item["distance"] for item in workers_p3),
            "spread_degenerate": max(degenerate_end) - min(degenerate_end),
            "spread_lpt": max(item["distance"] for item in workers_p3) - min(item["distance"] for item in workers_p3),
            "degenerate_total": sum(degenerate_end),
            "lpt_total": sum(item["distance"] for item in workers_p3),
            "before_note": "「2-opt 前」是 LPT 分配顺序下的路线距离，由附件 1 与 result2.csv 复算；「2-opt 后」与 assignment_summary.csv 一致。",
        },
        "batches": batches_p3,
        "global": {
            "max_degenerate": max_degenerate,
            "max_lpt": max_lpt,
            "improved": improved_batches,
            "deg_total_dist": deg_total_dist,
            "lpt_total_dist": lpt_total_dist,
        },
        "scenes": [
            {"id": "worker-goal", "kind": "worker_goal", "title": "看懂目标：本批完工取决于最大值", "question": "五人并行时，哪个人决定了这一批的完工距离？", "sources": ["workers_result", "assignment_summary", "trace_assignment"]},
            {"id": "marginal-replay", "kind": "marginal_replay", "title": "边际增量陷阱：任务为何堆给一人", "question": "按「加给谁边际增量最小」分配，会发生什么？", "sources": ["workers_result", "placements", "assignment_baseline"]},
            {"id": "lpt-replay", "kind": "lpt_replay", "title": "LPT 如何分担：按独立负载排队", "question": "独立负载降序、交给累计估算负载最小的工人，五人如何被摊平？", "sources": ["workers_result", "placements", "assignment_summary"]},
            {"id": "final-routes", "kind": "final_routes", "title": "核对最终路线：2-opt 压缩每人路径", "question": "估算负载均衡之后，各人实际行走距离变成多少？", "sources": ["workers_result", "assignment_summary", "trace_assignment", "assignment_baseline"]},
            {"id": "makespan-scatter", "kind": "makespan_scatter", "title": "放到 78 批中看：最大完工 3794→870", "question": "两套分配规则在全部批次上的差距有多大？", "sources": ["assignment_baseline", "assignment_summary", "workers_result"]},
        ],
    }

    # ---- 结论与复核四幕（沿用 problem4 命名，页面不称"问题四"）：三道问题之后的收束段。
    # 追踪订单的三表记录复算核对；证据链数字与 facts/problem2/problem3 勾稽。
    review_orders = []
    for oid in ("D0243", "D0031"):
        if oid not in order_items:
            raise ValueError(f"结论段追踪订单 {oid} 不在附件 1 中")
        group = order_to_group[oid]
        worker4, task4 = result3_assign[(group, oid)]
        mn, mx, sp = opt_spans[oid]
        review_orders.append({
            "order": oid,
            "kinds": len(order_items[oid]),
            "batch": group,
            "batch_orders": len(group_orders[group]),
            "min_shelf": mn,
            "max_shelf": mx,
            "span": sp,
            "worker": worker4,
            "task": task4,
            "batch_makespan": int(summary_by_group3[group]["Makespan"]),
        })
    if [(r["order"], r["batch"], r["kinds"], r["min_shelf"], r["max_shelf"], r["span"], r["worker"], r["task"]) for r in review_orders] != [
        ("D0243", 1, 1, 22, 22, 0, 3, 2),
        ("D0031", 3, 109, 1, 200, 199, 1, 1),
    ]:
        raise ValueError("结论段追踪订单的三表记录与 result1/2/3 复算不一致")

    chain = [
        {
            "id": "batch", "label": "① 分批", "name": "订单分批",
            "metric": "批数",
            "goal": "在容量约束下把全部订单分成尽量少的批：每批的并集不超过 200 种货品。",
            "method": "best-fit 递减贪心：订单按种类数降序，放入并集增量最小的批。",
            "result": facts["batch_count"],
            "result_unit": "批",
            "result_note": f"其中 {facts['full_batches']} 批顶满容量 {facts['capacity']}。",
            "baseline": None,
            "baseline_note": "无下界对照：78 批是贪心可行解，未证明最少批数。",
            "files": "result1.csv · batch_summary.csv",
            "link": "78 批的划分是摆放与指派的输入",
        },
        {
            "id": "place", "label": "② 摆放", "name": "货架摆放",
            "metric": "拣选距离和",
            "goal": "压低全部批次所有订单的拣选距离之和（跨度 = max − min）。",
            "method": "共现加权排序初始化 ＋ 定种子交换局部搜索。",
            "result": optimized_total,
            "result_unit": "",
            "result_note": f"较字典序基线减少 {improvement_total}（降幅 {improvement_pct}%）。",
            "baseline": baseline_total,
            "baseline_note": f"对照基线：本案例字典序摆放 {baseline_total}（逐批复核于 placement_baseline.csv）。",
            "files": "result2.csv · placement_baseline.csv",
            "link": "货架号决定各订单的区间，是指派路线的输入",
        },
        {
            "id": "assign", "label": "③ 指派", "name": "工人指派",
            "metric": "最大单批完工距离",
            "goal": "压低单批完工距离：五人并行，完工取五人实际行走距离的最大值。",
            "method": "独立负载 LPT 排队 ＋ 每人内部 2-opt 调整任务顺序。",
            "result": max_lpt,
            "result_unit": "",
            "result_note": f"{improved_batches} 批全部优于退化方案；退化总距离更小是串行假象。",
            "baseline": max_degenerate,
            "baseline_note": f"对照基线：边际增量退化指派 {max_degenerate}（逐批复核于 assignment_baseline.csv）。",
            "files": "result3.csv · assignment_baseline.csv · assignment_summary.csv",
            "link": "",
        },
    ]
    if (chain[0]["result"], chain[1]["result"], chain[1]["baseline"], chain[2]["result"], chain[2]["baseline"]) != (78, 83922, 154716, 870, 3794):
        raise ValueError("结论段证据链数字与已核验口径不一致（78/83922/154716/870/3794）")
    if chain[1]["result"] != optimized_total or chain[1]["baseline"] != baseline_total or chain[2]["result"] != max_lpt or chain[2]["baseline"] != max_degenerate:
        raise ValueError("结论段证据链必须与 problem2/problem3 的复算勾稽一致")

    assumptions = [
        {
            "id": "capacity", "label": f"货架上限 N={facts['capacity']}",
            "detail": f"每批并集不得超过 {facts['capacity']} 种货品（题面约束），货架号范围是 1…{facts['capacity']}。",
            "affects": [
                {"stage": "batch", "note": f"批数由容量决定：容量一变，78 批的分批结果要全部重算。"},
                {"stage": "place", "note": f"跨度按货架号 1…{facts['capacity']} 计算：端点、基线货架号与 83922 都依赖这个上限。"},
                {"stage": "assign", "note": f"行走距离按货架号 1…{facts['capacity']} 的尺度计算：上限变了 870 要重新计算。"},
            ],
        },
        {
            "id": "workers", "label": f"分拣工 n={facts['workers']}",
            "detail": f"每批 {facts['workers']} 人并行，批完工距离取五人实际行走距离的最大值。",
            "affects": [
                {"stage": "assign", "note": f"LPT 排队与完工距离都按 {facts['workers']} 人算：人数变了指派与 870 全部重跑。"},
            ],
        },
        {
            "id": "independent", "label": "每批独立",
            "detail": "各批独立摆放、独立指派：跨批不共享货架、不协同派工。",
            "affects": [
                {"stage": "place", "note": "同一种货品在不同批占不同架位：跨批查货架必须同时使用 GroupNo。"},
                {"stage": "assign", "note": "每批独立派工，没有跨批协同；跨批比较只看各自口径下的数字。"},
            ],
        },
        {
            "id": "dataset", "label": f"这份数据（{facts['orders']} 单）",
            "detail": f"全部数字依赖附件 1 的 {facts['orders']} 笔订单、{facts['item_kinds']} 种货品。",
            "affects": [
                {"stage": "batch", "note": "换数据必须重新分批：78 批不适用于新订单。"},
                {"stage": "place", "note": "83922 只对这份数据成立。"},
                {"stage": "assign", "note": "870 只对这份数据与参数成立。"},
            ],
        },
    ]

    statements = [
        {
            "id": "s1",
            "text": f"实跑得到 {facts['batch_count']} 批，其中 {facts['full_batches']} 批顶满容量 {facts['capacity']}。",
            "answer": "fact",
            "explain": f"这是能直接核对的事实：按 result1.csv 的 GroupNo 去重计批数，用 batch_summary.csv 的 ItemKinds={facts['capacity']} 判顶满。",
            "evidence": "result1.csv / batch_summary.csv",
        },
        {
            "id": "s2",
            "text": f"拣选距离和 {optimized_total} 优于本案例字典序基线 {baseline_total}。",
            "answer": "fact",
            "explain": f"「优于」是相对本案例字典序基线的实跑对照：placement_baseline.csv 逐批复核，合计 {baseline_total} → {optimized_total}（降幅 {improvement_pct}%）。",
            "evidence": "result2.csv / placement_baseline.csv",
        },
        {
            "id": "s3",
            "text": f"最大单批完工距离 {max_lpt} 优于退化指派的 {max_degenerate}。",
            "answer": "fact",
            "explain": f"「优于」仅相对退化指派方案：assignment_baseline.csv 逐批对照，{improved_batches} 批均改善、全局最大 {max_degenerate} → {max_lpt}。",
            "evidence": "result3.csv / assignment_baseline.csv",
        },
        {
            "id": "s4",
            "text": f"{facts['batch_count']} 批、{optimized_total}、{max_lpt} 已分别是全局最优的批数、拣选距离和与完工距离。",
            "answer": "limit",
            "explain": "三问结果都是启发式可行解：没有下界证明，不能宣称最少批数、最短距离或最快完工——「未证明全局最优」。",
            "evidence": "结论边界，无对应结果文件",
        },
    ]

    problem4 = {
        "title": "结论与复核",
        "eyebrow": "结论 · 复核",
        "definition": "三问的数字各是什么、从哪里来、依赖哪些口径，以及哪些结论还不能下。",
        "judgment": "逐条判断：它是能从实跑结果直接核对的事实，还是尚未证明的最优性结论？",
        "final_note": "四条边界请一起记住：78 批是贪心可行解，未证明最少；83922 优于本案例字典序基线，未证明理论最小；870 优于退化指派，未证明最快完工。三问结果均为启发式实跑，未证明全局最优——实跑证据与最优性结论要分开写。",
        "replay_note": "本段是已算结果的查看与复核：数字全部来自实跑 CSV，页面不做实时重算。",
        "orders_note": "D0031 的完整三步演示见「整题地图」段；这里只核对它在三张结果表中的记录。",
        "orders": review_orders,
        "default_order": "D0243",
        "chain": chain,
        "chain_note": "三个结果分别是「批数 / 距离和 / 单批最大完工距离」，量纲不同，不画在同一数值轴上；箭头只表达上一问结果作为下一问输入的关系。",
        "assumptions": assumptions,
        "assume_note": "这里只解释依赖关系：改变任何一条口径都必须重跑全链，页面不给新参数的数值结果。",
        "statements": statements,
        "scenes": [
            {"id": "order-review", "kind": "order_review", "title": "自主追踪一笔订单", "question": "先判断它在三张结果表里的记录，再逐项揭示。", "sources": ["assignments", "placements", "workers_result"]},
            {"id": "evidence-chain", "kind": "evidence_chain", "title": "三问证据链：每个数字都有出处", "question": "78 批、83922、870 各自的目标、方法、基线与证据是什么？", "sources": ["summary", "placement_baseline", "assignment_baseline"]},
            {"id": "assumption-map", "kind": "assumption_map", "title": "口径依赖：哪些环节要重算", "question": "换一条口径，三问分别需要重新计算什么？", "sources": ["problem", "assignments", "placements", "workers_result"]},
            {"id": "fact-check", "kind": "fact_check", "title": "结论判断：事实与边界", "question": "哪些说法能直接核对，哪些还没有证明？", "sources": ["assignments", "summary", "placement_baseline", "assignment_baseline"]},
        ],
    }

    return {
        "schema_version": 1,
        "case_id": "p14",
        "title": "分拣系统优化",
        "facts": facts,
        "samples": samples,        "source_refs": {
            "orders": {"file": "A题 附件/附件1：订单信息.csv", "field": "OrderNo / ItemNo", "method": "按订单及货品编号去重"},
            "assignments": {"file": "p14/code/output/result1.csv", "field": "OrderNo / GroupNo", "method": "每笔订单对应一批，按 GroupNo 计批次"},
            "placements": {"file": "p14/code/output/result2.csv", "field": "GroupNo / ItemNo", "method": "每批按 ItemNo 去重计货品并集"},
            "workers_result": {"file": "p14/code/output/result3.csv", "field": "OrderNo / GroupNo / WorkerNo / TaskNo", "method": "核对订单所分配的分拣工与任务顺序"},
            "summary": {"file": "p14/code/output/batch_summary.csv", "field": "GroupNo / OrderCount / ItemKinds", "method": "与原始订单逐批复核"},
            "assignment_summary": {"file": "p14/code/output/assignment_summary.csv", "field": "GroupNo / Makespan / W1Dist..W5Dist / W1Orders..W5Orders", "method": "每工按 TaskNo 计路径，批内取最大为完工距离"},
            "assignment_baseline": {"file": "p14/code/output/assignment_baseline.csv", "field": "GroupNo / DegenerateMakespan / DegW1..W5 / LPTW1..W5", "method": "边际增量退化版与 LPT 版逐批对照，均为实跑"},
            "trace_assignment": {"file": "p14/code/output/trace_assignment.csv", "field": "GroupNo / WorkerNo / Distance / OrderCount / TaskOrder", "method": "第 15 批各工人任务顺序与距离，出自 result3.csv 按 TaskNo 排序"},
            "placement_baseline": {"file": "p14/code/output/placement_baseline.csv", "field": "GroupNo / BaselineSpan / OptimizedSpan / Improvement", "method": "字典序基线与共现优化逐批对照，均为实跑"},
            "placement_summary": {"file": "p14/code/output/placement_summary.csv", "field": "GroupNo / PickupSpanSum / AvgSpanPerOrder", "method": "优化后每批拣选距离合计"},
            "problem": {"file": "A题 分拣系统优化问题.pdf", "field": "货架 N=200；分拣工 n=5", "method": "题面约束"},
        },
        "global": {
            "title": "从订单到分拣：先看清整道题",
            "eyebrow": "整题地图",
            "lead": "一天的订单先分批，再为每批摆放货品，最后把订单指派给分拣工。三问使用同一批原始订单。",
            "objects": [
                {"id": "orders", "label": "订单", "detail": "每笔订单包含若干货品；统计订单时按 OrderNo 去重。", "fact": "orders", "unit": "笔"},
                {"id": "items", "label": "货品", "detail": "不同订单可能含有同一种货品，合批后只占一个货品种类位。", "fact": "item_kinds", "unit": "种"},
                {"id": "shelves", "label": "货架", "detail": "每批最多容纳 N=200 种不同货品，随后要决定各货品的货架号。", "fact": "capacity", "unit": "种/批"},
                {"id": "workers", "label": "分拣工", "detail": "每批由 5 名分拣工承担订单，指派与顺序影响最慢完工距离。", "fact": "workers", "unit": "人"},
            ],
            "questions": [
                {"id": "batch", "label": "① 分批", "action": "哪些订单合成一批？", "output": "订单 → 批次", "file": "result1.csv"},
                {"id": "place", "label": "② 摆放", "action": "每种货品放哪个货架？", "output": "货品 → 货架", "file": "result2.csv"},
                {"id": "assign", "label": "③ 指派", "action": "订单交给谁、按什么顺序做？", "output": "订单 → 工人与顺序", "file": "result3.csv"},
            ],
            "scenes": [
                {"id": "system", "title": "一天的订单怎样走完仓库", "question": "哪些对象和限制决定了解题路线？", "sources": ["orders", "problem"]},
                {"id": "roadmap", "title": "三问接力，上一问交付下一问", "question": "分批、摆放、指派分别决定什么？", "sources": ["assignments", "placements", "workers_result"]},
                {"id": "trace", "kind": "trace", "title": "跟着一笔真实订单走完三问", "question": "同一笔订单在分批、摆放、指派里各留下什么记录？", "sources": ["assignments", "placements", "workers_result", "assignment_summary"]},
            ],
            "trace": {
                "order": TRACE_ORDER,
                "order_kinds": trace_kinds,
                "batch": {"group": trace_group, "order_count": trace_order_count},
                "span": {"min_shelf": min_shelf, "max_shelf": max_shelf, "distance": max_shelf - min_shelf},
                "assign": {"worker": worker_no, "task": task_no},
                "workers": workers_list,
                "batch_makespan": makespan,
                "replay_note": "本幕是已算结果的交互回放：result1/2/3.csv 由实跑脚本产出，页面不重新求解。",
                "boundary_note": "分批与指派均为启发式可行解，未证明全局最优。",
            },
        },
        "problem1": {
            "title": "问题一 · 订单分批",
            "eyebrow": "问题一 · 分批",
            "definition": "对一批订单，先收集每笔订单涉及的货品，再去重；不同货品种类数不超过货架容量，这一批才满足容量约束。",
            "limit_note": "同一种货品出现在多笔订单里，合批后仍只占一个货品种类位。",
            "result_note": "按当前贪心脚本与这份附件得到的可行批次数。口径或数据改变后必须重跑。",
            "boundary": "这是贪心算法找到的可行解，不能据此宣称全局最少批次。",
            "judgment": "先想一想：得到 78 批，是否已经证明 78 就是最少批数？",
            "reveal": "78 批只是贪心算法找到的一个可行解：算法没有搜索全部分批方式，也没有下界证明，未证明全局最优，不能宣称 78 批最少。核对口径：批数按 result1.csv 的 GroupNo 去重统计；顶满按 batch_summary.csv 的 ItemKinds=200 判定。",
            "union_rule": union_rule,
            "process": process,
            "scatter": scatter,
            "scenes": [
                {"id": "union-rule", "kind": "union_rule", "title": "并集规则：重复货品只算一次", "question": "为什么两笔订单不能把货品种类数直接相加？", "sources": ["orders", "assignments"]},
                {"id": "process", "kind": "process", "title": "第 2 批是怎样形成的", "question": "逐单放入时，相加与并集两条曲线如何分开？", "sources": ["orders", "assignments", "summary"]},
                {"id": "scatter", "kind": "scatter", "title": "78 批全景：每批几单、并集多大", "question": "实跑的批次分布长什么样，哪些顶满容量？", "sources": ["assignments", "placements", "summary"]},
                {"id": "result", "kind": "result", "title": "结果与边界：78 批说明了什么", "question": "顶满 66 批之后，还能宣称批数最少吗？", "sources": ["assignments", "summary"]},
            ],
        },
        "problem2": problem2,
        "problem3": problem3,
        "problem4": problem4,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--orders", type=Path, default=DEFAULT_ORDERS)
    parser.add_argument("--results", type=Path, default=DEFAULT_RESULTS)
    parser.add_argument("--out", type=Path, default=TEMPLATE_ROOT / "fixtures" / "p14.json")
    args = parser.parse_args()
    config = derive(args.orders, args.results)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(config, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"P14 配置已生成：{args.out}；{config['facts']['batch_count']} 批；第 2 批 {config['samples'][1]['summed_kinds']}→{config['samples'][1]['union_kinds']}；问题二 {config['problem2']['baseline_total']}→{config['problem2']['optimized_total']}（−{config['problem2']['improvement_total']}）；问题三最大完工 {config['problem3']['global']['max_degenerate']}→{config['problem3']['global']['max_lpt']}，{config['problem3']['global']['improved']} 批改善；结论段追踪 {config['problem4']['default_order']} 与 {config['problem4']['orders'][1]['order']}")


if __name__ == "__main__":
    main()
