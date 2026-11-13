import copy
import hashlib
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from openpyxl import Workbook


ROOT = Path(__file__).resolve().parents[1]
VERIFY = ROOT / "agent" / "数学建模解答助手" / "skills" / "mm-4-用户回传确定性核验" / "scripts" / "verify_return.py"


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


class SimulationEvidenceTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.outputs = []
        self.rules = []
        self.write("run_log.txt", "test fixture")
        self.spec = {"case_id": "simulation-test", "code_revision": "1",
                     "source_code_sha256": "a" * 64, "input_data_sha256": "b" * 64}
        self.json("spec.json", self.spec)

    def write(self, name, contents):
        path = self.root / name
        path.write_text(contents, encoding="utf-8")
        return path

    def json(self, name, value):
        return self.write(name, json.dumps(value))

    def output(self, name, **units):
        self.outputs.append({"path": name, "kind": Path(name).suffix[1:], "question_id": "q04",
                             "fields": [{"name": key, "unit": value} for key, value in units.items()]})

    def workbook(self, value=None, last=3, boundary=0.1499):
        book = Workbook()
        book.active.title = "Profile"
        book.active.append(["t", "0", "2", "surface"])
        book.active.append([0, 2.55, 2.55, 2.55])
        book.active.append([last, 0.1499, value, boundary])
        book.save(self.root / "profile.xlsx")

    def verify(self, rules=None, expected_has_p0=True):
        tasks = [{
            "question_id": "q04", "deliverables": [{"deliverable_id": "profile"}],
            "runtime_checks": [{key: item[key] for key in ("id", "type", *(["threshold"] if "threshold" in item else []))}
                               for item in self.rules],
        }]
        mappings = []
        for qid in sorted({item["question_id"] for item in self.outputs}):
            mappings.append({"question_id": qid, "deliverable_id": "profile",
                             "output_paths": [item["path"] for item in self.outputs if item["question_id"] == qid]})
            if qid != "q04":
                tasks.append({"question_id": qid, "deliverables": [{"deliverable_id": "profile"}]})
        problem = self.json("problem.json", {"case_id": self.spec["case_id"], "tasks": tasks})
        expected = {"case_id": self.spec["case_id"], "code_revision": "1", "outputs": self.outputs}
        if expected_has_p0:
            expected["p0_contract"] = {"problem_contract_sha256": sha(problem),
                "requirements": mappings,
                "checks": [{"source": "fixture source", "question_id": "q04", **item}
                           for item in (self.rules if rules is None else rules)]}
        self.json("expected.json", expected)
        self.json("return_manifest.json", {**self.spec, "exit_code": 0, "run_timestamp": "2026-11-13T00:00:00Z",
            "files": [{"path": item["path"], "question_id": item["question_id"], "kind": item["kind"],
                       "units": {field["name"]: field["unit"] for field in item["fields"]},
                       "sha256": sha(self.root / item["path"])} for item in self.outputs]})
        report = self.root / "check.json"
        run = subprocess.run([sys.executable, str(VERIFY), "--spec", str(self.root / "spec.json"),
                              "--expected", str(self.root / "expected.json"), "--problem-contract", str(problem),
                              "--return-dir", str(self.root), "--out", str(report)], capture_output=True)
        self.assertIn(run.returncode, (0, 2), run.stderr)
        result = json.loads(report.read_text(encoding="utf-8"))
        return result["status"], {item["item"]: item for item in result["p0"]["checks"]}

    def test_return_recomputes_evidence(self):
        self.workbook()
        self.write("trajectory.csv", "t,max_c\n0,2.55\n1,0.16\n2,0.15\n3,0.1499\n")
        self.write("radius.csv", "t,radius,node\n0,2,2.55\n3,1.2,0.1499\n")
        self.write("compare.csv", "coarse,fine\n0.15002,0.14995\n0.2,0.20001\n")
        self.write("mass.csv", "initial,current,outflow\n5,3,2\n5,2,3\n")
        self.json("duration.json", {"end": 3})
        self.output("trajectory.csv", t="s", max_c="kg/kg")
        self.output("radius.csv", t="s", radius="cm", node="kg/kg")
        self.output("compare.csv", coarse="kg/kg", fine="kg/kg")
        self.output("mass.csv", initial="kg", current="kg", outflow="kg")
        self.output("duration.json", end="s")
        self.output("profile.xlsx", **{"t": "s", "0": "kg/kg", "2": "kg/kg", "surface": "kg/kg"})
        self.rules = [
            {"id": "grid", "type": "refinement", "path": "compare.csv", "unit": "kg/kg",
             "coarse": "coarse", "fine": "fine", "tolerance": 0.0001},
            {"id": "balance", "type": "linear", "path": "mass.csv", "unit": "kg", "operator": "eq",
             "target": 0, "terms": [{"column": col, "coefficient": coef} for col, coef in
                                    [("initial", -1), ("current", 1), ("outflow", 1)]]},
            {"id": "end", "type": "threshold_crossing", "path": "trajectory.csv", "unit": "kg/kg",
             "time_column": "t", "time_unit": "s", "maximum_column": "max_c", "start": 0, "max_step": 1,
             "threshold": 0.15, "reported_path": "duration.json", "reported_column": "end",
             "terminal_outputs": [{"path": "profile.xlsx", "time_column": "t", "sheet": "Profile"}]},
            {"id": "surface", "type": "moving_profile", "path": "profile.xlsx", "sheet": "Profile",
             "unit": "kg/kg", "time_column": "t", "time_unit": "s", "distance_unit": "cm",
             "distance_columns": {"0": 0, "2": 2}, "surface_column": "surface", "radius_path": "radius.csv",
             "radius_time_column": "t", "radius_column": "radius", "radius_surface_column": "node",
             "surface_tolerance": 0.00005},
        ]
        status, checks = self.verify()
        self.assertEqual("PASS", status, checks)
        self.assertIn("2 s: 0.15", checks["numeric:end"]["detail"])
        self.assertIn("profile.xlsx", checks["numeric:end"]["evidence_paths"])
        self.assertEqual("NOT_TESTED", self.verify(self.rules[1:])[1]["numeric:grid"]["status"])
        self.assertEqual("FAIL", self.verify(expected_has_p0=False)[0])
        relaxed = copy.deepcopy(self.rules)
        relaxed[2]["threshold"] = 0.16
        self.assertIn("differs from approved criteria", self.verify(relaxed)[1]["p0_contract"]["detail"])

        self.workbook(value=0)
        self.assertIn("outside-domain", self.verify()[1]["numeric:surface"]["detail"])
        self.workbook(boundary=0.149)
        self.assertIn("disagrees with the boundary", self.verify()[1]["numeric:surface"]["detail"])
        self.workbook(last=2)
        self.assertIn("ends at 2", self.verify()[1]["numeric:end"]["detail"])
        self.workbook()
        self.write("compare.csv", "coarse,fine\n0.15,0.149\n")
        self.write("mass.csv", "initial,current,outflow\n5,3,1.9\n")
        self.write("trajectory.csv", "t,max_c\n0,2.55\n1,0.16\n2,0.15\n3,0.15\n")
        status, checks = self.verify()
        self.assertEqual("FAIL", status)
        self.assertEqual("FAIL", checks["numeric:grid"]["status"])
        self.assertEqual("FAIL", checks["numeric:balance"]["status"])
        self.assertIn("no threshold crossing", checks["numeric:end"]["detail"])
        self.write("trajectory.csv", "t,max_c\n0,2.55\n2,0.15\n3,0.1499\n")
        self.assertIn("trajectory time gap", self.verify()[1]["numeric:end"]["detail"])

    def test_shared_terminal_workbook_requires_same_event(self):
        self.workbook()
        self.write("trajectory.csv", "t,max_c\n0,2.55\n1,0.16\n2,0.15\n3,0.1499\n")
        self.json("duration.json", {"end": 3})
        self.output("trajectory.csv", t="s", max_c="kg/kg")
        self.output("duration.json", end="s")
        self.output("profile.xlsx", **{"t": "s", "surface": "kg/kg"})
        self.outputs[-1].update(question_id="q02", end={"kind": "event", "event_ref": "dry"})
        self.rules = [{"id": "end", "type": "threshold_crossing", "path": "trajectory.csv", "unit": "kg/kg",
                       "time_column": "t", "time_unit": "s", "maximum_column": "max_c", "start": 0, "max_step": 1,
                       "threshold": 0.15, "reported_path": "duration.json", "reported_column": "end",
                       "event_ref": "dry", "terminal_outputs": [{"path": "profile.xlsx", "time_column": "t"}]}]
        checks = [*self.rules, {"id": "shared", "question_id": "q02", "type": "review", "review": "same trajectory"}]
        self.assertEqual("PASS", self.verify(checks)[0])
        self.outputs[-1]["end"]["event_ref"] = "other"
        self.assertIn("same approved end event", self.verify(checks)[1]["numeric:end"]["detail"])

    def test_legacy_csv_contract(self):
        self.write("legacy.csv", "value\n2\n")
        self.output("legacy.csv", value="kg")
        self.assertEqual("PASS", self.verify(expected_has_p0=False)[0])


if __name__ == "__main__":
    unittest.main()
