# -*- coding: utf-8 -*-
"""对标准化论文 Markdown 做结构与图文对应检查（确定性，不调用 LLM）。

用法：
    python check_paper_format.py --markdown paper/paper_v1.0.md [--base-dir paper] \
        [--docx paper/paper_v1.0.docx] [--out qa/qa_paper_format.json]

检查：
    C1 必需章节齐全且顺序正确（摘要/关键词/问题重述/问题分析/模型假设/符号说明/
       模型建立与求解/模型检验/模型评价/参考文献）
    C2 摘要长度 650–800（硬上限 820）且有关键词
    C3 图有编号、图题、文件存在，并在图前被正文引用；编号连续
    C4 表有编号、表题、管道表非空，并在表前被正文引用；编号连续
    C5 公式有编号且编号唯一
    C6 参考文献编号连续；user_provided 至少一条，旧版未指定口径时沿用三条
    C7 无 case_id/TODO/【待填】/占位/会话路径等过程元信息
    C8 每个章至少 2 个有效段落（不含标题/图表题注）
    C9 DOCX 存在且非空（若提供 --docx）
    C10 无 Markdown bullet；同一节不混用（1）与 1.
    C11 问题重述 = 1.1 问题背景 + 问题提出/问题要求/需要解决的问题三选一
    C12 无附件盘点/附件清单章节
    C13 图后有引用与 ≥40 字解释
    C14 表后有引用与 ≥40 字解释
    C15 图数 ≥ 问题数 + 1（或 supporting_files.json 登记例外）
    C16 DOCX 版式检查（摘要一页、第 2 页从问题重述开始）
    C17 结构变体：problem_chapters 每问独立问题章，或兼容 unified/per_question，不混用
    C18 关键词：3–5 个，多个关键词必须用中文分号「；」分隔

退出码：0 无 FAIL（可有 WARN）；1 存在 FAIL。
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional

REQUIRED_CHAPTERS = [
    ("问题重述", r"问题重述"),
    ("问题分析", r"问题分析"),
    ("模型假设", r"模型假设"),
    ("符号说明", r"符号说明"),
    ("模型的建立与求解", r"模型(的)?建立与求解"),
    ("模型检验", r"模型检验|灵敏度"),
    ("模型评价", r"模型评价|评价与改进"),
    ("参考文献", r"参考文献"),
]

FORBIDDEN = [
    (r"case_id", "出现 case_id"),
    (r"paper_revision", "出现 paper_revision"),
    (r"\bTODO\b", "出现 TODO"),
    (r"【待填】", "出现【待填】"),
    (r"占位", "出现“占位”"),
    (r"runtimes[\\/]", "出现运行态路径"),
    (r"workspace[\\/]", "出现 workspace 路径"),
    (r"初稿框架", "出现初稿框架过程词"),
    (r"\bS5[ab]\b", "出现 S5a/S5b 过程词"),
]

FIGURE_RE = re.compile(r"!\[([^\]]*)\]\(([^)]+)\)")
TABLE_CAP_RE = re.compile(r"^表\s*([0-9]+(?:[.．][0-9]+)?)(?:\s{2,}|\s*[：:])\s*(.*)$")
FIG_NUM_RE = re.compile(r"图\s*([0-9]+(?:[.．][0-9]+)?)")
TAB_NUM_RE = re.compile(r"表\s*([0-9]+(?:[.．][0-9]+)?)")
EQ_TAG_RE = re.compile(r"\\tag\{([^}]*)\}")
REF_RE = re.compile(r"^\s*\[([0-9]+)\]")
BULLET_RE = re.compile(r"^\s*[-*]\s+")
PAREN_NUM_RE = re.compile(r"^\s*[（(]\s*(?:\d+|[一二三四五六七八九十]+)\s*[）)]")
DOT_NUM_RE = re.compile(r"^\s*\d+[.、]\s+")
QUESTION_HEAD_RE = re.compile(r"问题\s*([一二三四五六七八九十0-9]+)")


def _fix_stdout() -> None:
    for stream in (sys.stdout, sys.stderr):
        if stream and hasattr(stream, "reconfigure"):
            try:
                stream.reconfigure(encoding="utf-8", errors="replace")
            except Exception:  # noqa: BLE001
                pass


def _item(cid: str, status: str, detail: str, severity: str = "P0") -> Dict[str, str]:
    return {"id": cid, "status": status, "severity": severity, "detail": detail}


def _cn_chars(text: str) -> int:
    return len(re.findall(r"[\u4e00-\u9fff]", text))


def _headings(lines: List[str]) -> List[Dict[str, Any]]:
    out = []
    for i, line in enumerate(lines):
        m = re.match(r"^(#{1,3})\s+(.*)$", line.strip())
        if m:
            out.append({"level": len(m.group(1)), "text": m.group(2).strip(), "line": i})
    return out


def check(markdown: Path, base_dir: Path, docx: Optional[Path],
          supporting: Optional[Path] = None, layout: Optional[Path] = None,
          spec: Optional[Path] = None, final: bool = False, pdf: Optional[Path] = None) -> List[Dict[str, str]]:
    text = markdown.read_text(encoding="utf-8", errors="replace")
    lines = text.splitlines()
    source_lines = lines
    if final:
        # Fenced code is not paper headings or prose.
        in_code = False
        lines = []
        for line in source_lines:
            if line.lstrip().startswith("```"):
                in_code = not in_code
                lines.append("")
            else:
                lines.append("" if in_code else line)
        text = "\n".join(lines)
    results: List[Dict[str, str]] = []
    profile = {}
    for path in (spec, supporting):
        if path and path.is_file():
            profile.update(json.loads(path.read_text(encoding='utf-8')))
    depth_profile = profile.get('writing_profile') == 'evidence_depth_v1'
    heads = _headings(lines)
    title_line = next((h["line"] for h in heads if h["level"] == 1), None)
    chapters = [h for h in heads if h["level"] == 1 and h["line"] != title_line]
    chapter_texts = [h["text"] for h in chapters]
    if final:
        tail_issues = []
        appendix = [h for h in chapters if h["text"] == "附录"]
        if (len(appendix) != 1 or chapter_texts[-1] != "附录"
                or len(chapters) < 2 or not chapter_texts[-2].endswith("参考文献")):
            tail_issues.append("文末须在参考文献后另设一级标题「附录」")
        else:
            content = [line.strip() for line in source_lines[appendix[0]["line"] + 1:] if line.strip()]
            if content != ["【待用户补充附录】"]:
                tail_issues.append("附录章内只保留「【待用户补充附录】」")
        if any(re.match(r"^承\s*诺\s*书$|^编号专用页$", h["text"]) for h in heads):
            tail_issues.append("电子版不含承诺书和编号页，Markdown 不重复写入")
        results.append(_item("C19-正式论文组成", "FAIL" if tail_issues else "PASS",
                             "；".join(tail_issues) or "附录待用户填写，前置页由模板提供"))
    problem_ch = [h for h in chapters if re.fullmatch(
        r"[一二三四五六七八九十百]+、\s*问题\s*[一二三四五六七八九十0-9]+", h["text"])]

    # C1 chapters
    missing = []
    positions = []
    for label, pattern in REQUIRED_CHAPTERS:
        if problem_ch and label == "模型的建立与求解":
            positions.append((chapters.index(problem_ch[0]), label))
            continue
        if problem_ch and label == "模型检验":
            if not any(re.search(pattern, h["text"]) for h in heads):
                missing.append("问内模型检验/灵敏度")
            continue
        if problem_ch and label == "模型评价":
            pattern = r"模型(?:的)?评价|评价.*改进|评价.*推广"
        found = next((i for i, h in enumerate(chapter_texts) if re.search(pattern, h)), None)
        if found is None:
            missing.append(label)
        else:
            positions.append((found, label))
    order_ok = positions == sorted(positions)
    if missing:
        results.append(_item("C1-必需章节", "FAIL", "缺少章：" + "、".join(missing)))
    elif not order_ok:
        results.append(_item("C1-必需章节", "FAIL", "章节顺序不符合：问题重述→问题分析→模型假设→符号说明→模型建立与求解→模型检验→模型评价→参考文献"))
    else:
        results.append(_item("C1-必需章节", "PASS", "必需章节齐全且顺序正确"))

    # abstract
    abstract_lines: List[str] = []
    in_abstract = False
    for line in lines:
        stripped = line.strip()
        if re.match(r"^#{1,2}\s*摘要\s*$", stripped):
            in_abstract = True
            continue
        if in_abstract and (stripped.startswith("**关键词") or re.match(r"^#\s", stripped)):
            break
        if in_abstract and stripped:
            abstract_lines.append(stripped)
    abstract = "\n".join(abstract_lines)
    cn = _cn_chars(abstract)
    has_keywords = bool(re.search(r"\*\*关键词|^\s*关键词", text, flags=re.M))
    if not abstract:
        results.append(_item("C2-摘要", "FAIL", "未找到摘要正文"))
    elif not has_keywords:
        results.append(_item("C2-摘要", "FAIL", "摘要后缺少关键词行"))
    elif depth_profile:
        results.append(_item('C2-摘要', 'PASS', '摘要与关键词存在；篇幅按原模板实际 PDF 首页检查，不设字数门槛'))
    elif cn < 500:
        results.append(_item("C2-摘要", "FAIL", f"摘要 {cn} 个中文字符，过短（目标 650–800）"))
    elif cn < 650:
        results.append(_item("C2-摘要", "WARN", f"摘要 {cn} 个中文字符，低于目标 650–800", severity="P1"))
    elif cn <= 800:
        results.append(_item("C2-摘要", "PASS", f"摘要 {cn} 个中文字符（目标 650–800）"))
    elif cn <= 820:
        results.append(_item("C2-摘要", "WARN", f"摘要 {cn} 个中文字符，接近硬上限 820；请确认 PDF 第 1 页不溢出", severity="P1"))
    else:
        results.append(_item("C2-摘要", "FAIL", f"摘要 {cn} 个中文字符，超过硬上限 820；必须压缩到一页以内"))

    # figures
    fig_issues = []
    fig_nums = []
    for i, line in enumerate(lines):
        m = FIGURE_RE.search(line)
        if not m:
            continue
        alt, rel = m.group(1).strip(), m.group(2).strip()
        nm = FIG_NUM_RE.search(alt)
        if not nm:
            fig_issues.append(f"第 {i+1} 行图片缺“图 N”图题：{alt or rel}")
        else:
            num = nm.group(1)
            fig_nums.append(num)
            before = "\n".join(lines[:i])
            if not re.search(r"图\s*" + re.escape(num) + r"(?!\d)", before):
                fig_issues.append(f"图 {num} 在正文中未被先引用")
        path = (base_dir / rel).resolve() if not Path(rel).is_absolute() else Path(rel)
        if not path.is_file():
            fig_issues.append(f"图文件不存在：{rel}")
    def _num_key(value: str):
        return tuple(int(x) for x in re.split(r"[.．]", value) if x.isdigit())

    if fig_nums:
        keys = [_num_key(x) for x in fig_nums]
        if keys != sorted(keys):
            fig_issues.append("图编号顺序与正文出现顺序不一致：" + "、".join(fig_nums))
    if fig_issues:
        results.append(_item("C3-图", "FAIL", "；".join(fig_issues)))
    elif fig_nums:
        results.append(_item("C3-图", "PASS", f"{len(fig_nums)} 张图，编号/图题/引用/文件均通过"))
    else:
        results.append(_item("C3-图", "WARN", "未发现图片；若论文明确不需要图为正常，否则应补解释图", severity="P1"))

    # tables
    tab_issues = []
    tab_nums = []
    for i, line in enumerate(lines):
        m = TABLE_CAP_RE.match(line.strip())
        if not m:
            continue
        num = m.group(1)
        tab_nums.append(num)
        before = "\n".join(lines[:i])
        if not re.search(r"表\s*" + re.escape(num) + r"(?!\d)", before):
            tab_issues.append(f"表 {num} 在正文中未被先引用")
        # next non-empty line must be a pipe row
        j = i + 1
        while j < len(lines) and not lines[j].strip():
            j += 1
        if j >= len(lines) or "|" not in lines[j]:
            tab_issues.append(f"表 {num} 后没有管道表")
    if tab_nums:
        keys = [_num_key(x) for x in tab_nums]
        if keys != sorted(keys):
            tab_issues.append("表编号顺序与正文出现顺序不一致：" + "、".join(tab_nums))
    if tab_issues:
        results.append(_item("C4-表", "FAIL", "；".join(tab_issues)))
    elif tab_nums:
        results.append(_item("C4-表", "PASS", f"{len(tab_nums)} 张表，编号/表题/引用/表体均通过"))
    else:
        results.append(_item("C4-表", "WARN", "未发现表格；若论文明确不需要表为正常，否则应补规定表", severity="P1"))

    # equations
    eq_tags = EQ_TAG_RE.findall(text)
    if eq_tags:
        dup = sorted({x for x in eq_tags if eq_tags.count(x) > 1})
        if dup:
            results.append(_item("C5-公式", "FAIL", f"公式编号重复：{dup}"))
        else:
            results.append(_item("C5-公式", "PASS", f"{len(eq_tags)} 个编号公式，无重复"))
    else:
        results.append(_item("C5-公式", "WARN", "未发现 \\tag 编号公式；若有公式应连续编号", severity="P1"))

    # references
    ref_lines: List[str] = []
    reference_body = []
    in_refs = False
    for line in lines:
        if re.fullmatch(r"#\s+(?:(?:[一二三四五六七八九十百]+、|[0-9]+[.、])\s*)?参考文献", line.strip()):
            in_refs = True
            continue
        if in_refs and re.match(r"^#\s+", line.strip()):
            break
        if in_refs and REF_RE.match(line):
            ref_lines.append(line.strip())
        if in_refs and line.strip():
            reference_body.append(line.strip())
    # 参考文献口径：user_fill = 平台不自动检索知网，保留章与关键词，等用户自填。
    ref_mode = ""
    ref_keywords: List[str] = []
    for src in (supporting, spec):
        if not (src and src.is_file()):
            continue
        try:
            data = json.loads(src.read_text(encoding="utf-8"))
        except Exception:  # noqa: BLE001
            continue
        if not ref_mode:
            ref_mode = str(data.get("references_mode") or "").strip().lower()
        kws = data.get("reference_keywords")
        if not ref_keywords and isinstance(kws, list):
            ref_keywords = [str(k).strip() for k in kws if str(k).strip()]
    has_pending = "【待用户补充参考文献】" in text
    if ref_mode == "user_fill" and not has_pending:
        results.append(_item("C6-参考文献", "WARN",
                             "references_mode=user_fill 但缺少【待用户补充参考文献】标记", severity="P1"))
    minimum_refs = 1 if ref_mode == "user_provided" else 3
    if ref_mode == 'empty':
        body = '\n'.join(line for line in lines if not REF_RE.match(line))
        forbidden_citation = re.search(r'(?<!!)\[\d+(?:\s*[,，、]\s*\d+)*\](?!\()', body) or '[待引]' in text or re.search(r'\\(?:cite\w*|nocite|bibliography|printbibliography)\b', text)
        invalid = bool(reference_body or profile.get('references') or profile.get('reference_keywords') or forbidden_citation)
        results.append(_item('C6-参考文献', 'FAIL' if invalid else 'PASS',
                             '文献留空模式不能有条目、占位、检索关键词或引用' if invalid else '参考文献按用户要求只留标题，来源证据另存台账'))
    elif len(ref_lines) < minimum_refs:
        if ref_mode == "user_fill" or has_pending:
            hint = "已给检索关键词" if ref_keywords else "未给检索关键词"
            results.append(_item("C6-参考文献", "WARN",
                                 f"references_mode=user_fill，参考文献待用户补充（{hint}）；不阻断交付", severity="P1"))
        else:
            results.append(_item("C6-参考文献", "FAIL", f"参考文献条目 {len(ref_lines)} < {minimum_refs}"))
    else:
        nums = [int(REF_RE.match(x).group(1)) for x in ref_lines]
        if nums != list(range(1, len(nums) + 1)):
            results.append(_item("C6-参考文献", "FAIL", f"参考文献编号不连续：{nums}"))
        else:
            results.append(_item("C6-参考文献", "PASS", f"{len(ref_lines)} 条，编号连续"))

    # forbidden process metadata
    hits = []
    for pattern, label in FORBIDDEN:
        if re.search(pattern, text, flags=re.IGNORECASE):
            hits.append(label)
    if hits:
        results.append(_item("C7-过程信息", "FAIL", "；".join(sorted(set(hits)))))
    else:
        results.append(_item("C7-过程信息", "PASS", "无过程元信息"))

    # empty chapters
    empty = []
    for ci, h in enumerate(chapters):
        if h["text"].strip() == "摘要" or (
            final and re.search(r"参考文献$|^附录$", h["text"])
        ):
            continue
        start = h["line"] + 1
        end = chapters[ci + 1]["line"] if ci + 1 < len(chapters) else len(lines)
        body = []
        has_table = False
        for ln in lines[start:end]:
            s = ln.strip()
            if "|" in s:
                has_table = True
            if not s or s.startswith("#") or FIGURE_RE.search(s) or TABLE_CAP_RE.match(s) or s.startswith("|"):
                continue
            body.append(s)
        if has_table:
            continue
        if sum(len(x) for x in body) < (1 if depth_profile else 80):
            empty.append(h["text"])
    if empty:
        results.append(_item("C8-空章", "FAIL", "以下章正文过短： " + "、".join(empty)))
    else:
        results.append(_item("C8-空章", "PASS", "各章均有实质正文"))

    # C18 关键词分隔：多个关键词必须用中文分号「；」
    kw_line = next((ln.strip() for ln in lines
                    if re.match(r"^\s*(?:\*\*)?关键词", ln)), "")
    kw_body = ""
    if kw_line:
        kw_body = re.sub(r"^\s*(?:\*\*)?关键词\s*[：:]\s*(?:\*\*)?\s*", "", kw_line)
        kw_body = re.sub(r"\*\*\s*$", "", kw_body).strip()
    if kw_body:
        has_semicolon = bool(re.search(r"[；;]", kw_body))
        parts = [x.strip() for x in re.split(r"[；;、，,]", kw_body) if x.strip()]
        if len(parts) == 1 and not has_semicolon:
            tokens = kw_body.split()
            if len(tokens) >= 2 and all(re.search(r"[一-鿿]", t) for t in tokens):
                parts = tokens
        if len(parts) >= 2 and not has_semicolon:
            results.append(_item("C18-关键词分隔", "FAIL",
                                 "多个关键词须用中文分号「；」分隔，不得只用空格或顿号"))
        elif len(parts) < 3 or len(parts) > 5:
            results.append(_item("C18-关键词分隔", "WARN",
                                 f"关键词 {len(parts)} 个，建议 3–5 个并用中文分号分隔", severity="P1"))
        else:
            results.append(_item("C18-关键词分隔", "PASS",
                                 f"{len(parts)} 个关键词，分隔符符合要求"))
    else:
        results.append(_item("C18-关键词分隔", "NOT_TESTED", "未找到关键词行", severity="P1"))

    # C9 DOCX
    if pdf is not None:
        valid = pdf.is_file() and pdf.read_bytes().startswith(b'%PDF-')
        results.append(_item('C9-PDF', 'PASS' if valid else 'FAIL', f'编译 PDF：{pdf}'))
    elif docx is not None:
        if docx.is_file() and docx.stat().st_size > 10000:
            results.append(_item("C9-DOCX", "PASS", f"DOCX 存在，{docx.stat().st_size} 字节"))
        else:
            results.append(_item("C9-DOCX", "FAIL", f"DOCX 缺失或过小：{docx}"))
    else:
        results.append(_item("C9-DOCX", "NOT_TESTED", "未提供 --docx，未检查文档构建", severity="P1"))

    # C10 分点规范：最终论文不得用 Markdown bullet；同一节不混用（1）与 1.
    list_issues: List[str] = []
    section_styles: Dict[str, set] = {}
    current_section = "(preamble)"
    in_code = False
    for i, line in enumerate(lines):
        s = line.strip()
        if s.startswith("```"):
            in_code = not in_code
            continue
        if in_code or not s:
            continue
        if s.startswith("#"):
            current_section = s
            section_styles.setdefault(current_section, set())
            continue
        if s.startswith("|"):
            continue
        if BULLET_RE.match(s):
            list_issues.append(f"第 {i+1} 行使用 Markdown 项目符号：{s[:28]}")
            continue
        if PAREN_NUM_RE.match(s):
            section_styles.setdefault(current_section, set()).add("paren")
        elif DOT_NUM_RE.match(s):
            section_styles.setdefault(current_section, set()).add("dot")
    mixed = [k for k, v in section_styles.items() if "paren" in v and "dot" in v]
    if list_issues:
        results.append(_item("C10-分点", "FAIL", "；".join(list_issues[:6])))
    elif mixed:
        results.append(_item("C10-分点", "WARN",
                             "同一节混用（1）与 1. 编号：" + "；".join(mixed[:4]), severity="P1"))
    else:
        results.append(_item("C10-分点", "PASS", "无 Markdown bullet，未发现同一节混用编号"))

    # C11 问题重述：1.1 问题背景 + 三选一的问题陈述小节
    restate = next((h for h in chapters if "问题重述" in h["text"]), None)
    if restate is None:
        results.append(_item("C11-问题重述", "FAIL", "未找到“问题重述”章"))
    else:
        ridx = chapters.index(restate)
        rend = chapters[ridx + 1]["line"] if ridx + 1 < len(chapters) else len(lines)
        subs = [h for h in heads if h["level"] in (2, 3) and restate["line"] < h["line"] < rend]
        bg = [h for h in subs if "问题背景" in h["text"]]
        ps = [h for h in subs if re.search(r"问题提出|问题要求|需要解决的问题", h["text"])]
        both = [h for h in ps if "问题提出" in h["text"]] and [h for h in ps if "需要解决的问题" in h["text"]]
        issues = []
        if len(bg) != 1:
            issues.append(f"“问题背景”小节应恰好 1 个，实际 {len(bg)} 个")
        if len(ps) != 1:
            names = "、".join(h["text"] for h in ps) or "0 个"
            issues.append(f"“问题提出/问题要求/需要解决的问题”应三选一且恰好 1 个，实际 {names}")
        if both:
            issues.append("同时出现“问题提出”和“需要解决的问题”，保留一个即可")
        if issues:
            results.append(_item("C11-问题重述", "FAIL", "；".join(issues)))
        else:
            results.append(_item("C11-问题重述", "PASS", "1.1 问题背景 + " + re.sub(r"^\d+(?:\.\d+)*\s*", "", ps[0]["text"])))

    # C12 附件盘点/附件清单
    attach = [h["text"] for h in heads if re.search(r"附件盘点|附件清单", h["text"])]
    if attach:
        results.append(_item("C12-附件盘点", "FAIL", "出现附件盘点/清单标题：" + "、".join(attach)))
    else:
        results.append(_item("C12-附件盘点", "PASS", "无附件盘点/清单章节"))

    # C13/C14 图/表后解释段
    def _next_nonempty(start: int) -> tuple[int, str]:
        j = start + 1
        while j < len(lines) and not lines[j].strip():
            j += 1
        return j, (lines[j].strip() if j < len(lines) else "")

    fig_explain_issues = []
    for i, line in enumerate(lines):
        m = FIGURE_RE.search(line)
        if not m:
            continue
        alt = m.group(1).strip()
        nm = FIG_NUM_RE.search(alt)
        if not nm:
            continue
        num = nm.group(1)
        j, text_after = _next_nonempty(i)
        if not text_after or text_after.startswith("#") or FIGURE_RE.search(text_after) or TABLE_CAP_RE.match(text_after):
            fig_explain_issues.append(f"图 {num} 后没有解释段")
            continue
        if not re.search(r"图\s*" + re.escape(num) + r"(?!\d)", text_after):
            fig_explain_issues.append(f"图 {num} 后解释段未引用该图")
        elif not depth_profile and _cn_chars(text_after) < 40:
            fig_explain_issues.append(f"图 {num} 后解释段少于 40 个中文字符")
    if fig_explain_issues:
        results.append(_item("C13-图后解释", "FAIL", "；".join(fig_explain_issues)))
    else:
        results.append(_item("C13-图后解释", "PASS" if fig_nums else ('NOT_APPLICABLE' if depth_profile else "NOT_TESTED"),
                             "图后均有引用与解释段" if fig_nums else "未发现图片，无法检查图后解释", severity="P1"))

    tab_explain_issues = []
    for i, line in enumerate(lines):
        m = TABLE_CAP_RE.match(line.strip())
        if not m:
            continue
        num = m.group(1)
        start = i + 1
        while start < len(lines) and not lines[start].strip():
            start += 1
        end = start
        while end < len(lines) and "|" in lines[end]:
            end += 1
        k = end
        while k < len(lines) and not lines[k].strip():
            k += 1
        text_after = lines[k].strip() if k < len(lines) else ""
        if not text_after or text_after.startswith("#") or FIGURE_RE.search(text_after) or TABLE_CAP_RE.match(text_after):
            tab_explain_issues.append(f"表 {num} 后没有解释段")
            continue
        if not re.search(r"表\s*" + re.escape(num) + r"(?!\d)", text_after):
            tab_explain_issues.append(f"表 {num} 后解释段未引用该表")
        elif not depth_profile and _cn_chars(text_after) < 40:
            tab_explain_issues.append(f"表 {num} 后解释段少于 40 个中文字符")
    if tab_explain_issues:
        results.append(_item("C14-表后解释", "FAIL", "；".join(tab_explain_issues)))
    else:
        results.append(_item("C14-表后解释", "PASS" if tab_nums else ('NOT_APPLICABLE' if depth_profile else "NOT_TESTED"),
                             "表后均有引用与解释段" if tab_nums else "未发现表格，无法检查表后解释", severity="P1"))

    # C15 图数下限：问题数 + 1（总体图 + 每问至少一张）
    qnums = set()
    for h in heads:
        if h["level"] in (1, 2):
            for qm in QUESTION_HEAD_RE.finditer(h["text"]):
                qnums.add(qm.group(1))
    qcount = len(qnums)
    min_figs = qcount + 1 if qcount else 1
    fig_count = len(set(fig_nums))
    exception_reason = ""
    if supporting is not None and supporting.is_file():
        try:
            sup = json.loads(supporting.read_text(encoding="utf-8"))
            exception_reason = str(sup.get("figure_exception_reason") or "").strip()
            if not exception_reason and sup.get("figure_exceptions"):
                exception_reason = "figure_exceptions"
        except Exception:  # noqa: BLE001
            exception_reason = ""
    if depth_profile:
        results.append(_item('C15-图数', 'PASS', '图按实际解释需要，不设数量门槛；图表来源与逐问深度仍须审核'))
    elif fig_count >= min_figs:
        results.append(_item("C15-图数", "PASS", f"{fig_count} 张图 ≥ 问题数 {qcount} + 1"))
    elif exception_reason:
        results.append(_item("C15-图数", "WARN",
                             f"{fig_count} 张图 < 问题数 {qcount} + 1，但已登记例外：{exception_reason}", severity="P1"))
    else:
        results.append(_item("C15-图数", "FAIL",
                             f"{fig_count} 张图 < 问题数 {qcount} + 1；请补总体思路图/每问解释图，或在 supporting_files.json 写 figure_exception_reason"))

    # C16 DOCX 版式检查（由 check_docx_layout.py 生成）
    if pdf is not None:
        try:
            lay = json.loads(layout.read_text(encoding='utf-8')) if layout else {}
            current = hashlib.sha256(pdf.read_bytes()).hexdigest()
            verified = lay.get('status') == 'PASS' and lay.get('pdf_sha256') == current
            results.append(_item('C16-PDF版式', 'PASS' if verified else 'FAIL',
                                 '摘要首页、正文次页、附录另页；视觉检查单独记录' if verified else '缺少当前 PDF 的有效版式报告或哈希不匹配'))
        except (OSError, ValueError) as exc:
            results.append(_item('C16-PDF版式', 'FAIL', str(exc)))
    elif layout is not None and layout.is_file():
        try:
            lay = json.loads(layout.read_text(encoding="utf-8"))
            st = str(lay.get("status") or "").upper()
            if st == "PASS":
                detail = ("摘要一页、第 2 页目录、第 3 页从问题重述开始"
                          if lay.get("has_toc")
                          else "摘要一页、第 2 页从问题重述开始")
                results.append(_item("C16-DOCX版式", "PASS", detail))
            elif st == "FAIL":
                results.append(_item("C16-DOCX版式", "FAIL",
                                     str(lay.get("detail") or "DOCX 版式检查未通过")))
            else:
                results.append(_item("C16-DOCX版式", "NOT_TESTED",
                                     str(lay.get("detail") or "未完成 PDF 版式检查"), severity="P1"))
        except Exception as exc:  # noqa: BLE001
            results.append(_item("C16-DOCX版式", "NOT_TESTED", f"版式 JSON 解析失败：{exc}", severity="P1"))
    else:
        results.append(_item("C16-DOCX版式", "NOT_TESTED", "未提供 --layout，未检查摘要是否真的一页", severity="P1"))

    # C17 结构变体必须在实际标题与 draft_spec 两侧一致。
    chapter_titles = [h["text"] for h in chapters]
    model_ch = [t for t in chapter_titles if re.search(r"模型(的)?建立与求解|模型建立与求解", t)]
    per_q_ch = [t for t in model_ch if QUESTION_HEAD_RE.search(t)]
    generic_ch = [t for t in model_ch if not QUESTION_HEAD_RE.search(t)]
    if (per_q_ch and generic_ch) or (problem_ch and model_ch):
        actual_variant = "mixed"
    elif problem_ch:
        actual_variant = "problem_chapters"
    elif per_q_ch:
        actual_variant = "per_question"
    elif generic_ch:
        actual_variant = "unified"
    else:
        actual_variant = ""

    c17 = []
    if actual_variant == "mixed":
        c17.append("同时出现每问模型章和通用「模型的建立与求解」章")
    elif actual_variant in ("per_question", "problem_chapters"):
        question_titles = [h["text"] for h in problem_ch] if problem_ch else per_q_ch
        labels = [QUESTION_HEAD_RE.search(t).group(1) for t in question_titles]
        if len(labels) != len(set(labels)):
            c17.append("每问模型章有问题编号重复")
        missing = sorted(qnums - set(labels)) if qnums else []
        if missing:
            c17.append("缺少问题模型章：" + "、".join(missing))
        for chapter in problem_ch:
            end = next((h["line"] for h in chapters if h["line"] > chapter["line"]), len(lines))
            subtitles = " ".join(h["text"] for h in heads
                                 if chapter["line"] < h["line"] < end and h["level"] > 1)
            for label, pattern in (("模型建立", r"模型(?:的)?建立"),
                                   ("模型求解", r"模型求解"),
                                   ("结果分析", r"结果分析|结果与分析")):
                if not re.search(pattern, subtitles):
                    c17.append(f"{chapter['text']} 缺少章内{label}小节")
    elif actual_variant == "unified":
        if len(generic_ch) != 1:
            c17.append(f"统一式应有且仅有 1 个模型总章，实际 {len(generic_ch)} 个")
        if per_q_ch:
            c17.append("统一式不应出现每问独立模型章")

    spec_variant = ""
    if spec is not None and spec.is_file():
        try:
            spec_data = json.loads(spec.read_text(encoding="utf-8"))
            spec_variant = str(spec_data.get("structure_variant") or "").strip()
            if spec_variant and spec_variant not in ("problem_chapters", "unified", "per_question"):
                c17.append(f"未知结构变体：{spec_variant}")
            elif spec_variant and spec_variant != actual_variant:
                c17.append(f"论文实际结构 {actual_variant} 与 draft_spec {spec_variant} 不一致")
            for q in spec_data.get("question_map") or []:
                if not isinstance(q, dict):
                    continue
                sec = str(q.get("section") or "").strip()
                if sec and not any(sec in t for t in [h["text"] for h in heads]):
                    c17.append(f"{q.get('question_id') or '?'} 的计划小节 {sec!r} 未出现在论文标题中")
        except Exception:  # noqa: BLE001
            c17.append("draft_spec.json 解析失败，无法核对结构变体")
    if c17:
        results.append(_item("C17-结构变体", "FAIL", "；".join(c17)))
    elif actual_variant:
        results.append(_item("C17-结构变体", "PASS",
                             f"{actual_variant}" + ("（与 draft_spec 一致）" if spec_variant else "")))
    else:
        results.append(_item("C17-结构变体", "NOT_TESTED", "未识别到模型章，无法判断结构变体", severity="P1"))

    return results


def main() -> int:
    _fix_stdout()
    parser = argparse.ArgumentParser(description="Static checks for standardized paper Markdown")
    parser.add_argument("--markdown", required=True)
    parser.add_argument("--base-dir", default=None)
    parser.add_argument("--docx", default=None)
    parser.add_argument('--pdf', default=None, help='LaTeX 编译的 PDF；使用当前 PDF 的版式报告')
    parser.add_argument("--supporting", default=None, help="supporting_files.json（读取 figure_exception_reason）")
    parser.add_argument("--layout", default=None, help="check_docx_layout.py 输出 JSON")
    parser.add_argument("--spec", default=None, help="S5a draft_spec.json（核对结构变体与计划小节）")
    parser.add_argument("--out", default=None)
    parser.add_argument("--final", action="store_true", help="检查国赛正式论文的文末组成")
    args = parser.parse_args()

    markdown = Path(args.markdown)
    if not markdown.is_file():
        raise SystemExit(f"Markdown 不存在：{markdown}")
    base_dir = Path(args.base_dir) if args.base_dir else markdown.parent
    docx = Path(args.docx) if args.docx else None
    supporting = Path(args.supporting) if args.supporting else None
    layout = Path(args.layout) if args.layout else None
    spec = Path(args.spec) if args.spec else None
    pdf = Path(args.pdf) if args.pdf else None
    results = check(markdown, base_dir, docx, supporting=supporting, layout=layout, spec=spec, final=args.final, pdf=pdf)

    failures = [r for r in results if r["status"] == "FAIL"]
    warns = [r for r in results if r["status"] == "WARN"]
    for r in results:
        print(f"[{r['status']}] {r['id']}: {r['detail']}")
    print(f"\n汇总：{len(results)-len(failures)-len(warns)} 项通过，{len(failures)} 项失败，{len(warns)} 项警告")

    payload = {
        "checked_at": datetime.now().astimezone().isoformat(timespec="seconds"),
        "markdown": str(markdown),
        "docx": str(docx) if docx else None,
        'pdf': str(pdf) if pdf else None,
        "supporting": str(supporting) if supporting else None,
        "layout": str(layout) if layout else None,
        "spec": str(spec) if spec else None,
        "checks": results,
        "summary": {"pass": len(results) - len(failures) - len(warns),
                    "fail": len(failures), "warn": len(warns)},
    }
    out = Path(args.out) if args.out else markdown.parent / "qa_paper_format.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"报告：{out.resolve()}")
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(main())
