# -*- coding: utf-8 -*-
"""检查 S5a 初稿框架：draft_spec.json 字段与 paper_outline_v1.0.md 是否满足最低完成标准。

用法：
    python check_outline.py --spec paper/draft_spec.json --outline paper/paper_outline_v1.0.md \
        [--out qa/qa_paper_outline_format.json]

检查：
    O1 draft_spec.json 可解析，含 case_id/paper_revision/title_working/delivery_scope/sections/references_mode/reference_keywords
    O2 sections 覆盖论文骨架且每节有 purpose + ≥2 条可勾选 min_standard
    O3 question_map 覆盖各问并登记 deliverables
    O4 planned_figures/tables 有 id/title/type/source/text_anchor；type 限 schematic|result
    O5 paper_outline_v1.0.md 存在、非空，并出现各节标题
    O6 missing_inputs/risks 为数组，缺结果项如实登记
    O7 计划图 ≥ 问题数 + 1，且每问有图或 figure_exception_reason
    O8 outline ≤10000 中文字符（>12000 或 ≥3 段长正文 FAIL），不是完整论文
    O9 structure_variant 合法（problem_chapters|unified|per_question），question_template 合法，subsections 覆盖模板
    O10 问题重述 1.1 问题背景 + 三选一；无附件盘点/清单
    O11 problem_chapters 每问一个「问题X」章且章内覆盖模型建立/模型求解/结果分析；unified 只有一个模型总章、问题为 5.x 小节；per_question 每问一个模型章且无空总章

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
    ("模型建立与求解", r"模型(的)?建立"),
    ("模型检验", r"模型检验|灵敏度"),
    ("模型评价", r"模型评价|模型的评价|评价.*改进|评价.*推广"),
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


def check(spec_path: Path, outline_path: Path, draft: bool = False) -> List[Dict[str, str]]:
    results: List[Dict[str, str]] = []
    try:
        spec = json.loads(spec_path.read_text(encoding="utf-8"))
    except Exception as exc:  # noqa: BLE001
        return [_item("O1-draft_spec", "FAIL", f"JSON 解析失败：{exc}")]

    required = ["case_id", "paper_revision", "title_working", "delivery_scope", "sections",
                "references_mode", "reference_keywords"]
    missing = [k for k in required if k not in spec]
    if missing:
        results.append(_item("O1-draft_spec", "FAIL", "缺字段：" + "、".join(missing)))
        return results
    results.append(_item("O1-draft_spec", "PASS", "必需顶层字段齐全"))

    ref_mode = str(spec.get("references_mode") or "").strip().lower()
    if ref_mode not in ("verified_auto", "empty", "user_fill", "user_provided"):
        results.append(_item("O1-draft_spec", "FAIL",
                             "references_mode 必须是 verified_auto、empty、user_fill 或 user_provided"))
    kws = spec.get("reference_keywords")
    if not isinstance(kws, list):
        results.append(_item("O1-draft_spec", "FAIL", "reference_keywords 必须是数组"))
    elif ref_mode == "empty" and kws:
        results.append(_item("O1-draft_spec", "FAIL", "文献留空时 reference_keywords 必须为空数组"))
    elif ref_mode in ("verified_auto", "user_fill") and not [k for k in kws if str(k).strip()]:
        results.append(_item("O1-draft_spec", "WARN",
                             f"references_mode={ref_mode} 但未给检索关键词", severity="P1"))

    required_sections = REQUIRED[:-1] if draft else REQUIRED
    final_section = re.compile(r"^(?:[一二三四五六七八九十百]+、\s*)?(?:承\s*诺\s*书|编号专用页|参考文献|附录)")
    sections = spec.get("sections") or []
    if not isinstance(sections, list) or not sections:
        results.append(_item("O2-sections", "FAIL", "sections 为空"))
    else:
        titles = [str(s.get("title") or "") for s in sections if isinstance(s, dict)]
        if spec.get("structure_variant") == "problem_chapters":
            titles += [str(sub) for q in spec.get("question_map", [])
                       for sub in q.get("subsections", [])]
        missing_sec = []
        for label, pattern in required_sections:
            if not any(re.search(pattern, t) for t in titles):
                missing_sec.append(label)
        issues = []
        if draft and any(final_section.match(title.strip()) for title in titles):
            issues.append("初稿不包含承诺书、编号专用页、参考文献或附录章节")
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
        hits = [label for label, pattern in required_sections if not re.search(pattern, text)]
        draft_headings = re.findall(r"^\s*#{1,6}\s+(.+)$", text, re.M) if draft else []
        if len(text.strip()) < 1000:
            results.append(_item("O5-outline", "FAIL", f"outline 过短（{len(text)} 字符）"))
        elif hits:
            results.append(_item("O5-outline", "FAIL", "outline 未出现章节：" + "、".join(hits)))
        elif any(final_section.match(title) for title in draft_headings):
            results.append(_item("O5-outline", "FAIL", "outline 出现仅正式论文使用的章节"))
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

    # O7 图数计划：总体图 + 每问至少一张解释图
    qmap = spec.get("question_map") if isinstance(spec.get("question_map"), list) else []
    qcount = len(qmap)
    section_of = {str(s.get("title") or ""): s for s in sections if isinstance(s, dict)}
    per_question_missing = []
    for q in qmap:
        if not isinstance(q, dict):
            continue
        qid = str(q.get("question_id") or "?")
        sec_key = str(q.get("section") or "")
        sec = next((s for t, s in section_of.items() if sec_key and sec_key in t), None)
        figs = [x for x in (sec or {}).get("planned_figures") or [] if isinstance(x, dict)]
        exc = str((sec or {}).get("figure_exception_reason") or "").strip()
        if not figs and not exc:
            per_question_missing.append(qid)
    total_figs = len([x for x in spec.get("planned_figures") or [] if isinstance(x, dict)])
    total_figs += sum(len([x for x in s.get("planned_figures") or [] if isinstance(x, dict)])
                      for s in sections if isinstance(s, dict))
    min_figs = qcount + 1 if qcount else 1
    top_exc = str(spec.get("figure_exception_reason") or "").strip()
    section_exc = any(str(s.get("figure_exception_reason") or "").strip()
                      for s in sections if isinstance(s, dict))
    if spec.get('writing_profile') == 'evidence_depth_v1':
        results.append(_item('O7-图数计划', 'PASS', '图按解释和交付需要规划，不设统一数量；逐问深度另行核验'))
    elif per_question_missing:
        results.append(_item("O7-图数计划", "FAIL",
                             "以下问题没有解释图计划且未写 figure_exception_reason：" + "、".join(per_question_missing)))
    elif total_figs < min_figs and not (top_exc or section_exc):
        results.append(_item("O7-图数计划", "FAIL",
                             f"计划图 {total_figs} 张 < 问题数 {qcount} + 1；至少规划总体图 + 每问一张"))
    elif total_figs < min_figs:
        results.append(_item("O7-图数计划", "WARN",
                             f"计划图 {total_figs} 张 < 问题数 {qcount} + 1，已登记例外", severity="P1"))
    else:
        results.append(_item("O7-图数计划", "PASS", f"{total_figs} 张计划图 ≥ 问题数 {qcount} + 1"))

    # O8 初稿框架长度：不是完整论文
    if not outline_path.is_file():
        results.append(_item("O8-框架长度", "FAIL", "outline 不存在"))
    else:
        outline_text = outline_path.read_text(encoding="utf-8", errors="replace")
        cn = len(re.findall(r"[一-鿿]", outline_text))
        long_paras = []
        in_code = False
        for ln in outline_text.splitlines():
            s = ln.strip()
            if s.startswith("```"):
                in_code = not in_code
                continue
            if in_code or not s or s.startswith("#") or s.startswith("-") or s.startswith("|") or s.startswith("!"):
                continue
            if len(s) > 300:
                long_paras.append(s[:40])
        issues = []
        if cn > 12000:
            issues.append(f"outline {cn} 个中文字符 > 12000")
        elif cn > 10000:
            issues.append(f"outline {cn} 个中文字符 > 10000（建议压缩）")
        if len(long_paras) >= 3:
            issues.append(f"出现 {len(long_paras)} 段超过 300 字的完整正文")
        if issues:
            status = "FAIL" if (cn > 12000 or len(long_paras) >= 3) else "WARN"
            results.append(_item("O8-框架长度", status, "；".join(issues), severity="P0" if status == "FAIL" else "P1"))
        else:
            results.append(_item("O8-框架长度", "PASS", f"{cn} 个中文字符，无明显完整正文段落"))

    # O9 框架变体
    variant = str(spec.get("structure_variant") or "").strip()
    if not variant:
        results.append(_item("O9-框架变体", "WARN", "未写 structure_variant，建议 problem_chapters（默认）|unified|per_question", severity="P1"))
    elif variant not in ("problem_chapters", "unified", "per_question"):
        results.append(_item("O9-框架变体", "FAIL", f"structure_variant={variant!r}，只允许 problem_chapters|unified|per_question"))
    else:
        results.append(_item("O9-框架变体", "PASS", f"structure_variant={variant}"))
    allowed_templates = {"optimization", "prediction", "evaluation", "simulation", "geometry"}
    bad_templates = [str(q.get("question_id") or "?") for q in qmap
                     if isinstance(q, dict) and q.get("question_template")
                     and str(q.get("question_template")) not in allowed_templates]
    if bad_templates:
        results.append(_item("O9b-问题模板", "FAIL", "question_template 非法：" + "、".join(bad_templates)))
    missing_subs = [str(q.get("question_id") or "?") for q in qmap
                    if isinstance(q, dict) and not isinstance(q.get("subsections"), list)]
    if missing_subs:
        results.append(_item("O9c-小节计划", "FAIL", "以下问题缺 subsections 数组：" + "、".join(missing_subs)))
    template_need = {
        "optimization": [(r"变量|决策", "变量/决策"), (r"目标", "目标"), (r"约束", "约束"), (r"求解|算法", "求解"), (r"结果", "结果")],
        "prediction": [(r"数据|特征", "数据/特征"), (r"模型", "模型"), (r"训练|估计|参数", "训练/估计"), (r"预测", "预测"), (r"误差|检验", "误差/检验")],
        "evaluation": [(r"指标", "指标"), (r"权重|评价", "权重/评价"), (r"结果", "结果"), (r"稳健|对比", "稳健/对比")],
        "simulation": [(r"场景|假设", "场景/假设"), (r"模型|仿真", "模型/仿真"), (r"算法|参数", "算法/参数"), (r"结果", "结果"), (r"验证|检验", "验证/检验")],
        "geometry": [(r"坐标|变量", "坐标/变量"), (r"公式|推导", "公式/推导"), (r"求解", "求解"), (r"结果", "结果")],
    }
    sub_issues = []
    for q in qmap:
        if not isinstance(q, dict):
            continue
        tpl = str(q.get("question_template") or "")
        subs = q.get("subsections")
        if tpl not in template_need or not isinstance(subs, list):
            continue
        joined = " ".join(str(x) for x in subs)
        missing = [label for pattern, label in template_need[tpl] if not re.search(pattern, joined)]
        if missing:
            sub_issues.append(f"{q.get('question_id') or '?'}({tpl}) 缺小节：" + "、".join(missing))
    if sub_issues:
        results.append(_item("O9d-模板小节", "WARN", "；".join(sub_issues), severity="P1"))
    else:
        results.append(_item("O9d-模板小节", "PASS", "各问 subsections 覆盖方法模板关键要素"))

    # O10 问题重述与附件盘点
    titles = [str(s.get("title") or "") for s in sections if isinstance(s, dict)]
    restate = [t for t in titles if "问题重述" in t]
    bg = [t for t in titles if "问题背景" in t]
    ps = [t for t in titles if re.search(r"问题提出|问题要求|需要解决的问题", t)]
    ps_both = [t for t in ps if "问题提出" in t] and [t for t in ps if "需要解决的问题" in t]
    attach = [t for t in titles if re.search(r"附件盘点|附件清单", t)]
    o10 = []
    if len(restate) != 1:
        o10.append(f"问题重述章应恰好 1 个，实际 {len(restate)} 个")
    if len(bg) != 1:
        o10.append(f"问题背景小节应恰好 1 个，实际 {len(bg)} 个")
    if len(ps) != 1:
        o10.append(f"问题提出/问题要求/需要解决的问题应三选一且恰好 1 个，实际 {len(ps)} 个")
    if ps_both:
        o10.append("同时出现问题提出和需要解决的问题")
    if attach:
        o10.append("出现附件盘点/清单：" + "、".join(attach))
    if o10:
        results.append(_item("O10-重述与附件", "FAIL", "；".join(o10)))
    else:
        results.append(_item("O10-重述与附件", "PASS", "问题重述 1.1/1.2 三选一，无附件盘点/清单"))

    # O11 结构变体一致性
    variant = str(spec.get("structure_variant") or "").strip()
    qpat = re.compile(r"问题\s*([一二三四五六七八九十0-9]+)")
    model_pat = re.compile(r"模型(的)?建立与求解|模型建立与求解")
    generic_model = [t for t in titles if model_pat.search(t) and not qpat.search(t)]
    per_q_chapters = [t for t in titles if qpat.search(t) and model_pat.search(t) and not re.match(r"^\d+(?:\.\d+)+", t)]
    problem_chapters = [t for t in titles
                        if qpat.search(t) and not model_pat.search(t)
                        and not re.match(r"^\d+(?:\.\d+)+", t)]
    o11 = []
    if variant == "unified":
        if len(generic_model) != 1:
            o11.append(f"unified 应有且仅有 1 个「模型的建立与求解」总章，实际 {len(generic_model)} 个")
        if per_q_chapters:
            o11.append("unified 不应出现每问独立模型章：" + "、".join(per_q_chapters[:4]))
        for q in qmap:
            if not isinstance(q, dict):
                continue
            sec_key = str(q.get("section") or "")
            sec = next((t for t in titles if sec_key and sec_key in t), "")
            if not sec:
                o11.append(f"{q.get('question_id') or '?'} 的 section {sec_key!r} 未出现在 sections 标题中")
            elif not re.match(r"^\d+(?:\.\d+)+", sec):
                o11.append(f"unified 的 {q.get('question_id') or '?'} 应为 5.x 小节，实际标题 {sec!r}")
    elif variant == "per_question":
        if generic_model:
            o11.append("per_question 不应保留空的「模型的建立与求解」总章：" + "、".join(generic_model))
        if len(per_q_chapters) < qcount:
            o11.append(f"per_question 每问模型章 {len(per_q_chapters)} 个 < 问题数 {qcount}")
        for q in qmap:
            if not isinstance(q, dict):
                continue
            qid = str(q.get("question_id") or "?")
            sec_key = str(q.get("section") or "")
            sec = next((t for t in titles if sec_key and sec_key in t), "")
            if not sec:
                o11.append(f"{qid} 的 section {sec_key!r} 未出现在 sections 标题中")
            elif not (qpat.search(sec) and model_pat.search(sec)):
                o11.append(f"per_question 的 {qid} 标题应含问题编号和“模型的建立与求解”：{sec!r}")
    elif variant == "problem_chapters":
        if generic_model:
            o11.append("problem_chapters 不应保留「模型的建立与求解」总章：" + "、".join(generic_model))
        if per_q_chapters:
            o11.append("problem_chapters 的问题章标题应为“X、问题N”，不要写成“问题N模型的建立与求解”")
        if len(problem_chapters) < qcount:
            o11.append(f"problem_chapters 每问章 {len(problem_chapters)} 个 < 问题数 {qcount}")
        for q in qmap:
            if not isinstance(q, dict):
                continue
            qid = str(q.get("question_id") or "?")
            sec_key = str(q.get("section") or "")
            sec = next((t for t in titles if sec_key and sec_key in t), "")
            if not sec:
                o11.append(f"{qid} 的 section {sec_key!r} 未出现在 sections 标题中")
                continue
            if not qpat.search(sec) or model_pat.search(sec):
                o11.append(f"problem_chapters 的 {qid} 章标题应为“X、问题N”：{sec!r}")
            if not re.match(r"^[一二三四五六七八九十]+、", sec):
                o11.append(f"problem_chapters 的 {qid} 章标题应以中文序号开头：{sec!r}")
            subs = q.get("subsections")
            joined = " ".join(str(x) for x in subs) if isinstance(subs, list) else ""
            for label, pat in (("模型建立", r"模型(?:的)?建立"), ("模型求解", r"模型求解"),
                               ("结果分析", r"结果分析|结果与")):
                if not re.search(pat, joined):
                    o11.append(f"{qid} 的 subsections 缺“{label}”")
    if variant in ("problem_chapters", "unified", "per_question"):
        if o11:
            results.append(_item("O11-结构一致性", "FAIL", "；".join(o11)))
        else:
            results.append(_item("O11-结构一致性", "PASS", f"{variant} 变体与章节/问题映射一致"))
    else:
        results.append(_item("O11-结构一致性", "NOT_TESTED", "structure_variant 缺失或非法，未检查", severity="P1"))
    return results


def main() -> int:
    _fix_stdout()
    parser = argparse.ArgumentParser(description="Check S5a draft framework")
    parser.add_argument("--spec", required=True)
    parser.add_argument("--outline", required=True)
    parser.add_argument("--out", default=None)
    parser.add_argument("--draft", action="store_true", help="校验国赛论文初稿，排除正式论文专有章节")
    args = parser.parse_args()
    spec_path = Path(args.spec)
    if not spec_path.is_file():
        raise SystemExit(f"draft_spec.json 不存在：{spec_path}")
    results = check(spec_path, Path(args.outline), draft=args.draft)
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
