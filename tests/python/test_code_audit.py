import json
from pathlib import Path
import sys
import tempfile
import unittest

SCRIPTS = Path(__file__).resolve().parents[2] / (
    "agent/数学建模解答助手/skills/mm-3-自检运行与结果核验/scripts"
)
sys.path.insert(0, str(SCRIPTS))
from audit_package import Audit, audit_budget, audit_data_rules, audit_parameters, audit_source, audit_validation, parse_quality_contract
import importlib.util
validator_spec = importlib.util.spec_from_file_location("generated_validate", SCRIPTS.parent / "templates/validate.py")
validator = importlib.util.module_from_spec(validator_spec)
validator_spec.loader.exec_module(validator)


class CodeAuditApplicabilityTest(unittest.TestCase):
    def test_validation_coverage_is_not_inferred_from_call_count(self):
        with tempfile.TemporaryDirectory() as workdir:
            package = Path(workdir)
            (package / "src").mkdir()
            entry = package / "src/run_q01_solve.py"
            quality = {"validation_plan": [{"check": "题面非负要求", "implementation": "src/run_q01_solve.py"}]}
            for source, expected in [("require_problem_conditions(data)\n", "PASS"),
                                     ("assert result >= 0\n", "PASS"),
                                     ("result = 0\n", "FAIL")]:
                entry.write_text(source, encoding="utf-8")
                audit = Audit()
                audit_validation(quality, package, audit)
                self.assertEqual(audit.worst("V01_validation_calls"), expected)


    def test_question_entry_is_audited_and_minimum_one_is_allowed(self):
        with tempfile.TemporaryDirectory() as workdir:
            package = Path(workdir)
            (package / "src").mkdir()
            entry = package / "src/run_q01_solve.py"
            entry.write_text('MIN_COUNT = 1\nresult = "TODO"\n', encoding="utf-8")
            audit = Audit()
            audit_source(package, {"parameters": [{"name": "MIN_COUNT", "value": 1}]}, audit)
            self.assertEqual(audit.worst("P10_placeholder"), "FAIL")
            self.assertFalse(audit.has("P02_min_count_degenerate"))

    def test_general_budget_and_parameters_do_not_inherit_advertising_thresholds(self):
        audit = Audit()
        audit_budget({"window": {"start": "2026-01-01", "end": "2026-01-30"},
                      "budget": {"amount": 1000, "time_basis": "window", "derivation": "题面新增预算", "source_anchor": "题面"},
                      "data_anchors": {"annual_spend": 100, "window_history": {"prior": 10}}}, audit)
        audit_parameters({"parameters": [{"name": "material_strength", "level": "global",
                          "dispersion": {"ratio": 20}, "value": 100,
                          "source_anchor": "题面给定统一材料"}]}, audit)
        self.assertNotEqual(audit.status, "FAIL")
        constrained = Audit()
        audit_budget({"budget": {"amount": 1000, "time_basis": "window", "derivation": "题面", "source_anchor": "题面",
                                  "max_plan_to_history_ratio": 2, "scale_guard_source": "题目上限"},
                      "data_anchors": {"window_history": {"prior": 10}}}, constrained)
        self.assertEqual(constrained.worst("P01_budget_scale"), "FAIL")

    def test_upper_bound_diagnostics_distinguish_slack_binding_and_violation(self):
        for lhs, bound, state in [(1, 100, "inactive"), (100, 100, "binding"),
                                  (600, 100, "violated"), (1, 0, "violated"),
                                  (-2, -1, "inactive")]:
            with self.subTest(lhs=lhs, bound=bound):
                record = validator.check_binding(lhs, bound, "capacity")
                self.assertTrue(record[state])
                self.assertIsNone(record["vacuous"])
        validator.require_aggregation("cpc_sum_as_defined_by_problem", "sum")
        with self.assertRaises(validator.ValidationError):
            validator.require_aggregation("efficiency", "sum", quantity_kind="ratio")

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
