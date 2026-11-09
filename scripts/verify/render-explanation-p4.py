"""Render P4 fixtures with the real generator and independent static QA."""
import copy
import argparse
import json
import sys
from pathlib import Path

repo = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(repo / 'agent/数学建模解答助手/skills/mm-2-Web动画实现规范/scripts'))
from modules.explanation_contract import ROOT, load_json
from modules.explanation_render import generate
from modules.explanation_qa import check_explanation

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--output', type=Path, default=repo / 'outputs/explanation-library-p4')
output = parser.parse_args().output
reports = []
for domain in ('allocation', 'forecast'):
    inputs = ROOT / f'examples/{domain}-overview-inputs.json'
    for suffix in ('global-full', 'question-map', 'route'):
        out = output / f'{domain}-{suffix}'
        animation = out / 'animation'
        spec = load_json(ROOT / f'examples/{domain}-{suffix}.json')
        if domain == 'allocation' and suffix == 'global-full':
            generate(ROOT / 'examples/allocation-question.json', ROOT / 'examples/allocation-inputs.json', animation / 'q01')
            next(q for q in spec['context']['question_map'] if q['question_id'] == 'q01')['entry_file'] = 'q01/02_小问示例.html'
        out.mkdir(parents=True, exist_ok=True)
        path = out / 'explanation_spec.json'
        path.write_text(json.dumps(spec, ensure_ascii=False, indent=2), encoding='utf-8')
        result = generate(path, inputs, animation)
        items = check_explanation(animation)
        failures = [item for item in items if item['status'] == 'FAIL']
        if failures:
            raise RuntimeError(json.dumps(failures, ensure_ascii=False))
        qa = {'protocol': 'explanation-v1', 'items': items, 'summary': {key.lower(): sum(item['status'] == key for item in items) for key in ('PASS', 'FAIL', 'NOT_TESTED')}}
        (out / 'qa').mkdir(exist_ok=True)
        (out / 'qa/qa_animation.json').write_text(json.dumps(qa, ensure_ascii=False, indent=2), encoding='utf-8')
        reports.append({'domain': domain, 'recipe': suffix, 'html': result['html_files'], **qa['summary']})
(output / 'verification.json').write_text(json.dumps(reports, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps(reports, ensure_ascii=True))
