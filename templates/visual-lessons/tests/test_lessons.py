"""Checks for provenance, configuration boundaries, and standalone output."""

from __future__ import annotations

import copy
import importlib.util
import json
from pathlib import Path
import shutil
import tempfile
import unittest


ROOT = Path(__file__).resolve().parents[1]


def load_script(name: str):
    path = ROOT / "scripts" / name
    spec = importlib.util.spec_from_file_location(path.stem, path)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


prepare = load_script("prepare_p14.py")
builder = load_script("build.py")


class LessonDataTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.config = prepare.derive(prepare.DEFAULT_ORDERS, prepare.DEFAULT_RESULTS)

    def test_real_orders_match_recorded_batch_outputs(self):
        facts = self.config["facts"]
        self.assertEqual((facts["orders"], facts["batch_count"], facts["full_batches"]), (923, 78, 66))
        self.assertEqual(self.config["samples"][0]["union_kinds"], 198)
        second = self.config["samples"][1]
        self.assertEqual((second["orders"], second["summed_kinds"], second["union_kinds"]), (27, 608, 200))
        self.assertEqual(second["duplicate_mentions"], 408)

    def test_saved_fixture_matches_source_files(self):
        saved = json.loads((ROOT / "fixtures" / "p14.json").read_text(encoding="utf-8"))
        self.assertEqual(saved, self.config)

    def test_result_item_mismatch_is_rejected(self):
        with tempfile.TemporaryDirectory() as folder:
            dest = Path(folder)
            for file in ("result1.csv", "result2.csv", "batch_summary.csv", "result3.csv", "assignment_summary.csv", "trace_examples.csv", "placement_baseline.csv", "placement_summary.csv", "assignment_baseline.csv", "trace_assignment.csv"):
                shutil.copyfile(prepare.DEFAULT_RESULTS / file, dest / file)
            original = (dest / "result2.csv").read_text(encoding="utf-8")
            (dest / "result2.csv").write_text(original.replace("P0078,1,1", "P9999,1,1", 1), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "result2.csv.*不一致"):
                prepare.derive(prepare.DEFAULT_ORDERS, dest)

    def test_display_values_come_from_config(self):
        altered = copy.deepcopy(self.config)
        altered["problem1"]["scatter"][1]["summed_kinds"] = 609
        altered["problem1"]["scatter"][1]["duplicate_mentions"] = 409
        result = builder.render(altered, "problem1")
        self.assertIn('"summed_kinds":609', result)
        self.assertEqual(altered["problem1"]["scatter"][1]["duplicate_mentions"], 409)
        self.assertIn('content="visual-lessons-v1"', result)
        self.assertNotIn("https://", result)

    def test_trace_numbers_recomputed_from_result_tables(self):
        trace = self.config["global"]["trace"]
        self.assertEqual(trace["order"], "D0031")
        self.assertEqual(trace["order_kinds"], 109)
        self.assertEqual((trace["batch"]["group"], trace["batch"]["order_count"]), (3, 29))
        self.assertEqual((trace["span"]["min_shelf"], trace["span"]["max_shelf"], trace["span"]["distance"]), (1, 200, 199))
        self.assertEqual((trace["assign"]["worker"], trace["assign"]["task"]), (1, 1))
        self.assertEqual(trace["batch_makespan"], 828)
        self.assertEqual(max(item["distance"] for item in trace["workers"]), 828)
        self.assertEqual(sum(item["orders"] for item in trace["workers"]), trace["batch"]["order_count"])
        self.assertIn("回放", trace["replay_note"])
        self.assertIn("可行解", trace["boundary_note"])

    def test_scene_kinds_flexible_and_minimum_three(self):
        # 当前 3 幕可构建；追加第 4 幕（复用 trace 类型）同样通过——幕数由内容决定。
        html = builder.render(self.config, "global")
        self.assertEqual(html.count('data-scene="system"'), 0)  # 场景由 JS 渲染，静态页只有配置
        for scene_id in ("system", "roadmap", "trace"):
            self.assertIn(f'"id":"{scene_id}"', html)
        altered = copy.deepcopy(self.config)
        altered["global"]["scenes"].append(
            {"id": "trace-wrap", "kind": "trace", "title": "收束与边界", "question": "这条追踪链说明了什么边界？", "sources": ["assignments"]}
        )
        html4 = builder.render(altered, "global")
        self.assertIn('"id":"trace-wrap"', html4)
        self.assertIn('"kind":"trace"', html4)

    def test_scene_count_and_kind_are_validated(self):
        altered = copy.deepcopy(self.config)
        altered["global"]["scenes"] = altered["global"]["scenes"][:2]
        with self.assertRaisesRegex(ValueError, "三幕"):
            builder.validate(altered)
        altered = copy.deepcopy(self.config)
        altered["global"]["scenes"][2]["kind"] = "mystery"
        with self.assertRaisesRegex(ValueError, "可用类型"):
            builder.validate(altered)

    def test_trace_consistency_is_validated(self):
        altered = copy.deepcopy(self.config)
        altered["global"]["trace"]["span"]["distance"] = 198
        with self.assertRaisesRegex(ValueError, "distance"):
            builder.validate(altered)
        altered = copy.deepcopy(self.config)
        altered["global"]["trace"]["batch_makespan"] = 800
        with self.assertRaisesRegex(ValueError, "batch_makespan"):
            builder.validate(altered)
        altered = copy.deepcopy(self.config)
        altered["global"]["trace"]["workers"][2]["orders"] = 99
        with self.assertRaisesRegex(ValueError, "order_count"):
            builder.validate(altered)

    def test_problem1_four_scene_data_matches_verified_values(self):
        p1 = self.config["problem1"]
        rule = p1["union_rule"]
        self.assertEqual((rule["order_a"], rule["order_b"]), ("D0190", "D0145"))
        self.assertEqual((rule["kinds_a"], rule["kinds_b"], len(rule["shared"]), rule["union_kinds"]), (118, 78, 3, 193))
        self.assertEqual(rule["union_kinds"], rule["kinds_a"] + rule["kinds_b"] - len(rule["shared"]))
        process = p1["process"]
        self.assertEqual(len(process["sequence"]), 27)
        self.assertEqual((process["end_sum"], process["end_union"], process["end_duplicates"]), (608, 200, 408))
        self.assertEqual((process["marker_full_at"], process["marker_end_at"]), (20, 27))
        self.assertEqual(process["cum_union"][19], 200)
        self.assertTrue(all(v == 200 for v in process["cum_union"][19:]))
        self.assertEqual(max(process["cum_union"]), 200)
        scatter = p1["scatter"]
        self.assertEqual(len(scatter), 78)
        self.assertEqual([point["group"] for point in scatter], list(range(1, 79)))
        self.assertEqual(sum(1 for point in scatter if point["union_kinds"] == 200), 66)
        self.assertEqual({point["group"] for point in scatter if point["union_kinds"] < 200}, {1, 26, 35, 37, 46, 49, 52, 55, 56, 59, 73, 78})
        second = next(point for point in scatter if point["group"] == 2)
        self.assertEqual((second["orders"], second["summed_kinds"], second["union_kinds"], second["duplicate_mentions"]), (27, 608, 200, 408))

    def test_problem1_new_scene_validation_rejects_inconsistency(self):
        altered = copy.deepcopy(self.config)
        altered["problem1"]["union_rule"]["union_kinds"] = 194
        with self.assertRaisesRegex(ValueError, "union"):
            builder.validate(altered)
        altered = copy.deepcopy(self.config)
        altered["problem1"]["process"]["end_sum"] = 607
        with self.assertRaisesRegex(ValueError, "端点"):
            builder.validate(altered)
        altered = copy.deepcopy(self.config)
        altered["problem1"]["process"]["cum_union"][19] = 199
        with self.assertRaisesRegex(ValueError, "marker_full_at"):
            builder.validate(altered)
        altered = copy.deepcopy(self.config)
        altered["problem1"]["scatter"].pop()
        with self.assertRaisesRegex(ValueError, "78"):
            builder.validate(altered)
        altered = copy.deepcopy(self.config)
        altered["problem1"]["scatter"][3]["duplicate_mentions"] += 1
        with self.assertRaisesRegex(ValueError, "重复计数"):
            builder.validate(altered)

    def test_problem1_page_has_pick_entry_replay_emphasis_and_keyboard(self):
        html = builder.render(self.config, "problem1")
        # 选批入口：常驻下拉 + 折叠批次列表 + 重叠按钮组
        self.assertIn('id="batchSelect"', html)
        self.assertIn("batch-details", html)
        self.assertIn("overlap-menu", html)
        # 回放强调：未回放淡化 ghost、已回放实色、滑杆进度填充、容量线标签
        self.assertIn("line ghost", html)
        self.assertIn('id="sumSolid"', html)
        self.assertIn("paintSlider", html)
        self.assertIn("cap-label", html)
        # 回放从第 1 单开始，另设「跳到终点」直达结论
        self.assertIn("processStep:1", html.replace(" ", ""))
        self.assertIn('data-jump="end"', html)
        self.assertIn("跳到终点", html)
        # 手机端图外可读说明（关键节点 + 轴含义），SVG 内小字由 CSS 收起
        self.assertIn("process-marks", html)
        self.assertIn("scatter-caption", html)
        self.assertIn("第 ${p.marker_full_at} 单并集首次达到", html)
        # 键盘激活与反馈可见性
        self.assertIn('"Enter"', html)
        self.assertIn("ensureVisible", html)

    def test_problem2_data_matches_verified_values(self):
        p2 = self.config["problem2"]
        cases = p2["span_rule"]["cases"]
        self.assertEqual(
            [(c["order"], c["batch"], c["kinds"], c["min_shelf"], c["max_shelf"], c["span"]) for c in cases],
            [("D0031", 3, 109, 1, 200, 199), ("D0243", 1, 1, 22, 22, 0)],
        )
        first = p2["coexist"]["pairs"][0]
        self.assertEqual(
            (first["item_a"], first["item_b"], first["co_orders"], first["base_a"], first["base_b"], first["opt_a"], first["opt_b"]),
            ("P0489", "P1820", 4, 51, 189, 15, 16),
        )
        # 反例对：优化后距离反而变远，说明对距离不是优化目标
        self.assertTrue(any(abs(p["opt_a"] - p["opt_b"]) > abs(p["base_a"] - p["base_b"]) for p in p2["coexist"]["pairs"]))
        change = p2["order_change"]
        d0470 = next(row for row in change["orders"] if row["order"] == "D0470")
        self.assertEqual(
            (d0470["base_min"], d0470["base_max"], d0470["base_span"], d0470["opt_min"], d0470["opt_max"], d0470["opt_span"]),
            (32, 200, 168, 70, 94, 24),
        )
        self.assertEqual((change["batch_base_span"], change["batch_opt_span"]), (4151, 2748))
        self.assertEqual(change["batch_base_span"], sum(r["base_span"] for r in change["orders"]))
        self.assertEqual(len(change["orders"]), 29)
        batches = p2["batches"]
        self.assertEqual((p2["baseline_total"], p2["optimized_total"], p2["improvement_total"], p2["improvement_pct"]), (154716, 83922, 70794, 45.8))
        self.assertEqual(p2["baseline_total"], sum(r["baseline_span"] for r in batches))
        self.assertEqual(p2["optimized_total"], sum(r["optimized_span"] for r in batches))
        self.assertTrue(all(r["improvement"] == r["baseline_span"] - r["optimized_span"] > 0 for r in batches))
        outcomes = p2["order_outcomes"]
        self.assertEqual((outcomes["total"], outcomes["improved"], outcomes["unchanged"], outcomes["worse"]), (923, 871, 29, 23))
        self.assertEqual((p2["counterexample"]["order"], p2["counterexample"]["base_span"], p2["counterexample"]["opt_span"]), ("D0031", 197, 199))
        self.assertIn("已算结果", p2["replay_note"])

    def test_problem2_validation_rejects_inconsistency(self):
        altered = copy.deepcopy(self.config)
        altered["problem2"]["span_rule"]["cases"][0]["span"] = 198
        with self.assertRaisesRegex(ValueError, "span"):
            builder.validate(altered)
        altered = copy.deepcopy(self.config)
        altered["problem2"]["coexist"]["pairs"][0]["opt_b"] = altered["problem2"]["coexist"]["pairs"][0]["opt_a"]
        with self.assertRaisesRegex(ValueError, "架位"):
            builder.validate(altered)
        altered = copy.deepcopy(self.config)
        altered["problem2"]["order_change"]["batch_base_span"] = 4152
        with self.assertRaisesRegex(ValueError, "合计"):
            builder.validate(altered)
        altered = copy.deepcopy(self.config)
        altered["problem2"]["batches"].pop()
        with self.assertRaisesRegex(ValueError, "78"):
            builder.validate(altered)
        altered = copy.deepcopy(self.config)
        altered["problem2"]["order_outcomes"]["worse"] = 24
        with self.assertRaisesRegex(ValueError, "三类计数"):
            builder.validate(altered)
        altered = copy.deepcopy(self.config)
        altered["problem2"]["counterexample"]["opt_span"] = 196
        with self.assertRaisesRegex(ValueError, "变差"):
            builder.validate(altered)

    def test_problem2_page_structure(self):
        html = builder.render(self.config, "problem2")
        # 五幕齐备
        for kind in ("span_rule", "coexist", "order_change", "batch_effect", "boundary"):
            self.assertIn(f'"kind":"{kind}"', html)
        # 幕内交互锚点：切换样例、货品对、订单选择、批次柱图与下拉、判断与揭示
        self.assertIn("data-spancase", html)
        self.assertIn("data-pair", html)
        self.assertIn('id="orderSelect"', html)
        self.assertIn("data-p2batch", html)
        self.assertIn('id="batchSelect2"', html)
        self.assertIn("data-judge2", html)
        self.assertIn("ensureVisible", html)
        self.assertIn('"Enter"', html)
        self.assertIn("placement_baseline.csv", html)

    def test_problem3_data_matches_verified_values(self):
        p3 = self.config["problem3"]
        self.assertEqual(p3["batch"], 15)
        self.assertEqual(p3["batch_orders"], 27)
        self.assertEqual([w["distance"] for w in p3["workers"]], [870, 864, 742, 666, 774])
        self.assertEqual([w["orders"] for w in p3["workers"]], [6, 5, 5, 5, 6])
        self.assertEqual((p3["batch_makespan"], p3["batch_total"]), (870, 3916))
        self.assertEqual(sum(len(w["task_order"]) for w in p3["workers"]), 27)
        marginal = p3["marginal"]
        self.assertEqual(len(marginal["steps"]), 27)
        self.assertEqual(marginal["end_dists"], [3794, 0, 0, 0, 0])
        self.assertEqual(marginal["end_makespan"], 3794)
        self.assertEqual([s["order"] for s in marginal["steps"]], marginal["sequence"])
        # 边际增量陷阱的教学证据：首单进工人 1（398），第二单增量 0 继续堆积
        self.assertEqual(marginal["steps"][0]["worker"], 1)
        self.assertEqual(marginal["steps"][0]["dists"], [398, 0, 0, 0, 0])
        self.assertEqual(marginal["steps"][1]["delta"], 0)
        lpt = p3["lpt"]
        # 两幕复用同一份 27 单顺序，但状态分别按两套规则预计算
        self.assertEqual(lpt["sequence"], marginal["sequence"])
        self.assertEqual(lpt["end_loads"], [1724, 1618, 1612, 1598, 1728])
        self.assertIn("实际行走距离", lpt["load_note"])
        final = p3["final"]
        self.assertEqual(final["lpt_after"], [870, 864, 742, 666, 774])
        self.assertEqual(final["lpt_before"], [920, 864, 742, 768, 842])
        self.assertTrue(all(a <= b for a, b in zip(final["lpt_after"], final["lpt_before"])))
        self.assertEqual(final["degenerate"], [3794, 0, 0, 0, 0])
        self.assertEqual((final["makespan_degenerate"], final["makespan_lpt"]), (3794, 870))
        self.assertEqual((final["spread_degenerate"], final["spread_lpt"]), (3794, 204))
        self.assertEqual((final["degenerate_total"], final["lpt_total"]), (3794, 3916))
        batches = p3["batches"]
        self.assertEqual(len(batches), 78)
        self.assertTrue(all(row["lpt_makespan"] <= row["degenerate_makespan"] for row in batches))
        global_p3 = p3["global"]
        self.assertEqual((global_p3["max_degenerate"], global_p3["max_lpt"], global_p3["improved"]), (3794, 870, 78))
        self.assertEqual((global_p3["deg_total_dist"], global_p3["lpt_total_dist"]), (107198, 149288))
        self.assertEqual(max(row["degenerate_makespan"] for row in batches), 3794)
        self.assertEqual(max(row["lpt_makespan"] for row in batches), 870)
        self.assertIn("回放", p3["replay_note"])
        self.assertIn("未证明全局最优", p3["boundary"])

    def test_problem3_validation_rejects_inconsistency(self):
        altered = copy.deepcopy(self.config)
        altered["problem3"]["workers"][1]["distance"] = 800
        with self.assertRaisesRegex(ValueError, "batch_total"):
            builder.validate(altered)
        altered = copy.deepcopy(self.config)
        # 同时保持 final 内部自洽（最大/极差/合计），才能命中「必须与 workers 一致」这条勾稽
        altered["problem3"]["final"]["lpt_after"] = [869, 864, 742, 666, 774]
        altered["problem3"]["final"]["makespan_lpt"] = 869
        altered["problem3"]["final"]["spread_lpt"] = 203
        altered["problem3"]["final"]["lpt_total"] = 3915
        with self.assertRaisesRegex(ValueError, "lpt_after"):
            builder.validate(altered)
        altered = copy.deepcopy(self.config)
        altered["problem3"]["marginal"]["end_dists"] = [3794, 0, 0, 0, 1]
        with self.assertRaisesRegex(ValueError, "end_dists"):
            builder.validate(altered)
        altered = copy.deepcopy(self.config)
        altered["problem3"]["marginal"]["steps"][5]["worker"] = 2
        with self.assertRaisesRegex(ValueError, "增量"):
            builder.validate(altered)
        altered = copy.deepcopy(self.config)
        altered["problem3"]["lpt"]["end_loads"][0] = 9999
        with self.assertRaisesRegex(ValueError, "end_loads"):
            builder.validate(altered)
        altered = copy.deepcopy(self.config)
        # 第 5 步本应给工人 5（累计负载 0 最小）；改成工人 1 并同步其负载增量，命中「必须选累计负载最小者」
        altered["problem3"]["lpt"]["steps"][4]["worker"] = 1
        altered["problem3"]["lpt"]["steps"][4]["loads"] = [770, 396, 390, 376, 0]
        with self.assertRaisesRegex(ValueError, "最小"):
            builder.validate(altered)
        altered = copy.deepcopy(self.config)
        altered["problem3"]["final"]["makespan_lpt"] = 800
        with self.assertRaisesRegex(ValueError, "makespan_lpt"):
            builder.validate(altered)
        altered = copy.deepcopy(self.config)
        altered["problem3"]["batches"].pop()
        with self.assertRaisesRegex(ValueError, "78"):
            builder.validate(altered)
        altered = copy.deepcopy(self.config)
        altered["problem3"]["global"]["improved"] = 77
        with self.assertRaisesRegex(ValueError, "improved"):
            builder.validate(altered)
        altered = copy.deepcopy(self.config)
        altered["problem3"]["workers"][0]["task_order"].pop()
        with self.assertRaisesRegex(ValueError, "task_order"):
            builder.validate(altered)

    def test_problem3_page_structure(self):
        html = builder.render(self.config, "problem3")
        for kind in ("worker_goal", "marginal_replay", "lpt_replay", "final_routes", "makespan_scatter"):
            self.assertIn(f'"kind":"{kind}"', html)
        # 幕内交互锚点：工人点选、两幕滑杆与跳终点、批次标记与下拉
        self.assertIn("data-p3worker", html)
        self.assertIn('id="marginalSlider"', html)
        self.assertIn('id="lptSlider"', html)
        self.assertIn("data-jump3", html)
        self.assertIn("data-p3batch", html)
        self.assertIn('id="batchSelect3"', html)
        self.assertIn("ensureVisible", html)
        self.assertIn('"Enter"', html)
        self.assertIn("assignment_baseline.csv", html)
        self.assertIn("3794", html)
        self.assertIn("149288", html)
        self.assertIn("未证明全局最优", html)

    def test_problem4_data_matches_verified_values(self):
        p4 = self.config["problem4"]
        self.assertEqual(p4["title"], "结论与复核")
        self.assertNotIn("问题四", p4["title"])
        orders = p4["orders"]
        self.assertEqual(
            [(r["order"], r["batch"], r["kinds"], r["min_shelf"], r["max_shelf"], r["span"], r["worker"], r["task"]) for r in orders],
            [("D0243", 1, 1, 22, 22, 0, 3, 2), ("D0031", 3, 109, 1, 200, 199, 1, 1)],
        )
        self.assertEqual(p4["default_order"], "D0243")
        chain = p4["chain"]
        self.assertEqual([seg["id"] for seg in chain], ["batch", "place", "assign"])
        self.assertEqual(chain[0]["result"], self.config["facts"]["batch_count"])
        self.assertIsNone(chain[0]["baseline"])
        self.assertEqual(chain[1]["result"], self.config["problem2"]["optimized_total"])
        self.assertEqual(chain[1]["baseline"], self.config["problem2"]["baseline_total"])
        self.assertEqual(chain[2]["result"], self.config["problem3"]["global"]["max_lpt"])
        self.assertEqual(chain[2]["baseline"], self.config["problem3"]["global"]["max_degenerate"])
        self.assertIn("顶满", chain[0]["result_note"])
        assumptions = p4["assumptions"]
        self.assertEqual([a["id"] for a in assumptions], ["capacity", "workers", "independent", "dataset"])
        covered = {note["stage"] for a in assumptions for note in a["affects"]}
        self.assertEqual(covered, {"batch", "place", "assign"})
        # n=5 不直接进入分批与摆放的计算——依赖说明要如实
        workers_affect = {note["stage"] for note in assumptions[1]["affects"]}
        self.assertEqual(workers_affect, {"assign"})
        statements = p4["statements"]
        self.assertEqual([s["id"] for s in statements], ["s1", "s2", "s3", "s4"])
        self.assertEqual([s["answer"] for s in statements], ["fact", "fact", "fact", "limit"])
        self.assertIn("未证明全局最优", p4["final_note"])
        self.assertIn("复核", p4["replay_note"])

    def test_problem4_validation_rejects_inconsistency(self):
        altered = copy.deepcopy(self.config)
        altered["problem4"]["orders"][0]["span"] = 1
        with self.assertRaisesRegex(ValueError, "span"):
            builder.validate(altered)
        altered = copy.deepcopy(self.config)
        altered["problem4"]["orders"][0]["worker"] = 6
        with self.assertRaisesRegex(ValueError, "worker"):
            builder.validate(altered)
        altered = copy.deepcopy(self.config)
        altered["problem4"]["chain"][1]["result"] = 83921
        with self.assertRaisesRegex(ValueError, "chain\\[1\\]"):
            builder.validate(altered)
        altered = copy.deepcopy(self.config)
        altered["problem4"]["chain"][2]["baseline"] = 3793
        with self.assertRaisesRegex(ValueError, "chain\\[2\\]"):
            builder.validate(altered)
        altered = copy.deepcopy(self.config)
        altered["problem4"]["assumptions"][1]["affects"].append({"stage": "batch", "note": ""})
        with self.assertRaisesRegex(ValueError, "affects"):
            builder.validate(altered)
        altered = copy.deepcopy(self.config)
        altered["problem4"]["statements"][3]["answer"] = "fact"
        with self.assertRaisesRegex(ValueError, "fact 与 limit"):
            builder.validate(altered)
        altered = copy.deepcopy(self.config)
        altered["problem4"]["statements"][0]["answer"] = "maybe"
        with self.assertRaisesRegex(ValueError, "fact 或 limit"):
            builder.validate(altered)

    def test_problem4_page_structure(self):
        html = builder.render(self.config, "problem4")
        for kind in ("order_review", "evidence_chain", "assumption_map", "fact_check"):
            self.assertIn(f'"kind":"{kind}"', html)
        # 幕内交互锚点：订单切换与逐项揭示、证据链点选、口径点选、逐条判断
        self.assertIn("data-revieworder", html)
        self.assertIn("data-rstep", html)
        self.assertIn("data-chain", html)
        self.assertIn("data-assume", html)
        self.assertIn("data-judge4", html)
        self.assertIn("ensureVisible", html)
        self.assertIn("result1.csv", html)
        self.assertIn("placement_baseline.csv", html)
        self.assertIn("assignment_baseline.csv", html)
        self.assertIn("未证明全局最优", html)
        # 判断前不渲染答案：s4 的解释文本只在配置里，页面静态部分不含（由 JS 运行时渲染）
        self.assertIn("83922", html)
        self.assertIn('"answer":"limit"', html)

    def test_untraceable_scene_and_invalid_sample_are_rejected(self):
        altered = copy.deepcopy(self.config)
        altered["global"]["scenes"][0]["sources"] = ["nonexistent"]
        with self.assertRaisesRegex(ValueError, "sources"):
            builder.validate(altered)
        altered = copy.deepcopy(self.config)
        altered["samples"][1]["union_kinds"] = 201
        with self.assertRaisesRegex(ValueError, "重复计数不一致"):
            builder.validate(altered)
        altered = copy.deepcopy(self.config)
        altered["case_id"] = "../outside"
        with self.assertRaisesRegex(ValueError, "case_id"):
            builder.validate(altered)


if __name__ == "__main__":
    unittest.main()
