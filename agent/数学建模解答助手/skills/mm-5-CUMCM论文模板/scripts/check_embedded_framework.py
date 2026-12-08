"""从同会话draft_spec派生临时框架并调用原check_outline，不生成第二份正式框架稿。"""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import sys


def render(spec):
    lines = ['# ' + str(spec.get('title_working', '')), '']
    questions = spec.get('question_map', [])
    for section in spec.get('sections', []):
        lines.extend(['## ' + str(section.get('title', '')), str(section.get('purpose', '')), ''])
        lines.extend('- [ ] ' + str(item) for item in section.get('min_standard', []))
        if 'word_budget' in section:
            lines.append('章节预算：' + str(section['word_budget']))
        for question in questions:
            if question.get('section') == section.get('title'):
                lines.extend('### ' + str(item) for item in question.get('subsections', []))
                lines.append('逐问交付：' + json.dumps(question.get('deliverables', []), ensure_ascii=False))
        for key in ('planned_figures', 'planned_tables'):
            if section.get(key):
                lines.append('图表计划：' + json.dumps(section[key], ensure_ascii=False, indent=2))
        lines.append('')
    for key in ('planned_figures', 'planned_tables', 'missing_inputs', 'risks'):
        lines.append(key + '：' + json.dumps(spec.get(key, []), ensure_ascii=False, indent=2))
    return '\n'.join(lines) + '\n'


def check(spec_path, outline, report):
    spec = json.loads(spec_path.read_text(encoding='utf-8-sig'))
    text = render(spec)
    outline.parent.mkdir(parents=True, exist_ok=True)
    outline.write_text(text, encoding='utf-8', newline='\n')
    report.parent.mkdir(parents=True, exist_ok=True)
    command = [sys.executable, '-B', str(Path(__file__).with_name('check_outline.py')), '--draft',
               '--spec', str(spec_path), '--outline', str(outline), '--out', str(report)]
    done = subprocess.run(command, capture_output=True)
    data = json.loads(report.read_text(encoding='utf-8')) if report.is_file() else {}
    data.update(status='PASS' if done.returncode == 0 else 'FAIL',
                framework_mode='embedded', draft_spec_sha256=hashlib.sha256(spec_path.read_bytes()).hexdigest(),
                outline_sha256=hashlib.sha256(outline.read_bytes()).hexdigest(),
                note='派生文本只供机器/独立框架审核；未执行S5A语义验收，不代替最终独立QA')
    report.write_text(json.dumps(data, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
    return data


def main():
    for _stream in (sys.stdout, sys.stderr):
        if hasattr(_stream, 'reconfigure'):
            _stream.reconfigure(encoding='utf-8', errors='replace')
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--spec', required=True, type=Path)
    parser.add_argument('--outline', required=True, type=Path, help='本会话process下的临时派生位置')
    parser.add_argument('--out', required=True, type=Path)
    args = parser.parse_args()
    try:
        data = check(args.spec.resolve(), args.outline.resolve(), args.out.resolve())
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
        data = {'status': 'FAIL', 'error': str(error)}
    print(json.dumps(data, ensure_ascii=False))
    return 0 if data['status'] == 'PASS' else 1


if __name__ == '__main__':
    raise SystemExit(main())
