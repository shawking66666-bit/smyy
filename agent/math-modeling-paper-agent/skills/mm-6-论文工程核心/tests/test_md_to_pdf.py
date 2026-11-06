from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from agent.tools import md_to_pdf

SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="60"></svg>'


class MathMLTest(unittest.TestCase):
    def test_fraction_scripts_and_sum(self) -> None:
        xml = md_to_pdf.latex_to_mathml(
            r"s_t=s_{t-1}+\eta\Delta t\,c_t-\frac{\Delta t}{\eta}d_t,\qquad "
            r"\sum_{t=1}^{T}\pi_t\Delta t\,p_t"
        )
        self.assertIn("<mfrac>", xml)
        self.assertIn("<msub>", xml)
        self.assertIn("<munderover>", xml)
        self.assertNotIn("\\frac", xml)

    def test_matrix_underbrace(self) -> None:
        xml = md_to_pdf.latex_to_mathml(
            r"\underbrace{\begin{pmatrix} I & -I \\ 0 & D \end{pmatrix}}_{A}"
        )
        self.assertIn("<mtable", xml)
        self.assertIn("<munder>", xml)
        self.assertNotIn("matrix error", xml)

    def test_delimiters_and_accents(self) -> None:
        xml = md_to_pdf.latex_to_mathml(
            r"\mu_t=\eta\pi_t,\quad v=\eta\bar{\pi}_{\mathrm{next}},\quad "
            r"e_t=\max\left(0,G_t-G_t^{\mathrm{act}}\right)"
        )
        self.assertIn("stretchy", xml)
        self.assertIn("¯", xml)
        self.assertNotIn("\\mathrm", xml)


class MarkdownTest(unittest.TestCase):
    def test_structure(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            (base / "fig.svg").write_text(SVG, encoding="utf-8")
            md = "\n".join([
                "# 标题",
                "",
                "## 一、问题",
                "",
                "正文含 $\\eta=0.9$ 与 **重点**。",
                "",
                "表 1 汇总",
                "",
                "| 指标 | 数值 |",
                "| --- | ---: |",
                "| $\\pi_t$ | 0.7662 |",
                "",
                "![图 1 示意](fig.svg)",
                "",
                "$$",
                "s_t=s_{t-1}+\\eta c_t",
                "$$",
                "",
                "```python",
                "print('ok')",
                "```",
                "",
                "- 第一项",
                "- 第二项",
            ])
            html_text, warnings, headings = md_to_pdf.markdown_to_html(md, base)
        self.assertEqual(warnings, [])
        self.assertIn("<h1>标题</h1>", html_text)
        self.assertIn("<table>", html_text)
        self.assertIn('text-align:right', html_text)
        self.assertIn("<figure>", html_text)
        self.assertIn('class="math-block"', html_text)
        self.assertIn("<pre><code", html_text)
        self.assertIn("<ul><li>第一项</li>", html_text)
        self.assertIn("table-caption", html_text)
        self.assertEqual(len(headings), 2)

    def test_missing_image_warns(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            html_text, warnings, _ = md_to_pdf.markdown_to_html(
                "![图 9 缺失](nope.svg)", Path(tmp)
            )
        self.assertTrue(warnings)
        self.assertIn("缺失图片", html_text)


class PdfRoundTripTest(unittest.TestCase):
    def test_convert_end_to_end(self) -> None:
        if not md_to_pdf.find_browser():
            self.skipTest("未找到 Edge/Chrome")
        try:
            import pymupdf  # noqa: F401
        except ImportError:
            self.skipTest("未安装 PyMuPDF")
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            md = base / "paper.md"
            md.write_text(
                "# 测试论文\n\n## 摘要\n\n这是 PDF 转换测试，公式 $\\eta=0.9$。\n\n"
                "关键词：测试；PDF\n\n## 一、正文\n\n"
                "| 指标 | 数值 |\n| --- | ---: |\n| 效率 | 0.9 |\n",
                encoding="utf-8",
            )
            result = md_to_pdf.convert(md, base / "paper.pdf")
            self.assertTrue(Path(result["output"]).exists())
            self.assertGreaterEqual(result["pages"], 1)
            self.assertEqual(result["variant"], "electronic")
            self.assertEqual(result["front_pages"], 0)
            self.assertEqual(result["abstract_pages"], 1)
            self.assertGreaterEqual(result["body_pages"], 1)
            self.assertTrue(result["footer_ok"])
            self.assertEqual(result["warnings"], [])

    def test_print_variant_has_official_front_pages(self) -> None:
        if not md_to_pdf.find_browser():
            self.skipTest("未找到 Edge/Chrome")
        try:
            import pymupdf
        except ImportError:
            self.skipTest("未安装 PyMuPDF")
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            md = base / "paper.md"
            md.write_text(
                "# 测试论文\n\n## 摘要\n\n摘要正文。\n\n关键词：测试\n\n"
                "## 一、正文\n\n正文内容。\n",
                encoding="utf-8",
            )
            result = md_to_pdf.convert(md, base / "paper_print.pdf", variant="print")
            self.assertEqual(result["variant"], "print")
            self.assertEqual(result["front_pages"], 2)
            self.assertGreaterEqual(result["pages"], 3)
            self.assertTrue(result["footer_ok"])
            self.assertEqual(result["abstract_pages"], 1)
            self.assertEqual(result["warnings"], [])

            doc = pymupdf.open(result["output"])
            cover = doc[0].get_text()
            number_page = doc[1].get_text()
            abstract = doc[2].get_text()
            self.assertIn("我们仔细阅读了", cover)
            self.assertIn("赛区评阅记录", number_page)
            self.assertIn("测试论文", abstract)
            self.assertEqual(md_to_pdf._footer_number(doc[0]), "")
            self.assertEqual(md_to_pdf._footer_number(doc[1]), "")
            self.assertEqual(md_to_pdf._footer_number(doc[2]), "1")
            doc.close()


class DocumentStructureTest(unittest.TestCase):
    def test_variants_and_abstract_split(self) -> None:
        md = "# 标题\n\n## 摘要\n\n摘要段落。\n\n关键词：甲；乙\n\n## 一、正文\n\n正文。\n"
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            electronic, warnings, headings = md_to_pdf.build_document(md, base)
            printed, _, _ = md_to_pdf.build_document(md, base, variant="print")
        self.assertEqual(warnings, [])
        self.assertNotIn("承诺书", electronic)
        self.assertIn('class="abstract-page"', electronic)
        self.assertIn("承诺书", printed)
        self.assertIn("编号专用页", printed)
        self.assertIn("关键词", electronic)
        self.assertEqual(headings[0][1], "一、正文")


if __name__ == "__main__":
    unittest.main()