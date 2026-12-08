"""更新本会话机械台账并批量调用既有确定性检查，不代替独立验收。"""
import argparse
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import re
import subprocess
import sys

sys.dont_write_bytecode = True
from stage_bootstrap import arguments, collect, context, read_json, sha256
from merge_selection import merge, write_json
from check_gate import failures


def finalize(args):
    workspace, root, paths = context(args)
    if args.stage not in ('S1', 'S1a', 'S1b', 'S2', 'S3', 'S4', 'S5a', 'S5b'):
        raise ValueError('本脚本只执行S1～S5机器门禁，不代替独立语义验收')
    if args.prepare_only and args.stage not in ('S1', 'S1a', 'S1b'):
        raise ValueError('prepare-only仅用于S1并行作者准备索引，不跳过其他阶段检查')
    qa = root / 'qa' / args.stage
    question_state = args.question and args.stage in ('S1', 'S1a', 'S1b')
    state_path = root / 'questions' / args.question / 'state.json' if question_state else root / 'state.json'
    state = read_json(state_path) if state_path.is_file() else {'case_id': args.case_id, 'revision': 1}
    if state.get('case_id', args.case_id) != args.case_id:
        raise ValueError('本地台账案例不匹配')
    if args.revision is not None:
        if args.revision < 1:
            raise ValueError('revision 必须为正整数')
        state['revision'] = args.revision
    snapshot = collect(args)
    selection_merge = None
    if snapshot['selections']:
        selection_merge = merge(snapshot, workspace)
        paths['solution_map'] = Path(selection_merge['effective_solution_map'])
        if state_path.is_file():
            state.update(read_json(state_path))
    index_path = root / 'questions' / args.question / 'analysis_result.json' if args.question else root / 'analysis_result.json'
    if args.primary:
        if args.stage not in ('S1', 'S1a', 'S1b'):
            raise ValueError('只有 S1 更新分析指针')
        primary = (workspace / args.primary).resolve()
        if not primary.is_relative_to(root.resolve()) or not primary.is_file():
            raise ValueError('只能把本会话已存在的分析正文设为当前指针')
        expected = '全局分析'
        if args.question:
            n = int(args.question[1:])
            digits = '零一二三四五六七八九'
            number = digits[n] if n < 10 else ('' if n < 20 else digits[n // 10]) + '十' + (digits[n % 10] if n % 10 else '')
            expected = f'问题{number}分析'
        if not re.fullmatch(re.escape(expected) + r'_v\d+\.\d+\.md', primary.name):
            raise ValueError('分析正文必须沿用全局分析/问题中文序号分析命名')
        index = read_json(index_path) if index_path.is_file() else {'case_id': args.case_id}
        new_primary = [primary.relative_to(workspace).as_posix()]
        if index.get('primary_artifacts') and index['primary_artifacts'] != new_primary:
            index['supersedes'] = index['primary_artifacts']
            if args.revision is None:
                state['revision'] = state.get('revision', 1) + 1
        index.update(primary_artifacts=new_primary, status=args.analysis_status)
        solution = read_json(paths['solution_map'])
        if args.question:
            index['question_id'] = args.question
            route = solution['routes'][args.question]
            index.update(shared_refs=route.get('shared_refs', {}), selected_model_id=route.get('selected_model_id'))
        else:
            index['shared_refs'] = {k: d['revision'] for k, d in solution.get('shared_definitions', {}).items()}
        write_json(index_path, index)
    snapshot = collect(args)
    commands = []
    reports = []
    errors = []
    qa.mkdir(parents=True, exist_ok=True)

    def run(name, parameters, report):
        script = snapshot['scripts'][name]
        command = [sys.executable, '-B', script, *map(str, parameters)] if script else []
        item = {'script': name, 'argv': command, 'report': str(report)}
        previous_time = report.stat().st_mtime_ns if report.is_file() else None
        try:
            if not script:
                raise FileNotFoundError(f'缺少现有检查脚本：{name}')
            # 不将上次 PASS 当成本次执行结果；保留旧报告文件，仅通过本次回执认定有效。
            done = subprocess.run(command, cwd=workspace, capture_output=True, timeout=args.timeout,
                                  env={**os.environ, 'PYTHONUTF8': '1', 'PYTHONIOENCODING': 'utf-8'})
            log = qa / f'{name}.log'
            log.write_bytes(done.stdout + b'\n' + done.stderr)
            reports.append(log)
            item.update(exit_code=done.returncode, log=str(log))
            item['report_written'] = report.is_file() and report.stat().st_mtime_ns != previous_time
            if item['report_written']:
                reports.append(report)
            if done.returncode:
                raise ValueError(f'{name} 退出码 {done.returncode}，见 {log}')
            if not item['report_written']:
                raise ValueError(f'{name} 未生成本次报告，不引用旧PASS')
            data = read_json(report)
            if data.get('status') not in (None, 'PASS', 'SKIP_L2_L3') or data.get('summary', {}).get('fail', 0):
                raise ValueError(f'{name} 报告未通过')
            if failures(data):
                raise ValueError(f'{name} 含失败检查')
            item.update(status='PASS', sha256=sha256(report))
            return data
        except (OSError, ValueError, subprocess.TimeoutExpired) as error:
            item.update(status='FAIL', error=str(error))
            errors.append(str(error))
            return None
        finally:
            commands.append(item)

    def analysis_check(expected=None):
        params = []
        scoped = {args.question} if args.question and args.stage in ('S1', 'S1a', 'S1b') else None
        if expected and expected.is_file():
            scoped = {item['question_id'] for item in read_json(expected).get('outputs', []) if item.get('question_id')} or None
        for flag, key in (('facts', 'facts'), ('contract', 'contract'), ('solution-map', 'solution_map'),
                          ('global-index', 'global_index'), ('review', 'review')):
            params.extend(['--' + flag, paths[key]])
        for qid, analysis in snapshot['analysis'].items():
            if not analysis['files'] or len(analysis['files']) != 1 or not analysis['files'][0]['exists']:
                if qid == 'global' or scoped is None or qid in scoped:
                    errors.append(f'{qid} 缺少唯一可读版本指针，未猜测替代文件')
                continue
            if qid == 'global':
                params.extend(['--global-analysis', analysis['files'][0]['path']])
            elif scoped is None or qid in scoped:
                params.extend(['--question', analysis['index'], analysis['files'][0]['path']])
        if expected:
            params.extend(['--expected-outputs', expected])
        run('check_analysis', [*params, '--out', qa / 'analysis_check.json'], qa / 'analysis_check.json')

    pending = ['独立质检、适用语义/目视检查及总控审批尚须按原流程核验']
    stage = args.stage
    if stage in ('S1', 'S1a', 'S1b'):
        if not args.prepare_only:
            analysis_check()
        else:
            pending.append('仅生成作者索引；总控收齐后统一check_analysis，当前未作机器验收')
    elif stage == 'S2':
        report = qa / 'animation_machine.json'
        data = run('check_animation_gate', ['--animation', paths['animation'], '--browser', paths['browser'],
                                          '--inputs', args.animation_inputs, '--out', report], report)
        if data:
            pending.extend(data['pending_reviews'])
    elif stage == 'S3':
        package = paths['package']
        if not package.is_relative_to(root.resolve()):
            raise ValueError('静态自检会写报告，源码包须为本会话拥有的可写包；不要改只读交接包')
        report = package / 'selftest/selftest.json'
        run('run_selftest', ['--package', package, '--facts', paths['facts'], '--skip-run', '--out', report], report)
        analysis_check(paths.get('expected', package / 'expected_outputs.json'))
        reports.extend(p for p in (package / 'selftest/audit.json', package / 'selftest/check_package.json') if p.is_file())
        pending.append('逐问分析→模型/算法/代码覆盖与附件锚点复算仍须人工核验')
    elif stage == 'S4':
        report = root / 'qa/return_check.json'
        data = run('verify_return', ['--spec', paths.get('code_spec', paths['package'] / 'spec.json'),
                                     '--expected', paths.get('expected', paths['package'] / 'expected_outputs.json'),
                                     '--problem-contract', paths['contract'], '--return-dir', paths['return_dir'], '--out', report], report)
        if data and data.get('p0', {}).get('status') != 'PASS':
            pending.append('P0 尚未全部 PASS；按 phase 交独立质检裁定，不放行正式结论')
            if data.get('p0', {}).get('status') != 'NEEDS_REVIEW':
                errors.append('P0机器项缺失或NOT_TESTED，先补冻结契约/检查，不以旧结构PASS启动正式质检')
    elif stage == 'S5a':
        report = qa / 'qa_paper_outline_format.json'
        run('check_outline', ['--spec', paths['draft_spec'], '--outline', paths['outline'], '--draft', '--out', report], report)
    elif stage == 'S5b':
        pdf = paths['pdf']
        if not pdf.is_relative_to(root.resolve()) or not paths['tex'].is_relative_to(root.resolve()):
            raise ValueError('论文编译须在作者本会话工程中执行，不写入只读交接工程')
        if args.embedded_framework:
            derived = root / 'process/S5b/framework_outline.md'
            framework = qa / 'qa_framework_machine.json'
            run('check_embedded_framework', ['--spec', paths['draft_spec'], '--outline', derived, '--out', framework], framework)
            if derived.is_file():
                reports.append(derived)
            pending.append('S5A-01～S5A-13框架语义随S5b最终独立质检核验，不以派生文本或机器PASS替代')
        run('build_paper_latex', ['--tex', paths['tex'], '--out', pdf, '--report', qa / 'qa_paper_compile.json'], qa / 'qa_paper_compile.json')
        layout = qa / 'qa_paper_layout.json'
        run('check_pdf_layout', ['--pdf', pdf, '--out', layout], layout)
        run('check_paper_format', ['--final', '--markdown', paths['markdown'], '--pdf', pdf,
                                  '--base-dir', pdf.parent, '--supporting', paths['supporting'],
                                  '--spec', paths['draft_spec'], '--layout', layout,
                                  '--out', qa / 'qa_paper_format.json'], qa / 'qa_paper_format.json')
        params = []
        for flag, key in (('markdown', 'markdown'), ('supporting', 'supporting'), ('problem-contract', 'contract'),
                          ('return-check', 'return_check'), ('return-qa', 'return_qa'), ('claims', 'claims')):
            params.extend(['--' + flag, paths[key]])
        run('check_paper_evidence', [*params, '--out', qa / 'qa_paper_evidence.json'], qa / 'qa_paper_evidence.json')
        pending.append('真实 PDF 逐页目视检查不可由机器分页报告代替')
    requested = []
    if args.stage in ('S1', 'S1a', 'S1b'):
        for qid, analysis in snapshot['analysis'].items():
            if qid == 'global' or not args.question or qid == args.question:
                requested.extend(Path(f['path']) for f in analysis['files'] if f['exists'])
                if Path(analysis['index']).is_file():
                    requested.append(Path(analysis['index']))
        requested.extend(paths[k] for k in ('contract', 'solution_map', 'facts') if paths[k].is_file())
    elif stage == 'S3':
        requested.extend(p for p in paths['package'].rglob('*') if p.is_file() and not any(x in p.relative_to(paths['package']).parts for x in ('__pycache__', '.git', 'results', 'figures', 'run')))
    elif stage == 'S2':
        requested.extend(p for p in paths['animation'].rglob('*') if p.is_file())
        if paths['browser'].is_file():
            requested.append(paths['browser'])
    else:
        keys = {'S4': ('claims',), 'S5a': ('outline', 'draft_spec'),
                'S5b': ('paper_spec', 'markdown', 'tex', 'pdf', 'supporting', 'draft_spec')}[stage]
        for key in keys:
            if paths[key].is_file():
                requested.append(paths[key])
            else:
                errors.append(f'缺少核心产物 {key}: {paths[key]}')
        if stage == 'S4':
            result_manifest = root / 'user_return/results_manifest.json'
            if result_manifest.is_file():
                requested.append(result_manifest)
            else:
                errors.append('缺少作者按证据提取的 user_return/results_manifest.json，不编造 claims')
        if stage == 'S5b':
            archive = pdf.with_name(pdf.stem + '_source.zip')
            if archive.is_file():
                requested.append(archive)
            else:
                errors.append('缺少论文源码包')
            requested.extend(p for p in (pdf.parent / 'figures').rglob('*') if p.is_file())
    state.update(case_id=args.case_id, stage='QB' if question_state else stage,
                 status=('ANALYSIS_INITIAL' if errors or args.analysis_status == 'DRAFT' else 'ANALYSIS_DONE') if question_state else 'PARTIAL',
                 machine_status='FAIL' if errors else 'NOT_TESTED' if args.prepare_only else 'PASS', updated_at=datetime.now(timezone.utc).isoformat())
    if args.question:
        state['question_id'] = args.question
    if question_state:
        state.setdefault('question_status', 'PENDING')
        state['primary_artifacts'] = snapshot['analysis'][args.question]['primary_artifacts']
    if args.revision is not None:
        state['revision'] = args.revision
    if selection_merge:
        state['selection_merge'] = selection_merge
    state.setdefault('retry_count', 0)
    state['input_hashes'] = {str(p): sha256(p) for p in paths.values() if p.is_file()}
    state['missing_inputs'] = errors.copy()
    state['last_error'] = errors[-1] if errors else None
    state['artifacts'] = sorted({p.relative_to(workspace).as_posix() for p in [*requested, *reports]
                                 if p.is_file() and p.resolve().is_relative_to(root.resolve())})
    write_json(state_path, state)
    requested.extend([state_path, *reports])
    owned = sorted({p.resolve() for p in requested if p.is_file() and p.resolve().is_relative_to(root.resolve())})
    artifacts = [{'path': p.relative_to(workspace).as_posix()} for p in owned]
    hashes = {p.relative_to(workspace).as_posix(): sha256(p) for p in owned}
    bindings = {str(p.resolve()): sha256(p) for p in [*requested, *paths.values()] if p.is_file()}
    # 总控登记任务/审批会修改state；业务版本另取源码spec/论文规划/HTML，不把记账变化当返工。
    if stage not in ('S1', 'S1a', 'S1b'):
        bindings.pop(str(state_path.resolve()), None)
    if stage == 'S4':
        for directory in (paths['return_dir'], paths['package']):
            bindings.update({str(p.resolve()): sha256(p) for p in directory.rglob('*') if p.is_file()})
    for analysis in snapshot['analysis'].values():
        for path in [Path(analysis['index']), *(Path(f['path']) for f in analysis['files'] if f['exists'])]:
            if path.is_file():
                bindings[str(path.resolve())] = sha256(path)
    for attachment in snapshot['attachments']:
        if attachment.get('sha256'):
            bindings[str(Path(attachment['path']).resolve())] = attachment['sha256']
    if stage == 'S2' and commands[0]['status'] == 'PASS':
        bindings.update(read_json(qa/'animation_machine.json')['bindings'])
    if stage in ('S3', 'S4'):
        version_path, version_field = paths['code_spec'], 'code_revision'
    elif stage in ('S5a', 'S5b'):
        version_path, version_field = paths['draft_spec'], 'paper_revision'
    elif stage == 'S2':
        version_path, version_field = paths['animation']/'整题可视化分析.html', '$sha256'
    else:
        version_path, version_field = state_path, 'revision'
    version = (sha256(version_path) if version_field == '$sha256' else read_json(version_path).get(version_field)) if version_path.is_file() else None
    report = {'case_id': args.case_id, 'stage': stage, 'question_id': args.question,
              'status': 'FAIL' if errors else 'PARTIAL' if args.prepare_only else 'PASS',
              'scope': 'analysis_pointer_only' if args.prepare_only else 'deterministic_checks_only',
              'checks': commands, 'blocking': errors, 'pending_reviews': pending,
              'artifacts': artifacts, 'artifact_sha256': hashes,
              'input_sha256': {str(p): sha256(p) for p in paths.values() if p.is_file()},
              'legacy_artifacts': [f'{args.session_id}/{item["path"]}' for item in artifacts] if args.session_id else None,
              'selection_merge': selection_merge,
              'version': str(version) if version is not None else None,
              'version_source': {'path': str(version_path.resolve()), 'field': version_field},
              'bindings': bindings, 'embedded_framework': args.embedded_framework,
              'review_bindings': {p: digest for p, digest in bindings.items()
                                  if p not in {str(f.resolve()) for f in [state_path, *reports]}},
              'action': 'RETURN_TO_AUTHOR' if errors else 'WAIT_FOR_AGGREGATION' if args.prepare_only else
                        'CONTROLLER_REVIEW' if stage in ('S1', 'S1a', 'S1b', 'S5a') else 'SEMANTIC_REVIEW'}
    gate_path = qa / 'gate_report.json'
    write_json(gate_path, report)
    return {**report, 'gate_report': str(gate_path), 'gate_report_sha256': sha256(gate_path)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    arguments(parser)
    parser.add_argument('--primary', help='作者明确指定的本会话当前中文分析正文，不通过文件名排序选择')
    parser.add_argument('--analysis-status', default='COMPLETED', choices=['DRAFT', 'COMPLETE', 'COMPLETED', 'READY_FOR_CONFIRMATION'])
    parser.add_argument('--revision', type=int)
    parser.add_argument('--session-id', help='真实 AgentStateStore ID，仅用于旧 YAML 登记前缀')
    parser.add_argument('--embedded-framework', action='store_true', help='S5b同会话框架；派生临时Markdown并运行原check_outline')
    parser.add_argument('--prepare-only', action='store_true', help='S1作者只准备当前索引，收齐后总控统一验收，不标PASS')
    parser.add_argument('--timeout', type=float, default=300)
    parser.add_argument('--animation-inputs', default='{}', help='S2原构建contract/facts/analysis:N到实际路径的JSON映射')
    args = parser.parse_args()
    try:
        result = finalize(args)
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as error:
        result = {'status': 'BLOCKED', 'action': 'RETURN_TO_AUTHOR', 'error': str(error)}
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if result['status'] == 'PASS' or args.prepare_only and result['status'] == 'PARTIAL' else 2


if __name__ == '__main__':
    raise SystemExit(main())
