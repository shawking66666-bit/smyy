"""Test actual input reads, generated artifacts and independent QA."""
import copy
import hashlib
import json
import sys
import subprocess
import tempfile
import unittest
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parents[1] / "agent/数学建模解答助手/skills/mm-2-Web动画实现规范/scripts"
sys.path.insert(0, str(SCRIPTS))
from modules.explanation_contract import ROOT, ContractError, load_json, validate_spec, _validate_schema
from modules.explanation_inputs import resolve_inputs
from modules.explanation_render import generate
from modules.explanation_qa import check_explanation


class ExplanationInputsTests(unittest.TestCase):
    def test_posix_wrapper_is_ascii_and_has_lf_line_endings(self):
        wrapper = (SCRIPTS / "run.sh").read_bytes()
        self.assertTrue(wrapper.isascii())
        self.assertNotIn(b"\r", wrapper)
        self.assertIn(b"\n", wrapper)

    def test_each_domain_and_scope_generates_deterministic_offline_artifacts(self):
        for domain in ("allocation", "forecast"):
            for scope in ("global", "question"):
                with self.subTest(domain=domain, scope=scope), tempfile.TemporaryDirectory() as folder:
                    spec = ROOT / f"examples/{domain}-{scope}.json"
                    inputs = ROOT / f"examples/{domain}-inputs.json"
                    first = generate(spec, inputs, Path(folder) / "first/animation")
                    second = generate(spec, inputs, Path(folder) / "second/animation")
                    self.assertEqual(first["handoff_status"], "pending_qa")
                    self.assertEqual(Path(first["html_files"][0]).read_bytes(), Path(second["html_files"][0]).read_bytes())
                    items = check_explanation(Path(folder) / "first/animation")
                    self.assertFalse([item for item in items if item["status"] == "FAIL"], items)
                    self.assertEqual(sum(item["status"] == "NOT_TESTED" for item in items), 2)

    def test_action_bindings_and_feedback_are_checked_at_entry(self):
        spec = load_json(ROOT / "examples/allocation-question.json")
        cases = [({"state_bindings": {"value": "state.step_number"}, "caption": "{{missing}}"}, ".caption"),
                 ({"feedback_rule_id": "invented"}, ".feedback_rule_id"),
                 ({"action": {"type": "set-parameter", "parameter_id": "x", "value": 200}}, ".action.value"),
                 ({"action": {"type": "select-object", "object_id": "x"}}, ".action.type")]
        for fields, suffix in cases:
            edited = copy.deepcopy(spec); edited["scenes"][0]["steps"][0].update(fields)
            with self.subTest(fields=fields), self.assertRaises(ContractError) as caught:
                validate_spec(edited)
            self.assertEqual(caught.exception.error["field_path"], "$.scenes[0].steps[0]" + suffix)

    def test_external_arrays_and_selection_are_resolved_from_actual_bytes(self):
        with tempfile.TemporaryDirectory() as folder:
            folder = Path(folder)
            spec = load_json(ROOT / "examples/allocation-question.json")
            fact = folder / "facts.json"
            fact.write_text(json.dumps({"a/b": {"~samples": [1, 2, 3]}, "selected_model_id": spec["context"]["selected_model_id"]}), encoding="utf-8")
            spec["source_map"] = {"analysis": {"document_ref": "facts", "version": "v2", "format": "json-pointer", "locator": "/selected_model_id"}, "samples": {"document_ref": "facts", "version": "v2", "format": "json-pointer", "locator": "/a~1b/~0samples"}}
            spec["data_refs"] = {"observations": {"source_ref": "samples", "unit": "人次", "dimension": "samples"}}
            spec["data_status"] = "input_facts"; spec["context"]["selection_ref"] = "analysis"
            manifest = {"protocol": "explanation-v1", "schema_version": "1.0.0", "documents": {"facts": {"path": "facts.json", "version": "v2", "sha256": hashlib.sha256(fact.read_bytes()).hexdigest()}}}
            path = folder / "inputs.json"; path.write_text(json.dumps(manifest), encoding="utf-8")
            validate_spec(spec)
            result = resolve_inputs(spec, path)
            self.assertEqual(result["arrays"]["observations"], [1, 2, 3])
            self.assertEqual(result["data_summary"]["observations"]["count"], 3)
            self.assertNotIn("arrays", result["documents"])
            spec["context"]["selected_model_id"] = "changed-model"
            with self.assertRaises(ContractError) as caught:
                resolve_inputs(spec, path)
            self.assertEqual(caught.exception.error["field_path"], "$.context.selected_model_id")

    def test_hash_version_missing_file_and_pointer_errors_are_distinct(self):
        with tempfile.TemporaryDirectory() as folder:
            folder = Path(folder)
            spec = load_json(ROOT / "examples/allocation-global.json")
            ref = next(iter(spec["source_map"].values()))["document_ref"]
            source = folder / "analysis.md"; source.write_text("# 机制说明\n正文", encoding="utf-8")
            for item, code, suffix in [({"path": "analysis.md", "version": "wrong", "sha256": "0" * 64}, "INVALID_SPEC", ".version"),
                                      ({"path": "analysis.md", "version": "fixture-1", "sha256": "0" * 64}, "INVALID_SPEC", ".sha256"),
                                      ({"path": "missing.md", "version": "fixture-1", "sha256": "0" * 64}, "INPUT_ACCESS_ERROR", ".path")]:
                manifest = {"protocol": "explanation-v1", "schema_version": "1.0.0", "documents": {ref: item}}
                path = folder / "inputs.json"; path.write_text(json.dumps(manifest), encoding="utf-8")
                with self.assertRaises(ContractError) as caught:
                    resolve_inputs(spec, path)
                self.assertEqual(caught.exception.error["code"], code)
                self.assertTrue(caught.exception.error["field_path"].endswith(suffix))

    def test_generation_failure_does_not_create_output_and_qa_detects_mutation(self):
        with tempfile.TemporaryDirectory() as folder:
            folder = Path(folder)
            spec = ROOT / "examples/allocation-question.json"
            with self.assertRaises(ContractError):
                generate(spec, None, folder / "missing")
            self.assertFalse((folder / "missing").exists())
            result = generate(spec, ROOT / "examples/allocation-inputs.json", folder / "animation")
            page = Path(result["html_files"][0]); page.write_text(page.read_text(encoding="utf-8") + "changed", encoding="utf-8")
            items = check_explanation(folder / "animation")
            self.assertTrue(any(item["item_id"].startswith("EX3") and item["status"] == "FAIL" for item in items))

    def test_state_export_schema_is_explicit(self):
        state = {"protocol": "explanation-v1", "schema_version": "1.0.0", "scene_id": "parameter", "step_id": "explore", "time_index": 0, "parameters": {"x": 2.0}, "focus_ids": ["x"], "playing": False}
        _validate_schema(state, load_json(ROOT / "schemas/state.schema.json"), "$")
        state["playing"] = "false"
        with self.assertRaises(ContractError):
            _validate_schema(state, load_json(ROOT / "schemas/state.schema.json"), "$")

    def test_configuration_revision_preserves_original_sources_and_renderer(self):
        with tempfile.TemporaryDirectory() as folder:
            folder = Path(folder)
            original = ROOT / "examples/allocation-question.json"
            original_bytes = original.read_bytes()
            revised = load_json(original)
            revised["scenes"][0]["content"]["variable"]["initial"] = 3
            revised["scenes"][0]["steps"][0]["caption"] = "容量 {{input}} 对应教学服务量 {{output}}"
            revised_path = folder / "revision.json"
            revised_path.write_text(json.dumps(revised, ensure_ascii=False), encoding="utf-8")
            inputs = ROOT / "examples/allocation-inputs.json"
            first = generate(original, inputs, folder / "v1/animation")
            first_page = Path(first["html_files"][0]).read_bytes()
            second = generate(revised_path, inputs, folder / "v2/animation", folder / "v1/animation")
            before = load_json(first["manifest"])
            after = load_json(second["manifest"])
            for field in ("resolved_templates", "source_documents", "source_map", "inputs_sha256", "renderer_assets_sha256"):
                self.assertEqual(before[field], after[field], field)
            self.assertNotEqual(before["spec_sha256"], after["spec_sha256"])
            self.assertEqual(after["revision"], {"number": 2, "previous_spec_sha256": before["output_sha256"]["_explanation_spec.json"]})
            self.assertEqual(original.read_bytes(), original_bytes)
            self.assertEqual(Path(first["html_files"][0]).read_bytes(), first_page)
            self.assertNotEqual(Path(second["html_files"][0]).read_bytes(), first_page)
            embedded = load_json(folder / "v2/animation/_explanation_spec.json")
            self.assertEqual(embedded, revised)
            self.assertEqual(embedded["result_status"], "pending")
            self.assertFalse([item for item in check_explanation(folder / "v2/animation") if item["status"] == "FAIL"])
            with self.assertRaises(ContractError) as caught:
                generate(revised_path, inputs, folder / "v1/animation", folder / "v1/animation")
            self.assertEqual(caught.exception.error["field_path"], "$.out_dir")
            for field in ("model", "formula"):
                changed = copy.deepcopy(revised)
                if field == "model":
                    changed["context"]["selected_model_id"] = "another-model"
                else:
                    changed["scenes"][0]["content"]["coefficients"]["a"] = 7
                revised_path.write_text(json.dumps(changed, ensure_ascii=False), encoding="utf-8")
                with self.subTest(field=field), self.assertRaises(ContractError) as caught:
                    generate(revised_path, inputs, folder / "rejected", folder / "v1/animation")
                self.assertEqual(caught.exception.error["field_path"], "$.spec")
                self.assertFalse((folder / "rejected").exists())

    def test_current_source_check_and_revision_use_actual_bytes_and_versions(self):
        with tempfile.TemporaryDirectory() as folder:
            folder = Path(folder)
            example = ROOT / "examples/allocation-question.json"
            original = ROOT / "examples/allocation-inputs.json"
            base = folder / "animation"
            generate(example, original, base)
            inputs = load_json(original)
            ref, source = next(iter(inputs["documents"].items()))
            original_bytes = (original.parent / source["path"]).read_bytes()
            new_source = folder / "current.md"
            source["path"] = new_source.name
            current = folder / "current.json"
            command = [sys.executable, str(SCRIPTS / "explanation_catalog.py"), "check_sources", "--animation", str(base), "--inputs", str(current)]
            for status, version, raw in (("CURRENT", source["version"], original_bytes),
                                         ("STALE", "new-version", original_bytes),
                                         ("STALE", source["version"], original_bytes + b"\nChanged upstream\n")):
                with self.subTest(status=status, version=version):
                    new_source.write_bytes(raw)
                    source.update(version=version, sha256=hashlib.sha256(raw).hexdigest())
                    current.write_text(json.dumps(inputs), encoding="utf-8")
                    result = subprocess.run(command, capture_output=True, text=True, encoding="utf-8", check=True)
                    payload = json.loads(result.stdout)
                    self.assertEqual(payload["status"], status)
                    if status == "STALE":
                        self.assertEqual(payload["changed_sources"][0]["document_ref"], ref)
                        self.assertEqual(payload["changed_sources"][0]["sha256_changed"], raw != original_bytes)
                        with self.assertRaises(ContractError) as caught:
                            generate(example, current, folder / "stale", base)
                        self.assertEqual(caught.exception.error["code"], "STALE_SOURCE")
                        self.assertFalse((folder / "stale").exists())
                    else:
                        self.assertEqual(payload["changed_sources"], [])
                        self.assertEqual(generate(example, current, folder / "relocated", base)["status"], "generated")

    def test_cli_rejects_integer_optimization_without_writing_or_changing_selection(self):
        with tempfile.TemporaryDirectory() as folder:
            folder = Path(folder)
            spec = load_json(ROOT / "examples/allocation-question.json")
            selected_model = spec["context"]["selected_model_id"]
            spec["scenes"][0]["content"]["compute_id"] = "integer-scheduling-optimization"
            spec_path = folder / "unsupported.json"
            spec_path.write_text(json.dumps(spec), encoding="utf-8")
            original_bytes = spec_path.read_bytes()
            output = folder / "animation"
            result = subprocess.run([sys.executable, str(SCRIPTS / "render_explanation.py"), "--spec", str(spec_path), "--inputs", str(ROOT / "examples/allocation-inputs.json"), "--out-dir", str(output)], capture_output=True, text=True, encoding="utf-8")
            self.assertNotEqual(result.returncode, 0)
            error = json.loads(result.stdout)["errors"][0]
            self.assertEqual(error["code"], "UNSUPPORTED_CAPABILITY")
            self.assertEqual(error["field_path"], "$.scenes[0].content.compute_id")
            self.assertFalse(output.exists())
            self.assertEqual(spec_path.read_bytes(), original_bytes)
            self.assertEqual(load_json(spec_path)["context"]["selected_model_id"], selected_model)
            self.assertEqual(load_json(spec_path)["result_status"], "pending")

    def test_legacy_entry_dispatches_success_without_reading_the_missing_problem(self):
        with tempfile.TemporaryDirectory() as folder:
            cmd = [sys.executable, str(SCRIPTS / "render_animation.py"), "--scene-map", str(ROOT / "examples/forecast-question.json"), "--inputs", str(ROOT / "examples/forecast-inputs.json"), "--problem", str(Path(folder) / "missing.pdf"), "--out-dir", str(Path(folder) / "animation")]
            result = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(json.loads(result.stdout)["status"], "generated")
            qa_script = SCRIPTS.parents[1] / "mm-2-动画一致性与可用性验收/scripts/check_explanation.py"
            qa = subprocess.run([sys.executable, str(qa_script), "--animation", str(Path(folder) / "animation")], capture_output=True, text=True, encoding="utf-8")
            self.assertEqual(qa.returncode, 0, qa.stderr)
            self.assertEqual(json.loads(qa.stdout)["summary"]["fail"], 0)

    def test_incomplete_full_deck_rejection_and_bad_numeric_arrays(self):
        with tempfile.TemporaryDirectory() as folder:
            folder = Path(folder)
            spec = load_json(ROOT / "examples/allocation-question.json")
            spec["delivery"] = "full"; spec["context"].update(deliverables=["输出"], verification=["核验"])
            path = folder / "spec.json"; path.write_text(json.dumps(spec), encoding="utf-8")
            with self.assertRaises(ContractError) as caught:
                generate(path, ROOT / "examples/allocation-inputs.json", folder / "animation")
            self.assertEqual(caught.exception.error["code"], "MISSING_INPUT")
            self.assertEqual(caught.exception.error["field_path"], "$.scenes")
            self.assertFalse((folder / "animation").exists())
            spec = load_json(ROOT / "examples/allocation-question.json")
            spec["source_map"] = {"analysis": {"document_ref": "facts", "version": "v1", "format": "json-pointer", "locator": "/values"}}
            spec["data_refs"] = {"curve": {"source_ref": "analysis", "unit": "单位", "dimension": "samples"}}
            fact = folder / "facts.json"; fact.write_text('{"values":[1,"bad"]}', encoding="utf-8")
            inputs = {"protocol": "explanation-v1", "schema_version": "1.0.0", "documents": {"facts": {"path": "facts.json", "version": "v1", "sha256": hashlib.sha256(fact.read_bytes()).hexdigest()}}}
            manifest = folder / "inputs.json"; manifest.write_text(json.dumps(inputs), encoding="utf-8")
            with self.assertRaises(ContractError) as caught:
                resolve_inputs(spec, manifest)
            self.assertEqual(caught.exception.error["field_path"], "$.data_refs.curve")

    def test_missing_manifest_and_spec_report_the_correct_entry_field(self):
        with tempfile.TemporaryDirectory() as folder:
            folder = Path(folder)
            spec_path = ROOT / "examples/allocation-global.json"
            spec = load_json(spec_path)
            with self.assertRaises(ContractError) as caught:
                resolve_inputs(spec, folder / "missing-inputs.json")
            self.assertEqual(caught.exception.error["field_path"], "$.inputs")
            with self.assertRaises(ContractError) as caught:
                generate(folder / "missing-spec.json", ROOT / "examples/allocation-inputs.json", folder / "animation")
            self.assertEqual(caught.exception.error["field_path"], "$.spec")


if __name__ == "__main__":
    unittest.main()
