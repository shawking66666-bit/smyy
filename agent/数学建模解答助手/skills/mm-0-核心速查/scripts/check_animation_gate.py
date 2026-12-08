"""复用whole_demo原验收函数，只拆出独立F7/F15之前的机器门禁。"""
import argparse
import importlib.util
import json
from pathlib import Path
import sys

sys.dont_write_bytecode = True
from stage_bootstrap import read_json, sha256, SKILLS
from check_gate import failures


def check(animation, browser, inputs):
    script = SKILLS/'mm-2-Web动画实现规范/scripts/whole_demo.py'
    spec = importlib.util.spec_from_file_location('whole_demo_gate', script)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    items = module.qa_items(animation, browser)
    quality = read_json(animation/'quality_report.json')
    reviews = {'F7-视觉与交互', 'F15-独立语义质检'}
    if set(quality['independent_review_required']) != reviews:
        raise ValueError('不得删改独立F7/F15要求')
    machine = [item for item in items if item['item_id'] not in reviews]
    errors = failures(quality) + failures(read_json(browser))
    if any(item['status'] != 'PASS' for item in machine):
        errors.append('构建/正式来源/真实浏览器机器项尚未全部PASS')
    manifest = read_json(animation/'_animation_manifest.json')
    bindings = {str(p.resolve()): sha256(p) for p in animation.rglob('*') if p.is_file()}
    bindings[str(browser.resolve())] = sha256(browser)
    if set(inputs) != set(manifest['inputs']):
        raise ValueError('须按原构建顺序提供contract/facts/analysis:N实际路径，不猜来源')
    for key, item in manifest['inputs'].items():
        path = Path(inputs[key]).resolve()
        if not path.is_file() or path.name != item['name'] or sha256(path) != item['sha256']:
            errors.append('动画输入已变化：'+str(path))
        else:
            bindings[str(path.resolve())] = item['sha256']
    return {'status': 'FAIL' if errors else 'PASS', 'scope': 'machine_pre_review',
            'checks': machine, 'blocking': errors, 'bindings': bindings,
            'pending_reviews': sorted(reviews), 'note': 'F7/F15尚待独立实测，不是动画APPROVED或最终qa_animation'}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--animation', required=True, type=Path)
    parser.add_argument('--browser', required=True, type=Path)
    parser.add_argument('--out', required=True, type=Path)
    parser.add_argument('--inputs', required=True, help='原构建来源键到实际可读路径的JSON对象')
    args = parser.parse_args()
    try:
        inputs = json.loads(args.inputs)
        if not isinstance(inputs, dict) or any(not isinstance(k, str) or not isinstance(v, str) or not v for k, v in inputs.items()):
            raise ValueError('动画inputs必须是实际路径对象')
        result = check(args.animation.resolve(), args.browser.resolve(), inputs)
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
        result = {'status': 'FAIL', 'blocking': [str(error)]}
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if result['status'] == 'PASS' else 2


if __name__ == '__main__':
    raise SystemExit(main())
