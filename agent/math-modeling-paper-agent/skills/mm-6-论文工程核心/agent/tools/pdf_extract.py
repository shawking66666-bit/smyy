"""PDF 题面提取。

优先 pymupdf（中文支持好），回退 pypdf，再回退 pdftotext。
输出带页码标记的 Markdown，便于 problem_spec 标注原文出处。
"""

from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
from pathlib import Path

from agent.runtime.artifacts import atomic_write_json, atomic_write_text, sha256_file, now_iso
from agent.runtime.errors import ToolError


def _extract_pymupdf(pdf: Path) -> tuple[list[str], str]:
    try:
        import pymupdf  # type: ignore
    except ImportError:
        try:
            import fitz as pymupdf  # type: ignore
        except ImportError as exc:
            raise ToolError("pymupdf 不可用") from exc
    pages = []
    with pymupdf.open(str(pdf)) as doc:
        for page in doc:
            pages.append(page.get_text("text"))
    return pages, "pymupdf"


def _extract_pypdf(pdf: Path) -> tuple[list[str], str]:
    try:
        from pypdf import PdfReader  # type: ignore
    except ImportError as exc:
        raise ToolError("pypdf 不可用") from exc
    reader = PdfReader(str(pdf))
    return [(page.extract_text() or "") for page in reader.pages], "pypdf"


def _extract_pdftotext(pdf: Path) -> tuple[list[str], str]:
    binary = shutil.which("pdftotext")
    if not binary:
        raise ToolError("pdftotext 不可用")
    proc = subprocess.run(
        [binary, "-layout", "-enc", "UTF-8", str(pdf), "-"],
        capture_output=True,
        timeout=120,
        shell=False,
    )
    if proc.returncode != 0:
        raise ToolError(f"pdftotext 失败: {proc.stderr.decode('utf-8', errors='replace')[:300]}")
    text = proc.stdout.decode("utf-8", errors="replace")
    return text.split("\f"), "pdftotext"


def extract_pdf(pdf_path: str | Path) -> dict:
    pdf = Path(pdf_path).resolve()
    if not pdf.exists():
        raise ToolError(f"PDF 不存在: {pdf}")
    errors = []
    for backend in (_extract_pymupdf, _extract_pypdf, _extract_pdftotext):
        try:
            pages, name = backend(pdf)
            break
        except Exception as exc:  # 逐个后端降级
            errors.append(f"{backend.__name__}: {exc}")
    else:
        raise ToolError("PDF 文本提取失败。已尝试 pymupdf / pypdf / pdftotext。\n" + "\n".join(errors))

    pages = [p or "" for p in pages]
    total_chars = sum(len(p.strip()) for p in pages)
    if total_chars == 0:
        raise ToolError("PDF 未提取到文本，可能为扫描件。需要 OCR，请在附件说明中注明。")

    parts = []
    for idx, text in enumerate(pages, start=1):
        parts.append(f"<!-- page {idx} -->\n\n{text.strip()}\n")
    markdown = "\n".join(parts)
    return {
        "pdf": pdf.as_posix(),
        "backend": name,
        "pages": len(pages),
        "chars": total_chars,
        "sha256": sha256_file(pdf),
        "markdown": markdown,
        "per_page_chars": [len(p.strip()) for p in pages],
        "extracted_at": now_iso(),
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="提取 PDF 题面为 Markdown")
    parser.add_argument("pdf", help="PDF 路径")
    parser.add_argument("--out", help="输出 Markdown 路径；缺省打印到标准输出")
    parser.add_argument("--meta", help="输出元数据 JSON 路径")
    parser.add_argument("--json", action="store_true", help="以 JSON 输出元数据")
    args = parser.parse_args(argv)

    try:
        result = extract_pdf(args.pdf)
    except ToolError as exc:
        print(f"错误: {exc}", file=sys.stderr)
        return 2

    if args.out:
        atomic_write_text(args.out, result["markdown"])
    elif not args.json:
        sys.stdout.write(result["markdown"])

    if args.meta:
        meta = {k: v for k, v in result.items() if k != "markdown"}
        atomic_write_json(args.meta, meta)
    if args.json:
        meta = {k: v for k, v in result.items() if k != "markdown"}
        print(json.dumps(meta, ensure_ascii=False, indent=2))
    else:
        print(f"已提取 {result['pages']} 页 / {result['chars']} 字符，后端 {result['backend']}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
