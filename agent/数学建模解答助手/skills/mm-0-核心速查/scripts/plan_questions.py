"""按题目契约生成依赖层与最多四个可派发题号；不调用智能体。"""
import argparse
from graphlib import TopologicalSorter
import json
from pathlib import Path
import re
import sys

sys.dont_write_bytecode = True
from stage_bootstrap import read_json


def plan(contract, scope=None, completed=(), failed=(), running=(), limit=4):
    tasks = contract['tasks']
    ids = [t['question_id'] for t in tasks]
    if len(set(ids)) != len(ids) or any(not re.fullmatch(r'q(?:0[1-9]|[1-9][0-9])', q) for q in ids):
        raise ValueError('问题号须唯一且为 q01…q99')
    graph = {q: set() for q in ids}
    for edge in contract.get('dependencies', []):
        before, after = edge['from_question_id'], edge['to_question_id']
        if before not in graph or after not in graph or before == after:
            raise ValueError('依赖边必须引用两个已登记的不同问题')
        graph[after].add(before)
    selected = set(ids if scope is None else scope)
    completed, failed, running = map(set, (completed, failed, running))
    if not selected or not (selected | completed | failed | running) <= set(ids):
        raise ValueError('范围或任务状态包含未登记题号')
    if completed & (failed | running) or failed & running or not running <= selected:
        raise ValueError('完成/失败/在途状态冲突')
    if not 1 <= limit <= 4 or len(running) > limit:
        raise ValueError('同时在途上限必须为1～4，不能超额派发')
    sorter = TopologicalSorter(graph)
    sorter.prepare()
    layers = []
    while sorter.is_active():
        layer = sorted(sorter.get_ready())
        layers.append([q for q in layer if q in selected])
        sorter.done(*layer)
    layers = [layer for layer in layers if layer]
    blocked = set(failed)
    while True:
        expanded = blocked | {q for q in graph if graph[q] & blocked}
        if expanded == blocked:
            break
        blocked = expanded
    external = {q: sorted(graph[q] - selected - completed) for q in selected if graph[q] - selected - completed}
    ready = sorted(q for q in selected - completed - blocked - running if graph[q] <= completed)
    return {'status': 'PARTIAL' if blocked & selected or external else 'PASS',
            'scope': sorted(selected), 'layers': layers, 'limit': limit,
            'ready': ready[:limit-len(running)], 'running': sorted(running),
            'blocked': sorted(blocked & selected), 'external_dependencies': external,
            'complete': selected <= completed,
            'note': '仅调度计划；completed必须来自总控核过的真实产物与语义结论，不以任务终态代替'}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--contract', required=True, type=Path)
    for name in ('scope', 'completed', 'failed', 'running'):
        parser.add_argument('--'+name, nargs='*', default=None if name == 'scope' else [])
    parser.add_argument('--limit', type=int, default=4)
    args = parser.parse_args()
    try:
        result = plan(read_json(args.contract), args.scope, args.completed, args.failed, args.running, args.limit)
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
        result = {'status': 'BLOCKED', 'error': str(error)}
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 2 if result['status'] == 'BLOCKED' else 0


if __name__ == '__main__':
    raise SystemExit(main())
