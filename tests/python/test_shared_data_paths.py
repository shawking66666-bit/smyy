"""通用数据入口的合成路径/静态检查回归；不运行任何题目求解。"""
import contextlib
import hashlib
import io
import json
import os
from pathlib import Path
import sys
import tempfile
import types
import unittest
from unittest.mock import patch

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[2]
AGENT = ROOT / "agent/数学建模解答助手"
TEMPLATE = AGENT / "skills/mm-3-数据读取与预处理/templates/code1_data_prep.py"
sys.path.insert(0, str(AGENT / "skills/mm-3-自检运行与结果核验/scripts"))
from check_package import Report, check_ast, check_data_architecture, check_structure


class SharedDataPathsTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name).resolve()
        self.cwd = self.root / "caller"
        self.cwd.mkdir()
        self.package = self.root / "package"
        (self.package / "src").mkdir(parents=True)
        self.source = TEMPLATE.read_text(encoding="utf-8")
        self.module = types.ModuleType("shared_data_under_test")
        self.module.__file__ = str(self.package / "src/code1_data_prep.py")
        # 模板导入不得调用数据读取、路径创建或结果写出。
        with patch.object(Path, "open", side_effect=AssertionError("import read")), \
             patch.object(Path, "mkdir", side_effect=AssertionError("import mkdir")):
            exec(compile(self.source, str(TEMPLATE), "exec"), self.module.__dict__)
        self.addCleanup(patch.stopall)
        patch.object(Path, "cwd", return_value=self.cwd).start()
        patch.dict(os.environ, {"SMYY_WORKSPACE": ""}).start()

    def put(self, path, text="x,y\n1,2\n"):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
        return path

    def runtime(self, *parts):
        workspace = self.root.joinpath("data", "data", "workspaces", *parts)
        workspace.mkdir(parents=True)
        self.cwd = workspace
        Path.cwd.return_value = workspace
        return workspace

    def declare(self, names=None, **spec):
        self.module.ATTACHMENTS = {"table": {"names": names or ["附件1.csv"], **spec}}

    def test_local_package_ignores_unrelated_launch_directory(self):
        self.put(self.cwd / "data/附件1.csv", "wrong\n9\n")
        target = self.put(self.package / "data/附件1.csv")
        self.declare()
        self.assertEqual(self.module.resolve_attachment("table"), target)
        paths = self.module.get_paths()
        self.assertEqual(paths["workspace_root"], self.package)
        self.assertFalse(paths["output_dir"].exists())

    def test_case_uuid_and_problem_directory_without_environment(self):
        workspace = self.runtime("29cf2b57-abfa-4ff4-b083-a37b653917f8", "p_8")
        self.declare()
        target = self.put(workspace / "data/附件1.csv")
        self.assertEqual(self.module.get_paths()["workspace_root"], workspace)
        self.assertEqual(self.module.resolve_attachment("table"), target)
        self.assertFalse((workspace / "output").exists())

    def test_workbench_repeated_task_name_and_nested_code(self):
        workspace = self.runtime("水资源任务", "水资源任务")
        self.module.__file__ = str(workspace / "artifacts/current/code/src/code1_data_prep.py")
        self.declare()
        target = self.put(workspace / "data/附件1.csv")
        paths = self.module.get_paths()
        self.assertEqual(paths["code_root"], workspace / "artifacts/current/code")
        self.assertEqual(paths["output_dir"], workspace / "output")
        self.assertEqual(self.module.resolve_attachment("table"), target)

    def test_code_package_nested_in_case_workspace_keeps_workspace_as_input_root(self):
        workspace = self.runtime("29cf2b57-abfa-4ff4-b083-a37b653917f8", "p_8")
        code = workspace / "code"
        (code / "src").mkdir(parents=True)
        self.module.__file__ = str(code / "src/code1_data_prep.py")
        self.declare()
        target = self.put(workspace / "data/附件1.csv")
        for launch in (workspace, code, code / "src"):
            with self.subTest(launch=launch.name):
                Path.cwd.return_value = launch
                paths = self.module.get_paths()
                self.assertEqual(paths["workspace_root"], workspace)
                self.assertEqual(paths["code_root"], code)
                self.assertEqual(paths["output_dir"], workspace / "output")
                self.assertEqual(self.module.resolve_attachment("table"), target)

    def test_workbench_code_package_with_repeated_task_name_uses_workspace(self):
        workspace = self.runtime("水资源任务", "水资源任务")
        code = workspace / "artifacts/current/code"
        (code / "src").mkdir(parents=True)
        self.module.__file__ = str(code / "src/code1_data_prep.py")
        self.declare()
        target = self.put(workspace / "data/附件1.csv")
        Path.cwd.return_value = code / "src"
        paths = self.module.get_paths()
        self.assertEqual(paths["workspace_root"], workspace)
        self.assertEqual(self.module.resolve_attachment("table"), target)

    def test_platform_environment_has_priority(self):
        workspace = self.root / "mounted"
        workspace.mkdir()
        os.environ["SMYY_WORKSPACE"] = str(workspace)
        paths = self.module.get_paths()
        self.assertEqual(paths["workspace_root"], workspace)
        self.assertEqual(paths["workspace_source"], "SMYY_WORKSPACE")

    def test_explicit_workspace_and_relative_output_override(self):
        workspace = self.root / "selected"
        workspace.mkdir()
        self.module.WORKSPACE_OVERRIDE = str(workspace)
        self.module.OUTPUT_DIR_OVERRIDE = "deliveries"
        os.environ["SMYY_WORKSPACE"] = str(self.root / "missing")
        self.assertEqual(self.module.get_paths()["output_dir"], workspace / "deliveries")
        self.assertFalse((workspace / "deliveries").exists())

    def test_invalid_explicit_workspace_does_not_silently_fall_back(self):
        os.environ["SMYY_WORKSPACE"] = str(self.root / "missing")
        with self.assertRaisesRegex(FileNotFoundError, "工作区不存在"):
            self.module.get_paths()

    def test_explicit_input_directory_is_authoritative(self):
        self.put(self.package / "data/附件1.csv")
        self.module.INPUT_DIR_OVERRIDE = "selected_input"
        self.declare()
        with self.assertRaisesRegex(FileNotFoundError, "selected_input"):
            self.module.resolve_attachment("table")

    def test_root_attachment_and_declared_alias(self):
        workspace = self.runtime("任务", "任务")
        target = self.put(workspace / "renamed.csv")
        self.declare(["附件1.csv", "renamed.csv"])
        self.assertEqual(self.module.resolve_attachment("table"), target)

    def test_missing_file_does_not_search_another_task(self):
        workspace = self.runtime("本题", "本题")
        self.put(workspace.parent.parent / "另一题/另一题/data/附件1.csv")
        self.declare()
        with self.assertRaisesRegex(FileNotFoundError, "已查路径"):
            self.module.resolve_attachment("table")

    def test_different_candidates_are_rejected_and_hash_disambiguates(self):
        self.put(self.package / "data/附件1.csv")
        target = self.put(self.package / "附件/附件1.csv", "x,y\n3,4\n")
        self.declare()
        with self.assertRaisesRegex(ValueError, "内容不同"):
            self.module.resolve_attachment("table")
        self.module.ATTACHMENTS["table"]["sha256"] = hashlib.sha256(target.read_bytes()).hexdigest()
        self.assertEqual(self.module.resolve_attachment("table"), target)

    def test_identical_duplicate_files_share_one_source(self):
        first = self.put(self.package / "data/附件1.csv")
        self.put(self.package / "附件/附件1.csv")
        self.declare()
        self.assertEqual(self.module.resolve_attachment("table"), first)

    def test_hash_mismatch_and_unsafe_names_fail(self):
        self.put(self.package / "data/附件1.csv")
        self.declare(sha256="0" * 64)
        with self.assertRaisesRegex(ValueError, "登记值不符"):
            self.module.resolve_attachment("table")
        for name in ("../附件1.csv", "/other/附件1.csv", "E:/附件1.csv", "*.csv"):
            with self.subTest(name=name):
                self.declare([name])
                with self.assertRaises(ValueError):
                    self.module.resolve_attachment("table")

    def test_interactive_execution_without_file_uses_current_task(self):
        workspace = self.runtime("交互任务", "交互任务")
        del self.module.__file__
        self.assertEqual(self.module.get_paths()["code_root"], workspace)
        self.assertEqual(self.module.get_paths()["workspace_root"], workspace)

    def test_running_from_src_uses_package_root(self):
        workspace = self.runtime("任务", "任务")
        src = workspace / "src"
        src.mkdir()
        Path.cwd.return_value = src
        self.module.__file__ = str(src / "code1_data_prep.py")
        self.assertEqual(self.module.get_paths()["workspace_root"], workspace)

    def test_csv_schema_and_fresh_data_objects(self):
        self.put(self.package / "quality_contract.json", json.dumps({"parameters": []}))
        self.put(self.package / "data/附件1.csv")
        self.declare(required_columns=["x", "y"], questions=["q01", "q02"])
        first = self.module.load_problem_data("q01")
        first["tables"]["table"][0]["x"] = "mutated"
        second = self.module.load_problem_data("q02")
        self.assertEqual(second["tables"]["table"][0]["x"], "1")
        self.assertIn("sha256", second["metadata"]["sources"]["table"])
        self.module.ATTACHMENTS["table"]["required_columns"] = ["missing"]
        with self.assertRaisesRegex(ValueError, "缺少必需字段"):
            self.module.load_problem_data()
        self.assertFalse((self.package / "output").exists())

    def test_csv_bad_row_width_fails(self):
        self.put(self.package / "quality_contract.json", json.dumps({"parameters": []}))
        self.put(self.package / "data/附件1.csv", "x,y\n1,2,3\n")
        self.declare()
        with self.assertRaisesRegex(ValueError, "行列数"):
            self.module.load_problem_data()

    def test_readonly_diagnostic_prints_probe_marker_without_results(self):
        stream = io.StringIO()
        with contextlib.redirect_stdout(stream), patch("getpass.getuser", return_value="test-user"):
            self.module.environment_diagnostics()
        self.assertIn("sandbox-update-check: OK", stream.getvalue())
        self.assertIn(str(self.cwd), stream.getvalue())
        self.assertFalse((self.package / "output").exists())


class SharedDataArchitectureCheckTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.package = Path(self.temp.name)
        (self.package / "src").mkdir()
        (self.package / "spec.json").write_text(json.dumps({
            "code_architecture": "shared-data-per-question-v1", "data": {"input_files": []}
        }), encoding="utf-8")
        (self.package / "src/code1_data_prep.py").write_text(TEMPLATE.read_text(encoding="utf-8"), encoding="utf-8")
        self.entry = self.package / "src/run_q01_示例任务.py"
        self.good = ("import sys\nsys.dont_write_bytecode = True\n"
                     "import code1_data_prep as dp\n"
                     "def main():\n    data = dp.load_problem_data('q01')\n    return data\n"
                     "if __name__ == '__main__':\n    main()\n")
        self.entry.write_text(self.good, encoding="utf-8")

    def check(self):
        report = Report()
        check_data_architecture(self.package, report)
        return report

    def test_valid_shared_module_and_alias_import_pass(self):
        self.assertEqual(self.check().status, "PASS")
        self.entry.write_text(self.good.replace("import code1_data_prep as dp",
                             "from code1_data_prep import load_problem_data as load")
                             .replace("dp.load_problem_data", "load"), encoding="utf-8")
        self.assertEqual(self.check().status, "PASS")

    def test_legacy_package_keeps_previous_checks(self):
        (self.package / "spec.json").write_text("{}", encoding="utf-8")
        (self.package / "src/code1_data_prep.py").unlink()
        self.assertEqual(self.check().status, "PASS")

    def test_new_protocol_cannot_omit_shared_module_or_claim_unknown_protocol(self):
        shared = self.package / "src/code1_data_prep.py"
        original = shared.read_text(encoding="utf-8")
        shared.unlink()
        self.assertEqual(self.check().status, "FAIL")
        shared.write_text(original, encoding="utf-8")
        (self.package / "spec.json").write_text('{"code_architecture":"unknown"}', encoding="utf-8")
        self.assertEqual(self.check().status, "FAIL")

    def test_empty_attachment_mapping_for_declared_inputs_fails(self):
        (self.package / "spec.json").write_text(json.dumps({
            "code_architecture": "shared-data-per-question-v1", "data": {"input_files": ["附件1.csv"]}
        }), encoding="utf-8")
        self.assertEqual(self.check().status, "FAIL")

    def test_attachment_mapping_forms_are_judged_by_content(self):
        spec = self.package / "spec.json"
        spec.write_text(json.dumps({
            "code_architecture": "shared-data-per-question-v1", "data": {"input_files": ["附件1.csv"]}
        }), encoding="utf-8")
        shared = self.package / "src/code1_data_prep.py"
        template = shared.read_text(encoding="utf-8")
        cases = [
            ("ATTACHMENTS: dict = {}", "FAIL"),
            ("ATTACHMENTS = {}\nATTACHMENTS['table'] = {'names': ['附件1.csv']}", "PASS"),
            ("ATTACHMENTS = {}\nATTACHMENTS.update({'table': {'names': ['附件1.csv']}})", "PASS"),
            ("ATTACHMENTS = {'table': {'names': ['附件1.csv']}}", "PASS"),
        ]
        for replacement, expected in cases:
            with self.subTest(replacement=replacement):
                shared.write_text(template.replace("ATTACHMENTS = {}", replacement, 1), encoding="utf-8")
                self.assertEqual(self.check().status, expected)

    def test_missing_interface_or_question_loader_fails(self):
        shared = self.package / "src/code1_data_prep.py"
        original = shared.read_text(encoding="utf-8")
        shared.write_text(original.replace("def get_paths():", "def renamed_paths():"), encoding="utf-8")
        self.assertEqual(self.check().status, "FAIL")
        shared.write_text(original, encoding="utf-8")
        self.entry.write_text(self.good.replace("dp.load_problem_data('q01')", "{}"), encoding="utf-8")
        self.assertEqual(self.check().status, "FAIL")

    def test_missing_main_guard_and_duplicate_question_entries_fail(self):
        self.entry.write_text(self.good.split("if __name__")[0], encoding="utf-8")
        self.assertEqual(self.check().status, "FAIL")
        self.entry.write_text(self.good, encoding="utf-8")
        (self.package / "src/run_q01_duplicate.py").write_text(self.good, encoding="utf-8")
        self.assertEqual(self.check().status, "FAIL")

    def test_top_level_loader_write_and_main_else_are_rejected_without_execution(self):
        for extra in ("dp.load_problem_data()\n", "open('result.csv', 'w')\n",
                      "if __name__ == '__main__':\n    main()\nelse:\n    dp.load_problem_data()\n"):
            with self.subTest(extra=extra):
                self.entry.write_text(self.good + extra, encoding="utf-8")
                self.assertEqual(self.check().status, "FAIL")
        self.assertFalse((self.package / "result.csv").exists())

    def test_top_level_aliased_loader_and_shared_side_effect_fail(self):
        self.entry.write_text(self.good.replace("import code1_data_prep as dp",
                             "from code1_data_prep import load_problem_data as load")
                             .replace("dp.load_problem_data", "load") + "load()\n", encoding="utf-8")
        self.assertEqual(self.check().status, "FAIL")
        self.entry.write_text(self.good, encoding="utf-8")
        shared = self.package / "src/code1_data_prep.py"
        shared.write_text(shared.read_text(encoding="utf-8") + "load_problem_data()\n", encoding="utf-8")
        self.assertEqual(self.check().status, "FAIL")

    def test_question_cannot_repeat_platform_path_resolution(self):
        for extra in ("import os\nROOT = os.environ.get('SMYY_WORKSPACE')\n",
                      "import os\nROOT = os.environ['SMYY_WORKSPACE']\n",
                      "import os\nif 'SMYY_WORKSPACE' in os.environ:\n    pass\n"):
            with self.subTest(extra=extra):
                self.entry.write_text(self.good + extra, encoding="utf-8")
                self.assertEqual(self.check().status, "FAIL")
        # 只在文档字符串或错误文案里提到变量名，不算重复解析。
        self.entry.write_text(self.good + "NOTE = '缺失时检查SMYY_WORKSPACE'\n", encoding="utf-8")
        self.assertEqual(self.check().status, "PASS")

    def test_template_ast_passes_existing_portability_checks(self):
        report = Report()
        check_ast(self.package, report)
        self.assertEqual(report.status, "PASS")


if __name__ == "__main__":
    unittest.main()
