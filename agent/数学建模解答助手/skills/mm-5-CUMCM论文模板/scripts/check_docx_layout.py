# -*- coding: utf-8 -*-
"""检查标准化论文 DOCX 的真实分页版式（摘要是否真的一页）。

用法：
    python check_docx_layout.py --docx paper/paper_v1.0.docx --out qa/qa_paper_layout.json
    python check_docx_layout.py --docx ... --pdf existing.pdf --out ...
    python check_docx_layout.py --docx ... --toc --out ...   # 模板要求目录时

转换顺序：
    Windows：WPS COM -> Word COM（把 DOCX 复制到临时 ASCII 目录再打开，避免中文路径）
    Linux/macOS：soffice --headless --convert-to pdf
    也可用 --pdf 直接传入已导出的 PDF。

检查：
    L1 PDF 至少 2 页（--toc 时至少 3 页）
    L2 第 1 页含“摘要”和“关键词”
    L3 第 1 页不含“一、问题重述”（否则摘要页混入正文）
    L4 第 2 页以“一、问题重述”开头（--toc 时为目录页）
    L5 关键词不在正文起始页（摘要+关键词确实一页）
    L6 --toc 时第 2 页含“目录”、第 3 页以“一、问题重述”开头
    L7 关键词未出现在第 2 页

退出码：0 PASS/NOT_TESTED；1 FAIL。
"""
from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import sys
import tempfile
from datetime import datetime
from pathlib import Path
from typing import List, Optional, Tuple


def _fix_stdout() -> None:
    for stream in (sys.stdout, sys.stderr):
        if stream and hasattr(stream, "reconfigure"):
            try:
                stream.reconfigure(encoding="utf-8", errors="replace")
            except Exception:  # noqa: BLE001
                pass


def _item(cid: str, status: str, detail: str) -> dict:
    return {"id": cid, "status": status, "detail": detail}


def _norm(text: str) -> str:
    return re.sub(r"\s+", "", text or "")


def _extract_pages(pdf: Path) -> Optional[List[str]]:
    try:
        from pypdf import PdfReader
        return [page.extract_text() or "" for page in PdfReader(str(pdf)).pages]
    except Exception:  # noqa: BLE001
        pass
    try:
        import fitz  # type: ignore
        doc = fitz.open(str(pdf))
        return [page.get_text() for page in doc]
    except Exception:  # noqa: BLE001
        pass
    try:
        done = subprocess.run(
            ["pdftotext", "-layout", "-enc", "UTF-8", str(pdf), "-"],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=60,
        )
        if done.returncode == 0:
            return done.stdout.decode("utf-8", errors="replace").split("\f")
    except Exception:  # noqa: BLE001
        pass
    return None


def _convert_with_powershell(docx: Path, tmpdir: Path, progid: str) -> Optional[Path]:
    if sys.platform != "win32":
        return None
    local_docx = tmpdir / "paper.docx"
    local_pdf = tmpdir / "paper.pdf"
    try:
        shutil.copy2(docx, local_docx)
    except Exception:  # noqa: BLE001
        return None
    script = tmpdir / f"export_{progid.split('.')[0]}.ps1"
    ps = (
        "$ErrorActionPreference = 'Stop'\n"
        "try {\n"
        f"  $app = New-Object -ComObject {progid}\n"
        "  $app.Visible = $false\n"
        f"  $doc = $app.Documents.Open('{local_docx.as_posix()}')\n"
        f"  $doc.ExportAsFixedFormat('{local_pdf.as_posix()}', 17)\n"
        "  $doc.Close(0)\n"
        "  $app.Quit()\n"
        "  exit 0\n"
        "} catch { exit 1 }\n"
    )
    script.write_text(ps, encoding="utf-8-sig")
    try:
        done = subprocess.run(
            ["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(script)],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=180,
        )
    except Exception:  # noqa: BLE001
        return None
    if done.returncode == 0 and local_pdf.is_file() and local_pdf.stat().st_size > 0:
        return local_pdf
    return None


def _convert_with_soffice(docx: Path, tmpdir: Path) -> Optional[Path]:
    try:
        done = subprocess.run(
            ["soffice", "-env:UserInstallation=" + (tmpdir / "profile").as_uri(),
             "--headless", "--convert-to", "pdf:writer_pdf_Export", "--outdir", str(tmpdir), str(docx.resolve())],
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=180,
        )
    except Exception:  # noqa: BLE001
        return None
    expected = tmpdir / (docx.stem + ".pdf")
    if done.returncode == 0 and expected.is_file() and expected.stat().st_size > 0:
        return expected
    return None


def convert_to_pdf(docx: Path, tmpdir: Path) -> Tuple[Optional[Path], str]:
    for progid in ("KWPS.Application", "Word.Application"):
        pdf = _convert_with_powershell(docx, tmpdir, progid)
        if pdf is not None:
            return pdf, progid
    pdf = _convert_with_soffice(docx, tmpdir)
    if pdf is not None:
        return pdf, "libreoffice"
    return None, ""


def check(docx: Path, pdf: Optional[Path], keep_pdf: Optional[Path], toc: bool = False,
          final: bool = False) -> dict:
    checks: List[dict] = []
    tmpdir_obj = None
    converter = "provided-pdf" if pdf is not None else ""
    if pdf is None:
        tmpdir_obj = tempfile.TemporaryDirectory(prefix="smyy_paper_layout_")
        tmpdir = Path(tmpdir_obj.name)
        pdf, converter = convert_to_pdf(docx, tmpdir)
        if pdf is None:
            return {
                "status": "NOT_TESTED",
                "detail": "未找到 WPS/Word COM 或 LibreOffice，无法导出 PDF；请人工确认摘要一页",
                "checks": [_item("L0-转换", "NOT_TESTED", "无 DOCX→PDF 转换工具")],
                "pages": 0,
                "converter": "",
            }
    try:
        pages = _extract_pages(pdf)
    finally:
        if keep_pdf is not None and pdf is not None and pdf != keep_pdf:
            try:
                shutil.copy2(pdf, keep_pdf)
            except Exception:  # noqa: BLE001
                pass
        if tmpdir_obj is not None:
            tmpdir_obj.cleanup()

    if not pages:
        return {
            "status": "NOT_TESTED",
            "detail": "PDF 已生成，但无法提取文字层；请人工确认摘要一页",
            "checks": [_item("L0-文字层", "NOT_TESTED", "PDF 无文字层或缺少 PDF 解析库")],
            "pages": 0,
            "converter": converter,
            "pdf": str(pdf),
        }

    page_count = len(pages)
    if final:
        front = [_norm(page) for page in pages[:2]]
        cover_ok = len(front) == 2 and "承诺书" in front[0] and "赛区评阅编号" in front[1]
        checks.append(_item("L8-前置页", "PASS" if cover_ok else "FAIL", "第 1 页承诺书，第 2 页编号专用页"))
        pages = pages[2:]
    checks.append(_item("L1-页数", "PASS" if len(pages) >= (3 if toc else 2) else "FAIL",
                        f"{page_count} 页"))
    p1, p2, p3 = ([_norm(page) for page in pages[:3]] + ["", "", ""])[:3]
    p1_abstract = "摘要" in p1
    p1_keywords = "关键词" in p1
    p1_restate = "一、问题重述" in p1
    p2_body = re.sub(r"^[0-9]+[^一-鿿]*", "", p2)
    p2_restate = p2_body.startswith("一、问题重述")
    p2_toc = "目录" in p2
    p2_keywords = "关键词" in p2
    p3_body = re.sub(r"^[0-9]+[^一-鿿]*", "", p3)
    p3_restate = p3_body.startswith("一、问题重述")

    checks.append(_item("L2-首页摘要", "PASS" if p1_abstract else "FAIL", "第 1 页含摘要" if p1_abstract else "第 1 页未找到摘要"))
    checks.append(_item("L3-首页关键词", "PASS" if p1_keywords else "FAIL", "第 1 页含关键词" if p1_keywords else "第 1 页未找到关键词"))
    checks.append(_item("L4-首页不混正文", "PASS" if not p1_restate else "FAIL",
                        "第 1 页无“一、问题重述”" if not p1_restate else "第 1 页已进入问题重述，摘要页过短或分页缺失"))
    if toc:
        checks.append(_item("L5-第二页目录", "PASS" if p2_toc else "FAIL",
                            "第 2 页含“目录”" if p2_toc else f"第 2 页未找到目录：{p2[:40]}"))
        checks.append(_item("L6-第三页开头", "PASS" if p3_restate else "FAIL",
                            "第 3 页以“一、问题重述”开头" if p3_restate else f"第 3 页开头不是问题重述：{p3[:40]}"))
    else:
        checks.append(_item("L5-第二页开头", "PASS" if p2_restate else "FAIL",
                            "第 2 页以“一、问题重述”开头" if p2_restate else f"第 2 页开头不是问题重述：{p2[:40]}"))
    checks.append(_item("L7-关键词不跨页", "PASS" if not p2_keywords else "FAIL",
                        "关键词未出现在第 2 页" if not p2_keywords else "关键词出现在第 2 页，摘要未压到一页"))
    if final:
        appendix_page = any(re.match(r"^\d*附录【待用户补充附录】", _norm(page)) for page in pages[2:])
        checks.append(_item("L9-附录分页", "PASS" if appendix_page else "FAIL", "附录须另起一页"))
        for item in checks[2:]:
            item["detail"] = item["detail"].replace("第 2 页", "第 4 页").replace("第 1 页", "第 3 页")

    failed = [c for c in checks if c["status"] == "FAIL"]
    status = "FAIL" if failed else "PASS"
    if failed:
        detail = "；".join(c["detail"] for c in failed)
    elif final:
        detail = "承诺书与编号专用页在前，第 3 页为摘要，第 4 页从问题重述开始，附录另起一页"
    elif toc:
        detail = "摘要与关键词位于第 1 页，第 2 页为目录，第 3 页从问题重述开始"
    else:
        detail = "摘要与关键词位于第 1 页，第 2 页从问题重述开始"
    pdf_label = str(keep_pdf) if keep_pdf is not None and keep_pdf.is_file() else (str(pdf) if pdf.is_file() else "")
    return {
        "status": status,
        "detail": detail,
        "checks": checks,
        "pages": page_count,
        "front_pages": 2 if final else 0,
        "page1_has_abstract": p1_abstract,
        "page1_has_keywords": p1_keywords,
        "page1_has_problem_restatement": p1_restate,
        "page2_starts_problem_restatement": p3_restate if toc else p2_restate,
        "toc_on_page2": p2_toc if toc else None,
        "abstract_on_one_page": p1_abstract and p1_keywords and not p1_restate and not p2_keywords,
        "has_toc": toc,
        "converter": converter,
        "pdf": pdf_label,
    }


def main() -> int:
    _fix_stdout()
    parser = argparse.ArgumentParser(description="Check DOCX real page layout (abstract on one page)")
    parser.add_argument("--docx", required=True)
    parser.add_argument("--pdf", default=None, help="existing PDF (skip conversion)")
    parser.add_argument("--out", default=None)
    pdf_output = parser.add_mutually_exclusive_group()
    pdf_output.add_argument("--keep-pdf", help="copy generated PDF here after layout check")
    pdf_output.add_argument("--convert-only", metavar="OUTPUT.pdf", help="export DOCX to PDF without layout checks")
    parser.add_argument("--toc", action="store_true", help="expect a TOC page between abstract and body")
    parser.add_argument("--final", action="store_true", help="检查固定国赛模板的承诺书、编号页和附录分页")
    args = parser.parse_args()

    docx = Path(args.docx)
    if not docx.is_file():
        raise SystemExit(f"DOCX 不存在：{docx}")
    if args.convert_only:
        target = Path(args.convert_only)
        if args.pdf or docx.suffix.lower() != ".docx" or target.suffix.lower() != ".pdf":
            parser.error("--convert-only 需要 DOCX 输入及 PDF 输出路径")
        with tempfile.TemporaryDirectory(prefix="smyy_pdf_") as temp:
            pdf, converter = convert_to_pdf(docx, Path(temp))
            if pdf is None:
                raise SystemExit("PDF 转换失败：请检查运行环境的 LibreOffice Writer 或 WPS/Word")
            with pdf.open("rb") as generated:
                if generated.read(5) != b"%PDF-":
                    raise SystemExit("转换器未生成有效的 PDF")
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(pdf, target)
        print(f"PDF：{target.resolve()} ({converter})")
        return 0
    pdf = Path(args.pdf) if args.pdf else None
    if pdf is not None and not pdf.is_file():
        raise SystemExit(f"PDF 不存在：{pdf}")
    result = check(docx, pdf, Path(args.keep_pdf) if args.keep_pdf else None, toc=args.toc, final=args.final)
    result.update({
        "checked_at": datetime.now().astimezone().isoformat(timespec="seconds"),
        "docx": str(docx),
    })
    for c in result.get("checks") or []:
        print(f"[{c['status']}] {c['id']}: {c['detail']}")
    print(f"\n状态：{result['status']}；{result.get('detail','')}")

    out = Path(args.out) if args.out else docx.parent.parent / "qa" / "qa_paper_layout.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"报告：{out.resolve()}")
    return 1 if result["status"] == "FAIL" else 0


if __name__ == "__main__":
    raise SystemExit(main())
