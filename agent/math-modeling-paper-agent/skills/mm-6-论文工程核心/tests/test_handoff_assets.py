from __future__ import annotations

import json
import unittest
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[1]


class HandoffAssetsTest(unittest.TestCase):
    def test_task_result_template(self) -> None:
        text = (ROOT / "assets" / "scaffold" / "task_result.example.yaml").read_text(encoding="utf-8")
        marker = "【TASK_RESULT】"
        self.assertIn(marker, text)
        data = yaml.safe_load(text.split(marker, 1)[1])

        self.assertIn(data["status"], {"COMPLETED", "PARTIAL", "BLOCKED", "FAILED"})
        self.assertEqual(data["case_id"], "<case_id>")
        self.assertTrue(data["artifacts"])
        for path in data["artifacts"]:
            self.assertTrue(path.startswith("<自身会话目录>/"), path)
            self.assertIn("/artifacts/<case_id>/", path)
        self.assertTrue(data["missing_artifacts"])
        self.assertIs(data["resumable"], True)

    def test_gate_request_template(self) -> None:
        data = json.loads(
            (ROOT / "assets" / "scaffold" / "gate_request.example.json").read_text(encoding="utf-8")
        )
        self.assertEqual(data["schema_version"], "1.0")
        self.assertGreaterEqual(data["gate"], 1)
        self.assertTrue(data["checklist"])
        self.assertTrue(data["requires_note_on_reject"])
        decisions = {item["decision"] for item in data["options"]}
        self.assertEqual(decisions, {"approve", "reject"})

    def test_artifact_map_covers_all_dirs(self) -> None:
        data = json.loads(
            (ROOT / "assets" / "scaffold" / "artifact_map.json").read_text(encoding="utf-8")
        )
        expected = {"解析", "代码", "数据", "图表", "论文", "校验报告", ".state"}
        self.assertEqual(set(data["directories"]), expected)
        self.assertFalse(data["directories"][".state"]["register"])
        for name in expected - {".state"}:
            self.assertTrue(data["directories"][name]["register"], name)

        self.assertIn("论文/paper.md", data["files"])
        self.assertIn("claim_refs", data["files"]["论文/paper_trace.yaml"])
        self.assertIn(".state", data["private"])

    def test_manifest_declares_prepared_profile(self) -> None:
        manifest = yaml.safe_load((ROOT / "agent" / "manifest.yaml").read_text(encoding="utf-8"))
        self.assertEqual(manifest["audience"], "internal-team")
        self.assertIn("team-local", manifest["profiles"])
        self.assertIn("platform-internal", manifest["profiles"])
        self.assertEqual(manifest["profiles"]["platform-internal"]["gate_channel"], "ui_gate")

        scaffold = manifest["adapters"]["scaffold"]
        self.assertEqual(scaffold["status"], "prepared-not-merged")
        self.assertEqual(scaffold["target"], "independent-internal-agent")
        self.assertIn("executor", scaffold["ports"])
        for rel in scaffold["contracts"].values():
            self.assertTrue((ROOT / rel).exists(), rel)

    def test_skill_metadata_points_to_handoff_docs(self) -> None:
        meta = yaml.safe_load((ROOT / "skill.yaml").read_text(encoding="utf-8"))
        self.assertEqual(meta["audience"], "internal-team")
        self.assertEqual(meta["scaffold_status"], "prepared-not-merged")
        for rel in (
            meta["handoff"]["team_profile"],
            meta["handoff"]["scaffold_profile"],
            meta["handoff"]["templates"],
        ):
            self.assertTrue((ROOT / rel).exists(), rel)


if __name__ == "__main__":
    unittest.main()
