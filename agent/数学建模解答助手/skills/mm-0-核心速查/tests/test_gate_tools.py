"""用真实收尾/门禁CLI检验路由；浏览器报告仅为明确的协议合成fixture。"""
import hashlib
import json
from pathlib import Path
import subprocess
import shutil
import sys
import unittest

import test_stage_tools as fixtures

CASE, SCRIPTS = fixtures.CASE, fixtures.SCRIPTS


class GateToolsTest(unittest.TestCase):
    setUp = fixtures.StageToolsTest.setUp
    put = fixtures.StageToolsTest.put
    invoke = fixtures.StageToolsTest.invoke
    snapshot = fixtures.StageToolsTest.snapshot
    outline = fixtures.StageToolsTest.outline

    def gate(self, result, stage='S5a', version='v1.0', *extra):
        return self.invoke('check_gate', stage, '--report', result['gate_report'], '--sha256',
                           result['gate_report_sha256'], '--version', version, *extra)

    def replace_report(self, result, report):
        path = Path(result['gate_report'])
        path.write_text(json.dumps(report, ensure_ascii=False), encoding='utf-8')
        return {**result, 'gate_report_sha256': hashlib.sha256(path.read_bytes()).hexdigest()}

    def test_valid_outline_routes_to_controller_without_writing(self):
        self.outline()
        code, report = self.invoke('stage_finalize')
        self.assertEqual((code, report['action']), (0, 'CONTROLLER_REVIEW'))
        before = self.snapshot(self.workspace)
        code, decision = self.gate(report)
        self.assertEqual((code, decision['action']), (0, 'CONTROLLER_REVIEW'), decision)
        self.assertEqual(before, self.snapshot(self.workspace))
        state_path = self.case/'state.json'
        state = json.loads(state_path.read_text(encoding='utf-8'))
        state['last_task_id'] = '真实任务登记fixture'
        state_path.write_text(json.dumps(state), encoding='utf-8')
        self.assertEqual(self.gate(report)[0], 0)
        old = self.workspace/'previous_gate.json'
        old.write_bytes(Path(report['gate_report']).read_bytes())
        _, repeated = self.invoke('stage_finalize')
        code, decision = self.gate(repeated, 'S5a', 'v1.0', '--previous-report', old,
                                   '--previous-sha256', hashlib.sha256(old.read_bytes()).hexdigest())
        self.assertEqual((code, decision['changes']['mode'], decision['changes']['changed_paths']), (0, 'HASH_DIFF', []), decision)
        report = repeated
        self.assertEqual(self.gate(report, 'S5a', 'v9.0')[0], 2)
        self.case.joinpath('paper/draft_spec.json').write_text('{}', encoding='utf-8')
        self.assertEqual(self.gate(report)[0], 2)

    def test_nested_fail_and_missing_check_never_start_semantic_review(self):
        self.outline()
        _, result = self.invoke('stage_finalize')
        report = json.loads(Path(result['gate_report']).read_text(encoding='utf-8'))
        original = report['checks'][0]['report']
        sub = json.loads(Path(original).read_text(encoding='utf-8'))
        sub['checks'].append({'id': 'corrupt-fixture', 'status': 'FAIL'})
        Path(original).write_text(json.dumps(sub), encoding='utf-8')
        digest = hashlib.sha256(Path(original).read_bytes()).hexdigest()
        report['checks'][0]['sha256'] = report['bindings'][original] = digest
        changed = self.replace_report(result, report)
        code, decision = self.gate(changed)
        self.assertEqual((code, decision['action']), (2, 'RETURN_TO_AUTHOR'))
        report['checks'] = []
        self.assertEqual(self.gate(self.replace_report(result, report))[0], 2)

    def test_missing_report_wrong_receipt_and_prepare_only_are_not_pass(self):
        self.outline()
        _, report = self.invoke('stage_finalize')
        self.assertEqual(self.gate({**report, 'gate_report_sha256': '0'*64})[0], 2)
        Path(report['gate_report']).unlink()
        self.assertEqual(self.gate(report)[0], 2)
        primary = self.put('questions/q01/问题一分析_v1.0.md', '待总控审核')
        _, prepared = self.invoke('stage_finalize', 'S1b', '--question', 'q01', '--primary', primary, '--prepare-only')
        self.assertEqual(prepared['action'], 'WAIT_FOR_AGGREGATION')
        self.assertEqual(self.gate(prepared, 'S1b', '1')[0], 2)

    def test_cross_session_explicit_path_map_is_readonly(self):
        self.outline()
        _, report = self.invoke('stage_finalize')
        foreign = self.workspace/'inputs'
        foreign.mkdir()
        path_map = {}
        for n, original in enumerate(report['bindings']):
            target = foreign/(str(n)+Path(original).suffix)
            target.write_bytes(Path(original).read_bytes())
            path_map[original] = str(target)
        copied = foreign/'gate_report.json'
        copied.write_bytes(Path(report['gate_report']).read_bytes())
        self.case.joinpath('paper/draft_spec.json').write_text('{}', encoding='utf-8')
        before = self.snapshot(foreign)
        code, decision = self.gate({**report, 'gate_report': str(copied)}, 'S5a', 'v1.0', '--path-map', json.dumps(path_map))
        self.assertEqual((code, decision['action']), (0, 'CONTROLLER_REVIEW'), decision)
        self.assertEqual(before, self.snapshot(foreign))

    def test_s4_required_review_enters_semantic_qa_but_numeric_fail_returns_author(self):
        contract = self.put('truth/problem_contract.json', {'case_id': CASE, 'tasks': [
            {'question_id': 'q01', 'deliverables': [{'deliverable_id': 'd1'}]}]})
        spec = {'case_id': CASE, 'code_revision': 'v1.0', 'source_code_sha256': 'a'*64, 'input_data_sha256': 'b'*64}
        self.put('code/spec.json', spec)
        result = self.put('user_return/result.csv', 'quantity\n1\n')
        self.put('code/expected_outputs.json', {'case_id': CASE, 'code_revision': 'v1.0', 'outputs': [
            {'question_id': 'q01', 'path': 'result.csv', 'kind': 'csv', 'fields': [{'name': 'quantity', 'unit': '件'}]}],
            'p0_contract': {'problem_contract_sha256': hashlib.sha256(contract.read_bytes()).hexdigest(),
                'requirements': [{'question_id': 'q01', 'deliverable_id': 'd1', 'output_paths': ['result.csv']}],
                'checks': [{'id': 'range', 'question_id': 'q01', 'type': 'range', 'path': 'result.csv', 'column': 'quantity', 'unit': '件', 'min': 0, 'source': '合成题面'},
                           {'id': 'explain', 'question_id': 'q01', 'type': 'review', 'source': '合成题面', 'review': '独立判断解释是否成立'}]}})
        manifest = {**spec, 'exit_code': 0, 'run_timestamp': '2026-12-08T00:00:00Z', 'files': [
            {'question_id': 'q01', 'path': 'result.csv', 'kind': 'csv', 'units': {'quantity': '件'}, 'sha256': hashlib.sha256(result.read_bytes()).hexdigest()}]}
        self.put('user_return/return_manifest.json', manifest)
        self.put('user_return/run_log.txt', '合成fixture，不代表真实求解')
        self.put('user_return/results_manifest.json', {'case_id': CASE, 'results': []})
        self.put('truth/claims.json', {'case_id': CASE, 'claims': []})
        code, report = self.invoke('stage_finalize', 'S4')
        self.assertEqual((code, report['action']), (0, 'SEMANTIC_REVIEW'), report)
        self.assertEqual(self.gate(report, 'S4')[0], 0)
        self.assertTrue(any('P0' in text for text in report['pending_reviews']))
        result.write_text('quantity\n-1\n', encoding='utf-8')
        manifest['files'][0]['sha256'] = hashlib.sha256(result.read_bytes()).hexdigest()
        self.put('user_return/return_manifest.json', manifest)
        code, report = self.invoke('stage_finalize', 'S4')
        self.assertEqual((code, report['action']), (2, 'RETURN_TO_AUTHOR'), report)
        expected = json.loads((self.case/'code/expected_outputs.json').read_text(encoding='utf-8'))
        del expected['p0_contract']
        self.put('code/expected_outputs.json', expected)
        code, report = self.invoke('stage_finalize', 'S4')
        self.assertEqual((code, report['action']), (2, 'RETURN_TO_AUTHOR'), report)
        self.assertTrue(any('NOT_TESTED' in text for text in report['blocking']))

    def animation_fixture(self):
        script = SCRIPTS.parents[1]/'mm-2-Web动画实现规范/scripts/whole_demo.py'
        project, animation = self.case/'animation_source', self.case/'animation'
        source = self.put('analysis/全局分析_v1.0.md', '合成遮阳分析，只验证协议')
        contract = self.case/'truth/problem_contract.json'
        for args in (['init', '--project', project, '--example', 'solar-shading'],
                     ['build', '--project', project, '--out-dir', animation, '--contract', contract, '--source', source]):
            done = subprocess.run([sys.executable, '-B', str(script), *map(str, args)], cwd=self.workspace, capture_output=True)
            self.assertEqual(done.returncode, 0, done.stderr.decode('utf-8', errors='replace'))
        quality = json.loads((animation/'quality_report.json').read_text(encoding='utf-8'))
        browser = {'status': 'PASS', 'profile': 'desktop-v1', 'fixture': '合成协议报告，未启动浏览器',
                   'html_sha256': hashlib.sha256((animation/'整题可视化分析.html').read_bytes()).hexdigest(),
                   'quality_sha256': hashlib.sha256((animation/'quality_report.json').read_bytes()).hexdigest(),
                   'layouts': [{**v, 'motion_mode': mode, 'status': 'PASS'} for v in quality['viewports'] for mode in ('no-preference', 'reduce')],
                   'mechanisms': [{'id': c['id'], 'motion_mode': mode, 'status': 'PASS'} for c in quality['checks'] for mode in ('no-preference', 'reduce')]}
        self.put('qa/browser-evidence.json', browser)
        inputs = json.dumps({'contract': str(contract), 'analysis:0': str(source)})
        return source, animation, browser, inputs

    def test_s2_precheck_uses_original_verifier_without_f7_f15_deadlock(self):
        source, animation, browser, inputs = self.animation_fixture()
        code, report = self.invoke('stage_finalize', 'S2', '--animation-inputs', inputs)
        self.assertEqual((code, report['action']), (0, 'SEMANTIC_REVIEW'), report)
        self.assertEqual(self.gate(report, 'S2', browser['html_sha256'])[0], 0)
        self.assertIn('F7-视觉与交互', report['pending_reviews'])
        self.assertFalse((self.case/'qa/qa_animation.json').exists())
        source.write_text('来源变化，须重建', encoding='utf-8')
        self.assertEqual(self.gate(report, 'S2', browser['html_sha256'])[0], 2)
        browser['mechanisms'][0]['status'] = 'FAIL'
        self.put('qa/browser-evidence.json', browser)
        code, failed = self.invoke('stage_finalize', 'S2', '--animation-inputs', inputs)
        self.assertEqual((code, failed['action']), (2, 'RETURN_TO_AUTHOR'))

    def test_s2_stage_finalize_is_idempotent_on_rerun(self):
        _, _, browser, inputs = self.animation_fixture()
        for _ in range(2):
            code, report = self.invoke('stage_finalize', 'S2', '--animation-inputs', inputs)
            self.assertEqual((code, report['action']), (0, 'SEMANTIC_REVIEW'), report)
            self.assertEqual(self.gate(report, 'S2', browser['html_sha256'])[0], 0)

    def test_controller_merges_independent_review_without_writing_sources(self):
        _, animation, browser, inputs = self.animation_fixture()
        _, gate = self.invoke('stage_finalize', 'S2', '--animation-inputs', inputs)
        foreign = self.workspace/'author_inputs'
        shutil.copytree(self.case, foreign)
        review = self.workspace/'reviewer_inputs/review.json'
        review.parent.mkdir()
        review.write_text(json.dumps({'html_sha256': browser['html_sha256'], 'quality_sha256': browser['quality_sha256'],
                         'items': [{'item_id': key, 'status': 'PASS', 'detail': '合成review协议fixture，非真实浏览器验收'}
                                   for key in ('F7-视觉与交互', 'F15-独立语义质检')]}), encoding='utf-8')
        mapping = {original: str(foreign/Path(original).relative_to(self.case))
                   for original in gate['bindings'] if Path(original).is_relative_to(self.case)}
        before = self.snapshot(foreign), review.read_bytes()
        paths = {'animation': str(foreign/'animation'), 'browser': str(foreign/'qa/browser-evidence.json'),
                 'animation_review': str(review), 'gate_report': str(foreign/'qa/S2/gate_report.json')}
        flags = ['--gate-sha256', gate['gate_report_sha256'], '--inputs', json.dumps(paths), '--path-map', json.dumps(mapping)]
        code, result = self.invoke('finalize_animation', 'S2', *flags)
        self.assertEqual((code, result['status']), (0, 'PASS'), result)
        self.assertEqual(Path(result['qa_animation']), self.case/'qa/qa_animation.json')
        self.assertEqual((self.snapshot(foreign), review.read_bytes()), before)
        contents = json.loads(review.read_text(encoding='utf-8'))
        contents['quality_sha256'] = '0'*64
        review.write_text(json.dumps(contents), encoding='utf-8')
        code, result = self.invoke('finalize_animation', 'S2', *flags)
        self.assertEqual((code, result['status']), (2, 'BLOCKED'), result)
        self.assertEqual(self.snapshot(foreign), before[0])

    def test_controller_does_not_merge_without_independent_f15(self):
        _, animation, browser, inputs = self.animation_fixture()
        _, gate = self.invoke('stage_finalize', 'S2', '--animation-inputs', inputs)
        review = self.put('qa/independent-review.json', {'html_sha256': browser['html_sha256'],
                          'quality_sha256': browser['quality_sha256'], 'items': [
                          {'item_id': 'F7-视觉与交互', 'status': 'PASS', 'detail': '仅协议fixture'}]})
        code, result = self.invoke('finalize_animation', 'S2', '--gate-sha256', gate['gate_report_sha256'], '--inputs', json.dumps({
                     'animation_review': str(review), 'gate_report': gate['gate_report']}))
        self.assertEqual((code, result['status']), (2, 'BLOCKED'))
        self.assertEqual(json.loads((self.case/'qa/qa_animation.json').read_text(encoding='utf-8'))['status'], 'NOT_TESTED')


if __name__ == '__main__':
    unittest.main()
