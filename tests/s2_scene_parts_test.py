"""Exercise the S2 checkpoint CLI across fresh processes and workspaces."""
import copy
from hashlib import sha256
import json
import re
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from zipfile import ZipFile

from animation_rendering_test import SCRIPTS, authored_parts


REPO = Path(__file__).resolve().parents[1]
CHECK = SCRIPTS.parents[1] / "mm-2-动画一致性与可用性验收/scripts/check_animation.py"
ORDER = ["global", "q01", "q02", "q03", "q04"]


class ScenePartsTest(unittest.TestCase):
    def test_puzzle_v1_seals_and_renders_single_act_per_part(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            sources, drafts, facts = self.make_inputs(root)
            comparison_path = drafts["q02"]
            comparison = json.loads(comparison_path.read_text(encoding="utf-8"))
            scene = comparison["scenes"][0]
            board = scene["board"]
            board["slots"]["op"][0]["items"].append("丙")
            scene["script"].append({"focus": "figure", "value": "丙", "caption": "比较丙"})
            for value, values in (("乙", [5, 7]), ("丙", [6, 7])):
                figure = {**board["slots"]["figure"], "series": [{"values": values}]}
                option = {"value": value, "patch": {"slots": {"figure": figure}}}
                if value == "乙":
                    board["link"]["options"][1] = option
                else:
                    board["link"]["options"].append(option)
            board["link"]["options"][0]["sharedSlots"] = ["figure"]
            comparison_path.write_text(json.dumps(comparison, ensure_ascii=False), encoding="utf-8")
            common = ["--protocol", "puzzle-v1", "--contract", root / "problem_contract.json",
                      "--facts", facts, "--solution-map", root / "solution_map.json"]
            all_sources = [arg for q in ORDER for arg in ("--source", *sources[q])]
            ledger = root / "parts"
            plan = json.loads(self.cli("plan", *common, *all_sources, "--parts-dir", ledger).stdout)
            for q in ORDER:
                self.cli("seal", *common, "--source", *sources[q], "--plan", plan["plan"],
                         "--only", q, "--draft", drafts[q], "--out", ledger / f"{q}.json")
            problem = next((REPO / "scripts/port/fixtures").rglob("D题.pdf"))
            out = root / "animation"
            self.cli("merge", *common, *all_sources, "--parts-dir", ledger, "--title", "示例",
                     "--problem", problem, "--scene-map", root / "scene_map.json", "--out-dir", out)
            quality = json.loads((out / "quality_report.json").read_text(encoding="utf-8"))
            self.assertEqual(len(quality["html_files"]), 5)
            with ZipFile(out / quality["offline_archive"]) as archive:
                self.assertEqual(archive.namelist(), quality["html_files"])
                for name in archive.namelist():
                    self.assertEqual(archive.read(name), (out / name).read_bytes())
            self.assertTrue(quality["warnings"])
            self.assertTrue(any("q01 第 1 幕 MAIN_FIGURE_STATIC" in warning for warning in quality["warnings"]))
            self.assertEqual(quality["parts"]["q01"][0]["condition_figures"]["changed_slots"], [])
            html = out / quality["html_files"][1]
            rendered = html.read_text(encoding="utf-8")
            self.assertIn('"values": [4, 7]', rendered)
            payload = json.loads(re.search(r'id="puzzle-data">(.*?)</script>', rendered).group(1))
            formulas = payload["formulas"]
            self.assertIn("<mfrac>", formulas[r"$\frac{a}{b}$"][1])
            self.assertIn("<msub>", formulas[r"\(x_i\)"][1])
            self.assertIn("<msup>", formulas[r"\[x^2\]"][1])
            self.assertIn('display="block"', formulas[r"$$\sqrt{x}$$"][1])
            self.assertNotIn("href=", formulas[r"$\href{https://example.invalid}{x}$"][1])
            self.assertEqual(len(formulas), 5)
            def qa(*args):
                return subprocess.run([sys.executable, "-B", str(CHECK), "--analysis-only",
                                       "--animation", str(out), *args], capture_output=True, encoding="utf-8")
            verified = qa()
            self.assertEqual(verified.returncode, 0, verified.stdout + verified.stderr)
            conditions = quality["parts"]["q02"][0]["condition_figures"]
            self.assertEqual([0, 1, 2], conditions["main_state_groups"])
            evidence_path = root / "browser.json"
            def check_geometry(geometry):
                evidence_path.write_text(json.dumps({
                    "quality_report_sha256": sha256((out / "quality_report.json").read_bytes()).hexdigest(),
                    "html_sha256": {name: sha256((out / name).read_bytes()).hexdigest() for name in quality["html_files"]},
                    "scenes": [{"file": quality["html_files"][2], "act": "q02-1", "width": 390,
                                "mechanism": {"slot": conditions["main_slot"], "status": "PASS",
                                              "states": [{"value": value, "shape_count": 2, "geometry_sha256": signature}
                                                         for value, signature in zip(conditions["compared_conditions"], geometry)]}}],
                }, ensure_ascii=False), encoding="utf-8")
                return qa("--browser-evidence", str(evidence_path))
            incomplete = check_geometry(["first", "second", "second"])
            self.assertNotEqual(incomplete.returncode, 0)
            self.assertIn("遗漏了应发生的主图状态变化", incomplete.stdout + incomplete.stderr)
            complete = check_geometry(["first", "second", "third"])
            self.assertEqual(complete.returncode, 0, complete.stdout + complete.stderr)
            legacy = root / "legacy.json"
            legacy.write_text('{"parts":[]}', encoding="utf-8")
            retired = subprocess.run(
                [sys.executable, "-B", str(SCRIPTS / "render_animation.py"), "--analysis-only",
                 "--scene-map", str(legacy), "--problem", str(problem), "--facts", str(facts),
                 "--analysis-brief", str(sources["global"][0]), "--out-dir", str(root / "legacy")],
                capture_output=True, encoding="utf-8",
            )
            self.assertNotEqual(retired.returncode, 0)
            self.assertIn("旧动画模板已退役", retired.stderr)
            self.assertFalse((root / "legacy").exists())
            html.write_text("tampered", encoding="utf-8")
            self.assertNotEqual(qa().returncode, 0)

    def test_seal_reports_resolved_line_limits_and_invalid_pick_targets(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            sources, drafts, facts = self.make_inputs(root)
            common = ["--protocol", "puzzle-v1", "--contract", root / "problem_contract.json",
                      "--facts", facts, "--solution-map", root / "solution_map.json"]
            all_sources = [arg for q in ORDER for arg in ("--source", *sources[q])]
            q = "q01"
            draft = drafts[q]
            part = json.loads(draft.read_text(encoding="utf-8"))
            options = part["scenes"][0]["board"]["link"]["options"]
            line = {"type": "chart.line", "series": [{"points": {"from": "facts:sample", "as": "points"}}]}
            options[1]["patch"] = {"slots": {"figure": line}}
            options[0]["sharedSlots"] = ["figure"]
            output = root / "parts" / f"{q}.json"

            def seal(values, *, success):
                facts.write_text(json.dumps({"_series": {"sample": values}}), encoding="utf-8")
                draft.write_text(json.dumps(part), encoding="utf-8")
                plan = json.loads(self.cli("plan", *common, *all_sources, "--parts-dir", output.parent).stdout)
                return self.cli("seal", *common, "--source", *sources[q], "--plan", plan["plan"],
                                "--only", q, "--draft", draft, "--out", output, success=success)

            result = seal(list(range(365)), success=False)
            self.assertIn("LIMIT_EXCEEDED: figure[0].series[0].points", result.stderr)
            self.assertIn("got 365", result.stderr)
            self.assertFalse(output.exists())

            line["type"] = "chart.area"
            self.assertIn("got 365", seal(list(range(365)), success=False).stderr)
            line["type"] = "chart.line"

            line["series"].append({"points": [{"x": 1, "y": 4}, {"x": 3, "y": 7}]})
            self.assertIn("SERIES_X_MISMATCH", seal([4, 7], success=False).stderr)
            line["series"].pop()

            options[0].pop("sharedSlots")
            self.assertIn("COND_SLOT_DATA_MISSING", seal([4, 7], success=False).stderr)
            options[0]["sharedSlots"] = ["figure"]

            scene = part["scenes"][0]
            slots = scene["board"]["slots"]
            operation = slots["op"]
            slots["op"] = {"type": "text.compare", "before": "甲", "after": "乙"}
            self.assertIn("SLOT_TYPE_MISMATCH", seal([4, 7], success=False).stderr)
            slots["op"] = operation

            scene["script"][0]["hold"] = 4
            self.assertIn("HOLD_INVALID", seal([4, 7], success=False).stderr)
            scene["script"][0]["hold"] = 4000

            options[1]["match"] = {"186": "absent"}
            result = seal(list(range(80)), success=False)
            self.assertIn("link.options[1].match PICK_UNMAPPED", result.stderr)
            self.assertFalse(output.exists())

            options[1]["match"] = {"42": options[1]["value"]}
            seal(list(range(80)), success=True)
            self.assertTrue(output.is_file())

            options[1].pop("match")
            options[1]["patch"]["slots"]["figure"] = {
                "type": "chart.funnel",
                "steps": {"from": "facts:sample"},
            }
            rejected = seal([{"value": 100}, {"value": 20}, {"value": 50}], success=False)
            self.assertIn("figure[0].steps FUNNEL_ORDER", rejected.stderr)
            seal([{"value": 100}, {"value": 50}, {"value": 20}], success=True)

            scatter = {
                "type": "chart.scatter", "x_domain": [0, 2], "y_domain": [-1, 1],
                "series": [{"points": [{"id": "probe", "x": 2, "y": 0},
                                       {"x": 1, "y": 0}, {"x": 0, "y": 0}]}],
                "mark": {"positions": [{"id": "typo", "x": 1, "y": 0}]},
            }
            options[1]["patch"]["slots"]["figure"] = scatter
            points = scatter["series"][0]["points"]
            last = points.pop()
            self.assertIn("points 数量应在 3–200，实际 2", seal([4, 7], success=False).stderr)
            points.append(last)
            self.assertIn("SCATTER_MOTION", seal([4, 7], success=False).stderr)
            scatter["mark"]["positions"][0]["id"] = "probe"
            seal([4, 7], success=True)

    def test_resume_after_partial_authoring_then_render_all_five_parts(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            sources, drafts, facts = self.make_inputs(root)
            common = ["--contract", root / "problem_contract.json", "--facts", facts,
                      "--solution-map", root / "solution_map.json"]
            all_sources = [arg for question in ORDER for arg in ("--source", *sources[question])]
            ledger = root / "first-coordinator" / "s2_parts"

            def plan(folder, *checkpoints):
                accepted = [arg for path in checkpoints for arg in ("--accept", path)]
                result = self.cli("plan", *common, *all_sources, "--parts-dir", folder, *accepted)
                return json.loads(result.stdout)

            def seal(question, plan_path, draft=None, *, success=True):
                output = root / f"worker-{question}" / f"{question}.json"
                self.cli("seal", *common, "--source", *sources[question], "--plan", plan_path,
                         "--only", question, "--draft", draft or drafts[question], "--out", output,
                         success=success)
                return output

            def merge(folder, dest, *checkpoints, success=True):
                problem = next((REPO / "scripts/port/fixtures").rglob("D题.pdf"))
                accepted = [arg for path in checkpoints for arg in ("--accept", path)]
                return self.cli("merge", *common, *all_sources, "--parts-dir", folder, *accepted,
                                "--title", "S2 五档续跑验收", "--problem", problem,
                                "--scene-map", dest / "analysis/scene_map.json",
                                "--out-dir", dest / "animation", success=success)

            first = plan(ledger)
            self.assertEqual(list(first["pending"]), ORDER)
            checkpoints = [seal(q, first["plan"]) for q in ORDER[:2]]
            original = {p: p.read_bytes() for p in checkpoints}

            truncated = root / "q02-interrupted.json"
            truncated.write_text('{"name":"问题二分析","scenes":[', encoding="utf-8")
            self.assertFalse(seal("q02", first["plan"], truncated, success=False).exists())

            # Recovery starts in a new consumer workspace with only the measured receipts.
            resumed = root / "second-coordinator" / "s2_parts"
            status = plan(resumed, *checkpoints)
            self.assertEqual(list(status["ready"]), ORDER[:2])
            self.assertEqual(list(status["pending"]), ORDER[2:])
            output = root / "delivery"
            incomplete = merge(resumed, output, success=False)
            self.assertIn("q02 缺检查点", incomplete.stderr)
            self.assertFalse(output.exists())

            bad = root / "damaged-q01.json"
            corrupted = json.loads(original[checkpoints[1]])
            corrupted["part"]["name"] = "损坏内容"
            bad.write_text(json.dumps(corrupted), encoding="utf-8")
            self.assertIn("校验和", plan(resumed, bad)["rejected"][str(bad)])

            checkpoints.extend(seal(q, status["plan"]) for q in status["pending"])
            self.assertEqual(list(plan(resumed, *checkpoints)["ready"]), ORDER)
            for path, data in original.items():
                self.assertEqual(path.read_bytes(), data)
            dispatched_plan = root / "dispatched-plan.json"
            dispatched_plan.write_bytes(Path(status["plan"]).read_bytes())

            # A same-name analysis edit only invalidates that question.
            sources["q02"][1].write_text("同文件名下更新的分析内容", encoding="utf-8")
            changed = plan(resumed, *checkpoints)
            self.assertEqual(list(changed["pending"]), ["q02"])
            self.assertIn("来源已失效", changed["rejected"][str(checkpoints[2])])
            seal("q02", dispatched_plan, success=False)
            self.assertFalse(output.exists())
            checkpoints[2] = seal("q02", changed["plan"])

            # Merge can receive all hydrated checkpoints in yet another workspace.
            merge(root / "render-worker" / "s2_parts", output, *checkpoints)
            scene_map = json.loads((output / "analysis/scene_map.json").read_text(encoding="utf-8"))
            self.assertEqual(list(scene_map["s2_checkpoints"]["parts"]), ORDER)
            self.assertEqual(len(list((output / "animation").glob("*.html"))), 5)
            report = subprocess.run([sys.executable, "-B", str(CHECK), "--analysis-only", "--animation",
                                     str(output / "animation")], capture_output=True, encoding="utf-8")
            self.assertEqual(report.returncode, 0, report.stdout + report.stderr)
            qa = json.loads((output / "qa/qa_animation.json").read_text(encoding="utf-8"))
            self.assertEqual(qa["summary"]["fail"], 0)
            self.assertEqual(len(qa["animation_files"]), 5)

            route = root / "solution_map.json"
            solution = json.loads(route.read_text(encoding="utf-8"))
            solution["routes"]["q03"]["selected_model_id"] = "DIFFERENT-MODEL"
            route.write_text(json.dumps(solution), encoding="utf-8")
            conflict = self.cli("plan", *common, *all_sources, "--parts-dir", resumed, success=False)
            self.assertIn("q03：当前分析、分镜或生效路线的选模不一致", conflict.stderr)

    def cli(self, *args, success=True):
        result = subprocess.run([sys.executable, "-B", str(SCRIPTS / "scene_parts.py"), *map(str, args)],
                                capture_output=True, encoding="utf-8")
        if success:
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        else:
            self.assertNotEqual(result.returncode, 0, result.stdout)
        return result

    def make_inputs(self, root):
        def write(path, payload):
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
            return path

        parts, facts = authored_parts()
        story = {
            "title": "对象移动", "source": "本问分析",
            "nodes": [{"id": key, "label": key, "note": "示意对象"} for key in ("a", "b")],
            "beats": [
                {"title": "初始", "caption": "示例对象保持分离", "positions": {"a": [20, 50], "b": [80, 50]},
                 "active": ["a"], "edges": []},
                {"title": "连接", "caption": "示例对象靠近并连接", "positions": {"a": [35, 50], "b": [65, 50]},
                 "active": ["b"], "edges": [["a", "b"]]},
            ],
        }
        parts[1]["scenes"][0]["blocks"].append({"type": "story", "story": story})
        sources, drafts, routes = {}, {}, {}
        for index, question in enumerate(ORDER):
            part = copy.deepcopy(parts[bool(index)])
            model = f"TEST-{question}" if index else None
            if index:
                part["name"] = f"问题{'一二三四'[index - 1]}分析"
                routes[question] = {"selected_model_id": model}
            analysis = root / "analyses" / question / "analysis_v1.0.md"
            analysis.parent.mkdir(parents=True)
            analysis.write_text("用于恢复流程的示例分析", encoding="utf-8")
            brief = {
                "question_id": question, "analysis_ref": analysis.name, "selected_model_id": model,
                "scenes": [{
                    "claim": scene["h1"], "source_anchors": [scene["source_anchor"]],
                    "viewer_question": "如何比较", "visual_kind": "流程", "entities": ["对象"],
                    "states": ["开始", "结束"], "visual_change": "位置变化", "interaction": "点选",
                    "expected_feedback": "显示当前状态",
                } for scene in part["scenes"]],
            }
            result = write(root / "results" / question / "analysis_result.json", {
                "primary_artifacts": [analysis.name], "selected_model_id": model, "animation_brief": brief,
            })
            sources[question] = (result, analysis)
            drafts[question] = write(root / "drafts" / f"{question}.json", part)
        write(root / "problem_contract.json", {
            "case_id": "resume-fixture", "tasks": [{"question_id": q} for q in ORDER[1:]],
        })
        write(root / "solution_map.json", {"case_id": "resume-fixture", "routes": routes})
        facts = write(root / "facts.json", facts)
        facts.write_text(json.dumps({"_series": {"sample": [4, 7]}}), encoding="utf-8")
        for q in ORDER:
            result_path, _ = sources[q]
            result = json.loads(result_path.read_text(encoding="utf-8"))
            brief = result["animation_brief"]["scenes"][0]
            result["animation_brief"]["scenes"] = [brief]
            result_path.write_text(json.dumps(result, ensure_ascii=False), encoding="utf-8")
            part = json.loads(drafts[q].read_text(encoding="utf-8"))
            part.update(protocol="puzzle-v1", scenes=[{
                "h1": brief["claim"],
                "source_anchor": brief["source_anchors"][0],
                "takeaway": "第二档读数较高",
                "visual_choice": {"slot": "figure", "purpose": "comparison", "reason": "两档同标尺比较"},
                "board": {
                    "canvas": "single-act",
                    "link": {"ui": False, "options": [{"value": n} for n in ("甲", "乙")]},
                    "slots": {
                        "open": [{"type": "text.heading", "title": brief["claim"]}],
                        "figure": {"type": "chart.bar", "categories": ["甲", "乙"],
                                   "series": [{"values": {"from": "facts:sample"}}]},
                        "op": [{"type": "text.slider", "items": ["甲", "乙"]}],
                        "evA": [
                            {"type": "text.para", "text": r"比例 $\frac{a}{b}$，预算 $100 至 $200", "em": "比例"},
                            {"type": "text.table", "head": ["条件"], "rows": [[r"\(x_i\)"]]},
                        ],
                        "evB": [
                            {"type": "text.note", "text": r"条件 {{cond.value}} \[x^2\] $\href{https://example.invalid}{x}$"},
                            {"type": "text.formula", "expr": r"$$\sqrt{x}$$"},
                            {"type": "text.formula", "expr": "x² + y", "terms": ["y"]},
                        ],
                    },
                },
                "script": [{"focus": "figure", "value": value, "caption": "比较" + value} for value in ("甲", "乙")],
            }])
            drafts[q].write_text(json.dumps(part, ensure_ascii=False), encoding="utf-8")
        return sources, drafts, facts
