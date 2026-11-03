# -*- coding: utf-8 -*-
"""检查 S5a 初稿框架：draft_spec.json 字段与 paper_outline_v1.0.md 是否满足最低完成标准。

用法：
    python check_outline.py --spec paper/draft_spec.json --outline paper/paper_outline_v1.0.md \
        [--out qa/qa_paper_outline_format.json]

检查：
    O1 draft_spec.json 可解析，含 case_id/paper_revision/title_working/delivery_scope/sections
    O2 sections 覆盖论文骨架且每节有 purpose + ≥2 条可勾选 min_standard
    O3 question_map 覆盖各问并登记 deliverables
    O4 planned_figures/tables 有 id/title/type/source/text_anchor；type 限 schematic|result
    O5 paper_outline_v1.0.md 存在、非空，并出现各节标题
    O6 missing_inputs/risks 为数组，缺结果项如实登记

退出码：0 无 FAIL（可有 WARN）；1 存在 FAIL。
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List

REQUIRED = [
    ("摘要", r"摘要"),
    ("问题重述", r"问题重述"),
    ("问题分析", r"问题分析"),
    ("模型假设", r"模型假设"),
    ("符号说明", r"符号说明"),
    ("模型建立与求解", r"模型(的)?建立与求解|模型建立"),
    ("模型检验", r"模型检验|灵敏度"),
    ("模型评价", r"模型评价|评价与改进"),
    ("参考文献", r"参考文献"),
]


def _fix_stdout() -> None:
    for stream in (sys.stdout, sys.stderr):
        if stream and hasattr(stream, "reconfigure"):
            try:
                stream.reconfigure(encoding="utf-8", errors="replace")
            except Exception:  # noqa: BLE001
                pass


def _item(cid: str, status: str, detail: str, severity: str = "P0") -> Dict[str, str]:
    return {"id": cid, "status": status, "severity": severity, "detail": detail}


def check(spec_path: Path, outline_path: Path) -> List[Dict[str, str]]:
    results: List[Dict[str, str]] = []
    try:
        spec = json.loads(spec_path.read_text(encoding="utf-8"))
    except Exception as exc:  # noqa: BLE001
        return [_item("O1-draft_spec", "FAIL", f"JSON 解析失败：{exc}")]

    required = ["case_id", "paper_revision", "title_working", "delivery_scope", "sections"]
    missing = [k for k in required if k not in spec]
    if missing:
        results.append(_item("O1-draft_spec", "FAIL", "缺字段：" + "、".join(missing)))
        return results
    results.append(_item("O1-draft_spec", "PASS", "必需顶层字段齐全"))

    sections = spec.get("sections") or []
    if not isinstance(sections, list) or not sections:
        results.append(_item("O2-sections", "FAIL", "sections 为空"))
    else:
        titles = [str(s.get("title") or "") for s in sections if isinstance(s, dict)]
        missing_sec = []
        for label, pattern in REQUIRED:
            if not any(re.search(pattern, t) for t in titles):
                missing_sec.append(label)
        issues = []
        for s in sections:
            if not isinstance(s, dict):
                continue
            title = str(s.get("title") or "?")
            purpose = str(s.get("purpose") or "").strip()
            std = s.get("min_standard")
            if not purpose:
                issues.append(f"{title}: 缺 purpose")
            if not isinstance(std, list) or len([x for x in std if str(x).strip()]) < 2:
                issues.append(f"{title}: min_standard 少于 2 条")
            wb = s.get("word_budget")
            if not isinstance(wb, (int, float)) or wb <= 0:
                issues.append(f"{title}: word_budget 非正数")
        if missing_sec:
            issues.append("缺章节：" + "、".join(missing_sec))
        if issues:
            results.append(_item("O2-sections", "FAIL", "；".join(issues)))
        else:
            results.append(_item("O2-sections", "PASS", f"{len(sections)} 节，骨架齐全，每节有 purpose 和 ≥2 条最低标准"))

    qmap = spec.get("question_map") or []
    if not isinstance(qmap, list) or not qmap:
        results.append(_item("O3-question_map", "FAIL", "question_map 为空"))
    else:
        qissues = []
        for q in qmap:
            if not isinstance(q, dict):
                qissues.append("question_map 项不是对象")
                continue
            qid = str(q.get("question_id") or "?")
            if not str(q.get("section") or "").strip():
                qissues.append(f"{qid}: 缺 section")
            deliverables = q.get("deliverables")
            if not isinstance(deliverables, list) or not deliverables:
                qissues.append(f"{qid}: 缺 deliverables")
        if qissues:
            results.append(_item("O3-question_map", "FAIL", "；".join(qissues)))
        else:
            results.append(_item("O3-question_map", "PASS", f"{len(qmap)} 个问题均有 section 与 deliverables"))

    plan_issues = []
    plans = []
    for key in ("planned_figures", "planned_tables"):
        plans.extend((key, item) for item in (spec.get(key) or []))
    for s in sections:
        if not isinstance(s, dict):
            continue
        for key in ("planned_figures", "planned_tables"):
            plans.extend((f"{s.get('title') or '?'}.{key}", item) for item in (s.get(key) or []))
    for scope, item in plans:
        if not isinstance(item, dict):
            plan_issues.append(f"{scope} 项不是对象")
            continue
        pid = str(item.get("id") or "?")
        if not str(item.get("title") or "").strip():
            plan_issues.append(f"{pid}: 缺 title")
        if str(item.get("type") or "") not in ("schematic", "result"):
            plan_issues.append(f"{pid}: type 应为 schematic|result")
        if not str(item.get("source") or "").strip():
            plan_issues.append(f"{pid}: 缺 source")
        if not str(item.get("text_anchor") or "").strip():
            plan_issues.append(f"{pid}: 缺 text_anchor")
    if plan_issues:
        results.append(_item("O4-图表计划", "FAIL", "；".join(plan_issues)))
    else:
        results.append(_item("O4-图表计划", "PASS", f"{len(plans)} 个图表计划字段齐全"))

    if not outline_path.is_file():
        results.append(_item("O5-outline", "FAIL", f"outline 不存在：{outline_path}"))
    else:
        text = outline_path.read_text(encoding="utf-8", errors="replace")
        hits = [label for label, pattern in REQUIRED if not re.search(pattern, text)]
        if len(text.strip()) < 1000:
            results.append(_item("O5-outline", "FAIL", f"outline 过短（{len(text)} 字符）"))
        elif hits:
            results.append(_item("O5-outline", "FAIL", "outline 未出现章节：" + "、".join(hits)))
        else:
            results.append(_item("O5-outline", "PASS", f"outline {len(text)} 字符，章节齐全"))

    arrays = []
    for key in ("missing_inputs", "risks"):
        if not isinstance(spec.get(key), list):
            arrays.append(f"{key} 不是数组")
    if arrays:
        results.append(_item("O6-缺项风险", "FAIL", "；".join(arrays)))
    else:
        results.append(_item("O6-缺项风险", "PASS",
                             f"missing_inputs={len(spec.get('missing_inputs') or [])}，risks={len(spec.get('risks') or [])}"))
    return results


def main() -> int:
    _fix_stdout()
    parser = argparse.ArgumentParser(description="Check S5a draft framework")
    parser.add_argument("--spec", required=True)
    parser.add_argument("--outline", required=True)
    parser.add_argument("--out", default=None)
    args = parser.parse_args()
    spec_path = Path(args.spec)
    if not spec_path.is_file():
        raise SystemExit(f"draft_spec.json 不存在：{spec_path}")
    results = check(spec_path, Path(args.outline))
    failures = [r for r in results if r["status"] == "FAIL"]
    warns = [r for r in results if r["status"] == "WARN"]
    for r in results:
        print(f"[{r['status']}] {r['id']}: {r['detail']}")
    print(f"\n汇总：{len(results)-len(failures)-len(warns)} 项通过，{len(failures)} 项失败，{len(warns)} 项警告")
    payload = {
        "checked_at": datetime.now().astimezone().isoformat(timespec="seconds"),
        "spec": str(spec_path),
        "outline": args.outline,
        "checks": results,
        "summary": {"pass": len(results) - len(failures) - len(warns),
                    "fail": len(failures), "warn": len(warns)},
    }
    out = Path(args.out) if args.out else spec_path.parent.parent / "qa" / "qa_paper_outline_format.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"报告：{out.resolve()}")
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())