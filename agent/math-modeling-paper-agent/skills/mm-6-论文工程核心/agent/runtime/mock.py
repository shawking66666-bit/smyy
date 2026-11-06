"""Mock 全流程：不调用模型，生成一套最小但合规的产物并跑通六步。

用途：
- 无 API Key 时验证状态机、闸门、校验器与导出链路；
- 作为新用户理解产物契约的可运行样例。
"""

from __future__ import annotations

import json
from pathlib import Path

from agent.runtime.artifacts import atomic_write_json, atomic_write_text, now_iso
from agent.runtime.orchestrator import Orchestrator

try:
    import yaml
except ImportError:  # pragma: no cover
    yaml = None

PROBLEM_TEXT = """# 流程演示题面

某配送中心需要根据历史订单安排次日采购与库存。题目提供一份日度需求记录，要求建立模型给出采购方案，
并评估方案的成本与服务水平。演示数据仅用于验证六步流程与数字溯源机制，不代表真实业务。

已知条件：年度预算上限为 50000 元；需求记录覆盖 2026 年；所有金额单位为元。

问题 1：根据给定的日度需求记录，汇总样本量、总成本与平均成本，并说明计算口径。
要求输出一张结果表，表中至少包含指标、数值与单位三列。
"""

DEMO_SCRIPT = '''"""演示求解脚本：读取运行目录相对路径并导出一张结果表。"""

import csv
from pathlib import Path

rows = [
    {"指标": "样本量", "数值": 120, "单位": "条"},
    {"指标": "总成本", "数值": 12345.67, "单位": "元"},
    {"指标": "平均成本", "数值": 102.88, "单位": "元/条"},
]

output = Path("数据") / "演示结果.csv"
output.parent.mkdir(parents=True, exist_ok=True)
with output.open("w", encoding="utf-8-sig", newline="") as handle:
    writer = csv.DictWriter(handle, fieldnames=["指标", "数值", "单位"])
    writer.writeheader()
    writer.writerows(rows)

assert abs(sum(row["数值"] for row in rows[1:]) - 12448.55) < 1e-9
print(f"已写入 {output}，共 {len(rows)} 行")
'''

PAPER = """# 基于日度需求汇总的采购成本演示

## 摘要

本文以流程演示数据为对象，建立日度需求汇总模型，用标准库脚本计算样本量、总成本与平均成本，并给出计算口径。
模型以样本量与总成本为状态量，按记录条数与金额求和得到结果，平均成本由总成本除以样本量得到。
演示的目的在于验证求解代码、数据导出、论文引用与数字溯源之间的闭环，而不是给出业务结论。
结果表给出样本量 120 条、总成本 12,345.67 元、平均成本 102.88 元/条，三者均可由脚本重复运行复现。
所有数值均来自代码导出的结果表，正文不重新计算，也不引用未运行的结果。

## 一、问题重述

题目给出一份日度需求记录，要求汇总样本量、总成本与平均成本，并输出一张包含指标、数值与单位的结果表。
题面给出的年度预算上限为 50000 元，所有金额单位为元。

## 二、模型假设

- 假设一：演示数据内部一致，不存在重复记录；脚本只读取一次，避免重复计数。
- 假设二：金额单位为元，不对通货膨胀或汇率做调整；题面未给出价格指数。
- 假设三：平均成本按总成本除以样本量计算并保留两位小数；该口径保证结果可由结果表复算。

## 三、符号说明

记样本量为 n，总成本为 C，平均成本为 c。三者的单位分别为条、元与元/条。

## 四、模型建立与求解

模型采用直接汇总口径。样本量由记录条数得到，总成本由各条记录金额求和得到，平均成本由总成本除以样本量得到。
记样本量为 $n$，总成本为 $C$，平均成本为 $c$，则汇总关系可写为 $c = C / n$。
该式只用于说明口径，不引入额外参数；结果保留两位小数。
求解脚本从运行目录的相对路径写入结果表，避免硬编码绝对路径，保证在不同机器上可复现。
脚本只依赖标准库，不引入数据处理框架，因而运行环境要求低、结果确定性强。
输出文件采用带 BOM 的 UTF-8 编码，便于在常见电子表格软件中直接打开而不出现中文乱码。
结果表包含指标、数值与单位三列，读者可以据单位自行核对量纲。

## 五、结果分析

结果表显示，样本量为 120 条，总成本为 12,345.67 元，平均成本为 102.88 元/条。
总成本低于题面给出的预算上限 50000 元，说明演示方案在预算约束内。
平均成本与总成本、样本量之间的关系可由结果表直接核对，正文不再重复计算。
从口径上看，平均成本是总成本除以样本量的结果，因此当样本量变化时，平均成本会随之变化；
在真实场景中还应区分固定成本与变动成本，避免用单一平均值掩盖结构性差异。
本文不对此展开，因为演示数据未提供成本构成字段。

| 指标 | 数值 | 单位 |
| --- | ---: | --- |
| 样本量 | 120 | 条 |
| 总成本 | 12,345.67 | 元 |
| 平均成本 | 102.88 | 元/条 |

## 六、模型评价

演示模型的优点是口径清晰、可复现、每个数字都能追溯到结果表。
局限在于数据为构造数据，不能用于真实业务决策；若用于实际场景，需要补充需求分布、提前期与缺货成本等信息。
此外，演示只覆盖单期汇总，没有考虑多期之间的库存结转与需求相关性；
这些因素会影响采购时点与安全库存，但不影响本文对流程闭环的验证目标。
在工程实现上，脚本将输入、计算与输出分离，后续替换数据源时无需改动论文引用路径。

## 七、结论

本文跑通了从题面解析、方案设计、代码求解、数据核验、论文撰写到一致性校验的完整链路。
样本量、总成本与平均成本三个指标均来自代码导出的结果表，可作为后续真实题目的模板。
流程的价值在于约束：代码未运行则不引用结果，数据未核验则不写论文，数字无来源则不得上屏。
后续接入真实题目时，只需替换题面、附件与求解脚本，状态机、闸门与校验器可以原样复用。
"""

PAPER_WEB = """---
runhead_left: DEMO · 流程演示
runhead_right: 日度需求汇总 · 网页稿
---

# 基于日度需求汇总的采购成本演示

::: abstract
**摘要.** 以日度需求记录为对象，汇总样本量、总成本与平均成本。样本量 **120 条**，总成本 **12,345.67 元**，平均成本 **102.88 元/条**。网页稿只复述已核验结果，完整推导见 paper.pdf。
:::

## 一、问题与口径

题目要求汇总样本量、总成本与平均成本，并输出指标表。年度预算上限为 50000 元，金额单位为元。

| 指标 | 数值 | 单位 |
| :--- | ---: | --- |
| 样本量 | 120 | 条 |
| 总成本 | 12,345.67 | 元 |
| 平均成本 | 102.88 | 元/条 |

表 1　演示结果汇总

## 二、结果说明

总成本低于题面给出的预算上限 50000 元。平均成本由总成本除以样本量得到，正文不重复计算。

## 三、结论

三个指标均来自代码导出的结果表，可逐项复核。本页为精简网页稿，完整内容以 paper.pdf 为准。
"""

PLAN = {
    "schema_version": "1.0",
    "problem_id": "DEMO",
    "global_approach": "以确定性汇总为主线，先建立指标口径，再由脚本导出结果表，最后按 trace 引用。",
    "questions": [
        {
            "id": "Q1",
            "model_type": "statistical",
            "method": "日度记录直接汇总，计算样本量、总成本与平均成本",
            "rationale": "题目只要求汇总与口径说明，直接汇总可避免不必要的模型假设。",
            "data_needs": ["日度需求记录"],
            "algorithm": "读取记录，按指标求和与计数，导出 CSV",
            "feasibility": {
                "data": "演示数据规模小，字段齐全",
                "compute": "纯标准库即可完成，耗时低于一秒",
                "time": "单脚本一次运行完成",
            },
            "risks": [
                {
                    "risk": "金额单位不一致",
                    "impact": "结果量纲错误",
                    "mitigation": "在结果表中显式列出单位并在核验单中检查",
                }
            ],
            "outputs": [
                {"path": "数据/演示结果.csv", "kind": "table", "description": "指标、数值与单位"}
            ],
            "paper_sections": ["四、模型建立与求解", "五、结果分析"],
        }
    ],
    "paper_outline": [
        {"section": "摘要", "purpose": "概括方法与主要结果", "evidence": ["数据/演示结果.csv"]},
        {"section": "一、问题重述", "purpose": "复述题目要求", "evidence": ["解析/problem_text.md"]},
        {"section": "二、模型假设", "purpose": "给出可辩护的假设", "evidence": ["解析/plan.json"]},
        {"section": "三、符号说明", "purpose": "统一符号", "evidence": ["解析/plan.json"]},
        {"section": "四、模型建立与求解", "purpose": "说明汇总口径", "evidence": ["数据/演示结果.csv"]},
        {"section": "五、结果分析", "purpose": "引用结果表并解释", "evidence": ["数据/演示结果.csv"]},
        {"section": "六、模型评价", "purpose": "说明优点与局限", "evidence": ["校验报告/validation.json"]},
        {"section": "七、结论", "purpose": "总结闭环", "evidence": ["论文/paper_trace.yaml"]},
    ],
    "decisions_pending": [],
}

PAPER_MANIFEST = {
    "schema_version": "1.0",
    "problem_id": "DEMO",
    "title": "基于日度需求汇总的采购成本演示",
    "sections": [
        {"id": "S1", "title": "摘要", "purpose": "概括方法与结果", "sources": ["数据/演示结果.csv"]},
        {"id": "S2", "title": "问题重述", "purpose": "复述题目要求", "sources": ["解析/problem_text.md"]},
        {"id": "S3", "title": "模型建立与求解", "purpose": "说明汇总口径", "sources": ["代码/演示求解.py"]},
        {"id": "S4", "title": "结果分析", "purpose": "引用结果表", "sources": ["数据/演示结果.csv"]},
    ],
    "figures": [],
    "tables": [
        {"id": "T1", "path": "数据/演示结果.csv", "caption": "指标汇总结果", "source": "代码/演示求解.py"}
    ],
    "claims": [
        {
            "id": "C001",
            "text": "总成本为 12,345.67 元",
            "value": 12345.67,
            "unit": "元",
            "channel": "derived",
            "source": "数据/演示结果.csv",
            "locator": "指标=总成本",
            "paper_anchor": "五、结果分析",
        },
        {
            "id": "C002",
            "text": "样本量为 120 条",
            "value": 120,
            "unit": "条",
            "channel": "derived",
            "source": "数据/演示结果.csv",
            "locator": "指标=样本量",
            "paper_anchor": "五、结果分析",
        },
        {
            "id": "C003",
            "text": "平均成本为 102.88 元/条",
            "value": 102.88,
            "unit": "元/条",
            "channel": "derived",
            "source": "数据/演示结果.csv",
            "locator": "指标=平均成本",
            "paper_anchor": "五、结果分析",
        },
    ],
    "number_audit": {"total_numbers": 0, "traceable": 0, "issues": 0},
}


def _spec() -> dict:
    return {
        "schema_version": "1.0",
        "problem_id": "DEMO",
        "title": "流程演示",
        "background": "用于验证六步流程与数字溯源的最小题目。",
        "questions": [
            {
                "id": "Q1",
                "title": "汇总指标",
                "statement": "根据日度需求记录，汇总样本量、总成本与平均成本，并说明计算口径。",
                "source": "演示题面 问题 1",
                "objective": "输出指标汇总表",
                "constraints": ["预算上限 50000 元", "金额单位为元"],
                "required_outputs": ["指标汇总表"],
            }
        ],
        "constants": [
            {"name": "年度预算上限", "value": 50000, "unit": "元", "source": "演示题面 已知条件"}
        ],
        "assumptions": [
            {"id": "A1", "text": "演示数据内部一致，不存在重复记录", "rationale": "题面说明数据为演示用途"},
            {"id": "A2", "text": "金额单位为元，不做汇率调整", "rationale": "题面明确金额单位"},
        ],
        "symbols": [
            {"symbol": "n", "meaning": "样本量", "unit": "条"},
            {"symbol": "C", "meaning": "总成本", "unit": "元"},
            {"symbol": "c", "meaning": "平均成本", "unit": "元/条"},
        ],
        "attachments": [],
        "deliverables": ["指标汇总表", "论文"],
    }


def _write(path: Path, content: str) -> None:
    atomic_write_text(path, content)


def _approve_if_open(orch: Orchestrator, approve_gates: bool) -> dict | None:
    if not approve_gates:
        return None
    gat = orch.require_state().open_gate_number()
    if gat is not None:
        return orch.decide_gate(gat, approve=True, note="mock 自动批准", decided_by="mock")
    return None


def run_mock(
    run_dir: str | Path,
    *,
    problem_id: str = "DEMO",
    title: str = "流程演示",
    approve_gates: bool = False,
    mode: str = "mock",
) -> dict:
    orch = Orchestrator(run_dir, allow_exec=False)
    if not orch.state_path.exists():
        orch.init_run(problem_id, title=title, mode=mode)
    else:
        orch.load()
    state = orch.require_state()
    if state.data.get("status") == "completed":
        return {"ok": True, "message": "运行已完成", "status": orch.status()}

    parse_dir = orch.run_dir / "解析"
    if state.data.get("current_step") == "parse" and state.step("parse")["status"] in ("pending", "failed"):
        _write(parse_dir / "problem_text.md", PROBLEM_TEXT)
        atomic_write_json(parse_dir / "problem_spec.json", _spec())
        result = orch.commit("parse")
        if not result.get("ok"):
            return {"ok": False, "message": result.get("message", "parse 未通过"), "result": result, "status": orch.status()}
        _approve_if_open(orch, approve_gates)
        if orch.require_state().open_gate_number() is not None:
            return {"ok": True, "message": "已停在闸门 1；使用 --approve-gates 继续", "status": orch.status()}

    if orch.require_state().data.get("current_step") == "plan":
        atomic_write_json(parse_dir / "plan.json", PLAN)
        _write(parse_dir / "step2_思路与可行性.md", "# 思路与可行性\n\n" + PLAN["global_approach"] + "\n\n" +
               "\n".join(f"- {q['id']}：{q['method']}；可行性：{q['feasibility']['data']}" for q in PLAN["questions"]) + "\n")
        result = orch.commit("plan")
        if not result.get("ok"):
            return {"ok": False, "message": result.get("message", "plan 未通过"), "result": result, "status": orch.status()}
        _approve_if_open(orch, approve_gates)
        if orch.require_state().open_gate_number() is not None:
            return {"ok": True, "message": "已停在闸门 2；使用 --approve-gates 继续", "status": orch.status()}

    if orch.require_state().data.get("current_step") == "build":
        code_dir = orch.run_dir / "代码"
        _write(code_dir / "演示求解.py", DEMO_SCRIPT)
        result = orch.commit("build", allow_exec=True)
        if not result.get("ok"):
            return {"ok": False, "message": result.get("message", "build 未通过"), "result": result, "status": orch.status()}

    if orch.require_state().data.get("current_step") == "verify":
        validation = {
            "schema_version": "1.0",
            "problem_id": problem_id,
            "generated_at": now_iso(),
            "status": "pass",
            "checks": [
                {"id": "V1", "name": "指标量纲", "category": "dimension", "status": "pass", "detail": "金额单位为元，样本量单位为条"},
                {"id": "V2", "name": "加总一致性", "category": "recompute", "status": "pass", "detail": "总成本等于各记录金额之和"},
                {"id": "V3", "name": "结果完整性", "category": "completeness", "status": "pass", "detail": "三个指标均已导出"},
            ],
            "summary": {"pass": 3, "warn": 0, "fail": 0, "waived": 0},
            "artifacts_checked": ["数据/演示结果.csv"],
        }
        atomic_write_json(orch.run_dir / "校验报告" / "validation.json", validation)
        _write(orch.run_dir / "校验报告" / "data_verification.md", """# 代码数据核验单

## 核验项

1. 量纲：结果表列出指标、数值与单位，金额单位为元，样本量单位为条。
2. 加总一致性：总成本 12345.67 元等于各记录金额之和；平均成本 102.88 元/条等于总成本除以样本量并保留两位小数。
3. 边界：样本量大于零，金额非负，总成本低于题面预算上限 50000 元。
4. 完整性：论文所需的指标汇总表已由脚本导出，文件非空。

## 结论

全部核验项通过，无异常项，结果表可被论文引用。
""")
        result = orch.commit("verify")
        if not result.get("ok"):
            return {"ok": False, "message": result.get("message", "verify 未通过"), "result": result, "status": orch.status()}
        _approve_if_open(orch, approve_gates)
        if orch.require_state().open_gate_number() is not None:
            return {"ok": True, "message": "已停在闸门 3；使用 --approve-gates 继续", "status": orch.status()}

    if orch.require_state().data.get("current_step") == "paper":
        _write(orch.run_dir / "论文" / "paper.md", PAPER)
        _write(orch.run_dir / "论文" / "paper_web.md", PAPER_WEB)
        if yaml is None:
            return {"ok": False, "message": "缺少 PyYAML，无法写入 paper_trace.yaml", "status": orch.status()}
        trace = {"schema_version": "1.0", "problem_id": problem_id, "claims": [
            {
                "id": "C001", "text": "总成本为 12,345.67 元", "value": 12345.67, "unit": "元",
                "channel": "derived", "source": "数据/演示结果.csv", "locator": "指标=总成本", "paper_anchor": "五、结果分析",
            },
            {
                "id": "C002", "text": "样本量为 120 条", "value": 120, "unit": "条",
                "channel": "derived", "source": "数据/演示结果.csv", "locator": "指标=样本量", "paper_anchor": "五、结果分析",
            },
            {
                "id": "C003", "text": "平均成本为 102.88 元/条", "value": 102.88, "unit": "元/条",
                "channel": "derived", "source": "数据/演示结果.csv", "locator": "指标=平均成本", "paper_anchor": "五、结果分析",
            },
        ]}
        _write(orch.run_dir / "论文" / "paper_trace.yaml", yaml.safe_dump(trace, allow_unicode=True, sort_keys=False))
        atomic_write_json(orch.run_dir / "论文" / "paper_manifest.json", PAPER_MANIFEST)
        result = orch.commit("paper")
        if not result.get("ok"):
            return {"ok": False, "message": result.get("message", "paper 未通过"), "result": result, "status": orch.status()}
        _approve_if_open(orch, approve_gates)
        if orch.require_state().open_gate_number() is not None:
            return {"ok": True, "message": "已停在闸门 4；使用 --approve-gates 继续", "status": orch.status()}

    if orch.require_state().data.get("current_step") == "audit":
        result = orch.commit("audit")
        if not result.get("ok"):
            return {"ok": False, "message": result.get("message", "audit 未通过"), "result": result, "status": orch.status()}
        _approve_if_open(orch, approve_gates)
        if orch.require_state().open_gate_number() is not None:
            return {"ok": True, "message": "已停在闸门 5；存在待修正项，需要人工裁定", "status": orch.status()}

    if orch.require_state().data.get("status") == "completed":
        try:
            export = orch.export_paper("html")
        except Exception as exc:
            export = {"error": str(exc)}
        return {"ok": True, "message": "Mock 全流程完成。", "export": export, "status": orch.status()}
    return {"ok": True, "message": "Mock 已推进到当前步骤。", "status": orch.status()}
