"""只读盘点当前案例与显式交接输入，不探测其他会话。"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import sys

sys.dont_write_bytecode = True
for _stream in (sys.stdout, sys.stderr):
    if hasattr(_stream, 'reconfigure'):
        _stream.reconfigure(encoding='utf-8', errors='replace')
SKILLS = Path(__file__).resolve().parents[2]
SCRIPTS = {
    'bootstrap': 'mm-0-核心速查/scripts/stage_bootstrap.py',
    'finalize': 'mm-0-核心速查/scripts/stage_finalize.py',
    'merge_selection': 'mm-0-核心速查/scripts/merge_selection.py',
    'plan_questions': 'mm-0-核心速查/scripts/plan_questions.py',
    'assemble_code': 'mm-0-核心速查/scripts/assemble_code.py',
    'check_gate': 'mm-0-核心速查/scripts/check_gate.py',
    'check_animation_gate': 'mm-0-核心速查/scripts/check_animation_gate.py',
    'finalize_animation': 'mm-0-核心速查/scripts/finalize_animation.py',
    'run_cmd': 'mm-2-Web动画实现规范/scripts/run.cmd',
    'run_sh': 'mm-2-Web动画实现规范/scripts/run.sh',
    'probe_inputs': 'mm-2-Web动画实现规范/scripts/probe_inputs.py',
    'prepare_input': 'mm-2-Web动画实现规范/scripts/prepare_input.py',
    'whole_demo': 'mm-2-Web动画实现规范/scripts/whole_demo.py',
    'whole_demo_browser': 'mm-2-Web动画实现规范/scripts/whole_demo_browser.py',
    'check_analysis': 'mm-1-分析覆盖与交接审核/scripts/check_analysis.py',
    'run_selftest': 'mm-3-自检运行与结果核验/scripts/run_selftest.py',
    'verify_return': 'mm-4-用户回传确定性核验/scripts/verify_return.py',
    **{name: f'mm-5-CUMCM论文模板/scripts/{name}.py' for name in (
        'build_paper', 'build_paper_latex', 'check_outline', 'check_pdf_layout',
        'check_paper_format', 'check_paper_evidence', 'search_refs', 'check_embedded_framework')},
}


def read_json(path):
    data = json.loads(path.read_text(encoding='utf-8-sig'))
    if not isinstance(data, dict):
        raise ValueError(f'JSON 必须是对象：{path}')
    return data


def sha256(path):
    digest = hashlib.sha256()
    with path.open('rb') as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(chunk)
    return digest.hexdigest()


def arguments(parser):
    parser.add_argument('--case-id', required=True)
    parser.add_argument('--stage', required=True, choices=['S0', 'S1', 'S1a', 'S1b', 'S2', 'S3', 'S4', 'S5a', 'S5b', 'PROSE_POLISH'])
    parser.add_argument('--question', help='qNN')
    parser.add_argument('--inputs', default='{}', help='总控显式注入的 JSON 路径映射；键见机械事务参考')


def context(args):
    if not re.fullmatch(r'\d{8}_[A-Za-z0-9\u3400-\u9fff]+_[a-z0-9]{6}', args.case_id):
        raise ValueError('case_id 必须为 日期_题号_6位小写字母数字')
    if args.question and not re.fullmatch(r'q(?:0[1-9]|[1-9][0-9])', args.question):
        raise ValueError('问题号必须为 q01…q99')
    inputs = json.loads(args.inputs)
    if not isinstance(inputs, dict) or any(not isinstance(k, str) or not isinstance(v, str) or not v for k, v in inputs.items()):
        raise ValueError('inputs 必须为非空路径字符串的对象映射')
    if any(v.startswith('artifact://') or '[MISSING:' in v for v in inputs.values()):
        raise ValueError('请使用平台已经展开的可读路径，不把 artifact 引用当文件名')
    workspace = Path.cwd().resolve()
    root = workspace / 'artifacts' / args.case_id
    if not root.resolve().is_relative_to(workspace) or any(p.is_symlink() for p in (workspace / 'artifacts', root)):
        raise ValueError('案例输出目录不能指向其他会话')
    defaults = {
        'input_manifest': 'input_manifest.json', 'contract': 'truth/problem_contract.json',
        'solution_map': 'truth/solution_map.json', 'facts': 'analysis/facts.json',
        'global_index': 'analysis_result.json', 'review': 'qa/analysis_review.json',
        'package': 'code', 'code_spec': 'code/spec.json', 'expected': 'code/expected_outputs.json',
        'return_dir': 'user_return', 'claims': 'truth/claims.json',
        'return_check': 'qa/return_check.json', 'return_qa': 'qa/qa_return.json',
        'outline': 'paper/paper_outline_v1.0.md', 'draft_spec': 'paper/draft_spec.json',
        'paper_spec': 'paper/paper_spec.json', 'markdown': 'paper/paper_v1.0.md',
        'tex': 'paper/paper_v1.0.tex', 'pdf': 'paper/paper_v1.0.pdf',
        'supporting': 'paper/supporting_files.json',
        'animation': 'animation', 'browser': 'qa/browser-evidence.json',
    }
    paths = {k: (root / v).resolve() for k, v in defaults.items()}
    for k, v in inputs.items():
        paths[k] = (workspace / v).resolve()
    if 'package' in inputs:
        for key, filename in (('code_spec', 'spec.json'), ('expected', 'expected_outputs.json')):
            if key not in inputs:
                paths[key] = paths['package'] / filename
    return workspace, root, paths


def collect(args):
    workspace, root, paths = context(args)
    missing = []

    def load(key):
        path = paths[key]
        if not path.is_file():
            missing.append({'role': key, 'path': str(path), 'reason': '文件不存在'})
            return {}
        data = read_json(path)
        if data.get('case_id', args.case_id) != args.case_id:
            raise ValueError(f'跨案例输入：{key}')
        return data

    contract, solution = load('contract'), load('solution_map')
    manifest = load('input_manifest')
    for key in ('draft_spec', 'paper_spec', 'claims', 'code_spec', 'expected', 'return_qa'):
        if key in paths and paths[key].is_file():
            load(key)
    return_manifest = paths['return_dir'] / 'return_manifest.json'
    if return_manifest.is_file() and read_json(return_manifest).get('case_id', args.case_id) != args.case_id:
        raise ValueError('回传清单属于其他案例')
    questions = {task['question_id'] for task in contract.get('tasks', [])}
    questions.update(solution.get('routes', {}))
    if args.question:
        questions.add(args.question)
    analysis = {}
    for qid in ['global', *sorted(questions)]:
        if qid != 'global' and not re.fullmatch(r'q(?:0[1-9]|[1-9][0-9])', qid):
            raise ValueError('契约中的问题号无效')
        key = f'{qid}_index'
        paths.setdefault(key, root / 'questions' / qid / 'analysis_result.json')
        index = load(key)
        primary = index.get('primary_artifacts', [])
        if not isinstance(primary, list) or any(not isinstance(p, str) for p in primary):
            raise ValueError(f'{key}.primary_artifacts 必须为路径字符串数组')
        resolved = []
        for p in primary:
            actual = paths.get(f'{qid}_analysis', (workspace / p).resolve())
            resolved.append({'declared': p, 'path': str(actual), 'exists': actual.is_file()})
            if not actual.is_file():
                missing.append({'role': f'{qid}_analysis', 'path': str(actual), 'reason': '当前指针正文不可读，不猜替代版本'})
        if not primary:
            missing.append({'role': key, 'path': str(paths[key]), 'reason': '缺少版本指针，不猜最新版'})
        analysis[qid] = {'index': str(paths[key]), 'primary_artifacts': primary, 'files': resolved}
    attachments = []
    for item in manifest.get('attachments', []):
        declared = item if isinstance(item, str) else item.get('readable_path') or item.get('path')
        if not isinstance(declared, str):
            raise ValueError('附件缺少实际可读路径')
        path = (workspace / declared).resolve()
        attachments.append({'path': str(path), 'exists': path.is_file(), 'sha256': sha256(path) if path.is_file() else None})
        if not path.is_file():
            missing.append({'role': 'attachment', 'path': str(path), 'reason': '附件不存在'})
    selections = {}
    for qid in sorted(questions):
        key = f'{qid}_selection'
        paths.setdefault(key, root / 'questions' / qid / 'selection.json')
        if paths[key].is_file():
            selected = load(key)
            if selected.get('question_id') != qid or not selected.get('selected_model_id'):
                raise ValueError(f'{qid} 选择缺少匹配的问题号或模型')
            selections[qid] = {'path': str(paths[key]), **{k: selected.get(k) for k in ('selected_model_id', 'selected_model_name', 'selection_source', 'selected_at')}}
    if not paths['facts'].is_file():
        missing.append({'role': 'facts', 'path': str(paths['facts']), 'reason': '文件不存在'})
    scripts = {k: str(SKILLS / v) if (SKILLS / v).is_file() else None for k, v in SCRIPTS.items()}
    artifacts = [{'path': p.relative_to(workspace).as_posix(), 'bytes': p.stat().st_size}
                 for p in sorted(root.rglob('*')) if p.is_file() and not p.is_symlink()] if root.is_dir() else []
    return {'case_id': args.case_id, 'stage': args.stage, 'question_id': args.question,
            'status': 'PARTIAL' if missing else 'PASS', 'scripts': scripts,
            'paths': {k: str(v) for k, v in paths.items()}, 'analysis': analysis,
            'contract': {'question_ids': sorted(questions), 'dependencies': contract.get('dependencies', [])},
            'routes': {qid: {**{k: route.get(k) for k in ('selected_model_id', 'selected_model_name', 'depends_on', 'dependencies', 'shared_refs')},
                             **({k: selections[qid][k] for k in ('selected_model_id', 'selected_model_name')} if qid in selections else {}),
                             'selection_path': selections.get(qid, {}).get('path')}
                       for qid, route in solution.get('routes', {}).items()},
            'selections': selections, 'attachments': attachments, 'artifacts': artifacts, 'missing': missing}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    arguments(parser)
    args = parser.parse_args()
    try:
        result = collect(args)
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
        print(json.dumps({'status': 'BLOCKED', 'error': str(error)}, ensure_ascii=False))
        return 2
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
