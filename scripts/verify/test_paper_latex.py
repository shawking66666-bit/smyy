"""Real XeLaTeX integration checks; fixtures are typesetting examples, not modeling evidence."""
import importlib.util
import json
import os
import shutil
import subprocess
import tempfile
import unittest
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SKILL = ROOT / 'agent/数学建模解答助手/skills/mm-5-CUMCM论文模板'
SCRIPTS = SKILL / 'scripts'


def module(name):
    spec = importlib.util.spec_from_file_location(name, SCRIPTS / f'{name}.py')
    result = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(result)
    return result


class LatexPaperTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.temp.cleanup)
        cls.output = Path(cls.temp.name).resolve()
        cls.project = cls.output / 'sample'
        cls.project.mkdir(parents=True, exist_ok=True)
        for source in (SKILL / 'assets/cumcm-latex').iterdir():
            shutil.copyfile(source, cls.project / source.name)
        if os.environ.get('SMYY_TEST_TEX_PACKAGE_DIR'):
            for source in Path(os.environ['SMYY_TEST_TEX_PACKAGE_DIR']).glob('*.sty'):
                shutil.copyfile(source, cls.project / source.name)
        (cls.project / 'sections').mkdir(exist_ok=True)
        from PIL import Image, ImageDraw
        (cls.project / 'figures').mkdir(exist_ok=True)
        image = Image.new('RGB', (700, 200), 'white')
        draw = ImageDraw.Draw(image)
        draw.line([(40, 170), (40, 20), (40, 170), (650, 170)], fill='black', width=3)
        draw.line([(70, 145), (220, 100), (400, 120), (620, 40)], fill='#2563eb', width=5)
        image.save(cls.project / 'figures/sample.png')
        (cls.project / 'sections/problem.tex').write_text(r'''
\subsection{模型建立}
本页只测试排版，不代表真实赛题结果。测试编号、交叉引用、特殊字符与符号。
\begin{equation}\label{eq:test} Z=\sum_{i=1}^{n}c_i x_i\end{equation}
式\eqref{eq:test}中的变量含义在此说明。测试文本包含 25\%、A\&B、sample\_id。
如表\ref{tab:test}所示，表格用来检查中文表头与数字显示。
\begin{table}[H]\centering\caption{排版测试数据}\label{tab:test}
\begin{tabular}{ccc}\toprule 指标 & 测试值 & 单位\\\midrule 测试一 & 12.5 & 米\\测试二 & 25 & 秒\\\bottomrule\end{tabular}\end{table}
如图\ref{fig:test}所示，该图只检查文件引用、图题与图片嵌入。
\begin{figure}[H]\centering\includegraphics[width=.55\textwidth]{figures/sample.png}
\caption{排版测试图（示意）}\label{fig:test}\end{figure}
''', encoding='utf-8')
        cls.tex = cls.project / 'paper_v1.0.tex'
        cls.tex.write_text(r'''
\documentclass[withoutpreface,bwprint]{cumcmthesis}
\usepackage{cumcm2026}
\title{数学建模论文编译验证样稿}
\begin{document}\maketitle
\begin{abstract}
本文是用于验证论文生成链路的排版测试，所有数字和图表均为测试材料，不属于实际建模结果。
检查中文字体、原生数学公式、图表引用和分页，验证论文可以通过现有产物接口交付。
\keywords{编译验证；数学公式；论文排版}
\end{abstract}
\section{问题重述}
\subsection{问题背景}
此样稿用于软件验证，不用于参赛提交，也不证明任何数学结论。
\subsection{问题提出}
需要验证中文显示、交叉引用、图表文件和源码打包。
\input{sections/problem.tex}
\section*{参考文献}
\clearpage\appendix\section*{附录}
【待用户补充附录】
\end{document}
''', encoding='utf-8')
        # 使用真实生成器的模板前言，避免夹具遗漏当前引擎兼容规则。
        paper = module('build_paper')
        source_spec = paper.build_skeleton(1, False, None)
        source_spec.update(title='数学建模论文编译验证样稿', references_mode='empty', references=[])
        preamble = paper.render_tex(source_spec, cls.project, None, 'empty')[0].split(r'\begin{document}', 1)[0]
        body = cls.tex.read_text(encoding='utf-8').split(r'\begin{document}', 1)[1]
        cls.tex.write_text(preamble + r'\begin{document}' + body, encoding='utf-8')
        cls.pdf = cls.project / 'paper_v1.0.pdf'
        cls.build = module('build_paper_latex')
        cls.layout = module('check_pdf_layout')

    def test_template_bytes_match_user_original(self):
        import difflib
        import hashlib
        manifest = json.loads((SKILL / 'assets/cumcm-latex/template_manifest.json').read_text(encoding='utf-8'))
        source = os.environ.get('SMYY_TEST_CUMCM_SOURCE')
        self.assertTrue(source, '原件比对须显式设置 SMYY_TEST_CUMCM_SOURCE；运行时只使用随包模板')
        for name in ('cumcmthesis.cls', 'cumcm2026.sty'):
            self.assertEqual(hashlib.sha256((SKILL / 'assets/cumcm-latex' / name).read_bytes()).hexdigest(), manifest['files'][name])
            original = Path(source) / name
            self.assertEqual(hashlib.sha256(original.read_bytes()).hexdigest(), manifest['upstream_files'][name])
            if name == 'cumcm2026.sty':
                self.assertEqual(original.read_bytes(), (SKILL / 'assets/cumcm-latex' / name).read_bytes())
            else:
                patch = SKILL / 'assets/cumcm-latex/font-portability.patch'
                self.assertEqual(hashlib.sha256(patch.read_bytes()).hexdigest(), manifest['font_patch_sha256'])
                actual = ''.join(difflib.unified_diff(
                    original.read_text(encoding='utf-8-sig').splitlines(keepends=True),
                    (SKILL / 'assets/cumcm-latex' / name).read_text(encoding='utf-8-sig').splitlines(keepends=True),
                    fromfile='upstream/cumcmthesis.cls', tofile='bundled/cumcmthesis.cls',
                ))
                self.assertEqual(actual, patch.read_text(encoding='utf-8'))

    def test_empty_references_accepts_only_blank_heading(self):
        checker = module('check_paper_evidence')
        supporting = {'references_mode': 'empty', 'references': [], 'reference_keywords': []}
        lines = ['# 论文', '正文说明见图1和式(1)。', '# 参考文献', '', '# 附录', '【待用户补充附录】']
        self.assertIn('留空', checker.check_references(lines, supporting))
        for extra in ('【待用户补充参考文献】', '建议检索关键词：优化', '[1] 示例文献'):
            with self.subTest(extra=extra), self.assertRaises(ValueError):
                checker.check_references(lines[:3] + [extra] + lines[3:], supporting)
        for citation in ('正文参考[1]。', r'正文\cite{source}。', '正文[待引]。'):
            with self.subTest(citation=citation), self.assertRaises(ValueError):
                checker.check_references([citation] + lines, supporting)

    def test_new_depth_profile_has_no_word_or_figure_quota(self):
        checker = module('check_paper_format')
        markdown = self.project / 'depth_review.md'
        markdown.write_text('# 论文\n\n## 摘要\n说明本题方法和适用范围。\n\n**关键词：** 模型；约束；检验\n\n# 一、问题重述\n说明。\n\n# 参考文献\n\n# 附录\n【待用户补充附录】\n', encoding='utf-8')
        spec = self.project / 'depth_spec.json'
        spec.write_text(json.dumps({'writing_profile': 'evidence_depth_v1', 'references_mode': 'empty', 'reference_keywords': [], 'references': []}), encoding='utf-8')
        checks = checker.check(markdown, self.project, None, spec=spec, final=True)
        for key in ('C2-摘要', 'C6-参考文献', 'C15-图数'):
            self.assertEqual(next(c['status'] for c in checks if c['id'] == key), 'PASS')
        markdown.write_text(markdown.read_text(encoding='utf-8').replace('# 参考文献\n', '# 参考文献\n【待用户补充参考文献】\n'), encoding='utf-8')
        checks = checker.check(markdown, self.project, None, spec=spec, final=True)
        self.assertEqual(next(c['status'] for c in checks if c['id'] == 'C6-参考文献'), 'FAIL')

    def test_outline_empty_mode_and_no_figure_quota(self):
        checker = module('check_outline')
        spec = self.project / 'outline_spec.json'
        outline = self.project / 'outline.md'
        outline.write_text('# 框架\n每节列目的与最低完成标准。', encoding='utf-8')
        payload = {'case_id': 'type-test', 'paper_revision': '1.0', 'title_working': '测试',
                   'delivery_scope': 'full', 'references_mode': 'empty', 'reference_keywords': [],
                   'writing_profile': 'evidence_depth_v1', 'sections': [], 'question_map': []}
        spec.write_text(json.dumps(payload), encoding='utf-8')
        checks = checker.check(spec, outline, draft=True)
        self.assertFalse(any(c['status'] == 'FAIL' for c in checks if c['id'] in ('O1-draft_spec', 'O7-图数计划')))
        self.assertEqual(next(c['status'] for c in checks if c['id'] == 'O7-图数计划'), 'PASS')
        payload['reference_keywords'] = ['不应生成']
        spec.write_text(json.dumps(payload), encoding='utf-8')
        checks = checker.check(spec, outline, draft=True)
        self.assertTrue(any(c['status'] == 'FAIL' for c in checks if c['id'] == 'O1-draft_spec'))

    def test_real_compile_layout_and_reproducible_source_bundle(self):
        report = {'commands': []}
        self.build.build(self.tex, self.pdf, 240, report)
        self.assertEqual(report['status'], 'PASS')
        layout = {}
        self.layout.inspect(self.pdf, layout)
        self.assertEqual(layout['status'], 'PASS')
        self.assertEqual(layout['page_count'], 3)
        self.assertEqual(report['pdf_sha256'], layout['pdf_sha256'])
        (self.output / 'compile.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
        (self.output / 'layout.json').write_text(json.dumps(layout, ensure_ascii=False, indent=2), encoding='utf-8')
        with zipfile.ZipFile(report['source_archive']) as archive:
            self.assertIn('sections/problem.tex', archive.namelist())
            self.assertIn('figures/sample.png', archive.namelist())
            self.assertIn('cumcmthesis.cls', archive.namelist())
            self.assertIn('TEMPLATE_SOURCE.md', archive.namelist())
            self.assertFalse(any('.latex-build' in p for p in archive.namelist()))
            archive.extractall(self.output / 'unpacked')
        repeated = {'commands': []}
        self.build.build(self.output / 'unpacked/paper_v1.0.tex', self.output / 'unpacked/paper_v1.0.pdf', 240, repeated)
        text = subprocess.check_output(['pdftotext', '-enc', 'UTF-8', str(self.pdf), '-']).decode('utf-8')
        repeated_text = subprocess.check_output(['pdftotext', '-enc', 'UTF-8', str(self.output / 'unpacked/paper_v1.0.pdf'), '-']).decode('utf-8')
        self.assertEqual(text, repeated_text)
        self.assertIn('25%', text)

    def test_undefined_reference_is_rejected(self):
        source = self.project / 'bad_reference.tex'
        source.write_text(self.tex.read_text(encoding='utf-8').replace('需要验证中文显示', r'引用\ref{missing}需要验证中文显示'), encoding='utf-8')
        with self.assertRaisesRegex(ValueError, '编译未通过'):
            self.build.build(source, self.project / 'bad_reference.pdf', 240, {'commands': []})
        self.assertFalse((self.project / 'bad_reference.pdf').exists())

    def test_missing_or_stale_pdf_fails_format_validation(self):
        checker = module('check_paper_format')
        markdown = self.project / 'draft.md'
        markdown.write_text('# 排版测试\n\n## 摘要\n说明\n', encoding='utf-8')
        layout = self.project / 'stale.json'
        layout.write_text('{"status":"PASS","pdf_sha256":"old"}', encoding='utf-8')
        checks = checker.check(markdown, self.project, None, pdf=self.pdf, layout=layout)
        self.assertEqual(next(c['status'] for c in checks if c['id'] == 'C16-PDF版式'), 'FAIL')


if __name__ == '__main__':
    unittest.main()
