"""Run the real S5 structure checkers against reference and legacy layouts."""
import copy
import importlib.util
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS = ROOT / 'agent/数学建模解答助手/skills/mm-5-CUMCM论文模板/scripts'


def load(name):
    spec = importlib.util.spec_from_file_location(name, SCRIPTS / (name + '.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


OUTLINE = load('check_outline')
PAPER = load('check_paper_format')
BUILDER = load('build_paper')


class ReferenceFrameworkTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.base = Path(self.temp.name)
        titles = ['摘要', '一、问题重述', '1.1 问题背景', '1.2 问题提出',
                  '二、问题分析', '三、模型假设', '四、符号说明',
                  '五、问题一', '六、问题二', '七、模型的评价、改进与推广', '八、参考文献']
        self.spec = {
            'case_id': 'structure-test', 'paper_revision': 'v1.0',
            'title_working': '结构验证', 'delivery_scope': 'body_and_references',
            'structure_variant': 'problem_chapters', 'references_mode': 'user_fill',
            'reference_keywords': ['调度', '优化', '约束', '检验', '模型'],
            'sections': [dict(title=t, purpose='规划该节',
                              min_standard=['列出输入依据', '注明输出位置'], word_budget=200)
                         for t in titles],
            'question_map': [], 'missing_inputs': ['运行结果待回传'], 'risks': [],
            'planned_figures': [dict(id='图1', title='总体路线', type='schematic',
                                     source='题面', text_anchor='二、问题分析')],
            'planned_tables': [],
        }
        for i, title in enumerate(titles[7:9], 1):
            self.spec['question_map'].append(dict(
                question_id=f'q0{i}', section=title, question_template='optimization',
                subsections=['模型的建立（变量、目标函数与约束）', '模型求解（算法）',
                             '结果分析与可视化', '模型检验'], deliverables=['规定结果表']))
            self.spec['sections'][6 + i]['planned_figures'] = [dict(
                id=f'图{i+1}', title=f'问题{i}思路', type='schematic',
                source='已确认分析', text_anchor=title)]

    def outline_results(self, spec=None, draft=False):
        spec = spec or self.spec
        path = self.base / 'draft_spec.json'
        path.write_text(json.dumps(spec, ensure_ascii=False), encoding='utf-8')
        text = '\n\n'.join('## ' + s['title'] + '\n' +
                           '本节规划输入依据与输出位置，列出最低标准并保留缺项。' * 4
                           for s in spec['sections'])
        text += '\n模型建立、模型求解、结果分析与模型检验。'
        outline = self.base / 'outline.md'
        outline.write_text(text, encoding='utf-8')
        return OUTLINE.check(path, outline, draft=draft)

    def paper_results(self, body, spec=None, final=False):
        path = self.base / 'paper.md'
        path.write_text(body, encoding='utf-8')
        sp = self.base / 'draft_spec.json'
        sp.write_text(json.dumps(spec or self.spec, ensure_ascii=False), encoding='utf-8')
        return PAPER.check(path, self.base, None, spec=sp, final=final)

    def paper(self):
        return '''# 结构验证
## 摘要
方法与结果待核验。
**关键词：**调度；优化；检验
# 一、问题重述
## 1.1 问题背景
背景。
## 1.2 问题提出
目标。
# 二、问题分析
## 2.1 问题一的分析
分析。
## 2.2 问题二的分析
分析。
# 三、模型假设
假设。
# 四、符号说明
符号。
# 五、问题一
## 5.1 模型的建立
变量、目标与约束。
## 5.2 模型求解
求解算法。
## 5.3 结果分析与可视化
### 5.3.1 模型检验
检验。
# 六、问题二
## 6.1 模型建立
变量、目标与约束。
## 6.2 模型求解
求解算法。
## 6.3 结果分析
### 6.3.1 灵敏度分析
检验。
# 七、模型的评价、改进与推广
限制与改进。
# 八、参考文献
【待用户补充参考文献】
'''

    def status(self, results, prefix):
        return next(r['status'] for r in results if r['id'].startswith(prefix))

    def render_reference_paper(self):
        spec = BUILDER.build_skeleton(2, False, None)

        def fill(value):
            if isinstance(value, str):
                return value.replace(BUILDER.PLACEHOLDER, '排版验证内容')
            if isinstance(value, list):
                return [fill(item) for item in value]
            if isinstance(value, dict):
                return {key: fill(item) for key, item in value.items()}
            return value

        spec = fill(spec)
        spec.update(title='结构验证', references_mode='empty', references=[])
        path = self.base / 'paper_spec.json'
        path.write_text(json.dumps(spec, ensure_ascii=False), encoding='utf-8')
        out = self.base / 'rendered'
        done = subprocess.run([
            sys.executable, str(SCRIPTS / 'build_paper.py'), '--spec', str(path),
            '--out', str(out), '--stem', 'paper', '--md-out', str(out / 'paper.md'),
            '--allow-partial', '--no-compile',
        ], capture_output=True)
        self.assertEqual(done.returncode, 0, done.stdout.decode('utf-8', errors='replace') + done.stderr.decode('utf-8', errors='replace'))
        return out

    def test_reference_outline_passes_all_checks(self):
        results = self.outline_results()
        self.assertEqual([], [r for r in results if r['status'] == 'FAIL'])

    def test_fixed_template_draft_excludes_final_sections(self):
        reference = self.spec['sections'].pop()
        results = self.outline_results(draft=True)
        self.assertEqual([], [r for r in results if r['status'] == 'FAIL'])
        for title in ['承 诺 书', '八、参考文献', '附录']:
            with self.subTest(title=title):
                spec = dict(self.spec, sections=self.spec['sections'] + [dict(reference, title=title)])
                results = self.outline_results(spec, draft=True)
                self.assertEqual('FAIL', self.status(results, 'O2-'))
                self.assertEqual('FAIL', self.status(results, 'O5-'))

    def test_fixed_template_final_keeps_anonymous_layout_and_appendix_placeholder(self):
        appendix = '\n# 附录\n\n【待用户补充附录】\n'
        for invalid in ('', '\n# 附录\n', appendix + '```python\nprint(1)\n```\n'):
            with self.subTest(appendix=invalid):
                results = self.paper_results(self.paper() + invalid, final=True)
                self.assertEqual('FAIL', self.status(results, 'C19-'))
        results = self.paper_results(self.paper() + appendix, final=True)
        for prefix in ['C1-', 'C7-', 'C19-']:
            self.assertEqual('PASS', self.status(results, prefix))

        out = self.render_reference_paper()
        tex = (out / 'paper.tex').read_text(encoding='utf-8')
        markdown = (out / 'paper.md').read_text(encoding='utf-8')
        self.assertIn(r'\documentclass[withoutpreface,bwprint]{cumcmthesis}', tex)
        self.assertNotIn(r'\tableofcontents', tex)
        self.assertNotIn(r'\schoolname', tex)
        self.assertLess(tex.index('参考文献'), tex.index('附录'))
        self.assertIn(r'\clearpage', tex[tex.index('参考文献'):tex.index('附录')])
        self.assertEqual(markdown.split('# 附录', 1)[1].strip(), '【待用户补充附录】')
        self.assertEqual(tex.count('【待用户补充附录】'), 1)
        self.assertNotIn('【写作提示】', markdown)

    def test_outline_missing_question_chapter_fails(self):
        self.spec['sections'] = [s for s in self.spec['sections'] if s['title'] != '六、问题二']
        self.assertEqual('FAIL', self.status(self.outline_results(), 'O11-'))

    def test_outline_missing_solution_fails(self):
        self.spec['question_map'][0]['subsections'].remove('模型求解（算法）')
        self.assertEqual('FAIL', self.status(self.outline_results(), 'O11-'))

    def test_reference_paper_with_embedded_checks(self):
        results = self.paper_results(self.paper())
        self.assertEqual('PASS', self.status(results, 'C1-'))
        self.assertEqual('PASS', self.status(results, 'C17-'))

    def test_single_user_provided_reference_has_no_minimum_count_failure(self):
        spec = dict(self.spec, references_mode='user_provided')
        body = self.paper().replace('【待用户补充参考文献】', '[1] 实际使用的手册.')
        self.assertEqual('PASS', self.status(self.paper_results(body, spec), 'C6-'))

    def test_latex_uses_bundled_reference_typography(self):
        out = self.render_reference_paper()
        tex = (out / 'paper.tex').read_text(encoding='utf-8')
        for name in ('cumcmthesis.cls', 'cumcm2026.sty'):
            self.assertEqual((out / name).read_bytes(), (BUILDER.TEMPLATE_DIR / name).read_bytes())
        self.assertIn(r'\usepackage{cumcm2026}', tex)
        for command in (r'\setmainfont', r'\setCJKmainfont', r'\geometry'):
            self.assertNotIn(command, tex)
        self.assertEqual(list(out.glob('*.docx')), [])

    def test_missing_question_fails(self):
        body = self.paper().replace('# 六、问题二', '# 六、其他内容')
        self.assertEqual('FAIL', self.status(self.paper_results(body), 'C17-'))

    def test_mixed_generic_chapter_fails(self):
        body = self.paper() + '\n# 九、模型的建立与求解\n重复总章。'
        self.assertEqual('FAIL', self.status(self.paper_results(body), 'C17-'))

    def test_missing_actual_subsection_fails(self):
        for title in ['6.1 模型建立', '6.2 模型求解', '6.3 结果分析']:
            with self.subTest(title=title):
                body = self.paper().replace(title, title[:4] + '其他说明')
                self.assertEqual('FAIL', self.status(self.paper_results(body), 'C17-'))

    def test_legacy_variants_remain_supported(self):
        for variant in ['unified', 'per_question']:
            with self.subTest(variant=variant):
                spec = copy.deepcopy(self.spec)
                spec['structure_variant'] = variant
                if variant == 'unified':
                    body = self.paper().replace('# 五、问题一', '# 五、模型的建立与求解\n## 5.1 问题一模型的建立与求解')
                    body = body.replace('# 六、问题二', '## 5.2 问题二模型的建立与求解')
                    sections = ['5.1 问题一模型的建立与求解', '5.2 问题二模型的建立与求解']
                else:
                    body = self.paper().replace('# 五、问题一', '# 五、问题一模型的建立与求解')
                    body = body.replace('# 六、问题二', '# 六、问题二模型的建立与求解')
                    sections = ['五、问题一模型的建立与求解', '六、问题二模型的建立与求解']
                body = body.replace('# 七、模型的评价、改进与推广', '# 七、模型检验\n检验。\n# 八、模型评价与改进')
                for q, section in zip(spec['question_map'], sections):
                    q['section'] = section
                results = self.paper_results(body, spec)
                self.assertEqual('PASS', self.status(results, 'C1-'))
                self.assertEqual('PASS', self.status(results, 'C17-'))


if __name__ == '__main__':
    unittest.main(verbosity=2)
