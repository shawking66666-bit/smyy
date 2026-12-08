"""真实CLI覆盖依赖调度、原位汇总和内嵌框架，不替代数学正确性验收。"""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import unittest

import test_stage_tools as fixtures

CASE, SCRIPTS = fixtures.CASE, fixtures.SCRIPTS


class ParallelWorkflowTest(unittest.TestCase):
    setUp = fixtures.StageToolsTest.setUp
    put = fixtures.StageToolsTest.put
    invoke = fixtures.StageToolsTest.invoke
    snapshot = fixtures.StageToolsTest.snapshot
    outline = fixtures.StageToolsTest.outline

    def planner(self, *flags):
        done = subprocess.run([sys.executable, '-B', str(SCRIPTS/'plan_questions.py'),
                               '--contract', str(self.case/'truth/problem_contract.json'), *flags],
                              cwd=self.workspace, capture_output=True)
        return done.returncode, json.loads(done.stdout.decode('utf-8'))

    def test_dependency_layers_capacity_and_partial_failure(self):
        self.put('truth/problem_contract.json', {'tasks': [{'question_id': f'q0{i}'} for i in range(1, 7)],
                 'dependencies': [{'from_question_id': 'q01', 'to_question_id': 'q05'},
                                  {'from_question_id': 'q05', 'to_question_id': 'q06'}]})
        before = self.snapshot(self.workspace)
        code, data = self.planner()
        self.assertEqual((code, data['layers']), (0, [['q01', 'q02', 'q03', 'q04'], ['q05'], ['q06']]))
        self.assertEqual(len(data['ready']), 4)
        self.assertEqual(self.planner('--running', 'q01', 'q02')[1]['ready'], ['q03', 'q04'])
        failed = self.planner('--failed', 'q01')[1]
        self.assertEqual(failed['blocked'], ['q01', 'q05', 'q06'])
        self.assertEqual(failed['ready'], ['q02', 'q03', 'q04'])
        single = self.planner('--scope', 'q05')[1]
        self.assertEqual(single['external_dependencies'], {'q05': ['q01']})
        self.assertEqual(self.planner('--scope', 'q05', '--completed', 'q01')[1]['ready'], ['q05'])
        self.assertEqual(before, self.snapshot(self.workspace))

    def test_invalid_dependency_stops_without_guessing(self):
        for edges in ([('q01', 'q02'), ('q02', 'q01')], [('q01', 'q99')]):
            self.put('truth/problem_contract.json', {'tasks': [{'question_id': 'q01'}, {'question_id': 'q02'}],
                     'dependencies': [{'from_question_id': a, 'to_question_id': b} for a, b in edges]})
            self.assertEqual(self.planner()[0], 2)

    def code_fixture(self):
        self.put('truth/problem_contract.json', {'case_id': CASE, 'tasks': [{'question_id': q} for q in ('q01', 'q02')], 'dependencies': []})
        self.put('truth/solution_map.json', {'case_id': CASE, 'routes': {q: {'selected_model_id': 'm01'} for q in ('q01', 'q02')}})
        shared = self.put('code_skeleton/src/code1_data_prep.py', 'def load_problem_data():\n    return {}\n')
        common = {'case_id': CASE, 'code_revision': 'v1.0'}
        self.put('code_skeleton/spec.json', {**common, 'code_architecture': 'shared-data-per-question-v1'})
        self.put('code_skeleton/quality_contract.json', {**common, 'global_budget': 200})
        self.put('code_skeleton/expected_outputs.json', {**common, 'outputs': [], 'p0_contract': {
                 'problem_contract_sha256': hashlib.sha256((self.case/'truth/problem_contract.json').read_bytes()).hexdigest(),
                 'requirements': [], 'checks': []}})
        self.put('code_skeleton/run_metadata.json', common)
        self.put('code_skeleton/requirements.txt', 'numpy>=1.0\n')
        self.put('code_skeleton/README_RUN.md', '# 合成静态源码包\n不执行求解\n')
        self.parts = []
        for q in ('q01', 'q02'):
            source = self.put(f'questions/{q}/run_{q}_测试.py', 'def solve():\n    return None\n')
            fragment = self.put(f'questions/{q}/fragment.json', {**common, 'question_id': q, 'model_id': 'm01',
                                'quality': {'metrics': [{'id': q+'_metric', 'unit': '元'}]},
                                'outputs': [{'question_id': q, 'path': f'results/{q}.csv'}],
                                'requirements': [{'question_id': q, 'id': q+'_r'}], 'checks': [],
                                'run_command': f'python src/{source.name}', 'dependencies': ['numpy>=1.0', 'pandas>=1.0']})
            code, data = self.invoke('assemble_code', 'S3', '--seal', q, source, fragment, '--shared', shared)
            self.assertEqual((code, data['status']), (0, 'SEALED'), data)
            self.parts.append((q, source, fragment))

    def assembly(self, revision=None, parts=None):
        flags = ['--base', self.case/'code_skeleton']
        for part in self.parts if parts is None else parts:
            flags += ['--part', *part]
        if revision:
            flags += ['--revision', revision]
        return self.invoke('assemble_code', 'S3', *flags)

    def test_assemble_idempotent_and_repair_only_original_question(self):
        self.code_fixture()
        original_sources = self.snapshot(self.case/'questions')
        code, data = self.assembly()
        self.assertEqual((code, data['status']), (0, 'ASSEMBLED'), data)
        published = self.case/'code'
        before = self.snapshot(published)
        self.assertEqual(self.assembly()[0], 0)
        self.assertEqual(before, self.snapshot(published))
        self.assertEqual(original_sources, self.snapshot(self.case/'questions'))
        self.assertEqual((published/'requirements.txt').read_text().count('numpy'), 1)
        self.assertIn('run_q02_测试.py', (published/'README_RUN.md').read_text(encoding='utf-8'))
        quality = json.loads((published/'quality_contract.json').read_text(encoding='utf-8'))
        self.assertEqual(quality['global_budget'], 200)
        self.assertEqual(len(quality['metrics']), 2)
        spec_path = self.case/'code_skeleton/spec.json'
        base_spec = spec_path.read_bytes()
        spec = json.loads(base_spec)
        spec['input_manifest_sha256'] = 'changed'
        spec_path.write_text(json.dumps(spec), encoding='utf-8')
        self.assertEqual(self.assembly()[0], 2)
        spec_path.write_bytes(base_spec)
        q, source, fragment = self.parts[1]
        source.write_text('def solve():\n    return 1\n', encoding='utf-8')
        self.assertEqual(self.assembly()[0], 2)
        value = json.loads(fragment.read_text(encoding='utf-8'))
        value['code_revision'] = 'v1.1'
        self.put('questions/q02/fragment.json', value)
        self.invoke('assemble_code', 'S3', '--seal', q, source, fragment, '--shared', self.case/'code_skeleton/src/code1_data_prep.py')
        self.assertEqual(self.assembly('v1.1')[0], 0)
        entry = str(Path('src')/'run_q01_测试.py')
        self.assertEqual(before[entry], self.snapshot(published)[entry])
        self.assertEqual(data['questions']['q01']['entry'], json.loads((self.case/'qa/S3/code_assembly.json').read_text(encoding='utf-8'))['questions']['q01']['entry'])

    def test_assemble_missing_or_bad_fragment_never_publishes(self):
        self.code_fixture()
        self.assertEqual(self.assembly(parts=self.parts[:1])[0], 2)
        self.assertFalse((self.case/'code').exists())
        fragment = self.parts[1][2]
        value = json.loads(fragment.read_text(encoding='utf-8'))
        value['model_id'] = 'unselected'
        fragment.write_text(json.dumps(value), encoding='utf-8')
        self.assertEqual(self.assembly()[0], 2)
        self.assertFalse((self.case/'code').exists())
        self.put('truth/solution_map.json', {'case_id': CASE, 'routes': {}})
        value['model_id'] = None
        fragment.write_text(json.dumps(value), encoding='utf-8')
        self.assertEqual(self.assembly()[0], 2)
        self.assertFalse((self.case/'code').exists())
        fragment.unlink()
        self.assertEqual(self.assembly()[0], 2)

    def test_cross_session_sources_are_readonly_and_cannot_be_sealed(self):
        self.code_fixture()
        foreign = self.workspace/'foreign'
        foreign.mkdir()
        copied = []
        for q, source, fragment in self.parts:
            s, f = foreign/source.name, foreign/(q+'.json')
            s.write_bytes(source.read_bytes())
            f.write_bytes(fragment.read_bytes())
            copied.append((q, s, f))
        before = self.snapshot(foreign)
        self.assertEqual(self.assembly(parts=copied)[0], 0)
        self.assertEqual(self.invoke('assemble_code', 'S3', '--seal', *copied[0], '--shared', self.case/'code_skeleton/src/code1_data_prep.py')[0], 2)
        self.assertEqual(before, self.snapshot(foreign))

    def test_prepare_only_sets_pointer_without_faking_machine_pass(self):
        primary = self.put('questions/q01/问题一分析_v1.0.md', '完整分析待总控语义核验')
        code, data = self.invoke('stage_finalize', 'S1b', '--question', 'q01', '--primary', primary, '--prepare-only')
        self.assertEqual((code, data['status'], data['checks']), (0, 'PARTIAL', []), data)
        state = json.loads((self.case/'questions/q01/state.json').read_text(encoding='utf-8'))
        self.assertEqual(state['machine_status'], 'NOT_TESTED')
        self.assertFalse((self.case/'qa/analysis_review.json').exists())
        self.assertEqual(self.invoke('stage_finalize', 'S3', '--prepare-only')[0], 2)

    def test_embedded_framework_runs_original_check_and_keeps_all_final_checks(self):
        self.outline()
        path = self.case/'paper/draft_spec.json'
        spec = json.loads(path.read_text(encoding='utf-8'))
        for section in spec['sections']:
            section['purpose'] += '；本节需区分题面已知事实、待检验假设和实际运行证据，记录数据与公式来源、统计窗口及不能支持的结论，确保下游按本节最低标准逐条核对。'
        self.put('paper/draft_spec.json', spec)
        _, data = self.invoke('stage_finalize', 'S5b', '--embedded-framework')
        self.assertEqual([r['script'] for r in data['checks']], ['check_embedded_framework', 'build_paper_latex', 'check_pdf_layout', 'check_paper_format', 'check_paper_evidence'])
        report = json.loads((self.case/'qa/S5b/qa_framework_machine.json').read_text(encoding='utf-8'))
        self.assertEqual(report['status'], 'PASS', report)
        self.assertEqual(report['draft_spec_sha256'], hashlib.sha256(path.read_bytes()).hexdigest())
        self.assertEqual(data['status'], 'FAIL')
        self.assertTrue(any('S5A' in p for p in data['pending_reviews']))
        spec['sections'][0]['min_standard'] = []
        self.put('paper/draft_spec.json', spec)
        self.invoke('stage_finalize', 'S5b', '--embedded-framework')
        self.assertEqual(json.loads((self.case/'qa/S5b/qa_framework_machine.json').read_text(encoding='utf-8'))['status'], 'FAIL')


if __name__ == '__main__':
    unittest.main()
