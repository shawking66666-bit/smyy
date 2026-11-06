from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from agent.runtime.validators import paper_depth_rubric
from agent.tools.paper_depth import evaluate, format_detail

ROOT = Path(__file__).resolve().parents[1]
EXAMPLE = ROOT / "assets" / "examples" / "26c" / "paper.md"


def _paper(validation: bool = True) -> str:
    validation_text = (
        "检验：约束逐时段回代，费用按题面口径复算，误差在舍入量级。\n\n"
        if validation
        else ""
    )
    return """# 测试题目

## 摘要

本文建立线性规划模型，以各时段购电量、充放电量与储电量为决策变量，计算全天费用并给出时段结构。
约束包括功率平衡、储能递推、功率上限与储电量上下界，目标函数为全天购电费用最小。
结果表明全天费用为 12,345.67 元，相对基线下降 26.90%，峰段购电量为 120 kWh。
储能把低价时段电量搬到高价时段，峰段购电明显下降，谷段充电上升。
模型、求解脚本与结果表共用同一套口径，所有数字来自导出文件，正文不重新计算。

## 一、模型假设

- 假设一：各时段功率恒定；因为调度间隔为 10 分钟，时段内波动可以忽略。
- 假设二：储能效率对称；由于题面只给出单一效率，不对充放电分别设参。
- 假设三：不向电网售电；题面未给出上网电价，售电收益无法计入目标。

## 二、符号说明

| 符号 | 含义 | 单位 |
| --- | --- | --- |
| $p_t$ | 购电功率 | kW |
| $c_t$ | 充电功率 | kW |
| $d_t$ | 放电功率 | kW |
| $s_t$ | 储电量 | kWh |

## 三、模型建立

以各时段购电、充电、放电与储电量为决策变量，功率平衡与储能递推构成约束。

$$
\\min \\sum_t \\pi_t p_t
$$

$$
s_t = s_{t-1} + \\eta c_t - d_t / \\eta
$$

目标函数为全天购电费用，约束包括功率平衡、上下界与终端条件。
储能递推保证相邻时段状态连续，终端条件把末时段储电量拉回初值。
充放电互斥由线性规划的最优性保证，不额外引入整数变量。
求解器采用带上下界的单纯形法，脚本按相对路径读写结果，保证可复现。
模型规模随时段数线性增长，约束矩阵每列非零元不超过三个。

## 四、结果分析

结果表给出全天费用、购电量与充放电量，费用数字均来自导出文件。

| 指标 | 数值 | 单位 |
| --- | --- | --- |
| 全天费用 | 12,345.67 | 元 |
| 购电量 | 120 | kWh |
| 费用降幅 | 26.90 | % |

峰段购电量下降来自储能放电，谷段购电量上升来自充电；两者之差由效率损耗解释。
结果表同时给出费用与电量口径，费用降幅按相对基线计算，电量按同一时段划分统计。
从时段结构看，储能在谷段吸收低价电量，在峰段替代高价购电，剩余高价时段仍由电网供电。

__VALIDATION__## 五、模型评价

局限在于未考虑储能衰减与运维成本，改进方向是补充循环寿命与折旧参数。
""".replace("__VALIDATION__", validation_text)


class PaperDepthTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)

    def tearDown(self) -> None:
        self.tmp.cleanup()

    def _write(self, text: str) -> Path:
        path = self.dir / "paper.md"
        path.write_text(text, encoding="utf-8")
        return path

    def test_archived_example_scores_full(self) -> None:
        result = evaluate(EXAMPLE)
        self.assertEqual(result["status"], "pass", format_detail(result))
        self.assertEqual(result["percent"], 100)
        self.assertEqual(result["failed"], [])

    def test_shallow_paper_fails(self) -> None:
        result = evaluate(self._write("# 标题\n\n只有一段正文。\n"))
        self.assertEqual(result["status"], "fail")
        self.assertIn("abstract", result["failed"])

    def test_missing_validation_blocks(self) -> None:
        result = evaluate(self._write(_paper(validation=False)))
        self.assertEqual(result["status"], "fail")
        self.assertIn("validation", result["failed"])

    def test_incomplete_but_core_complete_warns(self) -> None:
        result = evaluate(self._write(_paper(validation=True)))
        self.assertEqual(result["status"], "warn", format_detail(result))
        self.assertNotIn("validation", result["failed"])
        self.assertIn("正文篇幅", result["missing"])

    def test_validator_returns_rubric_status(self) -> None:
        run = self.dir / "run"
        (run / "论文").mkdir(parents=True)
        (run / "论文" / "paper.md").write_text(_paper(validation=True), encoding="utf-8")
        result = paper_depth_rubric(run, ROOT)
        self.assertEqual(result["name"], "paper_depth_rubric")
        self.assertEqual(result["status"], "warn")
        self.assertTrue(result["detail"].startswith("深度 "), result["detail"])


if __name__ == "__main__":
    unittest.main()
