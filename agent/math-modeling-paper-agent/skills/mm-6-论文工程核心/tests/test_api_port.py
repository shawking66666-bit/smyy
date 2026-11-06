from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

from agent.runtime.orchestrator import Orchestrator

PROBLEM_TEXT = (
    "# 测试题面\n\n"
    "某配送中心需要根据历史订单安排次日采购。题目给出日度需求记录，"
    "要求建立模型给出采购方案，并评估方案的成本与服务水平。"
    "需求记录覆盖全年，金额单位为元，预算上限为 100 元。"
    "配送中心希望在不超出预算的前提下，尽可能降低平均采购成本，"
    "并保证结果可以复现、口径可以核对。"
    "题目要求先完成数据清洗与异常值处理，再建立汇总模型，"
    "最后把结果整理成可核验的表格与论文。"
    "所有定量结论都应能追溯到结果表，不允许使用没有出处的数字。\n\n"
    "问题 1：汇总样本量与总成本，输出一张包含指标、数值与单位的结果表。\n"
)

SPEC = {
    "schema_version": "1.0",
    "problem_id": "T",
    "title": "端口测试",
    "questions": [
        {
            "id": "Q1",
            "title": "汇总",
            "statement": "汇总样本量与总成本，并输出结果表。",
            "source": "题面问题 1",
        }
    ],
    "constants": [{"name": "预算", "value": 100, "unit": "元", "source": "题面"}],
    "assumptions": [],
    "symbols": [],
    "attachments": [],
}


def block(path: str, body: str) -> str:
    return f"<<<FILE: {path}>>>\n{body}\n<<<END>>>"


class FakeClient:
    def __init__(self, response: str):
        self.response = response
        self.calls = 0

    def chat(self, messages, *, json_mode=None):
        self.calls += 1
        return self.response


class ApiPortTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.run = Path(self.tmp.name) / "run"

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def test_injected_client_completes_parse(self) -> None:
        response = "\n\n".join([
            block("解析/problem_text.md", PROBLEM_TEXT),
            block("解析/problem_spec.json", json.dumps(SPEC, ensure_ascii=False, indent=2)),
        ])
        client = FakeClient(response)
        orch = Orchestrator(self.run, llm_client=client)
        orch.init_run("T", title="端口测试", mode="api")
        result = orch.api_run(max_steps=1)

        self.assertTrue(result["ok"], result)
        self.assertEqual(result["awaiting_gate"], 1)
        self.assertEqual(client.calls, 1)
        self.assertTrue((self.run / "解析" / "problem_text.md").exists())
        self.assertTrue((self.run / "解析" / "problem_spec.json").exists())
        self.assertEqual(orch.require_state().step("parse")["status"], "awaiting_gate")

    def test_rejects_path_traversal(self) -> None:
        response = block("../evil.txt", "bad")
        orch = Orchestrator(self.run, llm_client=FakeClient(response))
        orch.init_run("T", title="端口测试", mode="api")
        result = orch.api_run(max_steps=1)
        self.assertFalse(result["ok"])
        self.assertTrue(result.get("blocked"), result)
        self.assertFalse((self.run.parent / "evil.txt").exists())


if __name__ == "__main__":
    unittest.main()
