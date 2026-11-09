"""Exercise P5 through the actual entry boundary, generator and independent QA."""
import copy
import hashlib
import json
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPTS = Path(__file__).resolve().parents[1] / 'agent/数学建模解答助手/skills/mm-2-Web动画实现规范/scripts'
sys.path.insert(0, str(SCRIPTS))
from modules.explanation_contract import ROOT, ContractError, load_json, validate_spec, list_templates, template_detail
from modules.explanation_render import generate
from modules.explanation_qa import check_explanation


class ExplanationQuestionTests(unittest.TestCase):
    def fixture(self, kind, domain='allocation'):
        return load_json(ROOT / f'examples/{domain}-{kind}.json')

    def reject(self, spec, field):
        with self.assertRaises(ContractError) as error:
            validate_spec(spec)
        self.assertIn(field, error.exception.error['field_path'])

    def test_six_catalog_entries_and_twenty_real_deliveries(self):
        entries = list_templates(scope='question')['candidates']
        self.assertEqual(len(entries), 6)
        self.assertEqual(list_templates(scope='question', mode='replay')['candidates'], [])
        for entry in entries:
            self.assertTrue(template_detail(entry['id'], '1.0.0')['template']['render_available'])
        for domain in ('allocation', 'forecast'):
            for kind in ('parameter-effect', 'constraint', 'compare', 'process', 'timeline', 'evidence', 'question-bounded-full', 'question-comparison-full', 'question-flow-time-full', 'question-parameter-full'):
                with self.subTest(domain=domain, kind=kind), tempfile.TemporaryDirectory() as folder:
                    path = ROOT / f'examples/{domain}-{kind}.json'
                    first = generate(path, ROOT / f'examples/{domain}-question-family-inputs.json', Path(folder) / 'a')
                    second = generate(path, ROOT / f'examples/{domain}-question-family-inputs.json', Path(folder) / 'b')
                    self.assertEqual(Path(first['html_files'][0]).read_bytes(), Path(second['html_files'][0]).read_bytes())
                    self.assertFalse([q for q in check_explanation(Path(folder) / 'a') if q['status'] == 'FAIL'])

    def test_constraint_range_boundaries_and_unsupported_model(self):
        for lo, hi in [(2, 8), (4, 4), (-2, 12)]:
            spec = self.fixture('constraint'); spec['scenes'][0]['content'].update(lower=lo, upper=hi)
            self.assertTrue(validate_spec(spec)['render_available'])
        for key, value in [('lower', 13), ('upper', -3), ('compute_id', 'linear-program')]:
            spec = self.fixture('constraint'); spec['scenes'][0]['content'][key] = value
            self.reject(spec, '.content')
        spec = self.fixture('constraint'); spec['scenes'][0]['content']['variable']['max'] = 1e13
        self.reject(spec, '.variable')

    def test_comparison_units_shape_and_difference_decomposition(self):
        for change in ('parts', 'duplicate', 'scalar', 'unknown'):
            spec = self.fixture('compare'); c = spec['scenes'][0]['content']
            if change == 'parts': c['metrics'][0]['components'][0]['delta'] = -2
            if change == 'duplicate': c['metrics'][1]['id'] = 'primary'
            if change == 'scalar': c['metrics'][0]['left'] = float('inf')
            if change == 'unknown': c['metrics'][0]['right_unit'] = '小时'
            self.reject(spec, '.content.metrics')

    def test_process_requires_every_stable_entity_at_every_frame(self):
        for change in ('missing', 'duplicate', 'unknown', 'collision'):
            spec = self.fixture('process'); c = spec['scenes'][0]['content']
            if change == 'missing': c['frames'][1]['positions'].pop()
            if change == 'duplicate': c['frames'][1]['positions'][1]['entity_id'] = 'item1'
            if change == 'unknown': c['frames'][1]['positions'][0]['node_id'] = 'missing'
            if change == 'collision': c['entities'][0]['id'] = 'input'
            self.reject(spec, '.content')

    def test_timeline_and_seek_indices_and_action_fields(self):
        for change in ('order', 'reveal', 'window', 'initial', 'seek', 'first', 'mixed', 'missing'):
            spec = self.fixture('timeline'); scene = spec['scenes'][0]; c = scene['content']
            if change == 'order': c['times'][1]['value'] = 0
            if change == 'reveal': c['events'][0]['reveal_index'] = 4
            if change == 'window': c['decisions'][0]['end_index'] = 4
            if change == 'initial': c['initial_index'] = 4
            if change == 'seek': scene['steps'][1]['action']['time_index'] = 4
            if change == 'first': scene['steps'][0]['action']['time_index'] = 1
            if change == 'mixed': scene['steps'][1]['action']['object_id'] = 'first'
            if change == 'missing': del scene['steps'][1]['action']['time_index']
            self.reject(spec, '.scenes[0]')
        spec = self.fixture('process'); spec['scenes'][0]['mode'] = 'replay'
        self.reject(spec, '.mode')

    def test_pending_evidence_cannot_claim_results_or_verified_checks(self):
        for change in ('claim', 'check', 'number', 'source'):
            spec = self.fixture('evidence'); c = spec['scenes'][0]['content']
            if change == 'claim': c['claims'][0]['status'] = 'supported'
            if change == 'check': c['checks'][0]['status'] = 'verified'
            if change == 'number': c['claims'][0]['result'] = {'value': 3, 'unit': '单位', 'precision': 1, 'source_ref': 'analysis'}
            if change == 'source': c['claims'][0]['source_refs'] = ['missing']
            self.reject(spec, '.content')

    def test_evidence_reads_actual_result_and_preserves_current_selection(self):
        with tempfile.TemporaryDirectory() as folder:
            out = Path(folder); spec = self.fixture('evidence')
            fact = out / 'result.json'; fact.write_text(json.dumps({'value': 8, 'selected': spec['context']['selected_model_id']}), encoding='utf-8')
            spec.update(data_status='verified_result', result_status='verified', result_refs=['result'])
            spec['source_map'].update(result={'document_ref': 'result', 'version': 'v1', 'format': 'json-pointer', 'locator': '/value'}, selection={'document_ref': 'result', 'version': 'v1', 'format': 'json-pointer', 'locator': '/selected'})
            spec['context']['selection_ref'] = 'selection'
            claim = spec['scenes'][0]['content']['claims'][0]
            claim.update(status='supported', source_refs=['result'], result={'value': 8, 'unit': '单位', 'precision': 1, 'source_ref': 'result'})
            spec['scenes'][0]['content']['checks'][0].update(status='verified', source_refs=['result'])
            inputs = load_json(ROOT / 'examples/allocation-question-family-inputs.json')
            for item in inputs['documents'].values(): item['path'] = str(ROOT / 'examples' / item['path'])
            inputs['documents']['result'] = {'path': str(fact), 'version': 'v1', 'sha256': hashlib.sha256(fact.read_bytes()).hexdigest()}
            manifest = out / 'inputs.json'; manifest.write_text(json.dumps(inputs), encoding='utf-8')
            path = out / 'spec.json'; path.write_text(json.dumps(spec), encoding='utf-8')
            result = generate(path, manifest, out / 'valid')
            self.assertEqual(result['status'], 'generated')
            self.assertFalse([i for i in check_explanation(out / 'valid') if i['status'] == 'FAIL'])
            for change in ('value', 'selection'):
                changed = copy.deepcopy(spec)
                if change == 'value': changed['scenes'][0]['content']['claims'][0]['result']['value'] = 9
                else: changed['context']['selected_model_id'] = 'another-model'
                path.write_text(json.dumps(changed), encoding='utf-8')
                with self.assertRaises(ContractError) as error: generate(path, manifest, out / change)
                self.assertIn('.result.value' if change == 'value' else '.selected_model_id', error.exception.error['field_path'])
                self.assertFalse((out / change).exists())

    def test_full_question_requires_mechanism_then_evidence_and_context(self):
        for change in ('evidence', 'repeat', 'context', 'one'):
            spec = self.fixture('question-bounded-full')
            if change == 'evidence': spec['scenes'].reverse()
            if change == 'repeat': spec['scenes'].insert(0, copy.deepcopy(spec['scenes'][0])); spec['scenes'][0]['id'] = 'duplicate'
            if change == 'context': del spec['context']['verification']
            if change == 'one': spec['scenes'] = spec['scenes'][-1:]
            self.reject(spec, '$.')

    def test_declared_capacity_limits_are_valid_and_overflow_is_rejected(self):
        for kind, field, limit in [('compare', 'metrics', 6), ('process', 'frames', 8), ('timeline', 'times', 12), ('evidence', 'claims', 4)]:
            spec = self.fixture(kind); c = spec['scenes'][0]['content']
            while len(c[field]) < limit:
                item = copy.deepcopy(c[field][-1]); i = len(c[field])
                if 'id' in item: item['id'] = f'extra{i}'
                if field == 'times': item.update(value=i * 4, label=f'时刻{i}')
                c[field].append(item)
            self.assertTrue(validate_spec(spec)['render_available'])
            c[field].append(copy.deepcopy(c[field][-1]))
            self.reject(spec, f'.content.{field}')


if __name__ == '__main__':
    unittest.main()
