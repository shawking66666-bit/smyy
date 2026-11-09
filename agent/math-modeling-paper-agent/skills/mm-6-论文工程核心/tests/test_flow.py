from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

from agent.runtime.mock import run_mock
from agent.runtime.orchestrator import Orchestrator


class MockFlowTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.run = Path(self.tmp.name) / "run"

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_full_mock_completes(self) -> None:
        result = run_mock(self.run, approve_gates=True)
        self.assertTrue(result["ok"], result)
        self.assertEqual(result["status"]["status"], "completed")

        orch = Orchestrator(self.run).load()
        self.assertEqual(orch.require_state().data["status"], "completed")

        audit = json.loads((self.run / "校验报告" / "audit.json").read_text(encoding="utf-8"))
        self.assertEqual(audit["totals"]["issues"], 0)
        self.assertEqual(audit["artifact_summary"]["fail"], 0)

        number_audit = json.loads(
            (self.run / "校验报告" / "paper_number_audit.json").read_text(encoding="utf-8")
        )
        self.assertEqual(number_audit["status"], "pass")
        self.assertGreaterEqual(number_audit["totals"]["claims_verified"], 3)

        depth = json.loads(
            (self.run / "校验报告" / "paper_depth.json").read_text(encoding="utf-8")
        )
        self.assertIn(depth["status"], ("pass", "warn"))
        self.assertGreaterEqual(depth["percent"], 70)
        self.assertIn("paper_depth", audit)

    def test_gate_stops_and_resumes(self) -> None:
        first = run_mock(self.run, approve_gates=False)
        self.assertTrue(first["ok"], first)
        self.assertEqual(first["status"]["open_gate"], 1)

        orch = Orchestrator(self.run).load()
        orch.decide_gate(1, approve=True, note="事实确认")
        second = run_mock(self.run, approve_gates=False)
        self.assertTrue(second["ok"], second)
        self.assertEqual(second["status"]["open_gate"], 2)

    def test_rejected_gate_returns_to_parse(self) -> None:
        run_mock(self.run, approve_gates=False)
        orch = Orchestrator(self.run).load()
        orch.decide_gate(1, approve=False, note="补充常数出处")
        state = orch.require_state()
        self.assertEqual(state.step("parse")["status"], "in_progress")
        self.assertEqual(state.data["current_step"], "parse")

        result = orch.commit("parse")
        self.assertTrue(result["ok"], result)
        orch.decide_gate(1, approve=True, note="通过")
        self.assertEqual(orch.require_state().data["current_step"], "plan")


if __name__ == "__main__":
    unittest.main()
