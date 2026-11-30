"""Run the real S5 evidence CLI against two-question Markdown and S4 ledgers."""
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from test_paper_p0 import ROOT, digest as sha, write_json


SCRIPTS = ROOT / "agent/数学建模解答助手/skills/mm-5-CUMCM论文模板/scripts"


class PaperEvidenceTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.paper = self.root / "paper.md"
        self.lines = [
            "# 摘要",
            "方案总费用为 1,234.57 元。",
            "# 问题一",
            "| 方案 | 费用（元） |",
            "| 基准 | 1234.57 |",
            "情景对照未执行。",
            "# 问题二",
            "运行程序见独立提交文件，算法来源见文献[1]。",
            "# 参考文献",
            "[1] 方法手册. 第三版.",
            "# 附录",
            "```python",
            "array[17]",
            "```",
        ]
        self.program = self.root / "solve.py"
        self.program.write_text("print('reproduction input example')\n", encoding="utf-8")
        self.problem = self.root / "problem.json"
        write_json(self.problem, {"case_id": "P1-test", "tasks": [
            {"question_id": "q01", "deliverables": [{"deliverable_id": "D1"}]},
            {"question_id": "q02", "deliverables": [{"deliverable_id": "D2", "delivery_kind": "file"}]},
        ]})
        self.return_check = self.root / "return_check.json"
        write_json(self.return_check, {
            "case_id": "P1-test", "code_revision": "v2", "status": "PASS",
            "problem_contract_sha256": sha(self.problem),
            "p0": {"status": "NEEDS_REVIEW", "checks": [
                {"item": "review:scenario", "status": "NEEDS_REVIEW", "phase": "S4", "required": False},
            ]},
        })
        self.claims = self.root / "claims.json"
        write_json(self.claims, {
            "case_id": "P1-test", "code_revision": "v2", "return_check_sha256": sha(self.return_check),
            "claims": [{"claim_id": "annual_cost", "status": "PASS", "question_id": "q01",
                        "value": "1234.566", "unit": "元", "time_basis": "报告年度", "required_in_paper": True}],
        })
        self.return_qa = self.root / "qa_return.json"
        write_json(self.return_qa, {
            "case_id": "P1-test", "status": "PASS", "blocking": [],
            "return_check_sha256": sha(self.return_check), "claims_sha256": sha(self.claims),
            "p0_reviews": [{"item": "review:scenario", "status": "NOT_TESTED", "evidence": "无对照回传"}],
        })
        self.supporting = {
            "case_id": "P1-test",
            "coverage": [
                {"question_id": "q01", "deliverable_id": "D1", "status": "COVERED", "line": 5, "quote": "| 基准 | 1234.57 |"},
                {"question_id": "q02", "deliverable_id": "D2", "status": "COVERED", "artifact_path": "solve.py"},
            ],
            "files": [{"path": "solve.py", "sha256": sha(self.program)}],
            "claim_refs": [{"claim_id": "annual_cost", "question_id": "q01", "unit": "元", "time_basis": "报告年度",
                            "occurrences": [
                                {"line": 2, "quote": "1,234.57 元", "literal": "1,234.57"},
                                {"line": 5, "quote": "1234.57", "literal": "1234.57",
                                 "unit_anchor": {"line": 4, "quote": "费用（元）"}},
                            ]}],
            "check_refs": [{"item": "review:scenario", "line": 6, "quote": "情景对照未执行"}],
            "references_mode": "user_provided",
            "references": [{"citation_number": 1, "bibliographic_text": "方法手册. 第三版.",
                            "source_locator": "用户资料第2页", "verification_basis": "与手册版权页核对"}],
        }

    def run_check(self, status):
        self.paper.write_text("\n".join(self.lines) + "\n", encoding="utf-8")
        supporting, report = self.root / "supporting_files.json", self.root / "report.json"
        write_json(supporting, self.supporting)
        run = subprocess.run([
            sys.executable, "-B", str(SCRIPTS / "check_paper_evidence.py"),
            "--markdown", str(self.paper), "--supporting", str(supporting),
            "--problem-contract", str(self.problem), "--return-check", str(self.return_check),
            "--return-qa", str(self.return_qa), "--claims", str(self.claims), "--out", str(report),
        ], capture_output=True, timeout=15)
        self.assertEqual(run.returncode, 0 if status == "PASS" else 1, run.stderr.decode(errors="replace"))
        result = json.loads(report.read_text(encoding="utf-8"))
        self.assertEqual(result["status"], status)
        return {item["item"]: item["detail"] for item in result["checks"] if item["status"] == "FAIL"}

    def test_registered_evidence_and_single_reference_pass(self):
        self.assertFalse(self.run_check("PASS"))

    def test_stale_claim_file(self):
        with self.claims.open("a", encoding="utf-8") as stream:
            stream.write("\n")
        self.assertIn("stale", self.run_check("FAIL")["input"])

    def test_abstract_value_conflicts_with_table_and_claim(self):
        self.lines[1] = "方案总费用为 1,235.57 元。"
        occurrence = self.supporting["claim_refs"][0]["occurrences"][0]
        occurrence.update(quote="1,235.57 元", literal="1,235.57")
        self.assertIn("expected=1234.57", self.run_check("FAIL")["claim:annual_cost"])

    def test_missing_required_claim_or_changed_unit(self):
        self.lines[3] = "| 方案 | 费用（美元） |"
        anchor = self.supporting["claim_refs"][0]["occurrences"][1]["unit_anchor"]
        anchor.update(quote="费用（美元）")
        self.assertIn("unit 元", self.run_check("FAIL")["claim:annual_cost"])
        self.supporting["claim_refs"].clear()
        self.assertIn("required claim", self.run_check("FAIL")["claim:annual_cost"])

    def test_not_tested_cannot_be_reported_as_pass(self):
        self.lines[5] = "情景对照通过。"
        self.supporting["check_refs"][0]["quote"] = "情景对照通过"
        self.assertIn("evidence=NOT_TESTED", self.run_check("FAIL")["check:review:scenario"])

    def test_s4_review_cannot_be_skipped_by_omitting_the_paper_reference(self):
        qa = json.loads(self.return_qa.read_text(encoding="utf-8"))
        qa["p0_reviews"] = []
        write_json(self.return_qa, qa)
        self.supporting["check_refs"] = []
        self.assertIn("missing S4 review", self.run_check("FAIL")["review:review:scenario"])

    def test_required_review_rejects_not_tested_including_legacy_reports(self):
        for explicit in (True, False):
            with self.subTest(explicit=explicit):
                returned = json.loads(self.return_check.read_text(encoding="utf-8"))
                check = returned["p0"]["checks"][0]
                if explicit:
                    check["required"] = True
                else:
                    check.pop("required", None)
                write_json(self.return_check, returned)
                claims = json.loads(self.claims.read_text(encoding="utf-8"))
                claims["return_check_sha256"] = sha(self.return_check)
                write_json(self.claims, claims)
                qa = json.loads(self.return_qa.read_text(encoding="utf-8"))
                qa.update(return_check_sha256=sha(self.return_check), claims_sha256=sha(self.claims))
                write_json(self.return_qa, qa)
                self.assertIn("not cleared", self.run_check("FAIL")["review:review:scenario"])

    def test_optional_review_requires_evidence_for_nonexecution(self):
        qa = json.loads(self.return_qa.read_text(encoding="utf-8"))
        qa["p0_reviews"][0]["evidence"] = ""
        write_json(self.return_qa, qa)
        self.assertIn("missing evidence", self.run_check("FAIL")["review:review:scenario"])

    def test_required_program_missing_or_changed(self):
        self.program.write_text("print('changed')\n", encoding="utf-8")
        self.assertIn("SHA-256 mismatch", self.run_check("FAIL")["coverage:q02/D2"])
        self.program.unlink()
        self.assertIn("missing", self.run_check("FAIL")["coverage:q02/D2"])

    def test_required_paper_deliverable_cannot_be_only_heading(self):
        self.supporting["coverage"][0].update(line=3, quote="问题一")
        self.assertIn("quote not found", self.run_check("FAIL")["coverage:q01/D1"])

    def test_appendix_placeholder_does_not_cover_required_material(self):
        self.lines[11:] = ["【待用户补充附录】"]
        self.supporting["coverage"][0].update(line=len(self.lines), quote="【待用户补充附录】")
        self.assertIn("quote not found", self.run_check("FAIL")["coverage:q01/D1"])

    def test_unknown_reference_fails_and_user_fill_is_allowed(self):
        self.lines[7] = self.lines[7].replace("[1]", "[2]")
        self.assertIn("differ", self.run_check("FAIL")["references"])
        self.lines[7] = self.lines[7].replace("[2]", "[待引]")
        self.lines[9] = "【待用户补充参考文献】"
        self.supporting.update(references_mode="user_fill", references=[])
        self.run_check("PASS")


if __name__ == "__main__":
    unittest.main()
