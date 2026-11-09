"""Exercise the S4 entry point with multi-question CSV/JSON returns."""
import hashlib
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "agent/数学建模解答助手/skills/mm-4-用户回传确定性核验/scripts/verify_return.py"


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def write_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False), encoding="utf-8")


class PaperP0Test(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.return_dir = self.root / "return"
        self.return_dir.mkdir()
        self.problem = self.root / "problem.json"
        write_json(self.problem, {"case_id": "p0-test", "tasks": [
            {"question_id": "q01", "deliverables": [{"deliverable_id": "D1"}]},
            {"question_id": "q02", "deliverables": [{"deliverable_id": "D1"}]},
        ]})
        self.spec = dict(case_id="p0-test", code_revision="v2", source_code_sha256="a" * 64,
                         input_data_sha256="b" * 64)
        self.expected = {key: self.spec[key] for key in ("case_id", "code_revision")}
        outputs = []
        for qid, path, kind, units in (
            ("q01", "schedule.csv", "csv", {"minute": "min", "quantity": "kWh"}),
            ("q02", "cost.json", "json", {"total": "元", "base": "元", "adjustment": "元"}),
        ):
            outputs.append(dict(question_id=qid, path=path, kind=kind,
                                fields=[{"name": key, "unit": unit} for key, unit in units.items()]))
        self.expected["outputs"] = outputs
        self.p0 = {
            "problem_contract_sha256": digest(self.problem),
            "requirements": [dict(question_id=item["question_id"], deliverable_id="D1",
                                  output_paths=[item["path"]]) for item in outputs],
            "checks": [
                dict(id="range", question_id="q01", path="schedule.csv", unit="kWh", source="题面非负约束",
                     type="range", column="quantity", min=0),
                dict(id="step", question_id="q01", path="schedule.csv", unit="min", source="题面时段粒度",
                     type="step", column="minute", target=10),
                dict(id="closure", question_id="q02", path="cost.json", unit="元", source="模型结算公式",
                     type="linear", operator="eq", target=0, tolerance=0.01, terms=[
                         dict(column="total", coefficient=1),
                         dict(column="base", coefficient=-1),
                         dict(column="adjustment", coefficient=-1),
                     ]),
            ],
        }
        self.expected["p0_contract"] = self.p0
        self.write_csv("0,1\n10,2\n20,3\n")
        write_json(self.return_dir / "cost.json", {"total": 90, "base": 100, "adjustment": -10})
        (self.return_dir / "run_log.txt").write_text("fixture", encoding="utf-8")

    def write_csv(self, rows):
        (self.return_dir / "schedule.csv").write_text("minute,quantity\n" + rows, encoding="utf-8")

    def run_verifier(self, status, p0_status, *, include_problem=True, manifest_change=None):
        spec, expected, out = (self.root / name for name in ("spec.json", "expected.json", "report.json"))
        write_json(spec, self.spec)
        write_json(expected, self.expected)
        files = []
        for item in self.expected["outputs"]:
            entry = {key: item[key] for key in ("path", "question_id", "kind")}
            entry["sha256"] = digest(self.return_dir / item["path"])
            entry["units"] = {field["name"]: field["unit"] for field in item["fields"]}
            files.append(entry)
        manifest = dict(self.spec, exit_code=0, run_timestamp="2026-11-09T09:00:00+08:00", files=files)
        if manifest_change:
            manifest_change(manifest)
        write_json(self.return_dir / "return_manifest.json", manifest)
        command = [sys.executable, "-B", str(SCRIPT), "--spec", str(spec), "--expected", str(expected),
                   "--return-dir", str(self.return_dir), "--out", str(out)]
        if include_problem:
            command.extend(["--problem-contract", str(self.problem)])
        run = subprocess.run(command, capture_output=True, timeout=15)
        self.assertEqual(run.returncode, 0 if status == "PASS" else 2, run.stderr.decode(errors="replace"))
        report = json.loads(out.read_text(encoding="utf-8"))
        self.assertEqual(report["status"], status)
        self.assertEqual(report["p0"]["status"], p0_status)
        return report

    def test_valid_multi_question_returns(self):
        report = self.run_verifier("PASS", "PASS")
        self.assertEqual(report["problem_contract_sha256"], digest(self.problem))
        self.assertEqual(len(report["p0"]["checks"]), 5)

    def test_signed_components_do_not_close(self):
        write_json(self.return_dir / "cost.json", {"total": 90, "base": 100, "adjustment": 10})
        report = self.run_verifier("FAIL", "FAIL")
        check = report["p0"]["checks"][-1]
        self.assertEqual(check["item"], "numeric:closure")
        self.assertIn("actual=-20 元", check["detail"])

    def test_wrong_step_and_range(self):
        self.write_csv("0,1\n240,-1\n")
        report = self.run_verifier("FAIL", "FAIL")
        failures = {check["item"]: check for check in report["p0"]["checks"] if check["status"] == "FAIL"}
        self.assertEqual(set(failures), {"numeric:range", "numeric:step"})
        self.assertIn("data row 2: actual=240 min", failures["numeric:step"]["detail"])

    def test_no_cross_question_mapping_or_missing_question(self):
        original = self.p0["requirements"].pop()
        self.run_verifier("FAIL", "FAIL")
        self.p0["requirements"].append(dict(original, output_paths=["schedule.csv"]))
        self.run_verifier("FAIL", "FAIL")

    def test_review_is_kept_separate_from_pass(self):
        self.p0["requirements"][0] = dict(question_id="q01", deliverable_id="D1", phase="paper",
                                          review="核对论文推导")
        self.p0["checks"].append(dict(id="assumption", question_id="q02", source="模型假设",
                                      type="review", review="对照实际代码"))
        report = self.run_verifier("PASS", "NEEDS_REVIEW")
        self.assertEqual({c["phase"] for c in report["p0"]["checks"] if c["status"] == "NEEDS_REVIEW"},
                         {"S4", "S5"})

    def test_missing_and_unknown_checks(self):
        rule = self.p0["checks"].pop()
        self.run_verifier("FAIL", "NOT_TESTED")
        self.p0["checks"].append(dict(rule, type="python"))
        self.run_verifier("FAIL", "FAIL")

    def test_rule_unit_mismatch(self):
        self.p0["checks"][0]["unit"] = "元"
        self.run_verifier("FAIL", "FAIL")

    def test_wrong_return_unit_or_revision_prevents_numeric_checks(self):
        mutations = [
            lambda manifest: manifest["files"][0]["units"].update(quantity="元"),
            lambda manifest: manifest.update(code_revision="v1"),
            lambda manifest: manifest["files"][0].update(sha256="c" * 64),
        ]
        for mutate in mutations:
            report = self.run_verifier("FAIL", "NOT_TESTED", manifest_change=mutate)
            self.assertEqual(report["p0"]["checks"], [])

    def test_current_problem_contract_is_required_and_frozen(self):
        self.run_verifier("FAIL", "NOT_TESTED", include_problem=False)
        with self.problem.open("a", encoding="utf-8") as stream:
            stream.write("\n")
        self.run_verifier("FAIL", "FAIL")

    def test_legacy_still_returns_structural_status_only(self):
        self.expected.pop("p0_contract")
        self.run_verifier("PASS", "NOT_TESTED", include_problem=False)


if __name__ == "__main__":
    unittest.main()
