"""合并当前选择；外部会话只读时保留来源并生成本地有效视图。"""
import argparse
import json
from pathlib import Path
import sys

sys.dont_write_bytecode = True
from stage_bootstrap import arguments, collect, read_json, sha256

FIELDS = ('candidate_models', 'selected_model_id', 'selected_model_name', 'selected_at', 'selection_source')


def normalize_selection_source(raw):
    value = str(raw or '').strip().lower()
    if value == 'gate' or value.startswith(('gate', 'form', 'hitl', 'user_gate')):
        return 'gate'
    if value == 'dialogue' or value.startswith(('dialogue', 'dialog', 'chat', 'user_dialogue', 'user_chat')):
        return 'dialogue'
    return ''


def write_json(path, data):
    if path.is_file() and read_json(path) == data:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def merge(snapshot, workspace):
    root = workspace / 'artifacts' / snapshot['case_id']
    source = Path(snapshot['paths']['solution_map'])
    solution = read_json(source)
    changes = []
    qids = [snapshot['question_id']] if snapshot['question_id'] else sorted(snapshot['selections'])
    if not qids:
        raise ValueError('缺少明确的逐问选择')
    for qid in qids:
        selection_path = Path(snapshot['paths'][f'{qid}_selection'])
        selection = read_json(selection_path)
        if selection.get('question_id') != qid or selection.get('case_id', snapshot['case_id']) != snapshot['case_id']:
            raise ValueError('选择的问题号或案例不匹配')
        source_kind = normalize_selection_source(selection.get('selection_source'))
        if not all(selection.get(k) for k in FIELDS[1:-1]) or not source_kind:
            raise ValueError('选模字段缺失或 selection_source 不是实际 gate/dialogue（合法值：gate、dialogue）')
        route = solution['routes'][qid]
        candidates_path = Path(snapshot['paths'].get(f'{qid}_candidates', selection_path.with_name('candidate_models.json')))
        candidate_data = json.loads(candidates_path.read_text(encoding='utf-8-sig')) if candidates_path.is_file() else route.get('candidate_models', [])
        if not isinstance(candidate_data, (dict, list)):
            raise ValueError('候选文件须为对象或数组')
        candidates = candidate_data if isinstance(candidate_data, list) else candidate_data.get('candidate_models')
        if isinstance(candidate_data, dict) and (candidate_data.get('case_id', snapshot['case_id']) != snapshot['case_id'] or candidate_data.get('question_id', qid) != qid):
            raise ValueError('候选与当前案例/问题不匹配')
        if not isinstance(candidates, list) or not candidates or any(not isinstance(c, dict) for c in candidates):
            raise ValueError('候选必须为非空 candidate_models 数组')
        if not any(selection['selected_model_id'] in (c.get('model_id'), c.get('method_id')) for c in candidates):
            raise ValueError('实际选择不在已登记候选内；先登记用户自填模型，不伪造条目')
        picked = {k: selection[k] for k in FIELDS[1:-1]}
        picked['selection_source'] = source_kind
        route.update(picked)
        route['candidate_models'] = candidates
        changes.append({'question_id': qid, 'selection': str(selection_path), 'sha256': sha256(selection_path)})
    pending = not source.is_relative_to(root.resolve())
    reason = '全局台账属于其他会话，只读消费 selection.json' if pending else None
    if not pending:
        try:
            write_json(source, solution)
        except PermissionError as error:
            pending, reason = True, str(error)
    target = root / 'process' / snapshot['stage'] / 'effective_solution_map.json' if pending else source
    if pending:
        write_json(target, solution)
    for qid in qids:
        qstate_path = root / 'questions' / qid / 'state.json'
        qstate = read_json(qstate_path) if qstate_path.is_file() else {
            'case_id': snapshot['case_id'], 'question_id': qid, 'stage': 'QB',
            'status': 'MODEL_PICKED', 'question_status': 'PENDING', 'revision': 1}
        qstate.update({k: solution['routes'][qid][k] for k in FIELDS[1:]})
        write_json(qstate_path, qstate)
    state_path = root / 'questions' / qids[0] / 'state.json' if len(qids) == 1 else root / 'state.json'
    state = read_json(state_path) if state_path.exists() else {'case_id': snapshot['case_id'], 'revision': 1}
    state['selection_merge'] = {'pending': pending, 'source': str(source), 'source_sha256': sha256(source),
                                'effective_solution_map': str(target), 'selections': changes, 'reason': reason}
    write_json(state_path, state)
    return {'status': 'PARTIAL' if pending else 'PASS', **state['selection_merge']}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    arguments(parser)
    args = parser.parse_args()
    try:
        result = merge(collect(args), Path.cwd().resolve())
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
        result = {'status': 'BLOCKED', 'error': str(error)}
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 2 if result['status'] == 'BLOCKED' else 0


if __name__ == '__main__':
    raise SystemExit(main())
