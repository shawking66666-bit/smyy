import copy
import hashlib
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SKILLS = ROOT / "agent" / "数学建模解答助手" / "skills"
PROBE = SKILLS / "mm-2-Web动画实现规范" / "scripts"
CHECK = SKILLS / "mm-1-分析覆盖与交接审核" / "scripts" / "check_analysis.py"
SOURCE = Path(os.environ.get("SMYY_A_FIXTURE", ROOT.parent / "2026全国数模" / "A题"))


@unittest.skipUnless((SOURCE / "A题.pdf").is_file(), "Set SMYY_A_FIXTURE to the A problem input directory")
class AnalysisGateTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        temporary = tempfile.TemporaryDirectory()
        cls.addClassCleanup(temporary.cleanup)
        cls.root = Path(temporary.name)
        inputs = [SOURCE / "附件1.xlsx", SOURCE / "附件2.xlsx"]
        inputs.extend(SOURCE / f"result{i}.xlsx" for i in range(1, 5))
        subprocess.run([sys.executable, str(PROBE / "prepare_input.py"), "--pdf", str(SOURCE / "A题.pdf"),
                        "--title", "A题", "--out-dir", str(cls.root), *map(str, inputs)],
                       check=True, capture_output=True)
        subprocess.run([sys.executable, str(PROBE / "probe_inputs.py"), "--problem", str(cls.root / "A题"),
                        "--out-dir", str(cls.root), "--no-pages"], check=True, capture_output=True)
        cls.facts = json.loads((cls.root / "facts.json").read_text(encoding="utf-8"))

    def test_real_attachment_facts(self):
        sheets = {Path(item["name"]).name: item["sheets"] for item in self.facts["_catalog"]}
        radius = sheets["附件2.xlsx"][0]["observations"]["numeric_columns"]["半径"]
        self.assertEqual((145, 0, 52, 92, 1.198), tuple(radius[key] for key in
                         ("count", "increases", "decreases", "ties", "last")))
        time = sheets["附件1.xlsx"][0]["observations"]["numeric_columns"]["时间"]
        self.assertEqual((241, 0, 14400, 60), tuple(time[key] for key in ("count", "first", "last", "step")))
        for i in range(1, 5):
            for sheet in sheets[f"result{i}.xlsx"]:
                observed = sheet["observations"]
                self.assertEqual(0, observed["filled_after_first_column"])
                step = 1 if i <= 2 else 60
                self.assertEqual([step, 2 * step, 3 * step], next(iter(observed["numeric_columns"].values()))["examples"])

    def test_publish_and_code_handoff(self):
        case = "A-regression"
        event = {"kind": "event", "event_ref": "drying_complete"}
        fixed = {"kind": "fixed", "value": 1800, "unit": "s"}

        def requirement(qid, did, time, space, end, filename=None):
            item = {"question_id": qid, "deliverable_id": did, "source_anchor": f"A题 {did}",
                    "sampling": {"time": time, "space": space}, "end": end}
            if filename:
                item["filename"] = filename
            return item

        def step(value, unit):
            return {"step": value, "unit": unit}

        reviewed = []
        for i in range(1, 5):
            qid = f"q{i:02d}"
            end = fixed if i == 1 else event
            reviewed.append(requirement(qid, f"result{i}", step(1 if i <= 2 else 60, "s"),
                                        step(0.1, "cm"), end, f"result{i}.xlsx"))
        reviewed.append(requirement("q04", "表6", step(6, "h"), step(0.5, "cm"), event))
        contract = {"case_id": case, "tasks": [{"question_id": qid, "deliverables": [
            item for item in copy.deepcopy(reviewed) if item["question_id"] == qid]}
            for qid in ("q01", "q02", "q03", "q04")]}
        for item in reviewed:
            item["analysis_quote"] = f"从计算网格提取 {item['deliverable_id']} 对应的输出记录。"
        definitions = {
            "drying_complete": {"revision": 1, "kind": "event", "definition": "first max_r C < 0.15 kg/kg",
                                "source_anchor": "A题 问题三"},
            "moving_domain": {"revision": 1, "kind": "model",
                              "definition": "xi=r/R follows material; v=r*Rdot/R; material advection cancels",
                              "source_anchor": "A题 问题四，均匀径向收缩假设"},
        }
        routes = {qid: {"selected_model_id": "FVM", "shared_refs": refs} for qid, refs in {
            "q01": {}, "q02": {"drying_complete": 1}, "q03": {"drying_complete": 1},
            "q04": {"drying_complete": 1, "moving_domain": 1},
        }.items()}
        solution = {"case_id": case, "routes": routes, "shared_definitions": definitions}
        catalog = next(item for item in self.facts["_catalog"] if item["name"].endswith("附件2.xlsx"))
        review = {"case_id": case, "deliverables": reviewed, "blocking": [],
                  "shared_definitions": copy.deepcopy(definitions), "attachment_checks": [
                      {"attachment": catalog["name"], "sheet": "Sheet1", "column": "半径",
                       "field": "increases", "expected": 0}]}
        index = {"case_id": case, "status": "COMPLETE", "primary_artifacts": ["q04.md"],
                 "question_id": "q04", **copy.deepcopy(routes["q04"])}
        expected = {"case_id": case, "outputs": [{"path": "results/q04/result4.xlsx", "question_id": "q04",
                                                  "sampling": reviewed[3]["sampling"], "end": event}],
                    "p0_contract": {"requirements": [{"question_id": "q04", "deliverable_id": "result4",
                                                       "output_paths": ["results/q04/result4.xlsx"]}]}}

        def write(name, content):
            path = self.root / name
            path.write_text(json.dumps(content, ensure_ascii=False), encoding="utf-8")
            return path

        global_md = self.root / "global.md"
        global_md.write_text("\n".join(item["analysis_quote"] for item in reviewed), encoding="utf-8")
        q04_md = self.root / "q04.md"
        q04_text = "\n".join(item["analysis_quote"] for item in reviewed if item["question_id"] == "q04")
        q04_md.write_text(q04_text, encoding="utf-8")

        def run(contract=contract, solution=solution, review=review, index=index, expected=expected, *,
                stale_review=False, global_route=False, whole_case=False):
            paths = {"facts": self.root / "facts.json", "contract": write("contract.json", contract),
                     "solution_map": write("solution.json", solution), "global_analysis": global_md,
                     "global_index": write("global.json", {"case_id": case, "status": "COMPLETED",
                         "primary_artifacts": ["global.md"], "shared_refs": {
                             key: item["revision"] for key, item in solution["shared_definitions"].items()}})}
            if not global_route and not whole_case:
                paths.update(q04_index=write("q04.json", index), q04_analysis=q04_md)
            hashes = {role: hashlib.sha256(path.read_bytes()).hexdigest() for role, path in paths.items()}
            if stale_review:
                hashes["q04_analysis"] = hashes["global_analysis"]
            review_file = write("review.json", {**review, "reviewed_sha256": hashes})
            expected_file = write("expected.json", {**expected, "p0_contract": {
                **expected["p0_contract"], "problem_contract_sha256": hashes["contract"]}})
            report = self.root / "qa.json"
            command = [sys.executable, str(CHECK)]
            for role, path in paths.items():
                if not role.startswith("q04_"):
                    command += ["--" + role.replace("_", "-"), str(path)]
            if not whole_case:
                command += ["--global-route", "q04"] if global_route else ["--question", str(paths["q04_index"]), str(q04_md)]
                command += ["--expected-outputs", str(expected_file)]
            command += ["--review", str(review_file), "--out", str(report)]
            result = subprocess.run(command, capture_output=True)
            return result.returncode, json.loads(report.read_text(encoding="utf-8"))["blocking"]

        self.assertEqual((0, []), run())
        self.assertEqual((0, []), run(global_route=True))
        scoped_review = {**review, "deliverables": reviewed[3:]}
        self.assertEqual((0, []), run(review=scoped_review))
        missing_quote = copy.deepcopy(scoped_review)
        del missing_quote["deliverables"][0]["analysis_quote"]
        self.assertTrue(any("缺少正文覆盖摘录" in issue for issue in run(review=missing_quote)[1]))
        wrong_draft = copy.deepcopy(scoped_review)
        wrong_draft["deliverables"][0]["analysis_quote"] = reviewed[0]["analysis_quote"]
        self.assertTrue(any("正文覆盖摘录未出现在当前 q04.md" in issue
                            for issue in run(review=wrong_draft)[1]))
        self.assertTrue(any("缺少题面交付复核的问" in issue
                            for issue in run(review=scoped_review, whole_case=True)[1]))
        wrong = copy.deepcopy(contract)
        wrong["tasks"][3]["deliverables"][0]["sampling"]["time"]["step"] = 1
        wrong["tasks"][3]["deliverables"][1]["sampling"]["time"]["step"] = 2
        wrong["tasks"][1]["deliverables"][0]["end"] = {"kind": "fixed", "value": 72, "unit": "h"}
        q04_md.write_text("结果每秒输出，表格每两小时取样", encoding="utf-8")
        code, issues = run(contract=wrong, review=scoped_review)
        self.assertEqual(1, code)
        for message in ("result4') sampling", "表6') sampling"):
            self.assertTrue(any(message in issue for issue in issues), issues)
        self.assertFalse(any("result2') end" in issue for issue in issues), issues)
        self.assertTrue(any("result2') end" in issue for issue in run(contract=wrong, whole_case=True)[1]))
        q04_md.write_text(q04_text, encoding="utf-8")
        wrong["tasks"][3]["deliverables"].pop()
        self.assertTrue(any("缺少" in issue for issue in run(contract=wrong)[1]))

        wrong = copy.deepcopy(review)
        wrong["attachment_checks"][0]["expected"] = 1
        self.assertTrue(any("increases 实测 0" in issue for issue in run(review=wrong)[1]))
        wrong = copy.deepcopy(solution)
        wrong["shared_definitions"]["moving_domain"]["definition"] += "; retain advection"
        self.assertTrue(any("共享定义与独立复核不一致" in issue for issue in run(solution=wrong)[1]))
        wrong = copy.deepcopy(index)
        wrong["shared_refs"]["moving_domain"] = 0
        self.assertTrue(any("正文引用的共享定义版本" in issue for issue in run(index=wrong)[1]))
        wrong = copy.deepcopy(solution)
        wrong["shared_definitions"]["moving_domain"]["revision"] = 2
        updated_review = {**review, "shared_definitions": wrong["shared_definitions"]}
        self.assertTrue(any("已失效" in issue for issue in run(solution=wrong, review=updated_review)[1]))
        self.assertTrue(any("q04_analysis" in issue for issue in run(stale_review=True)[1]))
        wrong = copy.deepcopy(expected)
        wrong["outputs"] = []
        self.assertTrue(any("未继承 S1 契约" in issue for issue in run(expected=wrong)[1]))

        # A 题附录 4，初始温度 28 °C 和初始干基含水率 2.55 kg/kg。
        formula = copy.deepcopy(review)
        formula["numeric_checks"] = [{
            "question_id": "q04", "id": "diffusivity", "source": "A题 附录4",
            "factors": [{"value": 4.2e-4, "unit": "m^2 s^-1", "source": "附录4 前因子"}],
            "exponents": [[{"value": -0.30, "unit": "1", "source": "附录4"},
                           {"value": 2.55, "unit": "1", "power": -1, "source": "问题1 初始含水率"}],
                          [{"value": -3850, "unit": "K", "source": "附录4"},
                           {"value": 301.15, "unit": "K", "power": -1, "source": "问题1 初温换算"}]],
            "abs_tol": 5e-12,
        }]
        numerical = copy.deepcopy(contract)
        numerical["tasks"][3]["numeric_claims"] = [{"id": "diffusivity", "value": 1.05e-9, "unit": "m^2 s^-1"}]
        self.assertEqual((0, []), run(contract=numerical, review=formula))
        bad = copy.deepcopy(numerical)
        bad["tasks"][3]["numeric_claims"][0]["value"] = 1.88e-10
        self.assertTrue(any("超出允许差" in issue for issue in run(contract=bad, review=formula)[1]))
        bad = copy.deepcopy(formula)
        bad["numeric_checks"][0]["exponents"][1][0]["unit"] = "1"
        self.assertTrue(any("无量纲" in issue for issue in run(contract=numerical, review=bad)[1]))
        self.assertTrue(any("缺独立复算" in issue for issue in run(contract=numerical)[1]))
        numerical["tasks"][3]["numeric_claims"].append({"id": "film-rate", "value": 4e-9, "unit": "s^-1"})
        formula["numeric_checks"].append({"question_id": "q04", "id": "film-rate", "source": "控制体表面积和干质量换算夹具",
            "factors": [{"value": 1.1e-6, "unit": "kg m^-3 s^-1", "source": "夹具单位体积水分损失率"},
                        {"value": 275, "unit": "kg m^-3", "power": -1, "source": "夹具干物质密度"}], "abs_tol": 1e-12})
        self.assertEqual((0, []), run(contract=numerical, review=formula))
        omitted = copy.deepcopy(formula)
        omitted["numeric_checks"][1]["factors"].pop()
        self.assertTrue(any("量纲" in issue for issue in run(contract=numerical, review=omitted)[1]))
        numerical["tasks"][3]["runtime_checks"] = [{"id": "drying", "type": "threshold_crossing", "threshold": 0.15}]
        self.assertTrue(any("运行检查缺失" in issue for issue in run(contract=numerical, review=formula)[1]))
        code_contract = copy.deepcopy(expected)
        code_contract["p0_contract"]["checks"] = [
            {"question_id": "q04", **numerical["tasks"][3]["runtime_checks"][0]}]
        self.assertEqual((0, []), run(contract=numerical, review=formula, expected=code_contract))
        wrong = copy.deepcopy(expected)
        wrong["outputs"][0]["sampling"]["time"]["step"] = 1
        self.assertTrue(any("未继承 S1 契约" in issue for issue in run(expected=wrong)[1]))


if __name__ == "__main__":
    unittest.main()
