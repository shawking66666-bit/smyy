"""将明确交接的公共骨架及逐问源码/契约片段同步到本会话固定代码包。"""
import argparse
import copy
import hashlib
import json
from pathlib import Path
import re
import shutil
import sys

sys.dont_write_bytecode = True
from stage_bootstrap import arguments, collect, context, read_json, sha256
from merge_selection import write_json

QUALITY_ARRAYS = ('parameters', 'constraints', 'metrics', 'tests', 'algorithms', 'estimators', 'deliverables', 'validation_plan')
FILES = ('spec.json', 'quality_contract.json', 'expected_outputs.json', 'requirements.txt', 'README_RUN.md', 'run_metadata.json')


def seal(args):
    workspace, root, _ = context(args)
    qid, source, fragment_path = args.seal
    source, fragment_path = (workspace/Path(source)).resolve(), (workspace/Path(fragment_path)).resolve()
    if not all(p.is_relative_to(root.resolve()) and p.is_file() for p in (source, fragment_path)):
        raise ValueError('只能冻结本会话已写出的源码与片段，不改跨会话文件')
    fragment = read_json(fragment_path)
    if fragment.get('case_id') != args.case_id or fragment.get('question_id') != qid:
        raise ValueError('冻结片段的案例/题号不匹配')
    fragment.update(source_sha256=sha256(source), shared_source_sha256=sha256(args.shared.resolve()))
    write_json(fragment_path, fragment)
    return {'status': 'SEALED', 'fragment': str(fragment_path), 'sha256': sha256(fragment_path)}


def assemble(args):
    workspace, root, paths = context(args)
    if args.stage != 'S3':
        raise ValueError('代码汇总只用于S3')
    if args.base is None or not args.part:
        raise ValueError('汇总须提供base和全部part；冻结片段则用seal/shared')
    base = args.base.resolve()
    target = root / 'code'
    snapshot = collect(args)
    spec, quality, expected = (read_json(base / n) for n in FILES[:3])
    base_revision = spec['code_revision']
    revision = args.revision or base_revision
    if any(data.get('case_id') != args.case_id or data.get('code_revision') != base_revision for data in (spec, quality, expected)):
        raise ValueError('骨架案例/版本不一致')
    if spec.get('code_architecture') != 'shared-data-per-question-v1':
        raise ValueError('必须保留 shared-data-per-question-v1 架构')
    contract = read_json(paths['contract'])
    if expected.get('p0_contract', {}).get('problem_contract_sha256') != sha256(paths['contract']):
        raise ValueError('骨架P0契约未冻结当前题目契约哈希')
    expected_questions = args.questions or [t['question_id'] for t in contract['tasks']]
    known_questions = {t['question_id'] for t in contract['tasks']}
    if not expected_questions or len(set(expected_questions)) != len(expected_questions) or not set(expected_questions) <= known_questions:
        raise ValueError('交付范围必须明确且不重复')
    assembly_path = root / 'qa/S3/code_assembly.json'
    old = read_json(assembly_path) if assembly_path.is_file() else {}
    parts = {}
    for qid, source, fragment_path in args.part:
        if qid not in expected_questions or qid in parts:
            raise ValueError('片段题号重复或超出本次交付范围')
        source, fragment_path = Path(source).resolve(), Path(fragment_path).resolve()
        fragment = read_json(fragment_path)
        if not re.fullmatch(r'run_'+re.escape(qid)+r'_[^/\\]+\.py', source.name):
            raise ValueError('每问仅交付自己的固定 run_qNN_具体任务.py')
        if any(fragment.get(k) != v for k, v in (('case_id', args.case_id), ('question_id', qid))):
            raise ValueError('片段案例/题号/版本不一致')
        old_part = old.get('questions', {}).get(qid, {})
        if fragment.get('code_revision') != revision and not (
            old_part.get('sha256') == sha256(source) and old_part.get('fragment_sha256') == sha256(fragment_path)):
            raise ValueError('旧版片段只有与上次冻结来源完全相同才可复用，否则须按当前版本修订')
        if fragment.get('source_sha256') != sha256(source):
            raise ValueError('源码与契约片段哈希不一致')
        if fragment.get('shared_source_sha256') != sha256(base / 'src/code1_data_prep.py'):
            raise ValueError('分问使用的公共数据模块已经变化，先修受影响源文件')
        selected = snapshot['routes'].get(qid, {}).get('selected_model_id')
        if not isinstance(selected, str) or not selected or fragment.get('model_id') != selected:
            raise ValueError('分问源码未沿用当前实际选定模型')
        if set(fragment.get('quality', {})) - set(QUALITY_ARRAYS):
            raise ValueError('分问不得修改全局预算/窗口/共享口径；交公共骨架责任方处理')
        for key, values in fragment.get('quality', {}).items():
            if not isinstance(values, list) or any(not isinstance(v, dict) for v in values):
                raise ValueError('逐问质量条目须为对象数组')
        for key in ('outputs', 'requirements', 'checks'):
            values = fragment.get(key, [])
            if not isinstance(values, list) or any(not isinstance(v, dict) or v.get('question_id') != qid for v in values):
                raise ValueError(f'{qid} 的 {key} 条目必须明确属于本问')
        if not fragment.get('outputs'):
            raise ValueError('分问缺少实际输出契约')
        if not isinstance(fragment.get('run_command'), str) or source.name not in fragment['run_command']:
            raise ValueError('分问必须声明含本入口名的真实运行命令')
        if not isinstance(fragment.get('dependencies', []), list) or any(
            not isinstance(line, str) or not line.strip() or '\n' in line or '\r' in line for line in fragment.get('dependencies', [])):
            raise ValueError('依赖声明须为逐行包需求字符串数组')
        parts[qid] = source, fragment_path, fragment
    if set(parts) != set(expected_questions):
        raise ValueError('尚未收齐本次范围全部分问，未发布不完整代码包')
    previous = read_json(target / 'spec.json') if (target / 'spec.json').is_file() else None
    if previous and previous.get('case_id') != args.case_id:
        raise ValueError('已有发布包不属于当前案例')
    for qid, (source, _, _) in parts.items():
        entry = f'src/{source.name}'
        if qid in old.get('questions', {}) and old['questions'][qid]['entry'] != entry:
            raise ValueError('repair_in_place禁止改任务名或另建fix入口')
    # 片段只追加逐问条目；全局口径始终由公共骨架提供。
    quality = copy.deepcopy(quality)
    expected = copy.deepcopy(expected)
    for data in (spec, quality, expected):
        data['code_revision'] = revision
    for key in QUALITY_ARRAYS:
        quality[key] = [r for r in quality.get(key, []) if r.get('question_id') not in parts]
    expected['outputs'] = [r for r in expected.get('outputs', []) if r.get('question_id') not in parts]
    for key in ('requirements', 'checks'):
        expected['p0_contract'][key] = [r for r in expected['p0_contract'].get(key, []) if r.get('question_id') not in parts]
    for qid, (_, _, fragment) in sorted(parts.items()):
        for key, values in fragment.get('quality', {}).items():
            quality[key].extend({**v, 'question_id': qid} for v in values)
        expected['outputs'].extend(fragment['outputs'])
        for key in ('requirements', 'checks'):
            expected['p0_contract'][key].extend(fragment.get(key, []))
    outputs = [r['path'] for r in expected['outputs']]
    if len(outputs) != len(set(outputs)):
        raise ValueError('分问输出路径冲突，不覆盖其他问的交付')
    for key in QUALITY_ARRAYS:
        seen = {}
        for row in quality[key]:
            identity = row.get('id') or row.get('name') or row.get('metric_id')
            if identity and identity in seen and seen[identity] != row:
                raise ValueError(f'{key}条目ID冲突：{identity}；先明确共享/逐问定义')
            if identity:
                seen[identity] = row
    source_plan = {n: base/n for n in FILES}
    source_plan.update({p.relative_to(base).as_posix(): p for p in (base/'src').rglob('*.py') if p.is_file()})
    source_plan.update({p.relative_to(base).as_posix(): p for p in (base/'config').rglob('*') if p.is_file()})
    if any(re.match(r'src/run_q', name) for name in source_plan):
        raise ValueError('公共骨架不得夹带逐问入口，逐问源码须显式交接')
    for qid, (source, _, _) in parts.items():
        source_plan[f'src/{source.name}'] = source
    for name, source in source_plan.items():
        if not source.is_file():
            raise ValueError(f'骨架缺少必需文件：{name}')
    requirements = (base/'requirements.txt').read_text(encoding='utf-8-sig').splitlines()
    requirements += [line for _, _, f in parts.values() for line in f.get('dependencies', [])]
    generated_text = {
        'requirements.txt': '\n'.join(dict.fromkeys(requirements))+'\n',
        'README_RUN.md': (base/'README_RUN.md').read_text(encoding='utf-8-sig').rstrip()+'\n\n## 逐问入口与输出\n\n'+
                         '\n'.join(f"- {q}：`{f['run_command']}`；输出："+'、'.join(o['path'] for o in f['outputs'])
                                   for q, (_, _, f) in sorted(parts.items()))+'\n',
    }
    changed = [name for name, source in source_plan.items() if name not in FILES[:3] and name != 'run_metadata.json' and name not in generated_text
               if not (target/name).is_file() or sha256(target/name) != sha256(source)]
    changed += [name for name, text in generated_text.items() if not (target/name).is_file() or (target/name).read_bytes() != text.encode('utf-8')]
    contracts_changed = previous and any(not (target/name).is_file() or read_json(target/name) != data
                                        for name, data in (('quality_contract.json', quality), ('expected_outputs.json', expected)))
    if previous:
        derived = {'questions', 'source_code_sha256'}
        contracts_changed = contracts_changed or {k: v for k, v in previous.items() if k not in derived} != {
            k: v for k, v in spec.items() if k not in derived}
    if previous and (changed or contracts_changed) and previous.get('code_revision') == revision:
        raise ValueError('源码变化必须先统一递增code_revision，不复用旧版本证据')
    target.mkdir(parents=True, exist_ok=True)
    for name, source in source_plan.items():
        if name in FILES[:3] or name == 'run_metadata.json' or name in generated_text:
            continue
        destination = target/name
        destination.parent.mkdir(parents=True, exist_ok=True)
        if source != destination.resolve():
            shutil.copyfile(source, destination)
    for name, text in generated_text.items():
        (target/name).write_text(text, encoding='utf-8', newline='\n')
    hashes = {name: sha256(target/name) for name in source_plan if name.endswith('.py')}
    combined = hashlib.sha256(json.dumps(hashes, sort_keys=True).encode()).hexdigest()
    spec.update(source_code_sha256=combined)
    spec.setdefault('questions', {}).update({q: {'entry': f'src/{s.name}', 'model_id': f['model_id']}
                                           for q, (s, _, f) in parts.items()})
    metadata = read_json(base/'run_metadata.json')
    metadata.update(case_id=args.case_id, code_revision=revision, source_code_sha256=combined, source_files=hashes,
                    executed_problem_code=False, external_run_verified=False)
    for name, data in (('spec.json', spec), ('quality_contract.json', quality), ('expected_outputs.json', expected), ('run_metadata.json', metadata)):
        write_json(target/name, data)
    report = {'case_id': args.case_id, 'stage': 'S3', 'status': 'ASSEMBLED', 'code_revision': revision,
              'package': str(target), 'changed_files': changed,
              'questions': {q: {'entry': f'src/{s.name}', 'source': str(s), 'fragment': str(f), 'sha256': sha256(s),
                                'fragment_sha256': sha256(f), 'source_revision': data['code_revision']}
                            for q, (s, f, data) in sorted(parts.items())},
              'source_files': hashes, 'note': '只完成确定性汇总；必须随后stage_finalize及独立质检，无运行结果'}
    write_json(assembly_path, report)
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    arguments(parser)
    parser.add_argument('--base', type=Path)
    parser.add_argument('--part', nargs=3, action='append', metavar=('QNN', 'SOURCE', 'FRAGMENT'))
    parser.add_argument('--seal', nargs=3, metavar=('QNN', 'SOURCE', 'FRAGMENT'))
    parser.add_argument('--shared', type=Path, help='seal时读取的公共数据模块真实路径')
    parser.add_argument('--questions', nargs='+')
    parser.add_argument('--revision', help='明确的新发布版本；未改变分问保留原来源版本和冻结哈希')
    args = parser.parse_args()
    try:
        if args.seal and args.shared is None:
            raise ValueError('seal须明确提供shared公共模块路径')
        result = seal(args) if args.seal else assemble(args)
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
        result = {'status': 'BLOCKED', 'error': str(error)}
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 2 if result['status'] == 'BLOCKED' else 0


if __name__ == '__main__':
    raise SystemExit(main())
