import json
from pathlib import Path
import sys
import tempfile
import unittest

SCRIPTS = Path(__file__).resolve().parents[2] / (
    "agent/数学建模解答助手/skills/mm-3-自检运行与结果核验/scripts"
)
sys.path.insert(0, str(SCRIPTS))
from audit_package import Audit, audit_budget, audit_data_rules, parse_quality_contract


class CodeAuditApplicabilityTest(unittest.TestCase):
    def test_unused_sections_record_not_applicable(self):
        contract = {
            "case_id": "geometry",
            "window": {"not_applicable_reason": "仅计算空间几何量"},
            "budget": {"not_applicable_reason": "题目没有预算约束"},
            "data_rules": {"not_applicable_reason": "模型不涉及历史数据"},
        }
        contract.update(dict.fromkeys(
            ("parameters", "constraints", "metrics", "tests", "algorithms", "estimators",
             "deliverables", "validation_plan"), []
        ))
        with tempfile.TemporaryDirectory() as workdir:
            package = Path(workdir)
            (package / "quality_contract.json").write_text(json.dumps(contract), encoding="utf-8")
            audit = Audit()
            quality = parse_quality_contract(package, audit)
        audit_budget(quality, audit)
        audit_data_rules(quality, audit)
        self.assertEqual(audit.status, "PASS")
        for rule in ("Q00_window", "P01_budget", "P04_sample_rule", "P05_zero_history",
                     "P04_extrapolation_guard"):
            self.assertEqual(audit.worst(rule), "NA")

    def test_applicable_budget_and_history_still_reject_errors(self):
        audit = Audit()
        audit_budget({"budget": {"not_applicable_reason": "无预算"},
                      "constraints": [{"type": "budget"}]}, audit)
        self.assertEqual(audit.worst("P01_budget"), "FAIL")

        audit = Audit()
        audit_data_rules({"data_rules": {
            "candidate_filter": {"min_sample": 0},
            "zero_history_policy": {"not_applicable_reason": "无时间索引"},
            "extrapolation_guard": {"max_plan_to_history_ratio": 2},
        }}, audit)
        self.assertEqual(audit.worst("P04_sample_rule"), "FAIL")
        self.assertEqual(audit.worst("P05_zero_history"), "NA")
        self.assertEqual(audit.worst("P04_extrapolation_guard"), "FAIL")


if __name__ == "__main__":
    unittest.main()
