# -*- coding: utf-8 -*-
"""把标准化论文 Markdown 排版成 DOCX（确定性，不调用 LLM）。

用法：
    python build_paper_docx.py --markdown paper/paper_v1.0.md --out paper/paper_v1.0.docx \
        [--base-dir paper] [--title "论文题目"] [--toc] [--header "页眉文字"]

Markdown 契约见 mm-5-CUMCM论文模板/references/标准化论文格式规范.md：
- 第一个 "# " 是题目；其余 "# " 是章标题（一、二、…）；"## " 节；"### " 小节。
- "**作者：**" / "**单位：**" 仅在模板要求时出现，位于题目之后、摘要之前。
- "## 摘要" 下为摘要正文；"**关键词：**" 一行，词间用中文分号「；」。
- "<!-- toc -->" 单独一行表示生成目录页；也可用 --toc 强制生成。
- 图片 "![图 N  标题](相对路径)" 单独成行；表格用 "表 N  标题" + 管道表。
- 公式用独立 "$$ … \\tag{N} $$"。

版式来自用户指定参考 PDF 的字体元数据与坐标测量：
A4，上下 2.54 cm、左右约 3.175 cm；题目黑体 16 pt，一级/摘要标题黑体 14 pt，
二/三级标题黑体 12 pt；正文宋体 12 pt，Times New Roman 西文，固定 19.5 pt 行距、首行 24 pt。
题注宋体 10 pt，表格/参考文献宋体 12 pt，页码 9 pt。PDF 坐标只能近似复现段落设置。
公式优先转 OMML（需要 latex2mathml 与本机 MML2OMML.XSL），否则退化为 Cambria Math 文本。
"""
from __future__ import annotations

import argparse
import os
import re
import sys
from copy import deepcopy
from pathlib import Path
from typing import List, Optional, Tuple

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.style import WD_STYLE_TYPE
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH, WD_TAB_ALIGNMENT, WD_TAB_LEADER
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls, qn
from docx.shared import Cm, Pt, RGBColor

try:
    from PIL import Image
except Exception:  # noqa: BLE001
    Image = None

TEXT_WIDTH_CM = 21.0 - 3.175 * 2
MAX_IMAGE_WIDTH_CM = 14.5
MAX_IMAGE_HEIGHT_CM = 9.0
FINAL_TEMPLATE = Path(__file__).resolve().parents[1] / "assets" / "数学建模国赛论文模板.docx"


def _fix_stdout() -> None:
    for stream in (sys.stdout, sys.stderr):
        if stream and hasattr(stream, "reconfigure"):
            try:
                stream.reconfigure(encoding="utf-8", errors="replace")
            except Exception:  # noqa: BLE001
                pass


def _set_run_font(run, name: str = "宋体", size: float = 12, bold: bool = False,
                  color: Optional[RGBColor] = None) -> None:
    run.font.name = name
    run.font.size = Pt(size)
    run.font.bold = bold
    if color is not None:
        run.font.color.rgb = color
    rpr = run._element.get_or_add_rPr()
    rfonts = rpr.find(qn("w:rFonts"))
    if rfonts is None:
        rfonts = OxmlElement("w:rFonts")
        rpr.append(rfonts)
    rfonts.set(qn("w:eastAsia"), name)
    latin = name if name in ("Consolas", "Cambria Math") else "Times New Roman"
    rfonts.set(qn("w:ascii"), latin)
    rfonts.set(qn("w:hAnsi"), latin)


def _para_format(p, first_line: bool = True, line_spacing=None,
                 before: float = 0, after: float = 0, align=None,
                 before_lines: Optional[float] = None,
                 after_lines: Optional[float] = None) -> None:
    pf = p.paragraph_format
    pf.line_spacing = Pt(19.5) if line_spacing is None else line_spacing
    pf.space_before = Pt(before)
    pf.space_after = Pt(after)
    pf.first_line_indent = Pt(24) if first_line else Pt(0)
    if align is not None:
        p.alignment = align
    spacing = p._p.get_or_add_pPr().find(qn("w:spacing"))
    if spacing is None:
        spacing = OxmlElement("w:spacing")
        p._p.get_or_add_pPr().append(spacing)
    if before_lines is not None:
        spacing.set(qn("w:beforeLines"), str(int(before_lines * 100)))
    if after_lines is not None:
        spacing.set(qn("w:afterLines"), str(int(after_lines * 100)))


def _set_outline_level(p, level: int) -> None:
    ppr = p._p.get_or_add_pPr()
    outline = OxmlElement("w:outlineLvl")
    outline.set(qn("w:val"), str(level))
    ppr.append(outline)


_INLINE_RE = re.compile(r"(\*\*.+?\*\*|`[^`]+`|\$[^$]+\$)")


_GREEK = {
    "alpha": "α", "beta": "β", "gamma": "γ", "delta": "δ", "epsilon": "ε",
    "theta": "θ", "lambda": "λ", "mu": "μ", "pi": "π", "rho": "ρ",
    "sigma": "σ", "tau": "τ", "phi": "φ", "omega": "ω",
    "Delta": "Δ", "Gamma": "Γ", "Lambda": "Λ", "Omega": "Ω", "Phi": "Φ", "Sigma": "Σ",
}
_SYMBOLS = {
    "bigcap": "∩", "bigcup": "∪", "sum": "Σ", "prod": "Π", "int": "∫",
    "min": "min", "max": "max", "log": "log", "exp": "exp",
    "sin": "sin", "cos": "cos", "tan": "tan", "angle": "∠",
    "le": "≤", "leq": "≤", "ge": "≥", "geq": "≥", "neq": "≠",
    "approx": "≈", "in": "∈", "notin": "∉", "forall": "∀", "exists": "∃",
    "infty": "∞", "cdot": "·", "times": "×", "pm": "±", "mp": "∓",
    "circ": "°", "lVert": "‖", "rVert": "‖", "lvert": "|", "rvert": "|",
}


def _latex_to_text(tex: str) -> str:
    """Readable fallback when OMML is unavailable; not a math renderer."""
    s = tex
    s = re.sub(r"\\(?:left|right|,|;|!|quad|qquad|displaystyle)", "", s)
    s = re.sub(r"\\(?:text|mathrm|mathbf|mathbb)\{([^{}]*)\}", r"\1", s)
    s = re.sub(r"\\frac\{([^{}]*)\}\{([^{}]*)\}", r"(\1)/(\2)", s)
    s = re.sub(r"\\sqrt\{([^{}]*)\}", r"√(\1)", s)
    s = s.replace(r"\(", "(").replace(r"\)", ")")
    s = s.replace(r"\{", "{").replace(r"\}", "}")
    for name, glyph in _GREEK.items():
        s = re.sub(r"\\" + name + r"(?![a-zA-Z])", glyph, s)
    for name, glyph in _SYMBOLS.items():
        s = re.sub(r"\\" + name + r"(?![a-zA-Z])", glyph, s)
    s = re.sub(r"\\([a-zA-Z]+)", r"\1", s)
    s = s.replace("{", "(").replace("}", ")")
    s = re.sub(r"\^\s*°", "°", s)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def _add_inline(p, text: str, name: str = "宋体", size: float = 12) -> None:
    for token in _INLINE_RE.split(text):
        if not token:
            continue
        if token.startswith("**") and token.endswith("**") and len(token) > 4:
            r = p.add_run(token[2:-2])
            _set_run_font(r, name, size, bold=True)
        elif token.startswith("`") and token.endswith("`") and len(token) > 2:
            r = p.add_run(token[1:-1])
            _set_run_font(r, "Consolas", size - 0.5)
        elif token.startswith("$") and token.endswith("$") and len(token) > 2:
            r = p.add_run(_latex_to_text(token[1:-1]))
            _set_run_font(r, "Cambria Math", size)
        else:
            r = p.add_run(token)
            _set_run_font(r, name, size)


def _add_paragraph(doc, text: str, first_line: bool = True, size: float = 12,
                   name: str = "宋体", align=WD_ALIGN_PARAGRAPH.JUSTIFY,
                   before: float = 0, after: float = 0,
                   line_spacing=None):
    p = doc.add_paragraph()
    _para_format(p, first_line=first_line, line_spacing=line_spacing,
                 before=before, after=after, align=align)
    _add_inline(p, text, name=name, size=size)
    return p


_AUTHOR_RE = re.compile(r"^\s*(?:\*\*)?作者(?:姓名)?\s*[：:](?:\*\*)?\s*(.*)$")
_AFFILIATION_RE = re.compile(r"^\s*(?:\*\*)?(?:作者单位|单位)\s*[：:](?:\*\*)?\s*(.*)$")
_KEYWORDS_RE = re.compile(r"^\s*(?:\*\*)?关键词\s*[：:](?:\*\*)?\s*(.*)$")


def _add_front_matter(doc, text: str, kind: str) -> None:
    """作者姓名/单位：仅模板要求时出现，按格式表排版。"""
    p = doc.add_paragraph()
    name = "楷体" if kind == "author" else "宋体"
    size = 14 if kind == "author" else 9
    _para_format(p, first_line=False, line_spacing=1.5 if kind == "author" else 1.0,
                 before=0, after=6 if kind == "author" else 12,
                 align=WD_ALIGN_PARAGRAPH.CENTER)
    _add_inline(p, text.strip(), name=name, size=size)


def _add_keywords(doc, line: str) -> None:
    """关键词行：标签黑体、内容宋体，词间保留作者写入的中文分号。"""
    m = _KEYWORDS_RE.match(line)
    content = m.group(1).strip() if m else line.strip()
    p = doc.add_paragraph()
    _para_format(p, first_line=True, before=0, after=0,
                 align=WD_ALIGN_PARAGRAPH.LEFT)
    label = p.add_run("关键词：")
    _set_run_font(label, "黑体", 12)
    if content:
        r = p.add_run(content)
        _set_run_font(r, "宋体", 12)


def _add_heading(doc, text: str, level: int, sample=None):
    p = doc.add_paragraph()
    if level == 0:
        _para_format(p, first_line=False, line_spacing=Pt(31.1), before=0, after=0,
                     align=WD_ALIGN_PARAGRAPH.CENTER)
        r = p.add_run(text)
        _set_run_font(r, "黑体", 16)
    elif level == 1:
        _para_format(p, first_line=False, line_spacing=Pt(22.5), before=0, after=0,
                     align=WD_ALIGN_PARAGRAPH.CENTER)
        _set_outline_level(p, 0)
        r = p.add_run(text)
        _set_run_font(r, "黑体", 14)
    elif level == 2:
        _para_format(p, first_line=False, before=0, after=0,
                     align=WD_ALIGN_PARAGRAPH.LEFT)
        _set_outline_level(p, 1)
        r = p.add_run(text)
        _set_run_font(r, "黑体", 12)
    elif level == 3:
        _para_format(p, first_line=False, before=0, after=0,
                     align=WD_ALIGN_PARAGRAPH.LEFT)
        _set_outline_level(p, 2)
        r = p.add_run(text)
        _set_run_font(r, "黑体", 12)
    elif level == 5:  # 目录标题：黑体三号居中，段前段后各 1 行
        _para_format(p, first_line=False, line_spacing=1.5, before=0, after=0,
                     align=WD_ALIGN_PARAGRAPH.CENTER,
                     before_lines=1, after_lines=1)
        r = p.add_run(text)
        _set_run_font(r, "黑体", 16)
    else:
        _para_format(p, first_line=False, line_spacing=Pt(27), before=0, after=0,
                     align=WD_ALIGN_PARAGRAPH.CENTER)
        r = p.add_run(text)
        _set_run_font(r, "黑体", 14)
    if sample is not None:
        _apply_template_paragraph(p, sample)
        if 1 <= level <= 3:
            _set_outline_level(p, level - 1)
        p.paragraph_format.keep_with_next = True
        r._r.replace(r._r.rPr, deepcopy(sample.runs[0]._r.rPr))
    return p


def _add_toc_styles(doc) -> None:
    for style_name, font_name in (("toc 1", "黑体"), ("toc 2", "宋体")):
        try:
            style = doc.styles[style_name]
        except KeyError:
            style = doc.styles.add_style(style_name, WD_STYLE_TYPE.PARAGRAPH)
        style.element.set(qn("w:styleId"), "TOC1" if style_name == "toc 1" else "TOC2")
        style.font.name = font_name
        style.font.size = Pt(12)
        rpr = style.element.get_or_add_rPr()
        rfonts = rpr.find(qn("w:rFonts"))
        if rfonts is None:
            rfonts = OxmlElement("w:rFonts")
            rpr.append(rfonts)
        rfonts.set(qn("w:eastAsia"), font_name)
        rfonts.set(qn("w:ascii"), "Times New Roman")
        rfonts.set(qn("w:hAnsi"), "Times New Roman")
        style.paragraph_format.line_spacing = 1.5
        style.paragraph_format.tab_stops.add_tab_stop(
            Cm(TEXT_WIDTH_CM), WD_TAB_ALIGNMENT.RIGHT, WD_TAB_LEADER.DOTS)


def _add_toc(doc) -> None:
    _add_toc_styles(doc)
    _add_heading(doc, "目录", 5)
    p = doc.add_paragraph()
    _para_format(p, first_line=False, line_spacing=1.5, before=0, after=0,
                 align=WD_ALIGN_PARAGRAPH.LEFT)
    field = OxmlElement("w:fldSimple")
    field.set(qn("w:instr"), r'TOC \o "1-2" \h \z \u')
    run = OxmlElement("w:r")
    text = OxmlElement("w:t")
    text.set(qn("xml:space"), "preserve")
    text.text = "打开 Word/WPS 后按 F9 或右键“更新域”生成目录页码。"
    run.append(text)
    field.append(run)
    p._p.append(field)


def _add_caption(doc, text: str, before: float = 6, after: float = 6) -> None:
    p = doc.add_paragraph()
    _para_format(p, first_line=False, line_spacing=1.0, before=before, after=after,
                 align=WD_ALIGN_PARAGRAPH.CENTER)
    r = p.add_run(text)
    _set_run_font(r, "宋体", 10)


def _add_page_number_footer(section) -> None:
    footer = section.footer
    p = footer.paragraphs[0] if footer.paragraphs else footer.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    fld_begin = OxmlElement("w:fldChar")
    fld_begin.set(qn("w:fldCharType"), "begin")
    instr = OxmlElement("w:instrText")
    instr.set(qn("xml:space"), "preserve")
    instr.text = " PAGE "
    fld_sep = OxmlElement("w:fldChar")
    fld_sep.set(qn("w:fldCharType"), "separate")
    fld_end = OxmlElement("w:fldChar")
    fld_end.set(qn("w:fldCharType"), "end")
    for node in (fld_begin, instr, fld_sep, fld_end):
        run = p.add_run()
        run._r.append(node)
        _set_run_font(run, "宋体", 9)


def _mml_to_omml(mathml: str):
    """Try to convert MathML to OMML with the Office XSL, returning an element or None."""
    candidates = [
        Path(r"C:\Program Files\Microsoft Office\root\Office16\MML2OMML.XSL"),
        Path(r"C:\Program Files (x86)\Microsoft Office\root\Office16\MML2OMML.XSL"),
        Path(r"C:\Program Files\Microsoft Office\Office16\MML2OMML.XSL"),
        Path(r"C:\Program Files (x86)\Microsoft Office\Office16\MML2OMML.XSL"),
    ]
    xsl_path = next((p for p in candidates if p.is_file()), None)
    if not xsl_path:
        return None
    try:
        from lxml import etree
        xsl = etree.parse(str(xsl_path))
        transform = etree.XSLT(xsl)
        source = etree.fromstring(mathml.encode("utf-8"))
        result = transform(source)
        return etree.fromstring(etree.tostring(result))
    except Exception:  # noqa: BLE001
        return None


def _add_equation(doc, tex: str, number: str) -> None:
    tex = re.sub(r"\\tag\{[^}]*\}", "", tex).strip()
    p = doc.add_paragraph()
    _para_format(p, first_line=False, line_spacing=1.2, before=6, after=6,
                 align=WD_ALIGN_PARAGRAPH.LEFT)
    section = doc.sections[-1]
    width = section.page_width - section.left_margin - section.right_margin
    p.paragraph_format.tab_stops.add_tab_stop(width // 2, WD_TAB_ALIGNMENT.CENTER)
    p.paragraph_format.tab_stops.add_tab_stop(width, WD_TAB_ALIGNMENT.RIGHT)
    p.add_run("\t")
    omml = None
    try:
        from latex2mathml.converter import convert
        mathml = convert(tex, display="block")
        omml = _mml_to_omml(mathml)
    except Exception:  # noqa: BLE001
        omml = None
    if omml is not None:
        p._p.append(omml)
    else:
        r = p.add_run(_latex_to_text(tex))
        _set_run_font(r, "Cambria Math", 11)
    r = p.add_run("\t(" + number + ")")
    _set_run_font(r, "宋体", 11)


def _set_cell_text(cell, text: str, bold: bool = False, align=WD_ALIGN_PARAGRAPH.CENTER) -> None:
    cell.text = ""
    p = cell.paragraphs[0]
    p.alignment = align
    p.paragraph_format.line_spacing = 1.0
    p.paragraph_format.space_before = Pt(2)
    p.paragraph_format.space_after = Pt(2)
    _add_inline(p, text.strip(), name="宋体", size=12)
    if bold:
        for run in p.runs:
            run.font.bold = True


def _set_three_line_borders(table) -> None:
    tbl = table._tbl
    tbl_pr = tbl.tblPr
    borders = OxmlElement("w:tblBorders")
    for edge in ("top", "bottom"):
        el = OxmlElement(f"w:{edge}")
        el.set(qn("w:val"), "single")
        el.set(qn("w:sz"), "8")
        el.set(qn("w:space"), "0")
        el.set(qn("w:color"), "000000")
        borders.append(el)
    for edge in ("left", "right", "insideH", "insideV"):
        el = OxmlElement(f"w:{edge}")
        el.set(qn("w:val"), "nil")
        borders.append(el)
    tbl_pr.append(borders)
    # header bottom border
    if table.rows:
        for cell in table.rows[0].cells:
            tc_pr = cell._tc.get_or_add_tcPr()
            tc_borders = OxmlElement("w:tcBorders")
            bottom = OxmlElement("w:bottom")
            bottom.set(qn("w:val"), "single")
            bottom.set(qn("w:sz"), "6")
            bottom.set(qn("w:space"), "0")
            bottom.set(qn("w:color"), "000000")
            tc_borders.append(bottom)
            tc_pr.append(tc_borders)


def _split_pipe_row(line: str) -> List[str]:
    line = line.strip()
    if line.startswith("|"):
        line = line[1:]
    if line.endswith("|"):
        line = line[:-1]
    return [cell.strip() for cell in line.split("|")]


def _is_separator_row(cells: List[str]) -> bool:
    return bool(cells) and all(re.fullmatch(r":?-{2,}:?", c.replace(" ", "")) for c in cells)


def _add_table(doc, caption: Optional[str], rows: List[List[str]]) -> None:
    if caption:
        _add_caption(doc, caption, before=8, after=4)
    if not rows:
        return
    ncols = max(len(r) for r in rows)
    table = doc.add_table(rows=len(rows), cols=ncols)
    table.alignment = WD_TABLE_ALIGNMENT.CENTER
    table.autofit = True
    for ri, row in enumerate(rows):
        for ci in range(ncols):
            text = row[ci] if ci < len(row) else ""
            _set_cell_text(table.cell(ri, ci), text, bold=(ri == 0))
    _set_three_line_borders(table)
    # small spacer
    sp = doc.add_paragraph()
    sp.paragraph_format.space_before = Pt(0)
    sp.paragraph_format.space_after = Pt(0)
    sp.paragraph_format.line_spacing = 0.6


def _add_image(doc, alt: str, rel_path: str, base_dir: Path) -> None:
    path = (base_dir / rel_path).resolve() if not os.path.isabs(rel_path) else Path(rel_path)
    p = doc.add_paragraph()
    _para_format(p, first_line=False, line_spacing=1.0, before=6, after=2,
                 align=WD_ALIGN_PARAGRAPH.CENTER)
    if not path.is_file():
        r = p.add_run(f"【缺图：{rel_path}】")
        _set_run_font(r, "宋体", 10.5, color=RGBColor(0xB8, 0x54, 0x3A))
    else:
        width = Cm(MAX_IMAGE_WIDTH_CM)
        if Image is not None:
            try:
                with Image.open(path) as im:
                    px_w, px_h = im.size
                if px_w > 0:
                    height_cm = MAX_IMAGE_WIDTH_CM * px_h / px_w
                    if height_cm > MAX_IMAGE_HEIGHT_CM:
                        height_cm = MAX_IMAGE_HEIGHT_CM
                        width = Cm(height_cm * px_w / px_h)
                    else:
                        width = Cm(MAX_IMAGE_WIDTH_CM)
            except Exception:  # noqa: BLE001
                pass
        run = p.add_run()
        run.add_picture(str(path), width=width)
    if alt.strip():
        _add_caption(doc, alt.strip(), before=2, after=8)


def _read_math_block(lines: List[str], start: int) -> Tuple[str, int]:
    """Return (tex, next_index) for a $$ block starting at line start."""
    first = lines[start].strip()
    if first.startswith("$$") and first.endswith("$$") and len(first) > 4:
        return first[2:-2].strip(), start + 1
    buf = [first[2:].strip()] if first.startswith("$$") else []
    i = start + 1
    while i < len(lines):
        line = lines[i]
        if "$$" in line:
            buf.append(line.split("$$")[0].strip())
            return "\n".join(x for x in buf if x).strip(), i + 1
        buf.append(line.strip())
        i += 1
    return "\n".join(buf).strip(), i


def _apply_template_paragraph(paragraph, sample):
    paragraph._p.replace(paragraph._p.pPr, deepcopy(sample._p.pPr))


def _load_final_template():
    doc = Document(str(FINAL_TEMPLATE))
    paragraphs = doc.paragraphs
    patterns = {
        0: r"^（论文题目",
        1: r"^一、问题重述$",
        2: r"^1\.1 问题背景$",
        3: r"^5\.1\.1 模型的建立$",
        4: r"^摘\s*要$",
        "body": r"^本文针对",
        "keywords": r"^关键词：",
        "references": r"^\[1\] 作者",
    }
    samples = {
        key: next(p for p in paragraphs if re.search(pattern, p.text))
        for key, pattern in patterns.items()
    }
    # Keep the cover, numbering page, and their section breaks. Replace the sample paper.
    body = doc._element.body
    for element in list(body)[list(body).index(samples[0]._p):-1]:
        body.remove(element)
    for paragraph in paragraphs:
        if paragraph.text.startswith("【写作提示】") and paragraph._p.getparent() is body:
            body.remove(paragraph._p)
    return doc, samples


def _load_legacy_document(header):
    doc = Document()
    section = doc.sections[0]
    section.page_width = Cm(21.0)
    section.page_height = Cm(29.7)
    section.top_margin = Cm(2.54)
    section.bottom_margin = Cm(2.54)
    section.left_margin = Cm(3.175)
    section.right_margin = Cm(3.175)
    _add_page_number_footer(section)
    if header:
        hp = section.header.paragraphs[0] if section.header.paragraphs else section.header.add_paragraph()
        hp.alignment = WD_ALIGN_PARAGRAPH.CENTER
        hr = hp.add_run(header)
        _set_run_font(hr, "宋体", 9)

    normal = doc.styles["Normal"]
    normal.font.name = "宋体"
    normal.font.size = Pt(12)
    normal_rfonts = normal.element.get_or_add_rPr().get_or_add_rFonts()
    normal_rfonts.set(qn("w:eastAsia"), "宋体")
    normal_rfonts.set(qn("w:ascii"), "Times New Roman")
    normal_rfonts.set(qn("w:hAnsi"), "Times New Roman")
    normal.paragraph_format.line_spacing = Pt(19.5)
    return doc


def build(markdown: Path, out: Path, base_dir: Path, title_override: Optional[str],
          toc: bool = False, header: Optional[str] = None, final: bool = False) -> dict:
    lines = markdown.read_text(encoding="utf-8").splitlines()
    if final:
        if toc or header or any(re.fullmatch(r"\s*<!--\s*toc\s*-->\s*", line, re.I) for line in lines):
            raise ValueError("国赛论文模板不含目录或自定义页眉")
        doc, samples = _load_final_template()
    else:
        doc, samples = _load_legacy_document(header), {}

    stats = {"title": "", "headings": 0, "paragraphs": 0, "figures": 0,
             "tables": 0, "equations": 0, "pictures_missing": 0, "omml_fallback": 0,
             "toc": 0, "format_profile": FINAL_TEMPLATE.stem if final else "microgrid-reference-20261104"}

    first_heading_seen = False
    first_chapter_seen = False
    keywords_seen = False
    toc_inserted = False
    in_references = False
    pending_page_break = False
    i = 0
    para_buf: List[str] = []

    def flush_paragraph():
        nonlocal para_buf
        text = "".join(para_buf).strip()
        if text:
            if in_references:
                p = _add_paragraph(doc, text, first_line=False, size=10.5 if final else 12)
            else:
                p = _add_paragraph(doc, text)
            if final:
                _apply_template_paragraph(p, samples["references" if in_references else "body"])
            stats["paragraphs"] += 1
        para_buf = []

    def insert_toc():
        nonlocal toc_inserted, first_chapter_seen
        if toc_inserted:
            return
        _add_toc(doc)
        doc.add_page_break()
        toc_inserted = True
        first_chapter_seen = True
        stats["toc"] = 1

    while i < len(lines):
        raw = lines[i]
        line = raw.strip()

        if not line:
            flush_paragraph()
            i += 1
            continue

        if line.lower().startswith("<!--") and "toc" in line.lower():
            flush_paragraph()
            if not toc_inserted:
                doc.add_page_break()
                insert_toc()
            i += 1
            continue

        if line.startswith("```"):
            flush_paragraph()
            lang = line[3:].strip()
            i += 1
            code_lines = []
            while i < len(lines) and not lines[i].strip().startswith("```"):
                code_lines.append(lines[i])
                i += 1
            i += 1
            p = doc.add_paragraph()
            _para_format(p, first_line=False, line_spacing=1.0, before=4, after=4,
                         align=WD_ALIGN_PARAGRAPH.LEFT)
            for k, code in enumerate(code_lines):
                if k:
                    p.add_run().add_break()
                r = p.add_run(code)
                _set_run_font(r, "Consolas", 9.5)
            continue

        if line.startswith("$$"):
            flush_paragraph()
            tex, i = _read_math_block(lines, i)
            m = re.search(r"\\tag\{([^}]*)\}", tex)
            number = m.group(1).strip() if m else str(stats["equations"] + 1)
            _add_equation(doc, tex, number)
            stats["equations"] += 1
            continue

        m = re.match(r"!\[([^\]]*)\]\(([^)]+)\)", line)
        if m:
            flush_paragraph()
            alt, rel = m.group(1), m.group(2)
            try:
                _add_image(doc, alt, rel, base_dir)
            except Exception:  # noqa: BLE001
                p = doc.add_paragraph()
                r = p.add_run(f"【缺图：{rel}】")
                _set_run_font(r, "宋体", 10.5, color=RGBColor(0xB8, 0x54, 0x3A))
                stats["pictures_missing"] += 1
            else:
                stats["figures"] += 1
                if not (base_dir / rel).is_file():
                    stats["pictures_missing"] += 1
            i += 1
            continue

        # table caption + pipe table
        if line.startswith("表") and "|" in (lines[i + 1] if i + 1 < len(lines) else ""):
            flush_paragraph()
            caption = line
            i += 1
            rows: List[List[str]] = []
            while i < len(lines) and "|" in lines[i]:
                cells = _split_pipe_row(lines[i])
                if cells and not _is_separator_row(cells):
                    rows.append(cells)
                i += 1
            _add_table(doc, caption, rows)
            stats["tables"] += 1
            continue

        if line.startswith("|") and i + 1 < len(lines) and "|" in lines[i + 1]:
            flush_paragraph()
            rows = []
            while i < len(lines) and "|" in lines[i]:
                cells = _split_pipe_row(lines[i])
                if cells and not _is_separator_row(cells):
                    rows.append(cells)
                i += 1
            _add_table(doc, None, rows)
            stats["tables"] += 1
            continue

        if line.startswith("# "):
            flush_paragraph()
            text = line[2:].strip()
            if not first_heading_seen:
                stats["title"] = title_override or text
                _add_heading(doc, stats["title"], 0, samples.get(0))
                first_heading_seen = True
            else:
                if text == "摘要":
                    _add_heading(doc, "摘　要" if final else "摘要", 4, samples.get(4))
                else:
                    starts_page = not first_chapter_seen or text == "附录"
                    if toc and not toc_inserted and not first_chapter_seen:
                        doc.add_page_break()
                        insert_toc()
                    elif not final and (
                        starts_page or re.search(r"^(?:[一二三四五六七八九十百]+、)?(?:参考文献|附录)", text)
                    ):
                        doc.add_page_break()
                    first_chapter_seen = True
                    pending_page_break = False
                    in_references = bool(re.search(r"^(?:[一二三四五六七八九十百]+、)?参考文献", text))
                    heading = _add_heading(doc, text, 1, samples.get(1))
                    if final and starts_page:
                        heading.paragraph_format.page_break_before = True
                stats["headings"] += 1
            i += 1
            continue

        if title_override and not first_heading_seen:
            stats["title"] = title_override
            _add_heading(doc, title_override, 0, samples.get(0))
            first_heading_seen = True

        if line.startswith("## "):
            flush_paragraph()
            text = line[3:].strip()
            if text == "摘要":
                _add_heading(doc, "摘　要" if final else "摘要", 4, samples.get(4))
                stats["headings"] += 1
            else:
                _add_heading(doc, text, 2, samples.get(2))
                stats["headings"] += 1
            i += 1
            continue

        if line.startswith("### "):
            flush_paragraph()
            _add_heading(doc, line[4:].strip(), 3, samples.get(3))
            stats["headings"] += 1
            i += 1
            continue

        if _AUTHOR_RE.match(line):
            if final:
                raise ValueError("国赛论文模板的作者信息仅在承诺书中填写")
            flush_paragraph()
            _add_front_matter(doc, line, "author")
            stats["paragraphs"] += 1
            i += 1
            continue

        if _AFFILIATION_RE.match(line):
            if final:
                raise ValueError("国赛论文模板的单位信息仅在承诺书中填写")
            flush_paragraph()
            _add_front_matter(doc, line, "affiliation")
            stats["paragraphs"] += 1
            i += 1
            continue

        if _KEYWORDS_RE.match(line):
            flush_paragraph()
            _add_keywords(doc, line)
            if final:
                _apply_template_paragraph(doc.paragraphs[-1], samples["keywords"])
            stats["paragraphs"] += 1
            keywords_seen = True
            pending_page_break = True
            i += 1
            continue

        if line.startswith(">"):
            flush_paragraph()
            _add_paragraph(doc, line.lstrip("> ").strip(), first_line=False,
                           align=WD_ALIGN_PARAGRAPH.LEFT)
            stats["paragraphs"] += 1
            i += 1
            continue

        if re.match(r"^[（(]\s*\d+\s*[）)]", line):
            flush_paragraph()
            p = doc.add_paragraph()
            _para_format(p, first_line=True, before=2, after=2,
                         align=WD_ALIGN_PARAGRAPH.JUSTIFY)
            _add_inline(p, line)
            stats["paragraphs"] += 1
            i += 1
            continue

        if re.match(r"^[-*]\s+", line):
            flush_paragraph()
            p = doc.add_paragraph()
            _para_format(p, first_line=False, before=2, after=2,
                         align=WD_ALIGN_PARAGRAPH.JUSTIFY)
            p.paragraph_format.left_indent = Cm(0.74)
            p.paragraph_format.first_line_indent = Cm(-0.37)
            _add_inline(p, "• " + re.sub(r"^[-*]\s+", "", line))
            stats["paragraphs"] += 1
            i += 1
            continue

        if re.match(r"^\d+[.、]\s+", line):
            flush_paragraph()
            p = doc.add_paragraph()
            _para_format(p, first_line=False, before=2, after=2,
                         align=WD_ALIGN_PARAGRAPH.JUSTIFY)
            p.paragraph_format.left_indent = Cm(0.74)
            p.paragraph_format.first_line_indent = Cm(-0.37)
            _add_inline(p, line)
            stats["paragraphs"] += 1
            i += 1
            continue

        if line in ("---", "***", "___"):
            flush_paragraph()
            i += 1
            continue

        if line.lower().startswith("<!--") and "pagebreak" in line.lower():
            flush_paragraph()
            doc.add_page_break()
            i += 1
            continue

        if final and in_references and re.match(r"^\[\d+\]", line):
            flush_paragraph()
        para_buf.append(line)
        i += 1

    flush_paragraph()
    if title_override and stats["title"] != title_override:
        stats["title"] = title_override
    doc.core_properties.title = stats["title"] or (title_override or "")
    out.parent.mkdir(parents=True, exist_ok=True)
    doc.save(str(out))
    stats["docx"] = str(out)
    stats["keywords_seen"] = keywords_seen
    return stats


def main() -> int:
    _fix_stdout()
    parser = argparse.ArgumentParser(description="Build a standardized CUMCM paper DOCX from Markdown")
    parser.add_argument("--markdown", required=True, help="paper_v1.x.md")
    parser.add_argument("--out", required=True, help="output .docx")
    parser.add_argument("--base-dir", default=None, help="base dir for image paths (default: markdown parent)")
    parser.add_argument("--title", default=None, help="override paper title")
    parser.add_argument("--toc", action="store_true", help="insert a TOC page after the abstract (marker <!-- toc --> also works)")
    parser.add_argument("--header", default=None, help="optional header text (宋体小五，居中)")
    parser.add_argument("--final", action="store_true", help="套用固定国赛模板并保留承诺书与编号页")
    args = parser.parse_args()

    markdown = Path(args.markdown)
    if not markdown.is_file():
        raise SystemExit(f"Markdown 不存在：{markdown}")
    base_dir = Path(args.base_dir) if args.base_dir else markdown.parent
    out = Path(args.out)
    try:
        stats = build(markdown, out, base_dir, args.title, toc=args.toc, header=args.header, final=args.final)
    except ValueError as exc:
        parser.error(str(exc))
    print("DOCX 已生成")
    for key in ("title", "headings", "paragraphs", "figures", "tables", "equations",
                "pictures_missing", "toc", "docx"):
        print(f"  {key}: {stats.get(key)}")
    if stats.get("pictures_missing"):
        print(f"! 缺图 {stats['pictures_missing']} 张；请补图后重跑。")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
