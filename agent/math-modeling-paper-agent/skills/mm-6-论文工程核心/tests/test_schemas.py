from __future__ import annotations

import json
import unittest
from pathlib import Path

from agent.runtime.schema import validate

ROOT = Path(__file__).resolve().parents[1]
SCHEMAS = ROOT / "agent" / "schemas"
TEMPLATES = ROOT / "assets" / "templates"


def load_schema(name: str) -> dict:
    return json.loads((SCHEMAS / name).read_text(encoding="utf-8"))


class SchemaTest(unittest.TestCase):
    def test_templates_are_valid(self) -> None:
        cases = [
            ("problem_spec.schema.json", "problem_spec.json"),
            ("plan.schema.json", "plan.json"),
            ("run_state.schema.json", "run_state.json"),
            ("validation.schema.json", "validation.json"),
            ("paper_manifest.schema.json", "paper_manifest.json"),
        ]
        for schema_name, template_name in cases:
            with self.subTest(template=template_name):
                data = json.loads((TEMPLATES / template_name).read_text(encoding="utf-8"))
                errors = validate(data, load_schema(schema_name))
                self.assertEqual(errors, [], errors)

    def test_yaml_templates_load(self) -> None:
        import yaml

        config = yaml.safe_load((TEMPLATES / "config.example.yaml").read_text(encoding="utf-8"))
        self.assertEqual(config["mode"], "host")
        trace = yaml.safe_load((TEMPLATES / "paper_trace.yaml").read_text(encoding="utf-8"))
        self.assertGreaterEqual(len(trace["claims"]), 1)

    def test_bad_question_id(self) -> None:
        data = json.loads((TEMPLATES / "problem_spec.json").read_text(encoding="utf-8"))
        data["questions"][0]["id"] = "X1"
        errors = validate(data, load_schema("problem_spec.schema.json"))
        self.assertTrue(any("pattern" in e or "模式" in e for e in errors), errors)

    def test_missing_risk_rejected(self) -> None:
        data = json.loads((TEMPLATES / "plan.json").read_text(encoding="utf-8"))
        del data["questions"][0]["risks"]
        errors = validate(data, load_schema("plan.schema.json"))
        self.assertTrue(any("risks" in e for e in errors), errors)

    def test_bad_channel_rejected(self) -> None:
        data = {
            "schema_version": "1.0",
            "problem_id": "T",
            "title": "测试",
            "sections": [{"id": "S1", "title": "问题重述"}],
            "figures": [],
            "tables": [],
            "claims": [
                {"id": "C1", "text": "结论为 1", "value": 1, "channel": "guess", "source": "数据/a.csv"}
            ],
        }
        errors = validate(data, load_schema("paper_manifest.schema.json"))
        self.assertTrue(any("channel" in e or "enum" in e for e in errors), errors)

    def test_validation_report_requires_summary(self) -> None:
        data = {
            "schema_version": "1.0",
            "problem_id": "T",
            "status": "pass",
            "checks": [{"id": "V1", "name": "量纲", "status": "pass", "detail": "一致"}],
        }
        errors = validate(data, load_schema("validation.schema.json"))
        self.assertTrue(any("summary" in e for e in errors), errors)


if __name__ == "__main__":
    unittest.main()
