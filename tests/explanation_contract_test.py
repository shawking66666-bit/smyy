"""Exercise the catalog, bundled contracts and actual legacy entry points."""
import copy
import importlib.util
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
SKILLS = REPO / "agent/数学建模解答助手/skills"
SCRIPTS = SKILLS / "mm-2-Web动画实现规范/scripts"
sys.path.insert(0, str(SCRIPTS))
from modules.explanation_contract import ContractError, ROOT, list_templates, load_json, template_detail, validate_spec


class ExplanationContractTests(unittest.TestCase):
    def example(self, scope="question"):
        return load_json(ROOT / f"examples/allocation-{scope}.json")

    def assert_invalid(self, spec, path, code="INVALID_SPEC"):
        with self.assertRaises(ContractError) as caught:
            validate_spec(spec)
        self.assertEqual(caught.exception.error["code"], code)
        self.assertEqual(caught.exception.error["field_path"], path)

    def test_all_registered_examples_validate_and_are_pending(self):
        for entry in load_json(ROOT / "registry.json")["templates"]:
            for example in entry["examples"]:
                with self.subTest(example=example):
                    spec = load_json(ROOT / example)
                    self.assertEqual(validate_spec(spec)["status"], "valid")
                    self.assertEqual(spec["result_status"], "pending")
                    self.assertEqual(spec["data_status"], "synthetic")
                    for source in spec["source_map"].values():
                        self.assertTrue((ROOT / source["document_ref"]).is_file())

    def test_query_filters_and_no_compatible_candidate(self):
        result = list_templates("question", "parameter-effect", "scalar-function", "compute")
        self.assertEqual([x["id"] for x in result["candidates"]], ["question-parameter-effect"])
        self.assertEqual(result["candidates"][0]["status"], "local-prototype")
        for filters in [("global", None, None, "compute"), (None, None, None, "replay"), (None, "unknown", None, None)]:
            self.assertEqual(list_templates(*filters)["candidates"], [])
            self.assertTrue(list_templates(*filters)["reason"])

    def test_exact_version_and_self_contained_detail(self):
        result = template_detail("global-panorama", "1.0.0")
        self.assertIn("global.schema.json", result["schemas"])
        self.assertIn("common.schema.json", result["schemas"])
        self.assertEqual(validate_spec(result["example"])["status"], "valid")
        with self.assertRaises(ContractError):
            template_detail("global-panorama", "latest")

    def test_scope_and_template_scope_are_independent_checks(self):
        spec = self.example()
        spec["scope"] = "global"
        self.assert_invalid(spec, "$.context.objective")
        spec = self.example("global")
        spec["scenes"][0]["template_id"] = "question-parameter-effect"
        self.assert_invalid(spec, "$.scenes[0].template_id")

    def test_full_delivery_requires_full_context(self):
        for scope, field in [("global", "objects"), ("question", "deliverables")]:
            spec = self.example(scope)
            spec["delivery"] = "full"
            self.assert_invalid(spec, "$.context." + field)

    def test_sources_focus_and_unknown_code_are_rejected(self):
        self.assert_invalid(load_json(ROOT / "examples/invalid-focus.json"), "$.scenes[0].steps[0].focus_ids[0]")
        spec = self.example()
        spec["scenes"][0]["content"]["variable"]["source_refs"] = ["missing"]
        self.assert_invalid(spec, "$.scenes[0].content.variable.source_refs[0]")
        spec = self.example()
        spec["scenes"][0]["content"]["code"] = "alert(1)"
        self.assert_invalid(spec, "$.scenes[0].content.code")

    def test_unregistered_compute_and_replay_are_capability_errors(self):
        spec = self.example()
        spec["scenes"][0]["content"]["compute_id"] = "arbitrary-expression"
        self.assert_invalid(spec, "$.scenes[0].content.compute_id", "UNSUPPORTED_CAPABILITY")
        spec = self.example()
        spec["scenes"][0]["mode"] = "replay"
        self.assert_invalid(spec, "$.scenes[0].mode", "UNSUPPORTED_CAPABILITY")

    def test_capacity_links_and_unique_ids(self):
        spec = self.example("global")
        spec["scenes"][0]["content"]["relations"][0]["to"] = "missing"
        self.assert_invalid(spec, "$.scenes[0].content.relations[0].to")
        spec = self.example("global")
        objects = spec["scenes"][0]["content"]["objects"]
        objects.extend(copy.deepcopy(objects) * 2)
        self.assert_invalid(spec, "$.scenes[0].content.objects")
        spec = self.example()
        spec["scenes"].append(copy.deepcopy(spec["scenes"][0]))
        self.assert_invalid(spec, "$.scenes")

    def test_variable_ranges_and_numeric_types(self):
        for field, value in [("initial", 100), ("step", 0), ("min", float("nan")), ("max", True)]:
            spec = self.example()
            spec["scenes"][0]["content"]["variable"][field] = value
            path = "$.scenes[0].content.variable" + ("" if field == "initial" else "." + field)
            self.assert_invalid(spec, path)

    def test_verified_results_need_actual_references(self):
        spec = self.example()
        spec["result_status"] = "verified"
        self.assert_invalid(spec, "$.result_refs", "MISSING_INPUT")

    def test_full_context_and_numeric_zero_constant(self):
        spec = self.example("global")
        spec["delivery"] = "full"
        spec["context"].update(objects=["服务能力", "需求队列"], question_map=[{"question_id": "q01", "task": "分配服务", "depends_on": []}], direction="核验资源边界")
        self.assertEqual(validate_spec(spec)["status"], "valid")
        spec = self.example()
        spec["delivery"] = "full"
        spec["context"].update(deliverables=["教学关系"], verification=["核对口径"])
        spec["scenes"][0]["content"]["coefficients"]["c"] = 0.0
        self.assertEqual(validate_spec(spec)["status"], "valid")

    def test_cli_json_and_input_access_error(self):
        for args, code in [(["list_templates", "--mode", "replay"], 0),
                           (["get_template", "--template-id", "missing", "--version", "1.0.0"], 1),
                           (["validate_spec", "--spec", str(ROOT / "does-not-exist.json")], 1)]:
            result = subprocess.run([sys.executable, str(SCRIPTS / "explanation_catalog.py"), *args], capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(result.returncode, code, result.stderr)
            payload = json.loads(result.stdout)
            if args[0] == "validate_spec":
                self.assertEqual(payload["errors"][0]["code"], "INPUT_ACCESS_ERROR")

    def test_new_protocol_never_enters_old_render_even_with_selftest(self):
        for protocol in ["explanation-v1", "unknown-v2"]:
            for selftest in [False, True]:
                with self.subTest(protocol=protocol, selftest=selftest), tempfile.TemporaryDirectory() as folder:
                    folder = Path(folder)
                    spec = self.example()
                    spec["protocol"] = protocol
                    path = folder / "spec.json"
                    path.write_text(json.dumps(spec), encoding="utf-8")
                    cmd = [sys.executable, str(SCRIPTS / "render_animation.py"), "--scene-map", str(path), "--problem", str(folder / "missing.pdf"), "--out-dir", str(folder / "animation")]
                    if selftest:
                        cmd.append("--deterministic")
                    result = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8")
                    self.assertEqual(result.returncode, 1, result.stderr)
                    expected = "MISSING_INPUT" if protocol == "explanation-v1" and not selftest else "UNSUPPORTED_CAPABILITY"
                    self.assertEqual(json.loads(result.stdout)["errors"][0]["code"], expected)
                    self.assertFalse((folder / "animation").exists())

    def test_new_quality_cannot_pass_legacy_qa(self):
        module_path = SKILLS / "mm-2-动画一致性与可用性验收/scripts/check_animation.py"
        module_spec = importlib.util.spec_from_file_location("explanation_qa_test", module_path)
        module = importlib.util.module_from_spec(module_spec)
        module_spec.loader.exec_module(module)
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "quality_report.json"
            path.write_text(json.dumps({"protocol": "explanation-v1", "generation_mode": "deterministic-facts"}), encoding="utf-8")
            results = module.check(path.parent, path, 1000)
            self.assertEqual(results[0]["item_id"], "EX1-协议分流")
            self.assertEqual(results[0]["status"], "FAIL")


if __name__ == "__main__":
    unittest.main()
