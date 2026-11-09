"""Generate all P5 teaching deliveries through the production entry and QA."""
import json
import sys
from pathlib import Path

repo = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(repo / 'agent/数学建模解答助手/skills/mm-2-Web动画实现规范/scripts'))
from modules.explanation_contract import ROOT
from modules.explanation_render import generate
from modules.explanation_qa import check_explanation

output = repo / 'outputs/explanation-library-p5'
reports = []
for domain in ('allocation', 'forecast'):
    inputs = ROOT / f'examples/{domain}-question-family-inputs.json'
    for kind in ('parameter-effect', 'constraint', 'compare', 'process', 'timeline', 'evidence', 'question-bounded-full', 'question-comparison-full', 'question-flow-time-full', 'question-parameter-full'):
        out = output / f'{domain}-{kind}'
        result = generate(ROOT / f'examples/{domain}-{kind}.json', inputs, out / 'animation')
        items = check_explanation(out / 'animation')
        summary = {key.lower(): sum(i['status'] == key for i in items) for key in ('PASS', 'FAIL', 'NOT_TESTED')}
        if summary['fail']:
            raise RuntimeError(json.dumps(items, ensure_ascii=False))
        (out / 'qa').mkdir(exist_ok=True)
        (out / 'qa/qa_animation.json').write_text(json.dumps({'protocol': 'explanation-v1', 'items': items, 'summary': summary}, ensure_ascii=False, indent=2), encoding='utf-8')
        reports.append({'domain': domain, 'kind': kind, 'html': result['html_files'][0], **summary})
(output / 'verification.json').write_text(json.dumps(reports, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps({'deliveries': len(reports), 'fail': sum(r['fail'] for r in reports)}))
