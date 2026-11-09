"""Markdown 论文导出为 DOCX。

python-docx 可用时生成规范排版的 DOCX（宋体正文、黑体标题、表格、插图）；
不可用时导出同名 HTML，并在结果中给出提示，不伪造 DOCX 文件。
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

from agent.runtime.artifacts import now_iso
from agent.runtime.errors import ToolError

_IMAGE_RE = re.compile(r"^!\[(?P<alt>[^\]]*)\]\((?P<path>[^)]+)\)\s*$")
_HEADING_RE = re.compile(r"^(?P<level>#{1,6})\s+(?P<text>.+?)\s*$")
_TABLE_SEP_RE = re.compile(r"^\s*\|?[\s:|-]+\|?\s*$")
_LIST_RE = re.compile(r"^\s*(?:[-*+]|\d+\.)\s+(?P<text>.+)$")
_FORMULA_RE = re.compile(r"^\s*\$\$(?P<formula>.+?)\$\$\s*$")
_HTML_RE = re.compile(r"<[^>]+>")


def _clean_inline(text: str) -> str:
    text = re.sub(r"!\[([^\]]*)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", text)
    text = text.replace("**", "").replace("__", "")
    text = re.sub(r"(?<!\*)\*(?!\*)", "", text)
    text = text.replace("`", "")
    text = re.sub(r"\$(.+?)\$", r"\1", text)
    text = _HTML_RE.sub("", text)
    text = text.replace("\\", "")
    return text.strip()


def _table_block(lines: list[str], index: int) -> tuple[list[list[str]], int]:
    rows = []
    idx = index
    while idx < len(lines) and lines[idx].strip().startswith("|"):
        line = lines[idx].strip()
        if _TABLE_SEP_RE.match(line):
            idx += 1
            continue
        cells = [c.strip() for c in line.strip("|").split("|")]
        rows.append([_clean_inline(c.replace("\\|", "|")) for c in cells])
        idx += 1
    return rows, idx


def _set_cell_text(cell, text: str, bold: bool = False, size: int = 10):
    from docx.oxml.ns import qn
    from docx.shared import Pt

    cell.text = ""
    paragraph = cell.paragraphs[0]
    run = paragraph.add_run(text)
    run.bold = bold
    run.font.size = Pt(size)
    run.font.name = "宋体"
    run._element.rPr.rFonts.set(qn("w:eastAsia"), "宋体")
    paragraph.alignment = 1


def _render_formula(formula: str, cache_dir: Path) -> Path | None:
    try:
        import matplotlib
        matplotlib.use("Agg")
        from matplotlib import mathtext
    except ImportError:
        return None
    cache_dir.mkdir(parents=True, exist_ok=True)
    name = re.sub(r"[^A-Za-z0-9]", "_", formula)[:40] or "formula"
    out = cache_dir / f"{name}_{abs(hash(formula)) % 100000}.png"
    try:
        mathtext.math_to_image(f"${formula}$", str(out), dpi=220, format="png")
        return out
    except Exception:
        return None


def _html_escape(text: str) -> str:
    return text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


def to_html(markdown: str, title: str) -> str:
    body = []
    in_code = False
    for line in markdown.splitlines():
        if line.strip().startswith("```"):
            if in_code:
                body.append("</pre>")
                in_code = False
            else:
                body.append("<pre>")
                in_code = True
            continue
        if in_code:
            body.append(_html_escape(line))
            continue
        heading = _HEADING_RE.match(line)
        if heading:
            level = len(heading.group("level"))
            body.append(f"<h{level}>{_html_escape(_clean_inline(heading.group('text')))}</h{level}>")
            continue
        if line.strip().startswith("|"):
            body.append(f"<p>{_html_escape(line.strip())}</p>")
            continue
        if line.strip():
            body.append(f"<p>{_html_escape(_clean_inline(line))}</p>")
    css = """
    body{font-family:'SimSun','Songti SC',serif;line-height:1.75;max-width:820px;margin:40px auto;padding:0 24px;color:#111}
    h1,h2,h3,h4{font-family:'SimHei','Heiti SC',sans-serif}
    h1{text-align:center}
    table{border-collapse:collapse;width:100%}td,th{border:1px solid #444;padding:6px}
    pre{background:#f5f5f5;padding:12px;overflow:auto}
    """
    return (
        "<!DOCTYPE html><html lang='zh-CN'><head><meta charset='utf-8'>"
        f"<title>{_html_escape(title)}</title><style>{css}</style></head><body>"
        + "\n".join(body)
        + "</body></html>"
    )


def convert(md_path: str | Path, out_path: str | Path | None = None, *, fallback: bool = True) -> dict:
    md_path = Path(md_path).resolve()
    if not md_path.exists():
        raise ToolError(f"Markdown 不存在: {md_path}")
    markdown = md_path.read_text(encoding="utf-8-sig")
    title = md_path.stem
    for line in markdown.splitlines():
        match = _HEADING_RE.match(line)
        if match and len(match.group("level")) == 1:
            title = _clean_inline(match.group("text"))
            break

    out_path = Path(out_path) if out_path else md_path.with_suffix(".docx")
    if out_path.suffix.lower() != ".docx":
        out_path = out_path.with_suffix(".docx")

    try:
        from docx import Document
        from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_LINE_SPACING
        from docx.oxml.ns import qn
        from docx.shared import Cm, Pt, RGBColor
    except ImportError:
        if not fallback:
            raise ToolError(
                "缺少 python-docx，未生成 DOCX。运行 `python scripts/mm_agent.py doctor --json` 查看；"
                "需要网页稿时改用 export --format html。"
            )
        html_path = out_path.with_suffix(".html")
        html_path.write_text(to_html(markdown, title), encoding="utf-8")
        return {
            "format": "html",
            "output": html_path.as_posix(),
            "warning": "未安装 python-docx，已导出 HTML。安装 python-docx 后可导出 DOCX。",
            "generated_at": now_iso(),
        }

    document = Document()
    section = document.sections[0]
    section.page_height = Cm(29.7)
    section.page_width = Cm(21.0)
    section.top_margin = Cm(2.54)
    section.bottom_margin = Cm(2.54)
    section.left_margin = Cm(3.17)
    section.right_margin = Cm(3.17)

    normal = document.styles["Normal"]
    normal.font.name = "宋体"
    normal.font.size = Pt(12)
    normal.element.rPr.rFonts.set(qn("w:eastAsia"), "宋体")
    normal.paragraph_format.line_spacing_rule = WD_LINE_SPACING.ONE_POINT_FIVE
    normal.paragraph_format.space_after = Pt(0)

    warnings = []
    formula_dir = md_path.parent / ".formulas"
    lines = markdown.splitlines()
    idx = 0
    first_heading = True

    while idx < len(lines):
        line = lines[idx]

        if line.strip().startswith("```"):
            idx += 1
            code_lines = []
            while idx < len(lines) and not lines[idx].strip().startswith("```"):
                code_lines.append(lines[idx])
                idx += 1
            idx += 1
            paragraph = document.add_paragraph()
            run = paragraph.add_run("\n".join(code_lines))
            run.font.name = "Consolas"
            run.font.size = Pt(9)
            paragraph.paragraph_format.line_spacing = 1.0
            continue

        heading = _HEADING_RE.match(line)
        if heading:
            level = len(heading.group("level"))
            text = _clean_inline(heading.group("text"))
            paragraph = document.add_heading(level=min(level, 4))
            run = paragraph.add_run(text)
            run.font.name = "黑体"
            run._element.rPr.rFonts.set(qn("w:eastAsia"), "黑体")
            run.font.color.rgb = RGBColor(0, 0, 0)
            run.font.size = Pt({1: 20, 2: 15, 3: 13, 4: 12}.get(level, 12))
            run.bold = True
            if level == 1 and first_heading:
                paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
                first_heading = False
            idx += 1
            continue

        if line.strip().startswith("|"):
            rows, idx = _table_block(lines, idx)
            if rows:
                cols = max(len(r) for r in rows)
                table = document.add_table(rows=0, cols=cols)
                table.style = "Table Grid"
                for r_idx, row in enumerate(rows):
                    cells = table.add_row().cells
                    for c_idx in range(cols):
                        text = row[c_idx] if c_idx < len(row) else ""
                        _set_cell_text(cells[c_idx], text, bold=(r_idx == 0))
                document.add_paragraph()
            continue

        image = _IMAGE_RE.match(line.strip())
        if image:
            rel = image.group("path").strip().strip("<>")
            image_path = Path(rel)
            if not image_path.is_absolute():
                image_path = (md_path.parent / rel).resolve()
                if not image_path.exists():
                    image_path = (md_path.parent.parent / rel).resolve()
            if image_path.exists():
                paragraph = document.add_paragraph()
                paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
                run = paragraph.add_run()
                try:
                    run.add_picture(str(image_path), width=Cm(14))
                except Exception as exc:
                    warnings.append(f"图片插入失败 {rel}: {exc}")
                    paragraph.add_run(f"[图片无法插入: {rel}]")
                caption = _clean_inline(image.group("alt"))
                if caption:
                    cap = document.add_paragraph()
                    cap.alignment = WD_ALIGN_PARAGRAPH.CENTER
                    cap_run = cap.add_run(caption)
                    cap_run.italic = True
                    cap_run.font.size = Pt(10)
            else:
                warnings.append(f"图片不存在: {rel}")
                document.add_paragraph(f"[缺失图片: {rel}]")
            idx += 1
            continue

        formula = _FORMULA_RE.match(line)
        if formula:
            rendered = _render_formula(formula.group("formula"), formula_dir)
            if rendered:
                paragraph = document.add_paragraph()
                paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
                paragraph.add_run().add_picture(str(rendered), width=Cm(9))
            else:
                paragraph = document.add_paragraph(formula.group("formula").strip())
                paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
                warnings.append("公式以文本写入（matplotlib 不可用或公式不受支持）")
            idx += 1
            continue

        if line.strip() in ("---", "***", "___"):
            document.add_paragraph("─" * 30)
            idx += 1
            continue

        list_match = _LIST_RE.match(line)
        if list_match:
            style = "List Number" if re.match(r"^\s*\d+\.", line) else "List Bullet"
            try:
                document.add_paragraph(_clean_inline(list_match.group("text")), style=style)
            except KeyError:
                document.add_paragraph("• " + _clean_inline(list_match.group("text")))
            idx += 1
            continue

        if line.strip().startswith(">"):
            paragraph = document.add_paragraph(_clean_inline(line.lstrip("> ")))
            paragraph.paragraph_format.left_indent = Cm(0.75)
            idx += 1
            continue

        if not line.strip():
            idx += 1
            continue

        buffer = [line]
        idx += 1
        while idx < len(lines):
            nxt = lines[idx]
            if not nxt.strip() or _HEADING_RE.match(nxt) or nxt.strip().startswith(("|", "```", ">", "!")) or _LIST_RE.match(nxt) or _FORMULA_RE.match(nxt):
                break
            buffer.append(nxt)
            idx += 1
        paragraph = document.add_paragraph(_clean_inline("".join(buffer)))
        paragraph.paragraph_format.first_line_indent = Pt(24)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    document.save(str(out_path))
    return {
        "format": "docx",
        "output": out_path.as_posix(),
        "paragraphs": len(document.paragraphs),
        "tables": len(document.tables),
        "warnings": sorted(set(warnings)),
        "generated_at": now_iso(),
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Markdown 论文导出 DOCX")
    parser.add_argument("--md", required=True)
    parser.add_argument("--out", default=None)
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args(argv)
    try:
        result = convert(args.md, args.out)
    except ToolError as exc:
        print(f"错误: {exc}", file=sys.stderr)
        return 2
    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        print(f"已导出 {result['format'].upper()}: {result['output']}")
        for warning in result.get("warnings", []):
            print(f"  提示: {warning}", file=sys.stderr)
        if result.get("warning"):
            print(f"  提示: {result['warning']}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
