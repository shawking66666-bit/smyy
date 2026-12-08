"""只读核验当前批次机器门禁，返回固定路由；不调用模型或平台工具。"""
import argparse
import json
from pathlib import Path
import sys

sys.dont_write_bytecode = True
from stage_bootstrap import read_json, sha256

REQUIRED = {
    'S1': {'check_analysis'}, 'S1a': {'check_analysis'}, 'S1b': {'check_analysis'},
    'S2': {'check_animation_gate'}, 'S3': {'run_selftest', 'check_analysis'},
    'S4': {'verify_return'}, 'S5a': {'check_outline'},
    'S5b': {'build_paper_latex', 'check_pdf_layout', 'check_paper_format', 'check_paper_evidence'},
}


def failures(value, prefix=''):
    found = []
    if isinstance(value, dict):
        for key, item in value.items():
            location = prefix+'.'+key
            if (key == 'status' or key.endswith('_status')) and isinstance(item, str) and item in {'FAIL', 'BLOCKED', 'STALE'}:
                found.append(location+'='+item)
            if key == 'summary' and isinstance(item, dict) and any(item.get(k, 0) for k in ('fail', 'FAIL', 'failed')):
                found.append(location+'含失败计数')
            found.extend(failures(item, location))
    elif isinstance(value, list):
        for n, item in enumerate(value):
            found.extend(failures(item, f'{prefix}[{n}]'))
    return found


def inspect(report, case_id, stage, version, path_map=None):
    path_map = path_map or {}
    if not isinstance(path_map, dict) or any(not isinstance(k, str) or not isinstance(v, str) or not v for k, v in path_map.items()):
        raise ValueError('path-map须为原路径到本轮实际可读路径的对象，不猜路径')
    errors = failures(report)
    if report.get('case_id') != case_id or report.get('stage') != stage or str(report.get('version')) != version:
        errors.append('案例、阶段或当前版本不匹配')
    if report.get('status') != 'PASS' or report.get('scope') != 'deterministic_checks_only' or report.get('blocking'):
        errors.append('不是完整有效的机器PASS；prepare-only不能进入质检')
    required = REQUIRED[stage] | ({'check_embedded_framework'} if report.get('embedded_framework') else set())
    commands = report.get('checks', [])
    if required != {c.get('script') for c in commands} or any(
            c.get('status') != 'PASS' or c.get('exit_code') != 0 or not c.get('report_written') for c in commands):
        errors.append('机器检查集合缺失、失败或并非本次执行')
    bindings = report.get('bindings', {})
    if not bindings:
        errors.append('缺少本批核心产物/输入/报告哈希绑定')
    for original, digest in bindings.items():
        actual = Path(path_map.get(original, original))
        if not actual.is_file() or sha256(actual) != digest:
            errors.append('文件缺失或哈希失效：'+original)
    source = report.get('version_source', {})
    if not source or source.get('path') not in bindings:
        errors.append('缺少当前版本来源绑定')
    else:
        actual = Path(path_map.get(source['path'], source['path']))
        if actual.is_file():
            current = sha256(actual) if source['field'] == '$sha256' else str(read_json(actual).get(source['field']))
            if current != version:
                errors.append('实际核心文件版本与当前版本不符')
    for command in commands:
        original = command.get('report')
        if original not in bindings or command.get('sha256') != bindings.get(original):
            errors.append('子报告哈希未冻结：'+str(original))
        elif Path(path_map.get(original, original)).is_file():
            errors.extend(failures(read_json(Path(path_map.get(original, original))), str(original)))
    return {'status': 'FAIL' if errors else 'PASS',
            'action': 'RETURN_TO_AUTHOR' if errors else 'CONTROLLER_REVIEW' if stage in ('S1', 'S1a', 'S1b', 'S5a') else 'SEMANTIC_REVIEW',
            'case_id': case_id, 'stage': stage, 'version': version, 'blocking': errors,
            'pending_reviews': report.get('pending_reviews', []),
            'note': '只作机器路由，不批准阶段；由总控使用已记录的真实句柄续派原责任方'}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--report', required=True, type=Path)
    parser.add_argument('--sha256', required=True, help='原作者真实回执中的报告SHA')
    parser.add_argument('--case-id', required=True)
    parser.add_argument('--stage', required=True, choices=REQUIRED)
    parser.add_argument('--version', required=True, help='总控已确认的当前版本，不从待审报告反抄')
    parser.add_argument('--path-map', default='{}', help='平台展开交接后原绝对路径到当前可读路径的JSON映射')
    parser.add_argument('--previous-report', type=Path, help='可选的上次冻结门禁，只比较业务文件哈希，不继承独立PASS')
    parser.add_argument('--previous-sha256')
    args = parser.parse_args()
    try:
        if sha256(args.report) != args.sha256:
            raise ValueError('gate_report与真实交接SHA不符')
        report = read_json(args.report)
        result = inspect(report, args.case_id, args.stage, args.version, json.loads(args.path_map))
        if bool(args.previous_report) != bool(args.previous_sha256):
            raise ValueError('上次门禁与真实SHA须同时提供')
        previous = None
        if args.previous_report:
            if sha256(args.previous_report) != args.previous_sha256:
                raise ValueError('上次门禁与冻结SHA不符')
            previous = read_json(args.previous_report)
            if any(previous.get(k) != report.get(k) for k in ('case_id', 'stage', 'scope')) or previous.get('status') != 'PASS':
                raise ValueError('不可使用别案例/阶段或未通过的门禁作差分基线')
        before, after = (previous or {}).get('review_bindings', {}), report.get('review_bindings', {})
        result['changes'] = {'mode': 'HASH_DIFF' if previous and before and after else 'FIRST_OR_FULL_REVIEW',
                             'changed_paths': sorted(p for p in after if before.get(p) != after[p]),
                             'removed_paths': sorted(set(before)-set(after)),
                             'note': '只提供真实哈希差分；逐问关键锚点仍须审，复用语义须另有有效的原独立QA；无旧文本不伪造逐行diff'}
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
        result = {'status': 'FAIL', 'action': 'RETURN_TO_AUTHOR', 'blocking': [str(error)]}
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if result['status'] == 'PASS' else 2


if __name__ == '__main__':
    raise SystemExit(main())
