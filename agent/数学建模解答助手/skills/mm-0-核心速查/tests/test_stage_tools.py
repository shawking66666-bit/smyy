"""通过真实CLI与现有检查器验证机械事务，不复制检查器实现。"""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

SCRIPTS = Path(__file__).resolve().parents[1] / 'scripts'
CASE = '20261208_A_abc123'


class StageToolsTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.workspace = Path(self.temp.name).resolve()
        self.case = self.workspace / 'artifacts' / CASE
        self.put('truth/problem_contract.json', {'case_id': CASE, 'tasks': [{'question_id': 'q01'}], 'dependencies': []})
        self.put('truth/solution_map.json', {'case_id': CASE, 'routes': {'q01': {'selected_model_id': 'old', 'recommended_route': 'old'}}})
        self.put('input_manifest.json', {'case_id': CASE, 'attachments': []})
        self.put('analysis/facts.json', {'_catalog': []})

    def put(self, relative, value):
        path = self.case / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(value, ensure_ascii=False) if not isinstance(value, str) else value, encoding='utf-8')
        return path

    def invoke(self, name, stage='S5a', *extra):
        done = subprocess.run([sys.executable, '-B', str(SCRIPTS / (name + '.py')),
                               '--case-id', CASE, '--stage', stage, *map(str, extra)],
                              cwd=self.workspace, capture_output=True)
        output = done.stdout.decode('utf-8', errors='replace')
        self.assertTrue(output, done.stderr.decode('utf-8', errors='replace'))
        return done.returncode, json.loads(output)

    def snapshot(self, directory):
        return {str(p.relative_to(directory)): hashlib.sha256(p.read_bytes()).hexdigest()
                for p in directory.rglob('*') if p.is_file()}

    def outline(self):
        titles = ['摘要', '一、问题重述', '1.1 问题背景', '1.2 问题提出', '二、问题分析',
                  '三、模型假设', '四、符号说明', '五、问题一', '六、模型的评价、改进与推广']
        data = {'case_id': CASE, 'paper_revision': 'v1.0', 'title_working': '合成排版框架',
                'delivery_scope': 'full', 'structure_variant': 'problem_chapters', 'writing_profile': 'evidence_depth_v1',
                'references_mode': 'empty', 'reference_keywords': [],
                'sections': [{'title': t, 'purpose': '规划输入依据与输出位置',
                              'min_standard': ['列出输入依据', '注明输出位置'], 'word_budget': 200} for t in titles],
                'question_map': [{'question_id': 'q01', 'section': '五、问题一', 'question_template': 'optimization',
                                  'subsections': ['模型建立（变量、目标、约束）', '模型求解', '结果分析', '模型检验'],
                                  'deliverables': ['规定结果表']}],
                'planned_figures': [{'id': '图1', 'title': '整体路线示意', 'type': 'schematic', 'source': '合成题面', 'text_anchor': '二、问题分析'}], 'planned_tables': [],
                'missing_inputs': ['运行结果待回传'], 'risks': []}
        self.put('paper/draft_spec.json', data)
        self.put('paper/paper_outline_v1.0.md', '\n\n'.join('## ' + t + '\n' + '本节规划输入依据与输出位置，列出最低标准并保留缺项。' * 4 for t in titles) + '\n模型建立、模型求解、结果分析与模型检验。')

    def selection(self):
        self.put('questions/q01/selection.json', {'question_id': 'q01', 'selected_model_id': 'm01',
                 'selected_model_name': '合成模型', 'selected_at': '2026-12-08T00:00:00Z', 'selection_source': 'dialogue'})
        self.put('questions/q01/candidate_models.json', [{'method_id': None, 'model_id': 'm01', 'name': '合成模型', 'reason': '测试', 'risk': '不作科学结论'}])

    def test_bootstrap_is_readonly_and_reports_missing_pointer(self):
        self.put('analysis/全局分析_v9.9.md', '旧文件，不能自动当当前版本')
        before = self.snapshot(self.workspace)
        code, report = self.invoke('stage_bootstrap')
        self.assertEqual(code, 0)
        self.assertEqual(report['analysis']['global']['primary_artifacts'], [])
        self.assertTrue(any('版本指针' in m['reason'] for m in report['missing']))
        self.assertEqual(before, self.snapshot(self.workspace))
        self.assertTrue(all(Path(p).is_absolute() for p in report['scripts'].values() if p))

    def test_bootstrap_reads_explicit_imports_without_modifying_them(self):
        foreign = self.workspace / 'inputs'
        foreign.mkdir()
        source = foreign / 'solution.json'
        source.write_bytes((self.case / 'truth/solution_map.json').read_bytes())
        before = self.snapshot(foreign)
        _, result = self.invoke('stage_bootstrap', 'S3', '--inputs', json.dumps({'solution_map': str(source)}))
        self.assertEqual(result['paths']['solution_map'], str(source))
        self.assertEqual(before, self.snapshot(foreign))

    def test_bootstrap_returns_real_pointers_hashes_and_effective_choice(self):
        primary = self.put('analysis/全局分析_v1.0.md', '合成全局正文')
        q = self.put('questions/q01/问题一分析_v1.0.md', '合成问题一正文')
        self.put('analysis_result.json', {'primary_artifacts': [primary.relative_to(self.workspace).as_posix()]})
        self.put('questions/q01/analysis_result.json', {'primary_artifacts': [q.relative_to(self.workspace).as_posix()]})
        attachment = self.put('input/测试.csv', 'value\n1\n')
        self.put('input_manifest.json', {'case_id': CASE, 'attachments': [{'path': str(attachment)}]})
        self.selection()
        before = self.snapshot(self.workspace)
        _, result = self.invoke('stage_bootstrap', 'S1b', '--question', 'q01')
        self.assertEqual(result['status'], 'PASS')
        self.assertEqual(result['routes']['q01']['selected_model_id'], 'm01')
        self.assertEqual(result['attachments'][0]['sha256'], hashlib.sha256(attachment.read_bytes()).hexdigest())
        self.assertEqual(before, self.snapshot(self.workspace))

    def test_merge_selection_updates_five_fields_and_is_repeatable(self):
        self.selection()
        code, result = self.invoke('merge_selection', 'S1b', '--question', 'q01')
        self.assertEqual((code, result['status']), (0, 'PASS'))
        route = json.loads((self.case / 'truth/solution_map.json').read_text(encoding='utf-8'))['routes']['q01']
        self.assertEqual(route['selected_model_id'], 'm01')
        self.assertEqual(route['recommended_route'], 'old')
        self.assertEqual(len(route['candidate_models']), 1)
        first = self.snapshot(self.workspace)
        self.invoke('merge_selection', 'S1b', '--question', 'q01')
        self.assertEqual(first, self.snapshot(self.workspace))

    def test_readonly_merge_uses_local_view_and_records_pending(self):
        self.selection()
        foreign = self.workspace / 'inputs'
        foreign.mkdir()
        source = foreign / 'solution.json'
        source.write_bytes((self.case / 'truth/solution_map.json').read_bytes())
        before = source.read_bytes()
        code, result = self.invoke('merge_selection', 'S1b', '--question', 'q01', '--inputs', json.dumps({'solution_map': str(source)}))
        self.assertEqual(code, 0)
        self.assertTrue(result['pending'])
        self.assertEqual(before, source.read_bytes())
        self.assertEqual(json.loads(Path(result['effective_solution_map']).read_text(encoding='utf-8'))['routes']['q01']['selected_model_id'], 'm01')
        self.assertTrue(json.loads((self.case / 'questions/q01/state.json').read_text(encoding='utf-8'))['selection_merge']['pending'])

    def test_merge_missing_files_does_not_change_solution(self):
        before = (self.case / 'truth/solution_map.json').read_bytes()
        code, result = self.invoke('merge_selection', 'S1b', '--question', 'q01')
        self.assertEqual((code, result['status']), (2, 'BLOCKED'))
        self.assertEqual(before, (self.case / 'truth/solution_map.json').read_bytes())
        self.selection()
        self.put('questions/q01/candidate_models.json', 7)
        code, result = self.invoke('merge_selection', 'S1b', '--question', 'q01')
        self.assertEqual((code, result['status']), (2, 'BLOCKED'))
        self.assertEqual(before, (self.case / 'truth/solution_map.json').read_bytes())

    def test_merge_selection_normalizes_source_and_rejects_fabricated_source(self):
        self.selection()
        for raw, expected in [('gate_1a', 'gate'), ('form', 'gate'), ('chat', 'dialogue')]:
            with self.subTest(raw=raw):
                self.put('questions/q01/selection.json', {
                    'question_id': 'q01',
                    'selected_model_id': 'm01',
                    'selected_model_name': '合成模型',
                    'selected_at': '2026-12-08T00:00:00Z',
                    'selection_source': raw,
                })
                code, result = self.invoke('merge_selection', 'S1b', '--question', 'q01')
                self.assertEqual((code, result['status']), (0, 'PASS'), result)
                route = json.loads((self.case / 'truth/solution_map.json').read_text(encoding='utf-8'))['routes']['q01']
                self.assertEqual(route['selection_source'], expected)
        for bad in ['recommended', 'auto']:
            with self.subTest(bad=bad):
                self.put('questions/q01/selection.json', {
                    'question_id': 'q01',
                    'selected_model_id': 'm01',
                    'selected_model_name': '合成模型',
                    'selected_at': '2026-12-08T00:00:00Z',
                    'selection_source': bad,
                })
                code, result = self.invoke('merge_selection', 'S1b', '--question', 'q01')
                self.assertEqual((code, result['status']), (2, 'BLOCKED'))

    def test_finalize_runs_real_outline_check_and_registers_hashes(self):
        self.outline()
        code, report = self.invoke('stage_finalize')
        self.assertEqual((code, report['status']), (0, 'PASS'), report)
        self.assertEqual(report['checks'][0]['script'], 'check_outline')
        self.assertEqual(report['scope'], 'deterministic_checks_only')
        self.assertTrue(report['pending_reviews'])
        state = json.loads((self.case / 'state.json').read_text(encoding='utf-8'))
        self.assertEqual(state['status'], 'PARTIAL')
        for path, expected in report['artifact_sha256'].items():
            self.assertEqual(hashlib.sha256((self.workspace / path).read_bytes()).hexdigest(), expected)

    def test_finalize_missing_pointer_and_explicit_pointer_never_fake_review(self):
        primary = self.put('analysis/全局分析_v1.0.md', '合成正文')
        code, result = self.invoke('stage_finalize', 'S1a')
        self.assertEqual(code, 2)
        self.assertTrue(any('指针' in e for e in result['blocking']))
        _, result = self.invoke('stage_finalize', 'S1a', '--primary', primary)
        index = json.loads((self.case / 'analysis_result.json').read_text(encoding='utf-8'))
        self.assertEqual(index['primary_artifacts'], [primary.relative_to(self.workspace).as_posix()])
        self.assertEqual(result['status'], 'FAIL')
        self.assertFalse((self.case / 'qa/analysis_review.json').exists())
        revised = self.put('analysis/全局分析_v1.1.md', '合成新版本正文')
        self.invoke('stage_finalize', 'S1a', '--primary', revised)
        index = json.loads((self.case / 'analysis_result.json').read_text(encoding='utf-8'))
        self.assertEqual(index['supersedes'], [primary.relative_to(self.workspace).as_posix()])
        self.assertEqual(json.loads((self.case / 'state.json').read_text(encoding='utf-8'))['revision'], 2)
        self.assertTrue(primary.exists())

    def test_finalize_runs_real_s1_check_with_frozen_semantic_review(self):
        primary = self.put('analysis/全局分析_v1.0.md', '本题需要交付模型解释。')
        delivery = {'deliverable_id': 'd1', 'source_anchor': '合成题面第1问', 'filename': None, 'sampling': None, 'end': None}
        self.put('truth/problem_contract.json', {'case_id': CASE, 'tasks': [{'question_id': 'q01', 'deliverables': [delivery]}]})
        self.put('analysis_result.json', {'case_id': CASE, 'status': 'COMPLETED', 'shared_refs': {},
                 'primary_artifacts': [primary.relative_to(self.workspace).as_posix()]})
        q = self.put('questions/q01/问题一分析_v1.0.md', '本题需要交付模型解释。')
        self.put('questions/q01/analysis_result.json', {'case_id': CASE, 'question_id': 'q01', 'selected_model_id': 'old',
                 'status': 'COMPLETED', 'shared_refs': {}, 'primary_artifacts': [q.relative_to(self.workspace).as_posix()]})
        roles = {'facts': 'analysis/facts.json', 'contract': 'truth/problem_contract.json', 'solution_map': 'truth/solution_map.json',
                 'global_index': 'analysis_result.json', 'global_analysis': 'analysis/全局分析_v1.0.md',
                 'q01_index': 'questions/q01/analysis_result.json', 'q01_analysis': 'questions/q01/问题一分析_v1.0.md'}
        review = {'case_id': CASE, 'blocking': [], 'shared_definitions': {}, 'attachment_checks': [],
                  'deliverables': [{'question_id': 'q01', **delivery, 'analysis_quote': '本题需要交付模型解释。'}],
                  'reviewed_sha256': {k: hashlib.sha256((self.case / p).read_bytes()).hexdigest() for k, p in roles.items()}}
        self.put('qa/analysis_review.json', review)
        code, report = self.invoke('stage_finalize', 'S1a')
        self.assertEqual((code, report['status']), (0, 'PASS'), report)
        primary.write_text('修改后的正文', encoding='utf-8')
        code, report = self.invoke('stage_finalize', 'S1a')
        self.assertEqual((code, report['status']), (2, 'FAIL'))

    def test_finalize_rejects_wrong_case_and_wrong_question_name(self):
        primary = self.put('questions/q01/问题二分析_v1.0.md', '错误题号命名')
        code, report = self.invoke('stage_finalize', 'S1b', '--question', 'q01', '--primary', primary)
        self.assertEqual((code, report['status']), (2, 'BLOCKED'))
        self.assertFalse((self.case / 'questions/q01/analysis_result.json').exists())
        self.outline()
        spec = json.loads((self.case / 'paper/draft_spec.json').read_text(encoding='utf-8'))
        spec['case_id'] = '20261208_B_abc123'
        self.put('paper/draft_spec.json', spec)
        code, report = self.invoke('stage_finalize', 'S5a')
        self.assertEqual((code, report['status']), (2, 'BLOCKED'))

    def test_finalize_missing_inputs_fail_all_real_stage_commands(self):
        for stage, expected in [('S3', ['run_selftest', 'check_analysis']), ('S4', ['verify_return']),
                                ('S5a', ['check_outline']), ('S5b', ['build_paper_latex', 'check_pdf_layout', 'check_paper_format', 'check_paper_evidence'])]:
            with self.subTest(stage=stage):
                self.case.joinpath('code').mkdir(exist_ok=True)
                code, result = self.invoke('stage_finalize', stage)
                self.assertEqual(code, 2)
                self.assertEqual(result['status'], 'FAIL')
                self.assertEqual([c['script'] for c in result['checks']], expected)
                if stage == 'S3':
                    self.assertIn('--skip-run', result['checks'][0]['argv'])

    def test_readonly_finalize_only_writes_own_case(self):
        self.outline()
        foreign = self.workspace / 'inputs'
        foreign.mkdir()
        source = foreign / 'draft.json'
        source.write_bytes((self.case / 'paper/draft_spec.json').read_bytes())
        before = self.snapshot(foreign)
        code, result = self.invoke('stage_finalize', 'S5a', '--inputs', json.dumps({'draft_spec': str(source)}))
        self.assertEqual((code, result['status']), (0, 'PASS'), result)
        self.assertEqual(before, self.snapshot(foreign))
        self.assertFalse(any('inputs/' in a['path'] for a in result['artifacts']))

    def test_finalize_s3_handles_global_expected_output_without_question_id(self):
        self.put('code/expected_outputs.json', {
            'case_id': CASE, 'code_revision': 'v1.0',
            'outputs': [{'path': 'summary.json', 'kind': 'json'}, {'question_id': 'q01', 'path': 'q01.csv', 'kind': 'csv'}],
        })
        code, result = self.invoke('stage_finalize', 'S3')
        self.assertEqual((code, result['status']), (2, 'FAIL'), result)
        self.assertEqual([c['script'] for c in result['checks']], ['run_selftest', 'check_analysis'])


if __name__ == '__main__':
    unittest.main()
