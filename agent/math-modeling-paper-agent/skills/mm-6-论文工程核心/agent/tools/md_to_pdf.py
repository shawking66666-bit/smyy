"""Markdown 论文转 PDF。

链路：Markdown -> HTML（含 MathML 公式）-> Edge/Chrome 无头打印 -> PyMuPDF 补页码与书签。
不依赖 LaTeX、pandoc 或第三方文档库；浏览器与 PyMuPDF 均为可选依赖，缺失时给出明确错误。
"""

from __future__ import annotations

import html as html_lib
import json
import os
import re
import shutil
import subprocess
import tempfile
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Optional

GREEK = {
    "alpha": "α", "beta": "β", "gamma": "γ", "delta": "δ", "epsilon": "ε",
    "varepsilon": "ε", "zeta": "ζ", "eta": "η", "theta": "θ", "kappa": "κ",
    "lambda": "λ", "mu": "μ", "nu": "ν", "xi": "ξ", "pi": "π", "rho": "ρ",
    "sigma": "σ", "tau": "τ", "upsilon": "υ", "phi": "φ", "varphi": "φ",
    "chi": "χ", "psi": "ψ", "omega": "ω",
    "Gamma": "Γ", "Delta": "Δ", "Theta": "Θ", "Lambda": "Λ", "Xi": "Ξ",
    "Pi": "Π", "Sigma": "Σ", "Phi": "Φ", "Psi": "Ψ", "Omega": "Ω",
}

SYMBOLS = {
    "le": "≤", "leq": "≤", "ge": "≥", "geq": "≥", "ne": "≠", "neq": "≠",
    "approx": "≈", "equiv": "≡", "cdot": "⋅", "times": "×", "pm": "±",
    "infty": "∞", "in": "∈", "notin": "∉", "to": "→", "rightarrow": "→",
    "leftarrow": "←", "dots": "…", "ldots": "…", "cdots": "⋯",
    "partial": "∂", "nabla": "∇", "forall": "∀", "exists": "∃",
    "subseteq": "⊆", "cup": "∪", "cap": "∩", "circ": "∘",
}

SPACES = {
    ",": "0.1667em", ";": "0.2778em", ":": "0.2222em", "!": "-0.1667em",
    "quad": "1em", "qquad": "2em", " ": "0.25em",
}

FUNCTIONS = {"max", "min", "log", "ln", "exp", "sin", "cos", "tan", "lim", "arg"}


@dataclass
class MNode:
    xml: str
    kind: str = "atom"
    sub: Optional[str] = None
    sup: Optional[str] = None

    def render(self) -> str:
        if self.sub is None and self.sup is None:
            return self.xml
        base = self.xml if self.xml.startswith("<mrow") else f"<mrow>{self.xml}</mrow>"
        if self.sub is not None and self.sup is not None:
            tag = "munderover" if self.kind == "sum" else "msubsup"
            return f"<{tag}>{base}{self.sub}{self.sup}</{tag}>"
        if self.sub is not None:
            tag = "munder" if self.kind == "sum" else "msub"
            return f"<{tag}>{base}{self.sub}</{tag}>"
        tag = "mover" if self.kind == "sum" else "msup"
        return f"<{tag}>{base}{self.sup}</{tag}>"


def _esc(text: str) -> str:
    return html_lib.escape(text, quote=False)


class MathParser:
    def __init__(self, src: str) -> None:
        self.s = src
        self.i = 0

    def _skip(self) -> None:
        while self.i < len(self.s) and self.s[self.i] in " \t\r\n":
            self.i += 1

    def parse(self) -> str:
        nodes = self.parse_list()
        return "<mrow>" + "".join(n.render() for n in nodes) + "</mrow>"

    def parse_list(self, stop: Optional[str] = None) -> list[MNode]:
        nodes: list[MNode] = []
        while True:
            self._skip()
            if self.i >= len(self.s):
                break
            if stop and self.s.startswith(stop, self.i):
                break
            ch = self.s[self.i]
            if ch == "}" or ch == "&" or self.s.startswith("\\\\", self.i):
                break
            if ch in "^_":
                self.i += 1
                arg = self.parse_arg()
                if not nodes:
                    nodes.append(MNode("<mrow></mrow>"))
                last = nodes[-1]
                if ch == "_":
                    last.sub = arg
                else:
                    last.sup = arg
                continue
            node = self.parse_atom()
            if node is not None:
                nodes.append(node)
        return nodes

    def parse_arg(self) -> str:
        self._skip()
        if self.i >= len(self.s):
            return "<mrow></mrow>"
        if self.s[self.i] == "{":
            self.i += 1
            nodes = self.parse_list()
            if self.i < len(self.s) and self.s[self.i] == "}":
                self.i += 1
            return "<mrow>" + "".join(n.render() for n in nodes) + "</mrow>"
        node = self.parse_atom()
        return node.render() if node else "<mrow></mrow>"

    def read_raw_group(self) -> str:
        self._skip()
        if self.i >= len(self.s) or self.s[self.i] != "{":
            return ""
        depth = 0
        start = self.i + 1
        while self.i < len(self.s):
            ch = self.s[self.i]
            if ch == "{":
                depth += 1
            elif ch == "}":
                depth -= 1
                if depth == 0:
                    self.i += 1
                    return self.s[start:self.i - 1]
            self.i += 1
        return self.s[start:]

    def read_delim(self) -> str:
        self._skip()
        if self.i >= len(self.s):
            return ""
        ch = self.s[self.i]
        if ch == "\\":
            self.i += 1
            if self.i < len(self.s) and self.s[self.i].isalpha():
                j = self.i
                while j < len(self.s) and self.s[j].isalpha():
                    j += 1
                name = self.s[self.i:j]
                self.i = j
                return _esc(SYMBOLS.get(name, ""))
            ch = self.s[self.i] if self.i < len(self.s) else ""
            self.i += 1
            return _esc(ch)
        self.i += 1
        return "" if ch == "." else _esc(ch)

    def parse_atom(self) -> Optional[MNode]:
        self._skip()
        if self.i >= len(self.s):
            return None
        ch = self.s[self.i]
        if ch == "{":
            self.i += 1
            nodes = self.parse_list()
            if self.i < len(self.s) and self.s[self.i] == "}":
                self.i += 1
            return MNode("<mrow>" + "".join(n.render() for n in nodes) + "</mrow>")
        if ch == "\\":
            return self.parse_command()
        if ch.isdigit():
            j = self.i
            while j < len(self.s) and (self.s[j].isdigit() or self.s[j] == "."):
                j += 1
            text = self.s[self.i:j]
            self.i = j
            return MNode(f"<mn>{text}</mn>")
        if ch.isalpha() and ord(ch) < 128:
            self.i += 1
            return MNode(f"<mi>{ch}</mi>")
        self.i += 1
        if ch == "-":
            return MNode("<mo>−</mo>")
        if ch == "'":
            return MNode("<mo>′</mo>")
        if ch in "()[]|":
            return MNode(f'<mo fence="true">{_esc(ch)}</mo>')
        return MNode(f"<mo>{_esc(ch)}</mo>")

    def parse_command(self) -> Optional[MNode]:
        self.i += 1
        if self.i >= len(self.s):
            return None
        if self.s[self.i].isalpha():
            j = self.i
            while j < len(self.s) and self.s[j].isalpha():
                j += 1
            name = self.s[self.i:j]
            self.i = j
        else:
            name = self.s[self.i]
            self.i += 1

        if name in ("frac", "dfrac", "tfrac"):
            num = self.parse_arg()
            den = self.parse_arg()
            return MNode(f"<mfrac>{num}{den}</mfrac>")
        if name in ("sum", "prod", "int"):
            symbol = {"sum": "∑", "prod": "∏", "int": "∫"}[name]
            return MNode(f"<mo>{symbol}</mo>", kind="sum" if name != "int" else "atom")
        if name in FUNCTIONS:
            return MNode(f'<mi mathvariant="normal">{name}</mi>')
        if name in ("mathrm", "text", "operatorname"):
            raw = self.read_raw_group()
            return MNode(f'<mi mathvariant="normal">{_esc(raw)}</mi>')
        if name in ("bar", "tilde", "hat", "vec"):
            accent = {"bar": "¯", "tilde": "˜", "hat": "ˆ", "vec": "→"}[name]
            arg = self.parse_arg()
            return MNode(f'<mover accent="true">{arg}<mo>{accent}</mo></mover>')
        if name == "underbrace":
            arg = self.parse_arg()
            self._skip()
            if self.i < len(self.s) and self.s[self.i] == "_":
                self.i += 1
                return MNode(f"<munder>{arg}{self.parse_arg()}</munder>")
            return MNode(arg)
        if name == "left":
            left = self.read_delim()
            nodes = self.parse_list(stop="\\right")
            right = ""
            if self.s.startswith("\\right", self.i):
                self.i += len("\\right")
                right = self.read_delim()
            body = "".join(n.render() for n in nodes)
            open_mo = f'<mo fence="true" stretchy="true">{left}</mo>' if left else ""
            close_mo = f'<mo fence="true" stretchy="true">{right}</mo>' if right else ""
            return MNode(f"<mrow>{open_mo}{body}{close_mo}</mrow>")
        if name == "begin":
            return self.parse_environment()
        if name in GREEK:
            return MNode(f"<mi>{GREEK[name]}</mi>")
        if name in SPACES:
            return MNode(f'<mspace width="{SPACES[name]}"/>')
        if name in SYMBOLS:
            return MNode(f"<mo>{SYMBOLS[name]}</mo>")
        if name in ("{", "}", "%", "&", "$", "#", "_"):
            return MNode(f"<mo>{_esc(name)}</mo>")
        if name in ("\\", "cr"):
            return None
        return MNode(f'<mtext>{_esc(name)}</mtext>')

    def parse_environment(self) -> MNode:
        env = self.read_raw_group()
        end = "\\end{" + env + "}"
        j = self.s.find(end, self.i)
        if j < 0:
            self.i = len(self.s)
            return MNode('<mtext>[matrix error]</mtext>')
        body = self.s[self.i:j]
        self.i = j + len(end)
        rows = [r.strip() for r in body.split("\\\\") if r.strip()]
        cells = [r.split("&") for r in rows]
        parts = ['<mtable columnalign="center" columnspacing="0.9em" rowspacing="0.45em">']
        for row in cells:
            parts.append("<mtr>")
            for cell in row:
                parts.append(f"<mtd>{MathParser(cell).parse()}</mtd>")
            parts.append("</mtr>")
        parts.append("</mtable>")
        table = "".join(parts)
        if env == "pmatrix":
            return MNode(f'<mrow><mo fence="true" stretchy="true">(</mo>{table}'
                         f'<mo fence="true" stretchy="true">)</mo></mrow>')
        if env == "bmatrix":
            return MNode(f'<mrow><mo fence="true" stretchy="true">[</mo>{table}'
                         f'<mo fence="true" stretchy="true">]</mo></mrow>')
        return MNode(table)


def latex_to_mathml(src: str, display: bool = False) -> str:
    body = MathParser(src).parse()
    attr = ' display="block"' if display else ""
    return (f'<math xmlns="http://www.w3.org/1998/Math/MathML"{attr} '
            f'style="font-size:1.03em">{body}</math>')


def _render_inline(text: str) -> str:
    parts = re.split(r"(\$[^$\n]+\$)", text)
    out: list[str] = []
    for part in parts:
        if len(part) > 2 and part.startswith("$") and part.endswith("$"):
            out.append(latex_to_mathml(part[1:-1]))
            continue
        seg = _esc(part)
        seg = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", seg)
        seg = re.sub(r"`([^`]+)`", r"<code>\1</code>", seg)
        out.append(seg)
    return "".join(out)


def _split_row(line: str) -> list[str]:
    text = line.strip()
    if text.startswith("|"):
        text = text[1:]
    if text.endswith("|"):
        text = text[:-1]
    return [c.strip() for c in text.split("|")]


def _is_separator(line: str) -> bool:
    cells = _split_row(line)
    return bool(cells) and all(re.fullmatch(r":?-{3,}:?", c) for c in cells)


def _table_html(lines: list[str]) -> str:
    header = _split_row(lines[0])
    aligns: list[str] = []
    if len(lines) > 1 and _is_separator(lines[1]):
        for cell in _split_row(lines[1]):
            if cell.startswith(":") and cell.endswith(":"):
                aligns.append("center")
            elif cell.endswith(":"):
                aligns.append("right")
            else:
                aligns.append("left")
        body = lines[2:]
    else:
        aligns = ["left"] * len(header)
        body = lines[1:]
    while len(aligns) < len(header):
        aligns.append("left")

    def cell(tag: str, text: str, idx: int) -> str:
        align = aligns[idx] if idx < len(aligns) else "left"
        return f'<{tag} style="text-align:{align}">{_render_inline(text)}</{tag}>'

    out = ['<div class="table-wrap"><table><thead><tr>']
    out += [cell("th", c, i) for i, c in enumerate(header)]
    out.append("</tr></thead><tbody>")
    for line in body:
        if not line.strip():
            continue
        cells = _split_row(line)
        out.append("<tr>")
        out += [cell("td", c, i) for i, c in enumerate(cells)]
        out.append("</tr>")
    out.append("</tbody></table></div>")
    return "".join(out)


def _image_html(alt: str, src: str, base_dir: Path, warnings: list[str]) -> str:
    path = (base_dir / src).resolve()
    if not path.exists():
        warnings.append(f"图片不存在: {src}")
        return f'<p class="missing-image">[缺失图片: {_esc(alt)}]</p>'
    uri = path.as_uri()
    caption = f"<figcaption>{_render_inline(alt)}</figcaption>" if alt.strip() else ""
    return f'<figure><img src="{uri}" alt="{_esc(alt)}">{caption}</figure>'


CSS = """
@page { size: A4; margin: 25mm 25mm 25mm 30mm; }
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
html, body { margin: 0; padding: 0; }
body {
  font-family: "SimSun", "Songti SC", "Noto Serif CJK SC", serif;
  font-size: 12pt; line-height: 1.5; color: #000;
  text-align: justify; text-justify: inter-ideograph;
  widows: 2; orphans: 2;
}
.paper-title {
  font-family: "SimHei", "Heiti SC", sans-serif; font-size: 16pt;
  font-weight: 700; text-align: center; line-height: 1.4;
  letter-spacing: 0.02em; margin: 0 0 12pt; text-indent: 0;
}
.abstract-heading {
  font-family: "SimHei", "Heiti SC", sans-serif; font-size: 14pt;
  font-weight: 700; text-align: center; letter-spacing: 0.6em;
  margin: 0 0 10pt; text-indent: 0;
}
p { margin: 0 0 2pt; text-indent: 2em; }
p.no-indent, p.keywords, p.reference, p.plain, figcaption, .table-caption { text-indent: 0; }
p.keywords { margin-top: 8pt; }
p.keywords strong { font-family: "SimHei", "Heiti SC", sans-serif; }
p.reference { margin-bottom: 2pt; padding-left: 2em; text-indent: -2em; }
h2 {
  font-family: "SimHei", "Heiti SC", sans-serif; font-size: 14pt;
  font-weight: 700; margin: 14pt 0 6pt; text-align: left;
  page-break-after: avoid; break-after: avoid;
}
h3 {
  font-family: "SimHei", "Heiti SC", sans-serif; font-size: 12pt;
  font-weight: 700; margin: 10pt 0 4pt;
  page-break-after: avoid; break-after: avoid;
}
h4 {
  font-family: "SimSun", "Songti SC", serif; font-size: 12pt;
  font-weight: 700; margin: 8pt 0 3pt;
  page-break-after: avoid; break-after: avoid;
}
strong { font-family: "SimHei", "Heiti SC", sans-serif; font-weight: 700; }
ul, ol { margin: 2pt 0 6pt; padding-left: 2em; }
li { margin: 0 0 2pt; text-align: justify; text-indent: 0; }
code {
  font-family: Consolas, "Courier New", monospace; font-size: 9.5pt;
}
pre {
  font-family: Consolas, "Courier New", monospace; font-size: 9pt;
  line-height: 1.35; background: #f7f7f7; border: 0.5pt solid #c8c8c8;
  padding: 6pt 8pt; white-space: pre-wrap; word-break: break-all;
  page-break-inside: auto; break-inside: auto; margin: 4pt 0 8pt;
}
pre code { background: none; padding: 0; font-size: 9pt; }
figure {
  margin: 6pt 0 8pt; text-align: center;
  page-break-inside: avoid; break-inside: avoid;
}
figure img { max-width: 100%; max-height: 105mm; }
figcaption {
  font-family: "SimSun", "Songti SC", serif; font-size: 10.5pt;
  text-align: center; margin-top: 3pt;
}
.table-caption {
  font-family: "SimSun", "Songti SC", serif; font-size: 10.5pt;
  text-align: center; margin: 8pt 0 3pt;
  page-break-after: avoid; break-after: avoid;
}
.table-wrap { margin: 0 0 8pt; page-break-inside: auto; break-inside: auto; }
table {
  width: 100%; border-collapse: collapse; font-size: 10.5pt;
  line-height: 1.35; border-top: 1.2pt solid #000;
  border-bottom: 1.2pt solid #000;
}
thead { display: table-header-group; }
th, td { padding: 2.5pt 4pt; vertical-align: middle; }
th {
  font-family: "SimHei", "Heiti SC", sans-serif; font-weight: 700;
  border-bottom: 0.6pt solid #000;
}
td { border: none; }
tr { page-break-inside: avoid; break-inside: avoid; }
.math-block {
  text-align: center; margin: 5pt 0 7pt;
  page-break-inside: avoid; break-inside: avoid;
}
math { font-family: "Cambria Math", "STIX Two Math", "Latin Modern Math", serif; }
.missing-image { color: #000; text-align: center; text-indent: 0; }
.appendix { break-before: page; page-break-before: always; }
.front, .abstract-page {
  break-after: page; page-break-after: always;
}
.commitment { font-size: 12pt; line-height: 1.5; }
.commitment .topline {
  text-align: right; text-indent: 0; margin: 0 0 12mm;
}
.commitment .org {
  font-family: "SimHei", "Heiti SC", sans-serif; font-size: 16pt;
  text-align: center; text-indent: 0; margin: 0 0 3mm;
}
.commitment .doc-title {
  font-family: "SimHei", "Heiti SC", sans-serif; font-size: 22pt;
  text-align: center; letter-spacing: 0.35em; text-indent: 0;
  margin: 0 0 8mm;
}
.commitment p { text-indent: 2em; margin: 0 0 3pt; }
.commitment p.pledge { font-weight: 700; }
.commitment .fields { margin-top: 6mm; }
.commitment .fields p { text-indent: 0; margin: 0 0 4mm; }
.commitment .note {
  font-family: "KaiTi", "Kaiti SC", serif; font-size: 10.5pt;
  text-indent: 2em; margin-top: 6mm;
}
.blank {
  display: inline-block; border-bottom: 0.75pt solid #000;
  height: 1em; vertical-align: baseline;
}
.blank.tiny { width: 10mm; }
.blank.short { width: 22mm; }
.blank.mid { width: 40mm; }
.blank.long { width: 62mm; }
table.number-topline {
  width: 100%; font-size: 9.5pt; margin: 0 0 18mm;
  border: none; border-top: none; border-bottom: none;
}
table.number-topline td {
  border: none; padding: 0; white-space: nowrap;
}
table.number-topline td:last-child { text-align: right; }
.number-page .blank.mid { width: 24mm; }
.number-page .org {
  font-family: "SimHei", "Heiti SC", sans-serif; font-size: 16pt;
  text-align: center; margin: 0 0 3mm;
}
.number-page .doc-title {
  font-family: "SimHei", "Heiti SC", sans-serif; font-size: 22pt;
  text-align: center; letter-spacing: 0.25em; margin: 0 0 10mm;
}
.number-page p { text-indent: 0; }
table.review-table {
  border: 0.75pt solid #000; margin: 3mm 0 10mm;
}
table.review-table th, table.review-table td {
  border: 0.75pt solid #000; height: 12mm; text-align: center;
}
table.review-table th { border-bottom: 0.75pt solid #000; }
.number-page .note {
  font-family: "KaiTi", "Kaiti SC", serif; font-size: 10.5pt;
  text-indent: 2em; margin-top: 12mm;
}
"""

HTML_HEAD = """<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>{title}</title>
<style>{css}</style>
</head>
<body>
"""


def _commitment_html(year: int) -> str:
    return f"""<section class="front commitment">
<p class="topline">赛区评阅编号（由赛区组委会填写）：<span class="blank mid"></span></p>
<p class="org">{year} 高教社杯全国大学生数学建模竞赛</p>
<p class="doc-title">承&nbsp;诺&nbsp;书</p>
<p>我们仔细阅读了《全国大学生数学建模竞赛章程》和《全国大学生数学建模竞赛参赛规则》（以下简称“竞赛章程和参赛规则”，可从 http://www.mcm.edu.cn 下载）。</p>
<p>我们完全清楚，在竞赛开始后参赛队员不能以任何方式，包括电话、电子邮件、“贴吧”、QQ 群、微信群等，与队外的任何人（包括指导教师）交流、讨论与赛题有关的问题；无论主动参与讨论还是被动接收讨论信息都是严重违反竞赛纪律的行为。</p>
<p>我们完全清楚，在竞赛中必须合法合规地使用文献资料和软件工具，不能有任何侵犯知识产权的行为。否则我们将失去评奖资格，并可能受到严肃处理。</p>
<p class="pledge">我们以中国大学生名誉和诚信郑重承诺，严格遵守竞赛章程和参赛规则，以保证竞赛的公正、公平性。如有违反竞赛章程和参赛规则的行为，我们将受到严肃处理。</p>
<p>我们授权全国大学生数学建模竞赛组委会，可将我们的论文以任何形式进行公开展示（包括进行网上公示，在书籍、期刊和其他媒体进行正式或非正式发表等）。</p>
<div class="fields">
<p>我们参赛选择的题号（从 A/B/C/D/E 中选择一项填写）：<span class="blank short"></span></p>
<p>我们的报名参赛队号（12 位数字全国统一编号）：<span class="blank mid"></span></p>
<p>参赛学校（完整的学校全称，不含院系名）：<span class="blank long"></span></p>
<p>参赛队员（打印并签名）：1. <span class="blank short"></span> 2. <span class="blank short"></span> 3. <span class="blank short"></span></p>
<p>指导教师或指导教师组负责人（打印并签名）：<span class="blank long"></span></p>
<p>日期：<span class="blank short"></span>年<span class="blank tiny"></span>月<span class="blank tiny"></span>日</p>
</div>
<p class="note">请勿改动此页内容和格式。此承诺书打印签名后作为纸质论文的封面，注意电子版论文中不得出现此页。以上内容请仔细核对，如填写错误，论文可能被取消评奖资格。</p>
</section>
"""


def _number_page_html(year: int) -> str:
    rows = "".join("<tr><td></td><td></td><td></td></tr>" for _ in range(5))
    return f"""<section class="front number-page">
<table class="number-topline"><tr>
<td>赛区评阅编号：<span class="blank mid"></span>（由赛区填写）</td>
<td>全国评阅编号：<span class="blank mid"></span>（全国组委会填写）</td>
</tr></table>
<p class="org">{year} 高教社杯全国大学生数学建模竞赛</p>
<p class="doc-title">编&nbsp;号&nbsp;专&nbsp;用&nbsp;页</p>
<p>赛区评阅记录（可供赛区评阅时使用）：</p>
<table class="review-table"><thead><tr><th>评阅人</th><th>评分</th><th>备注</th></tr></thead><tbody>{rows}</tbody></table>
<p>送全国评阅统一编号：<span class="blank long"></span></p>
<p>（赛区组委会填写）</p>
<p class="note">请勿改动此页内容和格式。此编号专用页仅供赛区和全国评阅使用，参赛队打印后装订到纸质论文的第二页上。注意电子版论文中不得出现此页。</p>
</section>
"""


def _abstract_page_html(title: str, abstract_html: str, keywords_html: str) -> str:
    return f"""<section class="abstract-page">
<h1 class="paper-title">{title}</h1>
<div class="abstract-heading">摘&nbsp;&nbsp;要</div>
<div class="abstract-body">{abstract_html}</div>
{keywords_html}
</section>
"""


@dataclass
class PaperParts:
    title: str
    abstract_md: str
    keywords: str
    body_md: str
    warnings: list[str]


def split_paper(md: str) -> PaperParts:
    lines = md.splitlines()
    warnings: list[str] = []
    title = ""
    title_idx: Optional[int] = None
    for index, raw in enumerate(lines):
        match = re.match(r"^#\s+(.*)$", raw.strip())
        if match:
            title = match.group(1).strip()
            title_idx = index
            break
    if not title:
        warnings.append("未找到一级标题，摘要页标题将使用文件名")

    abstract_start: Optional[int] = None
    scan_from = (title_idx + 1) if title_idx is not None else 0
    for index in range(scan_from, len(lines)):
        if re.match(r"^##\s*摘\s*要\s*$", lines[index].strip()):
            abstract_start = index
            break
    if abstract_start is None:
        warnings.append("未找到「## 摘要」章节，摘要页只保留标题")

    abstract_end: Optional[int] = None
    if abstract_start is not None:
        for index in range(abstract_start + 1, len(lines)):
            if re.match(r"^##\s+", lines[index].strip()):
                abstract_end = index
                break
        if abstract_end is None:
            abstract_end = len(lines)

    abstract_lines: list[str] = []
    keywords = ""
    if abstract_start is not None:
        for raw in lines[abstract_start + 1:abstract_end]:
            if re.match(r"^\s*(关键词|关键字)\s*[:：]", raw):
                keywords = raw.strip()
            else:
                abstract_lines.append(raw)

    body_start = abstract_end if abstract_end is not None else scan_from
    body_md = "\n".join(lines[body_start:]).strip()
    return PaperParts(
        title=title,
        abstract_md="\n".join(abstract_lines).strip(),
        keywords=keywords,
        body_md=body_md,
        warnings=warnings,
    )


def build_document(md: str, base_dir: Path, *, variant: str = "electronic",
                   year: int | None = None) -> tuple[str, list[str], list[tuple[int, str]]]:
    if variant not in ("electronic", "print"):
        raise ValueError(f"未知 PDF 版本: {variant}")
    parts = split_paper(md)
    abstract_html, abstract_warnings, _ = render_blocks(parts.abstract_md, base_dir)
    body_html, body_warnings, headings = render_blocks(parts.body_md, base_dir)
    warnings = parts.warnings + abstract_warnings + body_warnings

    keywords_html = ""
    match = re.match(r"^(关键词|关键字)\s*[:：]\s*(.*)$", parts.keywords)
    if match:
        keywords_html = (
            f'<p class="keywords"><strong>{_esc(match.group(1))}：</strong>'
            f"{_render_inline(match.group(2))}</p>"
        )
    else:
        warnings.append("未找到关键词行")

    front = ""
    if variant == "print":
        competition_year = year or datetime.now().year
        front = _commitment_html(competition_year) + _number_page_html(competition_year)

    html_text = (
        HTML_HEAD.format(title=_esc(parts.title or "论文"), css=CSS)
        + front
        + _abstract_page_html(_render_inline(parts.title or "论文"), abstract_html, keywords_html)
        + '<main class="paper-body">\n'
        + body_html
        + "\n</main>\n</body>\n</html>\n"
    )
    return html_text, warnings, headings


def markdown_to_html(md: str, base_dir: Path) -> tuple[str, list[str], list[tuple[int, str]]]:
    body_html, warnings, toc = render_blocks(md, base_dir)
    title = next((text for level, text in toc if level == 1), "论文")
    html_text = HTML_HEAD.format(title=_esc(title), css=CSS) + body_html + "\n</body>\n</html>\n"
    return html_text, warnings, toc


def render_blocks(md: str, base_dir: Path) -> tuple[str, list[str], list[tuple[int, str]]]:
    warnings: list[str] = []
    toc: list[tuple[int, str]] = []
    lines = md.splitlines()
    out: list[str] = []
    i = 0

    def is_special(line: str) -> bool:
        s = line.strip()
        return (
            not s
            or s.startswith("#")
            or s.startswith("```")
            or s.startswith("|")
            or s.startswith("- ")
            or s.startswith("$$")
            or bool(re.match(r"^!\[[^\]]*\]\([^)]+\)$", s))
            or bool(re.match(r"^表\s*\d+\s+\S", s))
        )

    while i < len(lines):
        line = lines[i]
        stripped = line.strip()
        if not stripped:
            i += 1
            continue

        fence = re.match(r"^```(\w*)", stripped)
        if fence:
            lang = fence.group(1)
            i += 1
            code_lines: list[str] = []
            while i < len(lines) and not lines[i].strip().startswith("```"):
                code_lines.append(lines[i])
                i += 1
            i += 1
            cls = f' class="language-{lang}"' if lang else ""
            out.append(f"<pre><code{cls}>{_esc(chr(10).join(code_lines))}</code></pre>")
            continue

        heading = re.match(r"^(#{1,6})\s+(.*)$", stripped)
        if heading:
            level = len(heading.group(1))
            text = heading.group(2).strip()
            if level <= 3:
                toc.append((level, text))
            cls = ""
            if level == 2 and re.match(r"^附\s*录", text):
                cls = ' class="appendix"'
            out.append(f"<h{level}{cls}>{_render_inline(text)}</h{level}>")
            i += 1
            continue

        if stripped.startswith("$$"):
            body = stripped[2:]
            if body.endswith("$$") and len(body) >= 2:
                body = body[:-2]
                i += 1
            else:
                i += 1
                collected = [body] if body else []
                while i < len(lines) and "$$" not in lines[i]:
                    collected.append(lines[i])
                    i += 1
                if i < len(lines):
                    tail = lines[i].split("$$")[0]
                    if tail.strip():
                        collected.append(tail)
                    i += 1
                body = "\n".join(collected)
            out.append(f'<div class="math-block">{latex_to_mathml(body.strip(), display=True)}</div>')
            continue

        image = re.match(r"^!\[([^\]]*)\]\(([^)]+)\)$", stripped)
        if image:
            out.append(_image_html(image.group(1), image.group(2).strip(), base_dir, warnings))
            i += 1
            continue

        if stripped.startswith("|"):
            table_lines: list[str] = []
            while i < len(lines) and lines[i].strip().startswith("|"):
                table_lines.append(lines[i])
                i += 1
            out.append(_table_html(table_lines))
            continue

        if stripped.startswith("- "):
            items: list[str] = []
            while i < len(lines) and lines[i].strip().startswith("- "):
                items.append(lines[i].strip()[2:].strip())
                i += 1
            out.append("<ul>" + "".join(f"<li>{_render_inline(x)}</li>" for x in items) + "</ul>")
            continue

        if re.match(r"^表\s*\d+\s+\S", stripped) and "。" not in stripped and len(stripped) < 80:
            out.append(f'<div class="table-caption">{_render_inline(stripped)}</div>')
            i += 1
            continue

        para: list[str] = []
        while i < len(lines) and not is_special(lines[i]):
            para.append(lines[i].strip())
            i += 1
        text = "".join(para)
        if not text:
            i += 1
            continue
        cls = ""
        if text.startswith("关键词"):
            cls = ' class="keywords"'
        elif re.match(r"^\[\d+\]", text):
            cls = ' class="reference"'
        out.append(f"<p{cls}>{_render_inline(text)}</p>")

    return "\n".join(out), warnings, toc


def find_browser() -> Optional[str]:
    env = os.environ.get("MM_PDF_BROWSER", "").strip()
    candidates = [env] if env else []
    candidates += [
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    ]
    for name in ("msedge", "chrome", "chromium"):
        found = shutil.which(name)
        if found:
            candidates.append(found)
    for candidate in candidates:
        if candidate and Path(candidate).exists():
            return candidate
    return None


def _stamp_pdf(pdf_path: Path, meta: dict, *, skip_pages: int = 0,
               start_number: int = 1) -> int:
    import pymupdf

    doc = pymupdf.open(str(pdf_path))
    total = doc.page_count
    for index, page in enumerate(doc):
        if index < skip_pages:
            continue
        number = start_number + index - skip_pages
        rect = pymupdf.Rect(
            0, page.rect.height - 20 * 72 / 25.4,
            page.rect.width, page.rect.height - 10 * 72 / 25.4,
        )
        page.insert_textbox(
            rect,
            str(number),
            fontsize=10.5,
            fontname="times-roman",
            align=pymupdf.TEXT_ALIGN_CENTER,
            color=(0, 0, 0),
        )
    doc.set_metadata({
        "title": meta.get("title", "论文"),
        "author": "",
        "subject": "数学建模竞赛论文",
        "creator": "md_to_pdf.py",
        "producer": "Microsoft Edge headless + PyMuPDF",
    })
    tmp = pdf_path.with_name(pdf_path.stem + ".stamp.pdf")
    doc.save(str(tmp), garbage=3, deflate=True)
    doc.close()
    tmp.replace(pdf_path)
    return total


def _footer_number(page) -> str:
    cutoff = page.rect.height - 22 * 72 / 25.4
    for word in page.get_text("words"):
        if word[1] >= cutoff and str(word[4]).strip().isdigit():
            return str(word[4]).strip()
    return ""


def _footer_ok(doc, skip_pages: int, total: int) -> bool:
    for index in range(min(skip_pages, total)):
        if _footer_number(doc[index]):
            return False
    for index in range(skip_pages, total):
        if _footer_number(doc[index]) != str(index - skip_pages + 1):
            return False
    return True


def _find_heading_page(doc, heading: str, start: int = 0) -> Optional[int]:
    needle = re.sub(r"\s+", "", heading)
    if not needle:
        return None
    needle = needle[:16]
    for index in range(start, doc.page_count):
        text = re.sub(r"\s+", "", doc[index].get_text())
        if needle in text:
            return index
    return None


def _add_toc(pdf_path: Path, headings: list[tuple[int, str]]) -> int:
    if not headings:
        return 0
    import pymupdf

    doc = pymupdf.open(str(pdf_path))
    toc: list[list] = []
    base_level = min((level for level, _ in headings), default=1)
    try:
        cursor = 0
        for level, text in headings:
            needle = text[:24]
            found = None
            for page_index in range(cursor, doc.page_count):
                page = doc[page_index]
                if page.search_for(needle):
                    found = page_index
                    break
            if found is None:
                continue
            cursor = found
            toc.append([min(max(level - base_level + 1, 1), 3), text, found + 1])
        if toc:
            doc.set_toc(toc)
            tmp = pdf_path.with_name(pdf_path.stem + ".toc.pdf")
            doc.save(str(tmp), garbage=3, deflate=True)
            doc.close()
            tmp.replace(pdf_path)
    finally:
        try:
            doc.close()
        except Exception:
            pass
    return len(toc)


def convert(md_path: Path | str, out_path: Path | str | None = None,
            *, keep_html: bool = False, timeout: int = 180,
            variant: str = "electronic") -> dict:
    md_path = Path(md_path).resolve()
    if not md_path.exists():
        raise FileNotFoundError(f"Markdown 不存在: {md_path}")
    out_path = Path(out_path).resolve() if out_path else md_path.with_suffix(".pdf")
    out_path.parent.mkdir(parents=True, exist_ok=True)

    md = md_path.read_text(encoding="utf-8-sig")
    html_text, warnings, headings = build_document(md, md_path.parent, variant=variant)
    parts = split_paper(md)
    title = parts.title or md_path.stem
    skip_pages = 2 if variant == "print" else 0

    browser = find_browser()
    if not browser:
        raise RuntimeError("未找到 Edge/Chrome，无法打印 PDF；可设置 MM_PDF_BROWSER 指向浏览器可执行文件")

    with tempfile.TemporaryDirectory(prefix="mm_pdf_") as tmpdir:
        tmp = Path(tmpdir)
        html_path = tmp / "paper.html"
        html_path.write_text(html_text, encoding="utf-8")
        profile = tmp / "profile"
        profile.mkdir()
        raw_pdf = tmp / "paper.raw.pdf"
        cmd = [
            browser,
            "--headless=new",
            "--disable-gpu",
            "--no-first-run",
            "--no-default-browser-check",
            "--disable-extensions",
            f"--user-data-dir={profile}",
            "--no-pdf-header-footer",
            f"--print-to-pdf={raw_pdf}",
            html_path.as_uri(),
        ]
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
        if not raw_pdf.exists() or raw_pdf.stat().st_size < 1024:
            tail = (proc.stderr or proc.stdout or "")[-1200:]
            raise RuntimeError(f"浏览器未生成 PDF（退出码 {proc.returncode}）: {tail}")
        shutil.copyfile(raw_pdf, out_path)
        if keep_html:
            keep = out_path.with_suffix(".html")
            keep.write_text(html_text, encoding="utf-8")

    try:
        pages = _stamp_pdf(
            out_path, {"title": title},
            skip_pages=skip_pages, start_number=1,
        )
        toc_count = _add_toc(out_path, headings)
    except ModuleNotFoundError as exc:
        raise RuntimeError("缺少 PyMuPDF，无法补页码与校验；请安装 pymupdf") from exc

    import pymupdf

    doc = pymupdf.open(str(out_path))
    page_count = doc.page_count
    abstract_index = min(skip_pages, max(page_count - 1, 0))
    body_index = _find_heading_page(
        doc, headings[0][1] if headings else "", start=abstract_index
    )
    if body_index is None:
        body_index = min(abstract_index + 1, page_count)
    abstract_pages = max(body_index - abstract_index, 0)
    appendix_heading = next(
        (text for level, text in headings if re.match(r"^附\s*录", text)), ""
    )
    appendix_index = (
        _find_heading_page(doc, appendix_heading, start=body_index)
        if appendix_heading else None
    )
    body_pages = (appendix_index if appendix_index is not None else page_count) - body_index
    footer_ok = _footer_ok(doc, skip_pages, page_count)
    first_text = doc[abstract_index].get_text() if page_count else ""
    text_chars = sum(len(p.get_text()) for p in doc)
    doc.close()

    if page_count != pages:
        warnings.append(f"页码标注页数 {pages} 与最终页数 {page_count} 不一致")
    if abstract_pages < 1:
        warnings.append("摘要页与正文未分页")
    elif abstract_pages > 1:
        warnings.append(f"摘要占 {abstract_pages} 页，超过官方一页上限")
    if body_pages > 30:
        warnings.append(f"正文 {body_pages} 页，超过官方 30 页上限")

    return {
        "format": "pdf",
        "output": str(out_path),
        "variant": variant,
        "pages": page_count,
        "front_pages": skip_pages,
        "numbered_pages": max(page_count - skip_pages, 0),
        "abstract_pages": abstract_pages,
        "body_pages": max(body_pages, 0),
        "toc_entries": toc_count,
        "bytes": out_path.stat().st_size,
        "text_chars": text_chars,
        "footer_ok": footer_ok,
        "title_detected": title.replace(" ", "")[:20] in first_text.replace("\n", "").replace(" ", ""),
        "warnings": warnings,
        "generated_at": datetime.now().astimezone().isoformat(timespec="seconds"),
    }


def main(argv: list[str] | None = None) -> int:
    import argparse

    parser = argparse.ArgumentParser(description="Markdown 论文转 PDF")
    parser.add_argument("md", help="Markdown 文件")
    parser.add_argument("-o", "--output", help="输出 PDF")
    parser.add_argument("--json", action="store_true", help="输出 JSON")
    parser.add_argument("--keep-html", action="store_true", help="保留中间 HTML")
    parser.add_argument("--variant", default="electronic", choices=["electronic", "print"],
                        help="electronic 从摘要页起；print 前置承诺书与编号专用页")
    args = parser.parse_args(argv)
    try:
        result = convert(args.md, args.output, keep_html=args.keep_html, variant=args.variant)
    except Exception as exc:  # CLI 只输出简洁错误
        print(f"[FAIL] {exc}")
        return 1
    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        print(f"[OK] {result['output']}  {result['pages']} 页  {result['bytes']} 字节")
        for warning in result["warnings"]:
            print(f"[WARN] {warning}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())