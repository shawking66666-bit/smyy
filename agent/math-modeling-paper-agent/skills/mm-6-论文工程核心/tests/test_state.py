from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from agent.runtime.state import RunState

STEP_IDS = ["parse", "plan", "build"]
GATE_MAP = {"parse": 1, "plan": 2, "build": None}


def make_state(root: Path) -> RunState:
    return RunState.create(
        run_id="T-1",
        problem_id="T",
        title="状态机测试",
        run_dir=root,
        mode="host",
        step_ids=STEP_IDS,
        gate_map=GATE_MAP,
        inputs={"problem_pdf": None, "attachments": []},
        path=root / ".state" / "run_state.json",
    )


class RunStateTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        (self.root / ".state").mkdir(parents=True)
        self.state = make_state(self.root)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_gate_blocks_next_step(self) -> None:
        self.state.start_step("parse")
        self.state.complete_step("parse", gate_number=1)
        self.assertEqual(self.state.data["status"], "awaiting_gate")
        self.assertEqual(self.state.open_gate_number(), 1)
        with self.assertRaises(Exception):
            self.state.start_step("plan")

    def test_reject_returns_to_step(self) -> None:
        self.state.start_step("parse")
        self.state.complete_step("parse", gate_number=1)
        self.state.decide_gate(1, approve=False, note="补出处")
        self.assertEqual(self.state.step("parse")["status"], "in_progress")
        self.assertEqual(self.state.data["current_step"], "parse")
        self.assertEqual(self.state.gate(1)["status"], "rejected")

        self.state.complete_step("parse", gate_number=1)
        self.state.decide_gate(1, approve=True, note="通过")
        self.assertEqual(self.state.step("parse")["status"], "done")
        self.assertEqual(self.state.data["current_step"], "plan")

    def test_final_step_completes(self) -> None:
        self.state.start_step("parse")
        self.state.complete_step("parse", gate_number=1)
        self.state.decide_gate(1, approve=True)
        self.state.start_step("plan")
        self.state.complete_step("plan", gate_number=2)
        self.state.decide_gate(2, approve=True)
        self.state.start_step("build")
        self.state.complete_step("build")
        self.assertEqual(self.state.data["status"], "completed")
        self.assertIsNone(self.state.data["current_step"])

    def test_failure_can_restart(self) -> None:
        self.state.start_step("parse")
        self.state.fail_step("parse", ["缺字段"])
        self.assertEqual(self.state.step("parse")["status"], "failed")
        self.state.start_step("parse")
        self.assertEqual(self.state.step("parse")["attempts"], 2)
        self.assertEqual(self.state.step("parse")["status"], "in_progress")

    def test_persistence_and_repair(self) -> None:
        self.state.start_step("parse")
        self.state.bump_repair_round()
        loaded = RunState.load(self.root / ".state" / "run_state.json", STEP_IDS, GATE_MAP)
        self.assertEqual(loaded.step("parse")["status"], "in_progress")
        self.assertEqual(loaded.data["repair"]["round"], 1)
        self.assertGreaterEqual(len(loaded.data["history"]), 2)

    def test_unknown_gate(self) -> None:
        with self.assertRaises(Exception):
            self.state.gate(99)


if __name__ == "__main__":
    unittest.main()
