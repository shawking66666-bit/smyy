from __future__ import annotations

import json
import shutil
import tempfile
import unittest
from pathlib import Path

import yaml

from agent.runtime.validators import (
    code_present,
    outputs_present,
    paper_html_present,
    plan_covers_all_questions,
    plan_valid,
    problem_spec_valid,
)
from agent.tools.validate_numbers import (
    audit_paper,
    exemption_reason,
    iter_tokens,
    mask_non_auditable,
)

ROOT = Path(__file__).resolve().parents[1]
TEMPLATES = ROOT / "assets" / "templates"


class NumberAuditTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.run = Path(self.tmp.name)
        for name in ("解析", "数据", "论文"):
            (self.run / name).mkdir(parents=True)
        (self.run / "数据" / "result.csv").write_text(
            "指标,数值\n样本量,120\n总成本,12345.67\n", encoding="utf-8-sig"
        )
        spec = {
            "schema_version": "1.0",
            "problem_id": "T",
            "title": "测试",
            "questions": [
                {"id": "Q1", "title": "汇总", "statement": "汇总样本量与总成本。", "source": "题面"}
            ],
            "constants": [
                {"name": "预算", "value": 100, "unit": "元", "source": "题面"}
            ],
            "assumptions": [],
            "symbols": [],
            "attachments": [],
        }
        (self.run / "解析" / "problem_spec.json").write_text(
            json.dumps(spec, ensure_ascii=False), encoding="utf-8"
        )

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def write_paper(self, body: str) -> None:
        (self.run / "论文" / "paper.md").write_text(body, encoding="utf-8")

    def test_clean_paper_passes(self) -> None:
        self.write_paper(
            "# 测试论文\n\n样本量为 120 条，总成本为 12,345.67 元，题面预算为 100 元。\n"
            "2025 年的数据见表 1。\n"
        )
        result = audit_paper(self.run)
        self.assertEqual(result["status"], "pass", result["issues"])
        self.assertGreater(result["totals"]["traceable"], 0)
        self.assertGreater(result["exemptions"].get("年份", 0), 0)

    def test_untraceable_number_fails(self) -> None:
        self.write_paper("# 测试论文\n\n样本量为 120 条，结果提高了 7%。\n")
        result = audit_paper(self.run)
        self.assertEqual(result["status"], "fail")
        self.assertTrue(any("7" == issue["token"] for issue in result["issues"]), result["issues"])

    def test_trace_claim_verified(self) -> None:
        self.write_paper("# 测试论文\n\n样本量为 120 条。\n")
        trace = {
            "schema_version": "1.0",
            "problem_id": "T",
            "claims": [
                {
                    "id": "C001",
                    "statement": "样本量为 120 条",
                    "value": 120,
                    "unit": "条",
                    "channel": "derived",
                    "source": "数据/result.csv",
                    "locator": "指标=样本量",
                }
            ],
        }
        (self.run / "论文" / "paper_trace.yaml").write_text(
            yaml.safe_dump(trace, allow_unicode=True), encoding="utf-8"
        )
        result = audit_paper(self.run)
        self.assertEqual(result["status"], "pass", result["issues"])
        self.assertEqual(result["totals"]["claims_verified"], 1)

    def test_trace_source_outside_run_fails(self) -> None:
        self.write_paper("# 测试论文\n\n样本量为 120 条。\n")
        trace = {
            "schema_version": "1.0",
            "problem_id": "T",
            "claims": [
                {
                    "id": "C001",
                    "statement": "样本量为 120 条",
                    "value": 120,
                    "unit": "条",
                    "channel": "derived",
                    "source": "解析/problem_spec.json",
                }
            ],
        }
        (self.run / "论文" / "paper_trace.yaml").write_text(
            yaml.safe_dump(trace, allow_unicode=True), encoding="utf-8"
        )
        result = audit_paper(self.run)
        self.assertEqual(result["status"], "fail")
        self.assertTrue(any("不在允许目录" in issue["reason"] for issue in result["issues"]), result["issues"])

    def test_fragment_audit_skips_trace_and_accepts_extra_values(self) -> None:
        (self.run / "论文" / "paper_web.md").write_text(
            "# 网页稿\n\n样本量为 120 条，正文共 690 个数字。\n", encoding="utf-8"
        )
        trace = {
            "schema_version": "1.0",
            "problem_id": "T",
            "claims": [
                {
                    "id": "C001",
                    "statement": "总成本为 12345.67 元",
                    "value": 12345.67,
                    "unit": "元",
                    "channel": "derived",
                    "source": "数据/result.csv",
                }
            ],
        }
        (self.run / "论文" / "paper_trace.yaml").write_text(
            yaml.safe_dump(trace, allow_unicode=True), encoding="utf-8"
        )
        result = audit_paper(
            self.run,
            "论文/paper_web.md",
            validate_claims=False,
            extra_values=[690],
        )
        self.assertEqual(result["status"], "pass", result["issues"])

    def test_exemptions(self) -> None:
        text = mask_non_auditable("2025 年见表 2，编码为 UTF-8，见第 3 节。")
        reasons = []
        for token in iter_tokens(text):
            reason = exemption_reason(token, text)
            if reason:
                reasons.append(reason)
        self.assertIn("年份", reasons)
        self.assertIn("表图编号", reasons)
        self.assertIn("技术标识", reasons)
        self.assertIn("章节或编号", reasons)


class ValidatorTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.run = Path(self.tmp.name)
        for name in ("解析", "代码", "数据", "图表"):
            (self.run / name).mkdir(parents=True)
        shutil.copyfile(TEMPLATES / "problem_spec.json", self.run / "解析" / "problem_spec.json")
        shutil.copyfile(TEMPLATES / "plan.json", self.run / "解析" / "plan.json")
        (self.run / "代码" / "solve.py").write_text("print('ok')\n", encoding="utf-8")
        (self.run / "数据" / "result.csv").write_text("x\n1\n", encoding="utf-8")

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_spec_and_plan(self) -> None:
        self.assertEqual(problem_spec_valid(self.run, ROOT)["status"], "pass")
        self.assertEqual(plan_valid(self.run, ROOT)["status"], "pass")
        self.assertEqual(plan_covers_all_questions(self.run, ROOT)["status"], "pass")

    def test_code_and_outputs(self) -> None:
        self.assertEqual(code_present(self.run, ROOT)["status"], "pass")
        self.assertEqual(outputs_present(self.run, ROOT)["status"], "pass")

    def test_missing_plan_question(self) -> None:
        plan = json.loads((self.run / "解析" / "plan.json").read_text(encoding="utf-8"))
        plan["questions"] = plan["questions"][:1]
        (self.run / "解析" / "plan.json").write_text(
            json.dumps(plan, ensure_ascii=False), encoding="utf-8"
        )
        result = plan_covers_all_questions(self.run, ROOT)
        self.assertEqual(result["status"], "fail")


class WebPaperValidatorTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.run = Path(self.tmp.name)
        (self.run / "论文").mkdir(parents=True)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def write(self, extra: str = "") -> None:
        body = (
            "<!DOCTYPE html><html><head><style>:root{--accent:#0d7f74}</style></head>"
            '<body><div class="paper"><div class="runhead"></div>'
            "<h2>一</h2><h2>二</h2><h2>三</h2><table></table>"
            f"{extra}</div></body></html>"
        )
        (self.run / "论文" / "paper.html").write_text(body + "x" * 8000, encoding="utf-8")

    def test_html_present(self) -> None:
        self.write()
        self.assertEqual(paper_html_present(self.run, ROOT)["status"], "pass")

    def test_external_resource_fails(self) -> None:
        self.write('<img src="https://example.com/a.png">')
        result = paper_html_present(self.run, ROOT)
        self.assertEqual(result["status"], "fail")
        self.assertIn("外部资源", result["detail"])

    def test_unreplaced_placeholder_fails(self) -> None:
        self.write("@@TITLE@@")
        result = paper_html_present(self.run, ROOT)
        self.assertEqual(result["status"], "fail")
        self.assertIn("占位符", result["detail"])


if __name__ == "__main__":
    unittest.main()
