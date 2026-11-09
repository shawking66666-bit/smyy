"""把精简网页稿 Markdown 构建为单文件 HTML。

与论文 PDF 的分工：`paper.md` 是完整论文，`paper_web.md` 是网页稿内容源，
本工具只负责套用归档模板并内联图表，不改写任何文字或数字。
"""

from __future__ import annotations

import argparse
import base64
import html
import mimetypes
import re
import sys
from datetime import datetime
from pathlib import Path

import yaml

from agent.tools.md_to_pdf import _render_inline, latex_to_mathml

SKILL_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_TEMPLATE = SKILL_ROOT / "assets" / "templates" / "paper_web.html"

_IMAGE_RE = re.compile(r"^!\[([^\]]*)\]\(([^)]+)\)\s*$")
_NUMBER_RE = re.compile(r"^[（(]\s*(\d+)\s*[）)]$")
_CAPTION_RE = re.compile(r"^表\s*\d+\s+\S")
_REF_RE = re.compile(r"^\[\d+\]")


def _split_row(line: str) -> list[str]:
    text = line.strip()
    if text.startswith("|"):
        text = text[1:]
    if text.endswith("|"):
        text = text[:-1]
    return [cell.strip() for cell in text.split("|")]


def _is_separator(line: str) -> bool:
    cells = _split_row(line)
    return bool(cells) and all(re.fullmatch(r":?-{3,}:?", cell) for cell in cells)


def _table_alignments(separator: str, width: int) -> list[str]:
    aligns: list[str] = []
    for cell in _split_row(separator):
        if cell.startswith(":") and cell.endswith(":"):
            aligns.append("center")
        elif cell.startswith(":"):
            aligns.append("left")
        elif cell.endswith(":"):
            aligns.append("right")
        else:
            aligns.append("center")
    while len(aligns) < width:
        aligns.append("center")
    return aligns


def _table_html(lines: list[str]) -> str:
    header = _split_row(lines[0])
    aligns = ["center"] * len(header)
    body = lines[1:]
    if len(lines) > 1 and _is_separator(lines[1]):
        aligns = _table_alignments(lines[1], len(header))
        body = lines[2:]

    def cell(tag: str, text: str, index: int) -> str:
        align = aligns[index] if index < len(aligns) else "center"
        cls = ' class="l"' if align == "left" else ""
        return f"<{tag}{cls}>{_render_inline(text)}</{tag}>"

    out = ['<div class="table-wrap"><table><thead><tr>']
    out += [cell("th", text, i) for i, text in enumerate(header)]
    out.append("</tr></thead><tbody>")
    for line in body:
        if not line.strip():
            continue
        cells = _split_row(line)
        out.append("<tr>")
        out += [cell("td", text, i) for i, text in enumerate(cells)]
        out.append("</tr>")
    out.append("</tbody></table></div>")
    return "".join(out)


def _inline_svg(text: str) -> str:
    text = re.sub(r"<\?xml[^>]*\?>\s*", "", text, flags=re.S | re.I)
    text = re.sub(r"<!DOCTYPE[^>]*>\s*", "", text, flags=re.S | re.I)
    text = re.sub(r"<script\b[^>]*>.*?</script>\s*", "", text, flags=re.S | re.I)
    root = re.search(r"<svg\b[^>]*>", text, flags=re.I)
    if root and "viewBox" in root.group(0):
        cleaned = re.sub(r'\s(width|height)="[^"]*"', "", root.group(0), count=2)
        text = text[: root.start()] + cleaned + text[root.end():]
    elif root:
        cleaned = root.group(0)
        if "style=" not in cleaned:
            cleaned = cleaned[:-1] + ' style="max-width:100%;height:auto">'
        text = text[: root.start()] + cleaned + text[root.end():]
    return text.strip()


def _resolve_image(src: str, base_dir: Path) -> Path | None:
    source = src.strip()
    if re.match(r"^(https?:|data:|file:)", source, flags=re.I):
        return None
    raw = Path(source)
    candidates = [raw] if raw.is_absolute() else [base_dir / raw, base_dir.parent / raw]
    for candidate in candidates:
        if candidate.exists() and candidate.is_file():
            return candidate.resolve()
    return None


def _figure_html(alt: str, src: str, base_dir: Path, warnings: list[str]) -> str:
    path = _resolve_image(src, base_dir)
    caption = alt.strip()
    if path is None:
        warnings.append(f"图片不存在或不允许外部地址: {src}")
        return f'<p class="missing-image">[缺失图片: {html.escape(caption or src)}]</p>'
    suffix = path.suffix.lower()
    if suffix == ".svg":
        body = _inline_svg(path.read_text(encoding="utf-8-sig", errors="replace"))
    elif suffix in (".png", ".jpg", ".jpeg", ".webp", ".gif"):
        mime = mimetypes.guess_type(path.name)[0] or "image/png"
        payload = base64.b64encode(path.read_bytes()).decode("ascii")
        body = f'<img src="data:{mime};base64,{payload}" alt="{html.escape(caption)}">'
    else:
        warnings.append(f"不支持的图片格式: {path.name}")
        return f'<p class="missing-image">[不支持的图片: {html.escape(caption or path.name)}]</p>'
    cap = f'\n<p class="cap">{_render_inline(caption)}</p>' if caption else ""
    return f"<figure>{body}</figure>{cap}"


def _front_matter(text: str) -> tuple[dict, str]:
    if not text.lstrip().startswith("---"):
        return {}, text
    body = text.lstrip()
    lines = body.splitlines()
    if not lines or lines[0].strip() != "---":
        return {}, text
    for index in range(1, len(lines)):
        if lines[index].strip() == "---":
            raw = "\n".join(lines[1:index])
            meta = yaml.safe_load(raw) or {}
            if not isinstance(meta, dict):
                raise ValueError("paper_web.md 的 front matter 必须是键值对")
            return meta, "\n".join(lines[index + 1:])
    return {}, text


def _is_special(line: str) -> bool:
    stripped = line.strip()
    return (
        not stripped
        or stripped.startswith("#")
        or stripped.startswith("$$")
        or stripped.startswith("|")
        or stripped.startswith("- ")
        or re.match(r"^\d+\.\s", stripped) is not None
        or stripped.startswith("> ")
        or stripped.startswith(":::")
        or stripped == "---"
        or _IMAGE_RE.match(stripped) is not None
        or _CAPTION_RE.match(stripped) is not None
    )


def _abstract_html(block: str) -> str:
    paragraphs = [chunk.strip() for chunk in re.split(r"\n\s*\n", block) if chunk.strip()]
    out = ['<div class="abstract">']
    for paragraph in paragraphs:
        text = "".join(line.strip() for line in paragraph.splitlines())
        out.append(f"<p>{_render_inline(text)}</p>")
    out.append("</div>")
    return "\n".join(out)


def render(md_text: str, base_dir: Path, template_text: str) -> tuple[str, list[str], dict]:
    meta, body = _front_matter(md_text)
    warnings: list[str] = []
    lines = body.splitlines()
    out: list[str] = []
    title = str(meta.get("title") or "").strip()
    sections = 0
    i = 0

    def flush_paragraph(buffer: list[str]) -> None:
        if not buffer:
            return
        text = "".join(item.strip() for item in buffer)
        if not text:
            return
        if _REF_RE.match(text):
            out.append(f'<p class="note" style="margin:2px 0">{_render_inline(text)}</p>')
        else:
            out.append(f"<p>{_render_inline(text)}</p>")

    while i < len(lines):
        line = lines[i]
        stripped = line.strip()
        if not stripped:
            i += 1
            continue

        if stripped == "::: abstract":
            i += 1
            block: list[str] = []
            while i < len(lines) and lines[i].strip() != ":::":
                block.append(lines[i])
                i += 1
            i += 1
            out.append(_abstract_html("\n".join(block)))
            continue

        heading = re.match(r"^(#{1,6})\s+(.*)$", stripped)
        if heading:
            level = len(heading.group(1))
            text = heading.group(2).strip()
            if level == 1 and not title:
                title = text
            if level >= 2:
                if level == 2:
                    sections += 1
                out.append(f"<h{level}>{_render_inline(text)}</h{level}>")
            i += 1
            continue

        if stripped.startswith("$$"):
            collected: list[str] = []
            after = ""
            tail = stripped[2:]
            if "$$" in tail:
                body_part, _, after = tail.partition("$$")
                if body_part.strip():
                    collected.append(body_part)
                i += 1
            else:
                if tail.strip():
                    collected.append(tail)
                i += 1
                while i < len(lines) and "$$" not in lines[i]:
                    collected.append(lines[i])
                    i += 1
                if i < len(lines):
                    before, _, after = lines[i].partition("$$")
                    if before.strip():
                        collected.append(before)
                    i += 1
            number = ""
            match = _NUMBER_RE.match(after.strip())
            if match:
                number = f"（{match.group(1)}）"
            mathml = latex_to_mathml("\n".join(collected).strip(), display=False)
            no = f'<span class="no">{number}</span>' if number else ""
            out.append(f'<div class="eq">{mathml}{no}</div>')
            continue

        image = _IMAGE_RE.match(stripped)
        if image:
            out.append(_figure_html(image.group(1), image.group(2), base_dir, warnings))
            i += 1
            continue

        if stripped.startswith("|"):
            table_lines: list[str] = []
            while i < len(lines) and lines[i].strip().startswith("|"):
                table_lines.append(lines[i])
                i += 1
            out.append(_table_html(table_lines))
            continue

        if _CAPTION_RE.match(stripped):
            out.append(f'<p class="cap">{_render_inline(stripped)}</p>')
            i += 1
            continue

        if stripped.startswith("- ") or re.match(r"^\d+\.\s", stripped):
            ordered = bool(re.match(r"^\d+\.\s", stripped))
            pattern = r"^\d+\.\s+" if ordered else r"^- "
            items: list[str] = []
            while i < len(lines) and re.match(pattern, lines[i].strip()):
                item = re.sub(pattern, "", lines[i].strip(), count=1)
                items.append(f"<li>{_render_inline(item)}</li>")
                i += 1
            tag = "ol" if ordered else "ul"
            out.append(f"<{tag}>" + "".join(items) + f"</{tag}>")
            continue

        if stripped.startswith("> "):
            quote: list[str] = []
            while i < len(lines) and lines[i].strip().startswith("> "):
                quote.append(lines[i].strip()[2:].strip())
                i += 1
            out.append(f'<p class="note">{_render_inline("".join(quote))}</p>')
            continue

        if stripped == "---":
            out.append("<hr>")
            i += 1
            continue

        paragraph: list[str] = []
        while i < len(lines) and not _is_special(lines[i]):
            paragraph.append(lines[i])
            i += 1
        flush_paragraph(paragraph)

    if not title:
        title = str(meta.get("runhead_right") or "数模论文").strip()

    subtitle = str(meta.get("subtitle") or "").strip()
    subtitle_html = f'<p class="sub">{_render_inline(subtitle)}</p>' if subtitle else ""
    page = (
        template_text.replace("@@TITLE@@", html.escape(title))
        .replace("@@RUNHEAD_LEFT@@", html.escape(str(meta.get("runhead_left") or "").strip()))
        .replace("@@RUNHEAD_RIGHT@@", html.escape(str(meta.get("runhead_right") or "").strip()))
        .replace("@@SUBTITLE@@", subtitle_html)
        .replace("@@CONTENT@@", "\n".join(out))
    )
    stats = {
        "title": title,
        "sections": sections,
        "tables": page.count("<table>"),
        "figures": page.count("<figure>"),
        "equations": page.count('class="eq"'),
    }
    return page, warnings, stats


def convert(
    md_path: str | Path,
    out_path: str | Path | None = None,
    *,
    template_path: str | Path | None = None,
) -> dict:
    md_path = Path(md_path).resolve()
    if not md_path.exists():
        raise FileNotFoundError(f"网页稿 Markdown 不存在: {md_path}")
    template = Path(template_path).resolve() if template_path else DEFAULT_TEMPLATE
    if not template.exists():
        raise FileNotFoundError(f"网页稿模板不存在: {template}")
    out_path = Path(out_path).resolve() if out_path else md_path.with_suffix(".html")
    out_path.parent.mkdir(parents=True, exist_ok=True)

    page, warnings, stats = render(
        md_path.read_text(encoding="utf-8-sig"),
        md_path.parent,
        template.read_text(encoding="utf-8"),
    )
    if "@@" in page:
        leftovers = sorted(set(re.findall(r"@@[A-Z_]+@@", page)))
        warnings.append(f"模板占位符未替换: {leftovers}")
    if not stats["sections"]:
        warnings.append("网页稿没有任何二级标题")
    out_path.write_text(page, encoding="utf-8", newline="\n")
    return {
        "format": "html",
        "output": str(out_path),
        "bytes": out_path.stat().st_size,
        "chars": len(page),
        **stats,
        "warnings": warnings,
        "generated_at": datetime.now().astimezone().isoformat(timespec="seconds"),
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="网页稿 Markdown 转单文件 HTML")
    parser.add_argument("md", help="paper_web.md 路径")
    parser.add_argument("out", nargs="?", help="输出 HTML，缺省与输入同名")
    parser.add_argument("--template", default=None, help="自定义 HTML 模板")
    args = parser.parse_args(argv)
    try:
        result = convert(args.md, args.out, template_path=args.template)
    except Exception as exc:  # CLI 只输出一行错误，避免堆栈淹没上下文
        print(f"构建失败: {exc}")
        return 1
    print(
        f"{result['output']}  {result['bytes'] / 1024:.0f} KB  "
        f"{result['sections']} 节 / {result['tables']} 表 / {result['figures']} 图"
    )
    for warning in result["warnings"]:
        print(f"警告: {warning}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
