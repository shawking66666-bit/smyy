import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


SCRIPT = Path(__file__).resolve().parents[2] / "agent/数学建模解答助手/skills/mm-0-产物交接协议/scripts/finalize_stage.py"


class StageRetentionTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.session = Path(self.temp.name)
        self.case = self.session / "artifacts/case"
        self.case.mkdir(parents=True)
        self.write("code/q01/main.py", "from lib import solve")
        self.write("code/lib/solve.py", "def solve(): return 1")
        self.write("code/process/probe.txt", "temporary")
        self.write("code/unknown.txt", "unclassified")
        self.plan = {"case_id": "case", "stage": "S3", "revision": 2,
                     "artifacts": ["code/q01/main.py"], "dependencies": ["code/lib"],
                     "remove": ["code/process/probe.txt"]}
        self.qa = {"case_id": "case", "stage": "S3", "revision": 2, "status": "PASS", "blocking": [],
                   "reviewed_artifacts": [{"path": str(self.case / "code/q01/main.py"),
                                            "sha256": hashlib.sha256(b"from lib import solve").hexdigest()}]}

    def write(self, path, content):
        target = self.case / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content, encoding="utf-8")

    def run_cleanup(self, *args):
        self.write("cleanup_S3.json", json.dumps(self.plan))
        # A review report may be outside the producer session, but only read.
        qa_path = self.session / "reviewer_qa.json"
        qa_path.write_text(json.dumps(self.qa), encoding="utf-8")
        return subprocess.run([sys.executable, "-B", str(SCRIPT), "--case-dir", "artifacts/case",
                               "--plan", "cleanup_S3.json", "--qa", str(qa_path), *args],
                              cwd=self.session, capture_output=True, text=True)

    def assert_blocked(self):
        result = self.run_cleanup()
        self.assertEqual(result.returncode, 2, result.stdout + result.stderr)
        self.assertTrue((self.case / "code/process/probe.txt").exists())
        self.assertFalse((self.case / "_lifecycle").exists())

    def test_pass_deletes_only_explicit_process_files_and_keeps_auditable_receipt(self):
        result = self.run_cleanup()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertFalse((self.case / "code/process/probe.txt").exists())
        for path in ["code/q01/main.py", "code/lib/solve.py", "code/unknown.txt"]:
            self.assertTrue((self.case / path).is_file())
        receipt = self.case / "_lifecycle/S3_r2/receipt.json"
        first = json.loads(receipt.read_text(encoding="utf-8"))["runs"][0]
        self.assertEqual(first["files"][0]["status"], "DELETED")
        self.assertEqual(first["files"][0]["sha256"], hashlib.sha256(b"temporary").hexdigest())
        self.assertEqual(self.run_cleanup().returncode, 0)
        runs = json.loads(receipt.read_text(encoding="utf-8"))["runs"]
        self.assertEqual(len(runs), 2)
        self.assertEqual(runs[1]["files"][0]["status"], "ALREADY_MISSING")
        self.assertTrue((receipt.parent / "qa_1.json").is_file())

    def test_dry_run_never_deletes_or_writes_audit(self):
        result = self.run_cleanup("--dry-run")
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(json.loads(result.stdout)["status"], "DRY_RUN")
        self.assertTrue((self.case / "code/process/probe.txt").exists())
        self.assertFalse((self.case / "_lifecycle").exists())

    def test_non_pass_and_blocking_qa_never_delete(self):
        for status in ["FAIL", "PARTIAL", "NOT_TESTED", "BLOCKED"]:
            with self.subTest(status=status):
                self.qa["status"] = status
                self.assert_blocked()
        self.qa["status"] = "PASS"
        self.qa["blocking"] = ["missing required figure"]
        self.assert_blocked()

    def test_wrong_case_stage_revision_and_missing_hash_never_delete(self):
        for key, wrong in [("case_id", "other"), ("stage", "S4"), ("revision", 1), ("reviewed_artifacts", [])]:
            with self.subTest(key=key):
                original = self.qa[key]
                self.qa[key] = wrong
                self.assert_blocked()
                self.qa[key] = original

    def test_updated_key_artifact_invalidates_old_pass(self):
        self.write("code/q01/main.py", "changed after review")
        self.assert_blocked()

    def test_pass_with_failed_or_untested_check_is_rejected(self):
        for status in ["FAIL", "NOT_TESTED", "BLOCKED"]:
            with self.subTest(status=status):
                self.qa["checks"] = [{"status": status}]
                self.assert_blocked()

    def test_keep_dependency_and_pipeline_evidence_conflicts_reject_entire_plan(self):
        for path in ["code/q01/main.py", "code/lib/solve.py", "qa/report.json", "code/expected_outputs.json", "_lifecycle/old.json"]:
            with self.subTest(path=path):
                self.plan["remove"] = ["code/process/probe.txt", path]
                self.assert_blocked()

    def test_directory_traversal_absolute_paths_and_missing_dependencies_reject_entire_plan(self):
        for path in ["../outside.txt", str(self.session / "outside.txt"), "code/process"]:
            with self.subTest(path=path):
                self.plan["remove"] = ["code/process/probe.txt", path]
                self.assert_blocked()
        self.plan["remove"] = ["code/process/probe.txt"]
        self.plan["dependencies"].append("missing.py")
        self.assert_blocked()


if __name__ == "__main__":
    unittest.main()
