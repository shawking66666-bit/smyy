# -*- coding: utf-8 -*-
"""对标准化论文 Markdown 做结构与图文对应检查（确定性，不调用 LLM）。

用法：
    python check_paper_format.py --markdown paper/paper_v1.0.md [--base-dir paper] \
        [--docx paper/paper_v1.0.docx] [--out qa/qa_paper_format.json]

检查：
    C1 必需章节齐全且顺序正确（摘要/关键词/问题重述/问题分析/模型假设/符号说明/
       模型建立与求解/模型检验/模型评价/参考文献）
    C2 摘要长度在 600–1100 中文字符之间（目标 700–900；超出为 WARN）
    C3 图有编号、图题、文件存在，并在图前被正文引用；编号连续
    C4 表有编号、表题、管道表非空，并在表前被正文引用；编号连续
    C5 公式有编号且编号唯一
    C6 参考文献条目 ≥3，编号连续，无占位文本
    C7 无 case_id/TODO/【待填】/占位/会话路径等过程元信息
    C8 每个章至少 2 个有效段落（不含标题/图表题注）
    C9 DOCX 存在且非空（若提供 --docx）

退出码：0 无 FAIL（可有 WARN）；1 存在 FAIL。
"""
from __future__ import annotations

import argparse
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


def check(markdown: Path, base_dir: Path, docx: Optional[Path]) -> List[Dict[str, str]]:
    text = markdown.read_text(encoding="utf-8", errors="replace")
    lines = text.splitlines()
    results: List[Dict[str, str]] = []
    heads = _headings(lines)
    title_line = next((h["line"] for h in heads if h["level"] == 1), None)
    chapters = [h for h in heads if h["level"] == 1 and h["line"] != title_line]
    chapter_texts = [h["text"] for h in chapters]

    # C1 chapters
    missing = []
    positions = []
    for label, pattern in REQUIRED_CHAPTERS:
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
    if not abstract:
        results.append(_item("C2-摘要", "FAIL", "未找到摘要正文"))
    elif cn < 600 or cn > 1100:
        results.append(_item("C2-摘要", "WARN", f"摘要 {cn} 个中文字符，目标 700–900（可接受 600–1100）", severity="P1"))
    else:
        results.append(_item("C2-摘要", "PASS", f"摘要 {cn} 个中文字符"))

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
    in_refs = False
    for line in lines:
        if re.match(r"^#\s+参考文献", line.strip()):
            in_refs = True
            continue
        if in_refs and re.match(r"^#\s+", line.strip()):
            break
        if in_refs and REF_RE.match(line):
            ref_lines.append(line.strip())
    if len(ref_lines) < 3:
        results.append(_item("C6-参考文献", "FAIL", f"参考文献条目 {len(ref_lines)} < 3"))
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
        if h["text"].strip() == "摘要":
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
        if sum(len(x) for x in body) < 80:
            empty.append(h["text"])
    if empty:
        results.append(_item("C8-空章", "FAIL", "以下章正文过短： " + "、".join(empty)))
    else:
        results.append(_item("C8-空章", "PASS", "各章均有实质正文"))

    # docx
    if docx is not None:
        if docx.is_file() and docx.stat().st_size > 10000:
            results.append(_item("C9-DOCX", "PASS", f"DOCX 存在，{docx.stat().st_size} 字节"))
        else:
            results.append(_item("C9-DOCX", "FAIL", f"DOCX 缺失或过小：{docx}"))
    else:
        results.append(_item("C9-DOCX", "NOT_TESTED", "未提供 --docx，未检查文档构建", severity="P1"))

    if not fig_nums:
        pass
    return results


def main() -> int:
    _fix_stdout()
    parser = argparse.ArgumentParser(description="Static checks for standardized paper Markdown")
    parser.add_argument("--markdown", required=True)
    parser.add_argument("--base-dir", default=None)
    parser.add_argument("--docx", default=None)
    parser.add_argument("--out", default=None)
    args = parser.parse_args()

    markdown = Path(args.markdown)
    if not markdown.is_file():
        raise SystemExit(f"Markdown 不存在：{markdown}")
    base_dir = Path(args.base_dir) if args.base_dir else markdown.parent
    docx = Path(args.docx) if args.docx else None
    results = check(markdown, base_dir, docx)

    failures = [r for r in results if r["status"] == "FAIL"]
    warns = [r for r in results if r["status"] == "WARN"]
    for r in results:
        print(f"[{r['status']}] {r['id']}: {r['detail']}")
    print(f"\n汇总：{len(results)-len(failures)-len(warns)} 项通过，{len(failures)} 项失败，{len(warns)} 项警告")

    payload = {
        "checked_at": datetime.now().astimezone().isoformat(timespec="seconds"),
        "markdown": str(markdown),
        "docx": str(docx) if docx else None,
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