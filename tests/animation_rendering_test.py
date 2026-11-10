"""Regression checks against the actual Python scene normalizer and renderer."""
import copy
import json
import subprocess
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

SCRIPTS = Path(__file__).resolve().parents[1] / "agent/数学建模解答助手/skills/mm-2-Web动画实现规范/scripts"
sys.path.insert(0, str(SCRIPTS))
from render_animation import _normalize_parts, _render_htmls
from analysis_motion import brief_errors
from deck_enricher import deck_quality_report, enrich_parts, normalize_chart_specs
from deck_render import TutorialGenerationError, _validate_reference_structure
from modules.evidence_chart import resolve_evidence_chart
sys.path.insert(0, str(SCRIPTS.parents[1] / "mm-2-动画一致性与可用性验收/scripts"))
from check_animation import check

EXPLANATION = (
    "每个关键词按单元口径判断所属类别，先核对点击与注册的分母，再读取实际消耗和转化率，"
    "不把单日变化当全年规律。分类结果进入后续选词模型，但不能代替预算约束下的求解。"
)


def _take(syllabus, conclusion):
    return {"syllabus": syllabus, "conclusion": conclusion}


def _svg():
    return (
        "<svg viewBox='0 0 400 200'><path id='e1' d='M80 100H220' stroke='#12a594' stroke-width='3'/>"
        "<g class='nd' data-k='a'><rect x='20' y='60' width='80' height='80'/><text x='60' y='105'>输入</text></g>"
        "<g class='nd' data-k='b'><rect x='220' y='60' width='120' height='80'/><text x='280' y='105'>模型</text></g></svg>"
    )


def _chart(cid, n=3, drag=None):
    spec = {"n": n, "yMin": 0, "yMax": 10, "series": [{"name": "单元成本", "c": "#146c87", "d": [4, 2, 8]}]}
    if drag:
        spec["drag"] = drag
    return {"type": "chart", "id": cid, "title": "本问单元成本", "spec": spec}


def _slider(sid, cid, n=3):
    return {"type": "slider", "id": sid, "min": 1, "max": n, "chartIds": [cid], "cursorOffset": -1}


def _view_pills(cid):
    return {
        "type": "pills", "chartId": cid,
        "options": [
            {"label": "联合", "html": "<p>看全部曲线。</p>", "spec": {"n": 3, "yMin": 0, "yMax": 10, "series": [{"name": "单元成本", "c": "#146c87", "d": [4, 2, 8]}]}},
            {"label": "单列", "html": "<p>只看一条曲线。</p>", "spec": {"n": 3, "yMin": 0, "yMax": 10, "series": [{"name": "单元成本", "c": "#146c87", "d": [4, 2, 8]}]}},
        ],
    }


def authored_parts():
    g0 = {
        "title": "对象关系", "h1": "对象与约束", "lead": EXPLANATION, "kicker": "全局",
        "source_anchor": "题面第 1 节",
        "blocks": [
            {"type": "svgclick", "svg": _svg(), "sideTitle": "节点", "nodes": [
                {"key": "a", "title": "输入", "p": EXPLANATION, "q": EXPLANATION, "src": "题面", "links": ["e1"]},
                {"key": "b", "title": "模型", "p": EXPLANATION, "q": EXPLANATION, "src": "题面", "links": ["e1"]},
            ]},
            {"type": "counter", "items": [{"k": "样本", "v": 3, "unit": "条"}]},
            {"type": "html", "html": "<div class='card'><p>" + EXPLANATION + "</p></div>"},
            {"type": "html", "html": "<div class='note'>" + EXPLANATION + "</div>"},
        ],
        "takeaway": _take("题面第 1 节", "对象关系决定后续变量边界。"),
    }
    g1 = {
        "title": "附件与任务", "h1": "附件各归其位", "lead": EXPLANATION, "kicker": "数据",
        "source_anchor": "附件清单",
        "blocks": [
            {"type": "matrix", "title": "附件矩阵", "cols": ["问题一"], "rows": [{"label": "附件A", "cells": ["主数据"]}], "noteFor": ["问题一只用附件A。"]},
            {"type": "pills", "options": [{"label": "输入", "html": "<p>" + EXPLANATION + "</p>"}, {"label": "输出", "html": "<p>" + EXPLANATION + "</p>"}]},
            {"type": "html", "html": "<div class='card'><p>" + EXPLANATION + "</p></div>"},
            {"type": "html", "html": "<div class='note'>" + EXPLANATION + "</div>"},
        ],
        "takeaway": _take("附件清单", "附件与问题列一一对应。"),
    }
    g2 = {
        "title": "共同底座", "h1": "统一口径", "lead": EXPLANATION, "kicker": "口径",
        "source_anchor": "附件A 与题面参数",
        "blocks": [
            {"type": "html", "html": "<div class='card'><p>" + EXPLANATION + "</p></div>"},
            _slider("globalCursor", "globalChart"),
            _view_pills("globalChart"),
            _chart("globalChart", drag="globalCursor"),
        ],
        "takeaway": _take("题面参数", "所有问题共用同一时间粒度。"),
    }
    q1s1 = {
        "title": "分类规则与变量边界", "h1": "词按规则分流而非按消费排序", "lead": EXPLANATION,
        "kicker": "分类机制", "small": "先识别有效观测，再按本问题面的分类定义比较，最后把结果交给后续模型",
        "source_anchor": "已审核分析 · 问题一路线",
        "blocks": [
            {"type": "flow", "title": "分类路径", "nodes": [{"key": "input", "label": "关键词"}, {"key": "rule", "label": "分类规则"}, {"key": "out", "label": "分类结果"}], "edges": [["input", "rule"], ["rule", "out"]]},
            {"type": "steps", "title": "口径核对", "items": [{"t": "数据", "html": EXPLANATION}, {"t": "规则", "html": EXPLANATION}]},
            {"type": "html", "html": "<div class='card'><p>" + EXPLANATION + "</p><p>" + EXPLANATION + "</p></div>"},
            {"type": "html", "html": "<div class='note'>" + EXPLANATION + "</div>"},
        ],
        "takeaway": _take("问题一分类定义", "分类路径与预算求解是两件事。"),
    }
    q1s2 = {
        "title": "单元成本", "h1": "成本按单元口径计算", "lead": EXPLANATION, "kicker": "数据",
        "source_anchor": "已审核分析 · 问题一数据表",
        "blocks": [
            _chart("authored_cost", drag="authored_threshold"),
            _slider("authored_threshold", "authored_cost"),
            _view_pills("authored_cost"),
            {"type": "html", "html": "<div class='note'>" + EXPLANATION + "</div>"},
        ],
        "takeaway": _take("问题一交付", "成本口径要带单位和分母。"),
    }
    parts = [
        {"name": "全局问题分析", "scenes": [g0, g1, g2]},
        {"name": "问题一分析", "scenes": [q1s1, q1s2]},
    ]
    facts = {"_series": {"attachment/observations:series": [2, 4, 3, 7]}}
    return parts, facts


class AnimationRenderingTest(unittest.TestCase):
    def test_interval_evidence_requires_distinct_nonempty_geometry(self):
        first = {"x0": 1, "x1": 2, "y0": 3, "y1": 4, "layer": 0, "detail": "设备一"}
        second = {**first, "x0": 3, "x1": 4, "detail": "设备二"}
        data = {
            "kind": "intervals", "x_label": "时间", "y_label": "频段", "source": "附件",
            "layers": [{"label": "当前"}],
            "groups": [
                {"label": "原始", "summary": "原始占用", "rows": [first, second]},
                {"label": "对照", "summary": "调整后占用", "rows": [second, first]},
            ],
        }
        block = {"dataset": "regions", "title": "时频占用", "notes": [{"heading": "读图", "text": "对照同一尺度"}]}
        facts = {"_evidence": {"regions": data}}
        with self.assertRaisesRegex(ValueError, "实际改变占用范围"):
            resolve_evidence_chart(block, facts)
        data["groups"][1]["rows"] = [second, {**first, "x1": 1}]
        with self.assertRaisesRegex(ValueError, "非空区间"):
            resolve_evidence_chart(block, facts)
        data["groups"][1]["rows"] = [second, {**first, "x1": 3}]
        self.assertIn('data-viz-panel="1"', resolve_evidence_chart(block, facts)["html"])

    def test_analysis_report_distinguishes_plot_marks_from_prose(self):
        chart = {"dataset": "counts", "title": "轮次对照", "notes": [{"heading": "读数", "text": "先看首轮"}]}
        data = {"kind": "bars", "source": "附件", "unit": "个", "groups": [
            {"label": name, "summary": name, "rows": [{"label": str(i), "value": i + offset} for i in range(12)]}
            for offset, name in enumerate(("首轮", "全部"))
        ]}
        block = resolve_evidence_chart(chart, {"_evidence": {"counts": data}})
        question = {"title": "范围对照", "source_anchor": "附件", "blocks": [block]}
        deck = {"analysis_only": True, "parts": [{"name": "全局"}, {"name": "问题一", "scenes": [question]}]}
        self.assertFalse(deck_quality_report(deck)["warnings"])
        question["blocks"].append({"type": "html", "html": "<p>" + "解" * 1801 + "</p>"})
        self.assertTrue(any("文字偏多" in warning for warning in deck_quality_report(deck)["warnings"]))

    def test_analysis_mode_requires_real_mechanism_and_checks_output(self):
        parts, _ = authored_parts()
        for part in parts:
            for scene in part["scenes"]:
                scene["blocks"] = [scene["blocks"][0] if part is parts[0] else {"type": "flow",
                    "nodes": [{"key": "term", "label": "关键词"}, {"key": "rule", "label": "分类约束"}],
                    "edges": [["term", "rule"]]}, {"type": "html", "html": "<p>检查分类口径。</p>"}]
        parts[0]["scenes"][2]["blocks"][0] = {"type": "matrix", "cols": ["含义"], "rows": [{"label": "时段", "cells": ["日内"]}]}
        story = {
            "title": "词进入对应类别", "source": "本问分类规则",
            "nodes": [{"id": "term", "label": "关键词", "note": "同一观测单位"},
                      {"id": "group", "label": "分类区", "note": "按条件分流"}],
            "beats": [
                {"title": "筛选前", "caption": "词还在规则外。", "positions": {"term": [20, 50], "group": [75, 50]},
                 "active": ["term"], "edges": []},
                {"title": "筛选后", "caption": "符合条件，进入分类区。", "positions": {"term": [20, 50], "group": [75, 50]},
                 "active": ["group"], "edges": []},
            ],
        }
        parts[1]["scenes"][0]["blocks"][0] = {"type": "story", "story": story}
        with self.assertRaisesRegex(TutorialGenerationError, "实际变化"):
            _render_htmls({"parts": _normalize_parts({"parts": parts}), "analysis_only": True})

        story["comparison"] = {"amount_label": "固定投入", "limit_label": "上限", "unit": "元", "scale_max": 120}
        story["beats"][0]["values"] = {"amount": 100, "limit": 105}
        story["beats"][1]["values"] = {"amount": 100, "limit": 121}
        with self.assertRaisesRegex(TutorialGenerationError, "共用标尺"):
            _render_htmls({"parts": _normalize_parts({"parts": parts}), "analysis_only": True})
        story["beats"][1]["values"]["limit"] = 95
        _render_htmls({"parts": _normalize_parts({"parts": parts}), "analysis_only": True})
        del story["comparison"]
        story["beats"][1]["scales"] = {"term": 0.6}
        compiled = _normalize_parts({"parts": parts})
        pages = _render_htmls({"parts": compiled, "analysis_only": True})
        with TemporaryDirectory() as output:
            out = Path(output)
            for page in pages:
                (out / page["file"]).write_text(page["html"], encoding="utf-8")
            results = check(out, None, 1000, analysis_only=True)
            self.assertFalse([item for item in results if item["status"] == "FAIL"], results)
            self.assertEqual(sum(item["item_id"].startswith("F14") and item["status"] == "PASS" for item in results), 2)

    def test_analysis_storyboard_must_match_current_version_and_scene(self):
        parts, _ = authored_parts()
        records = []
        for question, part in zip(("global", "q01"), parts):
            result = {"primary_artifacts": ["analysis_v1.1.md"], "selected_model_id": "M-TEST"}
            result["animation_brief"] = {
                "question_id": question, "analysis_ref": "analysis_v1.1.md", "selected_model_id": "M-TEST",
                "scenes": [{
                    "viewer_question": "怎样判断类别", "claim": scene["h1"], "visual_kind": "分组示意",
                    "entities": ["关键词"], "states": ["读取", "归类"], "visual_change": "关键词进入类别",
                    "interaction": "切换条件", "expected_feedback": "规则决定去向",
                    "source_anchors": [scene["source_anchor"]],
                } for scene in part["scenes"]],
            }
            records.append((question, result))
        self.assertEqual(brief_errors(parts, records), [])
        with TemporaryDirectory() as directory:
            root = Path(directory)
            facts = root / "facts.json"
            facts.write_text("{}", encoding="utf-8")
            command = [sys.executable, "-B", str(SCRIPTS / "render_animation.py"), "--preflight", "1", "--facts", str(facts)]
            for question, result in records:
                folder = root / question
                folder.mkdir()
                (folder / "analysis_v1.1.md").write_text("当前分析", encoding="utf-8")
                record = folder / "analysis_result.json"
                record.write_text(json.dumps(result), encoding="utf-8")
                command.extend(["--analysis-brief", str(record)])
            complete = subprocess.run(command, capture_output=True, encoding="utf-8")
            self.assertEqual(complete.returncode, 0, complete.stderr)
            missing = subprocess.run(command[:-2], capture_output=True, encoding="utf-8")
            self.assertNotEqual(missing.returncode, 0)
            self.assertIn("q01：缺题目解析智能体编写的分镜", missing.stderr)
            (root / "q01" / "analysis_v1.1.md").unlink()
            unreadable = subprocess.run(command, capture_output=True, encoding="utf-8")
            self.assertNotEqual(unreadable.returncode, 0)
            self.assertIn("q01：无法读取当前分析", unreadable.stderr)
        with self.subTest("stale"):
            records[1][1]["primary_artifacts"] = ["analysis_v1.2.md"]
            self.assertTrue(any("当前分析版本" in error for error in brief_errors(parts, records)))
        with self.subTest("different scene"):
            records[1][1]["primary_artifacts"] = ["analysis_v1.1.md"]
            parts[1]["scenes"][0]["h1"] = "任意改写标题"
            self.assertTrue(any("标题或来源" in error for error in brief_errors(parts, records)))

    def test_preserves_authored_chart_and_slider(self):
        parts, facts = authored_parts()
        chart = {"type": "chart", "id": "extra_cost", "title": "补充成本", "spec": {"n": 3, "yMin": 0, "yMax": 10, "series": [{"name": "成本", "c": "#146c87", "d": [1, 2, 3]}]}}
        slider = {"type": "slider", "id": "extra_threshold", "min": 0, "max": 100, "value": 25}
        parts[1]["scenes"][0]["blocks"].extend([chart, slider])
        original = copy.deepcopy(parts)
        enriched, _ = enrich_parts(parts, "问题一 分类", facts)
        blocks = enriched[1]["scenes"][0]["blocks"]
        self.assertIn(chart, blocks)
        self.assertIn(slider, blocks)
        self.assertEqual(parts, original)
        self.assertEqual([b["id"] for b in blocks if b["type"] == "chart"], ["extra_cost"])

    def test_flow_question_passes_without_generic_chart(self):
        parts, facts = authored_parts()
        enriched, _ = enrich_parts(parts, "问题一 分类", facts)
        self.assertFalse(any(b["type"] in {"chart", "slider", "pills"} for b in enriched[1]["scenes"][0]["blocks"]))
        _validate_reference_structure(enriched)

    def test_missing_analysis_is_not_filled_with_generic_chart(self):
        parts, facts = authored_parts()
        parts[1]["scenes"][0]["blocks"] = []
        enriched, _ = enrich_parts(parts, "问题一 分类", facts)
        with self.assertRaises(TutorialGenerationError):
            _validate_reference_structure(enriched)

    def test_microgrid_does_not_overwrite_author_analysis(self):
        parts, facts = authored_parts()
        expected = copy.deepcopy(parts[1]["scenes"][0])
        enriched, _ = enrich_parts(parts, "微网 光伏 储能 问题一", facts)
        self.assertEqual(enriched[1]["scenes"][0], expected)

    def test_empty_deck_uses_current_facts_without_copying_case_defaults(self):
        question = "另一道微网题：储能容量 80 kWh，考虑紧急购电。问题1：计算电量。"
        facts = {"_series": {"本题附件/实测电量:series": [2, 4, 6]}}
        enriched, count = enrich_parts([], question, facts)
        self.assertEqual(count, 1)
        text = json.dumps(enriched, ensure_ascii=False)
        for previous_case_value in ("12000", "6000", "result1.xlsx"):
            self.assertNotIn(previous_case_value, text)
        charts = [block for scene in enriched[0]["scenes"] for block in scene["blocks"]
                  if block["type"] == "chart"]
        self.assertEqual(charts[0]["spec"]["series"][0]["d"], [2, 4, 6])
        without_facts, _ = enrich_parts([], question)
        self.assertNotIn('"type": "chart"', json.dumps(without_facts))

    def test_missing_axis_is_filled_deterministically(self):
        parts, facts = authored_parts()
        parts[1]["scenes"][1]["blocks"][0]["spec"].pop("yMin", None)
        parts[1]["scenes"][1]["blocks"][0]["spec"].pop("yMax", None)
        deck = {"parts": parts}
        normalize_chart_specs(deck)
        spec = parts[1]["scenes"][1]["blocks"][0]["spec"]
        self.assertLess(spec["yMin"], spec["yMax"])

    def test_slider_length_mismatch_is_rejected(self):
        parts, facts = authored_parts()
        parts[1]["scenes"][1]["blocks"][1]["max"] = 99
        with self.assertRaises(TutorialGenerationError):
            _validate_reference_structure(parts)

    def test_missing_source_anchor_is_rejected(self):
        parts, facts = authored_parts()
        parts[1]["scenes"][0].pop("source_anchor", None)
        with self.assertRaises(TutorialGenerationError):
            _validate_reference_structure(parts)

    def test_platform_render_inlines_motion_without_external_requests(self):
        parts, facts = authored_parts()
        parts, _ = enrich_parts(parts, "问题一 分类", facts)
        pages = _render_htmls({"title": "分类讲解", "parts": parts})
        self.assertEqual(len(pages), 2)
        for item in pages:
            self.assertIn("data-smyy-motion", item["html"])
            self.assertIn("function buildStory", item["html"])
            self.assertNotIn('src="http', item["html"])
            self.assertNotIn("__STEPS_JSON__", item["html"])


if __name__ == "__main__":
    unittest.main()
