from __future__ import annotations

import base64
import tempfile
import unittest
from pathlib import Path

from agent.tools import build_web_paper

SVG = (
    '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="60" viewBox="0 0 100 60">'
    '<rect x="0" y="0" width="100" height="60" fill="#fff"/></svg>'
)
PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
)

MD = """---
runhead_left: 测试赛 · A题
runhead_right: 测试题目 · 网页稿
---

# 测试标题

::: abstract
**摘要.** 样本量 **120 条**，效率 $\\eta=0.9$。

**关键词**：测试；网页稿
:::

## 一、问题与口径

正文段落。

| 指标 | 数值 |
| :--- | ---: |
| 样本量 | 120 |

表 1　测试表

$$
c = C / n
$$ （1）

![图 1　示意图](fig.svg)
"""


class RenderTest(unittest.TestCase):
    def test_render_structure(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            (base / "fig.svg").write_text(SVG, encoding="utf-8")
            page, warnings, stats = build_web_paper.render(
                MD,
                base,
                build_web_paper.DEFAULT_TEMPLATE.read_text(encoding="utf-8"),
            )
        self.assertEqual(warnings, [])
        self.assertIn("<title>测试标题 —— 数模论文网页稿</title>", page)
        self.assertIn("测试赛 · A题", page)
        self.assertIn('class="abstract"', page)
        self.assertIn("<strong>120 条</strong>", page)
        self.assertIn("<thead>", page)
        self.assertIn('<td class="l">样本量</td>', page)
        self.assertIn('class="eq"', page)
        self.assertIn("（1）", page)
        self.assertIn("<math", page)
        self.assertIn("<figure>", page)
        self.assertIn('class="cap">图 1', page)
        self.assertIn("viewBox", page)
        self.assertNotIn('<svg xmlns="http://www.w3.org/2000/svg" width', page)
        self.assertNotIn("@@", page)
        self.assertEqual(stats["sections"], 1)
        self.assertEqual(stats["tables"], 1)
        self.assertEqual(stats["figures"], 1)
        self.assertEqual(stats["equations"], 1)

    def test_raster_is_inlined(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            (base / "fig.png").write_bytes(PNG)
            page, warnings, _ = build_web_paper.render(
                "## 一、结果\n\n![图 1　位图](fig.png)\n",
                base,
                build_web_paper.DEFAULT_TEMPLATE.read_text(encoding="utf-8"),
            )
        self.assertEqual(warnings, [])
        self.assertIn("data:image/png;base64,", page)

    def test_missing_and_external_images_warn(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            page, warnings, _ = build_web_paper.render(
                "## 一、结果\n\n![图 1　缺失](nope.svg)\n\n![图 2　外链](https://example.com/a.png)\n",
                Path(tmp),
                build_web_paper.DEFAULT_TEMPLATE.read_text(encoding="utf-8"),
            )
        self.assertEqual(len(warnings), 2)
        self.assertIn("缺失图片", page)
        self.assertNotIn("https://example.com", page)

    def test_figure_path_relative_to_run(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            run = Path(tmp)
            (run / "论文").mkdir()
            (run / "图表").mkdir()
            (run / "图表" / "fig.svg").write_text(SVG, encoding="utf-8")
            page, warnings, _ = build_web_paper.render(
                "## 一、结果\n\n![图 1　示意](图表/fig.svg)\n",
                run / "论文",
                build_web_paper.DEFAULT_TEMPLATE.read_text(encoding="utf-8"),
            )
        self.assertEqual(warnings, [])
        self.assertIn("<svg", page)


class ConvertTest(unittest.TestCase):
    def test_convert_writes_single_file(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            (base / "fig.svg").write_text(SVG, encoding="utf-8")
            source = base / "paper_web.md"
            source.write_text(MD, encoding="utf-8")
            result = build_web_paper.convert(source, base / "paper.html")
            output = Path(result["output"])
            self.assertTrue(output.exists())
            self.assertEqual(result["format"], "html")
            self.assertGreater(result["bytes"], 3000)
            self.assertEqual(result["figures"], 1)
            text = output.read_text(encoding="utf-8")
            self.assertNotIn("<script", text)
            self.assertNotIn("http://", text.replace('xmlns="http://www.w3.org/2000/svg"', "")
                            .replace('xmlns="http://www.w3.org/1998/Math/MathML"', ""))


if __name__ == "__main__":
    unittest.main()
