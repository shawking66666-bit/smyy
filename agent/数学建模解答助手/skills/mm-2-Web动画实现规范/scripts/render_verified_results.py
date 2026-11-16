"""Build a self-contained animation from the current, independently reviewed S4 claims."""

import argparse
from decimal import Decimal, DecimalException
from pathlib import Path
import sys

_SCRIPTS = Path(__file__).resolve().parent
sys.path.insert(0, str(_SCRIPTS / "modules"))
sys.path.insert(0, str(_SCRIPTS.parents[1] / "mm-4-用户回传确定性核验" / "scripts"))

from deck_enricher import chinese_number
from puzzle_render import PROTOCOL, bundle, digest, json_text, render_page
from return_evidence import load_verified_return, resolved_s4_review


RESULT_NAME = "核验结果动画.html"
MANIFEST_NAME = "_result_animation_manifest.json"
CLAIMS_PER_ACT = 6


def verified_claims(problem, ledger):
    by_question = {task["question_id"]: [] for task in problem["tasks"]}
    seen = set()
    for entry in ledger["claims"]:
        claim_id = entry["claim_id"]
        if not isinstance(claim_id, str) or not claim_id.strip() or claim_id in seen:
            raise ValueError(f"指标编号无效或重复：{claim_id!r}")
        seen.add(claim_id)
        if entry["status"] != "PASS":
            continue
        if entry.get("evidence_level") == "user_reported_unverified":
            raise ValueError(f"{claim_id} 核验状态与证据等级冲突")
        value = Decimal(str(entry["value"]))
        unit, basis = entry["unit"], entry["time_basis"]
        if not value.is_finite() or any(not isinstance(v, str) or not v.strip() for v in (unit, basis)):
            raise ValueError(f"{claim_id} 缺少有限数值、单位或统计范围")
        label = entry.get("label") or claim_id
        by_question[entry["question_id"]].append([claim_id, str(label), str(value), unit, basis])
    if not any(by_question.values()):
        raise ValueError("当前 S4 台账没有通过核验的可展示指标")
    return by_question


def result_act(act_id, title, records, source, steps, link=None):
    spec = {
        "canvas": "result-ledger",
        "slots": {
            "head": {"type": "text.heading", "title": title},
            "records": records,
            "source": {"type": "text.source", "text": source},
        },
    }
    if link:
        spec["link"] = link
    return {"id": act_id, "title": title, "spec": spec, "script": steps}


def build_acts(by_question, source):
    overview = []
    details = []
    for i, (qid, claims) in enumerate(by_question.items(), 1):
        question = f"问题{chinese_number(i)}"
        overview.append([question, f"{len(claims)} 项" if claims else "暂无核验标量"])
        for start in range(0, len(claims), CLAIMS_PER_ACT):
            batch = claims[start:start + CLAIMS_PER_ACT]
            page = start // CLAIMS_PER_ACT + 1
            title = f"{question}结果" if len(claims) <= CLAIMS_PER_ACT else f"{question}结果 · 第 {page} 页"
            table = {"type": "text.table", "head": ["指标", "数值", "单位", "统计范围"],
                     "rows": [{"key": "claim:" + row[0], "cells": row[1:]} for row in batch],
                     "active_from": "cond"}
            steps, options = [], []
            for row_number, (claim_id, label, value, unit, basis) in enumerate(batch, 1):
                steps.append({"value": row_number, "focus": "records",
                              "caption": f"{label}为 {value}{'' if unit == '1' else ' ' + unit}。统计范围为 {basis}。"})
                options.append({"value": row_number, "label": str(row_number), "result": {"claim_id": claim_id}})
            table["active_map"] = {option["value"]: "claim:" + option["result"]["claim_id"] for option in options}
            details.append(result_act(f"{qid}-{page}", title, table, source, steps,
                                      {"id": "claim", "label": "阅读条目", "ui": len(batch) > 1, "options": options}))
    summary = []
    for start in range(0, len(overview), CLAIMS_PER_ACT):
        page = start // CLAIMS_PER_ACT + 1
        title = "核验结果总览" if len(overview) <= CLAIMS_PER_ACT else f"核验结果总览 · 第 {page} 页"
        table = {"type": "text.table", "head": ["问题", "已核验指标"], "rows": overview[start:start + CLAIMS_PER_ACT]}
        summary.append(result_act(f"global-{page}", title, table, source,
                                  [{"focus": "records", "caption": "按问题查看本次核验登记的指标、单位和统计范围。"}]))
    return [*summary, *details]


def render(args):
    problem, returned, qa, ledger, hashes = load_verified_return(
        args.problem_contract, args.return_check, args.return_qa, args.claims)
    hashes["expected_outputs"] = digest(args.expected_outputs)
    if returned.get("expected_outputs_sha256") != hashes["expected_outputs"]:
        raise ValueError("S4 核验报告与当前输出契约版本不同")
    reviews = {entry["item"]: entry for entry in qa.get("p0_reviews", [])}
    for check in returned["p0"]["checks"]:
        if (check["status"] == "NEEDS_REVIEW" and check.get("phase") == "S4"
                and resolved_s4_review(reviews.get(check["item"], {})) is None):
            raise ValueError(f"S4 人工复核未结清：{check['item']}")

    by_question = verified_claims(problem, ledger)
    acts = build_acts(by_question, f"来源为 S4 核验结果台账 · 代码版本 {returned['code_revision']}")
    imports, css, assets = bundle()
    title = f"{args.title} · 核验结果动画" if args.title else "核验结果动画"
    html = render_page(title, acts, imports, css, brand_note="赛题结果动画")
    args.out_dir.mkdir(parents=True, exist_ok=True)
    output = args.out_dir / RESULT_NAME
    output.write_text(html, encoding="utf-8")
    manifest = {
        "protocol": PROTOCOL,
        "case_id": problem["case_id"],
        "code_revision": returned["code_revision"],
        "input_sha256": hashes,
        "renderer_assets_sha256": assets,
        "question_claims": {qid: [row[0] for row in rows] for qid, rows in by_question.items()},
        "output_sha256": {RESULT_NAME: digest(output)},
    }
    (args.out_dir / MANIFEST_NAME).write_text(json_text(manifest) + "\n", encoding="utf-8")
    return output


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for flag in ("problem-contract", "expected-outputs", "return-check", "return-qa", "claims", "out-dir"):
        parser.add_argument("--" + flag, required=True, type=Path)
    parser.add_argument("--title")
    args = parser.parse_args()
    try:
        output = render(args)
    except (OSError, ValueError, TypeError, KeyError, AttributeError, DecimalException) as exc:
        print(f"结果动画生成失败：{exc}", file=sys.stderr)
        return 1
    print(f"已生成结果动画：{output}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
