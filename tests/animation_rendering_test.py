"""Regression checks against the actual Python scene normalizer and renderer."""
import copy
import sys
import unittest
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parents[1] / "agent/数学建模解答助手/skills/mm-2-Web动画实现规范/scripts"
sys.path.insert(0, str(SCRIPTS))
from render_animation import _render_htmls
from deck_enricher import enrich_parts
from deck_render import TutorialGenerationError, _validate_reference_structure


def authored_parts():
    explanation = "每个关键词按单元口径判断所属类别，先核对点击与注册的分母，再读取实际消耗和转化率，不把单日变化当全年规律。分类结果进入后续选词模型，但不能代替预算约束下的求解。"
    scene = {
        "title": "分类规则与变量边界", "h1": "词按规则分流而非按消费排序", "lead": explanation,
        "kicker": "分类机制", "small": "先识别有效观测，再按本问题面的分类定义比较，最后把结果交给后续模型",
        "blocks": [
            {"type": "flow", "title": "分类路径", "nodes": [{"key":"input","label":"关键词"},{"key":"rule","label":"分类规则"}], "edges":[["input","rule"]]},
            {"type": "steps", "title":"口径核对", "items":[{"t":"数据","html":explanation},{"t":"规则","html":explanation}]},
            {"type":"html","html":"<div class='card'><p>"+explanation+"</p><p>"+explanation+"</p></div>"},
            {"type":"html","html":"<div class='note'>同一关键词的类别可能随观察窗口改变，因此模型应保留所属单元、窗口和规则版本。未观察到点击不代表未来永远无效；此处只讲分类路径，实际阈值必须取自已核准分析。交付应列关键词所属类别、触发规则、原始指标及异常标记，供后续预算模型使用，不能把类别当成最终投放结论。</div>"},
        ],
    }
    facts = {"_series":{"attachment/observations:series":[2,4,3,7]}}
    base, _ = enrich_parts([], "问题一 分类", facts)
    base[1]["scenes"] = [scene]
    return base, facts


class AnimationRenderingTest(unittest.TestCase):
    def test_preserves_authored_chart_and_slider(self):
        parts, facts = authored_parts()
        chart = {"type":"chart","id":"authored_cost","title":"本问单元成本","spec":{"n":3,"series":[{"name":"单元成本","d":[4,2,8]}]}}
        slider = {"type":"slider","id":"authored_threshold","min":0,"max":100,"value":25}
        parts[1]["scenes"][0]["blocks"].extend([chart, slider])
        original = copy.deepcopy(parts)
        enriched, _ = enrich_parts(parts, "问题一 分类", facts)
        blocks = enriched[1]["scenes"][0]["blocks"]
        self.assertIn(chart, blocks)
        self.assertIn(slider, blocks)
        self.assertEqual(parts, original)
        self.assertEqual([b["id"] for b in blocks if b["type"] == "chart"], ["authored_cost"])

    def test_flow_question_passes_without_generic_chart(self):
        parts, facts = authored_parts()
        enriched, _ = enrich_parts(parts, "问题一 分类", facts)
        self.assertFalse(any(b["type"] in {"chart","slider","pills"} for b in enriched[1]["scenes"][0]["blocks"]))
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

    def test_platform_render_inlines_motion_without_external_requests(self):
        parts, facts = authored_parts()
        parts, _ = enrich_parts(parts, "问题一 分类", facts)
        pages = _render_htmls({"title":"分类讲解","parts":parts})
        self.assertEqual(len(pages), 2)
        for item in pages:
            self.assertIn('data-smyy-motion', item["html"])
            self.assertIn('function buildStory', item["html"])
            self.assertNotIn('src="http', item["html"])
            self.assertNotIn('__STEPS_JSON__', item["html"])


if __name__ == "__main__":
    unittest.main()
