"""总控只读消费作者工程和独立review，调用原whole_demo合并到自身QA目录。"""
import argparse
import json
import os
import subprocess
import sys

sys.dont_write_bytecode = True
from stage_bootstrap import arguments, context, read_json, sha256, SKILLS
from check_gate import inspect


def finalize(args):
    _, root, paths = context(args)
    if args.stage != 'S2':
        raise ValueError('动画最终汇总只用于S2')
    for key in ('animation_review', 'gate_report'):
        if key not in paths or not paths[key].is_file():
            raise ValueError('缺少实际交接路径：'+key)
    if sha256(paths['gate_report']) != args.gate_sha256:
        raise ValueError('作者门禁与真实回执SHA不符')
    html = paths['animation']/'整题可视化分析.html'
    gate = inspect(read_json(paths['gate_report']), args.case_id, 'S2', sha256(html), json.loads(args.path_map))
    if gate['status'] != 'PASS':
        raise ValueError('作者机器门禁失效：'+'；'.join(gate['blocking']))
    report = root/'qa/qa_animation.json'
    report.parent.mkdir(parents=True, exist_ok=True)
    old_time = report.stat().st_mtime_ns if report.is_file() else None
    command = [sys.executable, '-B', str(SKILLS/'mm-2-Web动画实现规范/scripts/whole_demo.py'), 'check',
               '--animation', str(paths['animation']), '--browser-evidence', str(paths['browser']),
               '--review', str(paths['animation_review']), '--out', str(report)]
    done = subprocess.run(command, capture_output=True, timeout=args.timeout,
                          env={**os.environ, 'PYTHONUTF8': '1', 'PYTHONIOENCODING': 'utf-8'})
    (root/'qa/animation_finalize.log').write_bytes(done.stdout+b'\n'+done.stderr)
    if done.returncode or not report.is_file() or report.stat().st_mtime_ns == old_time:
        raise ValueError('whole_demo最终检查未通过或未生成本次报告；见本会话qa/animation_finalize.log')
    data = read_json(report)
    if data['status'] != 'PASS':
        raise ValueError('最终qa_animation尚未全部PASS')
    return {'status': 'PASS', 'case_id': args.case_id, 'stage': 'S2',
            'qa_animation': str(report), 'qa_animation_sha256': sha256(report),
            'review_sha256': sha256(paths['animation_review']), 'gate_report_sha256': args.gate_sha256,
            'note': '只完成确定性汇总；总控仍核独立QA与真实交付/回执后批准，不重派作者做机械合并'}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    arguments(parser)
    parser.add_argument('--gate-sha256', required=True)
    parser.add_argument('--path-map', default='{}', help='作者门禁内原路径到平台当前实际可读路径的映射')
    parser.add_argument('--timeout', type=float, default=300)
    args = parser.parse_args()
    try:
        result = finalize(args)
    except (OSError, ValueError, KeyError, TypeError, AttributeError, subprocess.TimeoutExpired) as error:
        result = {'status': 'BLOCKED', 'action': 'RETURN_TO_RESPONSIBLE_SESSION', 'error': str(error)}
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if result['status'] == 'PASS' else 2


if __name__ == '__main__':
    raise SystemExit(main())
