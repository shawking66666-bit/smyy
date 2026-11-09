"""Exercise P4 against real catalog, rendering, provenance and independent QA."""
import copy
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


class ExplanationGlobalTests(unittest.TestCase):
    def example(self, domain='allocation'):
        return load_json(ROOT / f'examples/{domain}-global-full.json')

    def test_catalog_and_full_examples_generate_with_static_qa(self):
        for template_id, purpose in [('global-question-map', 'question-dependencies'), ('global-route', 'analysis-route')]:
            entries = list_templates(scope='global', purpose=purpose, mode='explain')['candidates']
            self.assertEqual([entry['id'] for entry in entries], [template_id])
            self.assertEqual(template_detail(template_id, '1.0.0')['template']['delivery_scopes'], ['scene-demo', 'full'])
        for domain in ('allocation', 'forecast'):
            for suffix in ('global-full', 'question-map', 'route'):
                with self.subTest(domain=domain, suffix=suffix), tempfile.TemporaryDirectory() as folder:
                    spec = ROOT / f'examples/{domain}-{suffix}.json'
                    self.assertTrue(validate_spec(load_json(spec))['render_available'])
                    result = generate(spec, ROOT / f'examples/{domain}-overview-inputs.json', Path(folder))
                    items = check_explanation(folder)
                    self.assertEqual(result['handoff_status'], 'pending_qa')
                    self.assertFalse([item for item in items if item['status'] == 'FAIL'], items)
                    self.assertEqual(sum(item['status'] == 'NOT_TESTED' for item in items), 2)

    def test_dependencies_reject_unknown_self_and_cycles_with_field_paths(self):
        for deps, suffix in [(['missing'], '[0]'), (['q03'], '[0]'), (['q01'], '')]:
            spec = self.example()
            if not suffix:
                spec['context']['question_map'][1]['depends_on'] = ['q03']
            else:
                spec['context']['question_map'][0]['depends_on'] = deps
            with self.subTest(deps=deps), self.assertRaises(ContractError) as caught:
                validate_spec(spec)
            self.assertIn('$.context.question_map[', caught.exception.error['field_path'])
            self.assertIn('.depends_on', caught.exception.error['field_path'])

    def test_one_question_and_independent_questions_are_valid(self):
        for count in (1, 3, 8):
            spec = self.example()
            if count == 8:
                seed = spec['context']['question_map'][1]
                spec['context']['question_map'] = [dict(copy.deepcopy(seed), question_id=f'q{i:02d}') for i in range(1, 9)]
            else:
                spec['context']['question_map'] = spec['context']['question_map'][:count]
            for q in spec['context']['question_map']:
                q['depends_on'] = []
            mapping = spec['scenes'][1]
            mapping['content']['question_ids'] = [q['question_id'] for q in spec['context']['question_map']]
            seed_step = mapping['steps'][0]
            mapping['steps'] = [dict(copy.deepcopy(seed_step), id=q['question_id'], focus_ids=[q['question_id']]) for q in spec['context']['question_map']]
            self.assertEqual(validate_spec(spec)['status'], 'valid')

    def test_complete_global_requires_three_templates_and_context_coverage(self):
        for field in ('missing-template', 'objects', 'questions'):
            spec = self.example()
            if field == 'missing-template':
                spec['scenes'].pop()
            elif field == 'objects':
                spec['context']['objects'].append('invented')
            else:
                q = copy.deepcopy(spec['context']['question_map'][1]); q['question_id'] = 'q04'
                spec['context']['question_map'].append(q)
            with self.subTest(field=field), self.assertRaises(ContractError):
                validate_spec(spec)

    def test_route_order_pending_status_and_provenance_are_enforced(self):
        for field in ('order', 'verified', 'source'):
            spec = self.example()
            stages = spec['scenes'][2]['content']['stages']
            if field == 'order':
                stages.reverse()
            elif field == 'verified':
                stages[2]['items'][0]['status'] = 'verified'
            else:
                stages[0]['items'][0]['source_refs'] = ['missing']
            with self.subTest(field=field), self.assertRaises(ContractError):
                validate_spec(spec)

    def test_dense_map_is_rejected_at_the_document_boundary(self):
        spec = self.example()
        seed = spec['context']['question_map'][1]
        spec['context']['question_map'] = [dict(copy.deepcopy(seed), question_id=f'q{i}', depends_on=[f'q{j}' for j in range(i)]) for i in range(7)]
        with self.assertRaises(ContractError) as caught:
            validate_spec(spec)
        self.assertEqual(caught.exception.error['code'], 'UNSUPPORTED_CAPABILITY')
        self.assertEqual(caught.exception.error['field_path'], '$.context.question_map')

    def test_question_entry_must_exist_and_qa_detects_change(self):
        with tempfile.TemporaryDirectory() as folder:
            folder = Path(folder)
            spec = self.example()
            spec['context']['question_map'][1]['entry_file'] = 'q01/02_小问示例.html'
            spec_path = folder / 'full.json'; spec_path.write_text(json.dumps(spec), encoding='utf-8')
            inputs = ROOT / 'examples/allocation-overview-inputs.json'
            out = folder / 'animation'
            with self.assertRaises(ContractError) as caught:
                generate(spec_path, inputs, out)
            self.assertEqual(caught.exception.error['code'], 'MISSING_INPUT')
            self.assertFalse(out.exists())
            generate(ROOT / 'examples/allocation-question.json', ROOT / 'examples/allocation-inputs.json', out / 'q01')
            generate(spec_path, inputs, out)
            self.assertFalse([item for item in check_explanation(out) if item['status'] == 'FAIL'])
            entry = out / spec['context']['question_map'][1]['entry_file']
            entry.write_text(entry.read_text(encoding='utf-8') + 'changed', encoding='utf-8')
            self.assertTrue(any(item['status'] == 'FAIL' and item['item_id'].startswith('EX12') for item in check_explanation(out)))

    def test_external_or_escaping_question_entry_is_rejected(self):
        for target in ('https://example.com/a.html', '../a.html', '/a.html', 'a%2f.html', 'a.html#test'):
            spec = self.example(); spec['context']['question_map'][0]['entry_file'] = target
            with self.subTest(target=target), self.assertRaises(ContractError):
                validate_spec(spec)

    def test_full_question_filenames_are_unique_and_linked_from_the_overview(self):
        with tempfile.TemporaryDirectory() as folder:
            folder = Path(folder)
            out = folder / 'animation'
            overview = self.example()
            question = load_json(ROOT / 'examples/allocation-question-parameter-full.json')
            question_spec = folder / 'question.json'
            for question_id, order in (('q01', '02'), ('q02', '03')):
                question['context']['question_id'] = question_id
                question_spec.write_text(json.dumps(question), encoding='utf-8')
                result = generate(question_spec, ROOT / 'examples/allocation-question-family-inputs.json', out / question_id)
                page = Path(result['html_files'][0])
                self.assertEqual(page.name, f'{order}_小问完整讲解.html')
                target = next(q for q in overview['context']['question_map'] if q['question_id'] == question_id)
                target['entry_file'] = page.relative_to(out).as_posix()
            overview_spec = folder / 'overview.json'
            overview_spec.write_text(json.dumps(overview), encoding='utf-8')
            result = generate(overview_spec, ROOT / 'examples/allocation-overview-inputs.json', out)
            manifest = load_json(result['manifest'])
            self.assertEqual(set(manifest['entry_files_sha256']), {'q01/02_小问完整讲解.html', 'q02/03_小问完整讲解.html'})
            self.assertFalse([item for item in check_explanation(out) if item['status'] == 'FAIL'])


if __name__ == '__main__':
    unittest.main()
