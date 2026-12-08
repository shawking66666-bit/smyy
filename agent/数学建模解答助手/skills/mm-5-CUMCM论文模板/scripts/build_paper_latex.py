#!/usr/bin/env python3
"""Compile an existing UTF-8 LaTeX project and package its recorded local inputs."""
import argparse
import hashlib
import json
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path


def main():
    for _stream in (sys.stdout, sys.stderr):
        if hasattr(_stream, 'reconfigure'):
            _stream.reconfigure(encoding='utf-8', errors='replace')
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--tex', required=True)
    parser.add_argument('--out', required=True, help='PDF output; use the same stem as the review Markdown')
    parser.add_argument('--report', required=True)
    parser.add_argument('--timeout', type=int, default=240)
    args = parser.parse_args()
    source, output, report = Path(args.tex).resolve(), Path(args.out).resolve(), Path(args.report).resolve()
    report.parent.mkdir(parents=True, exist_ok=True)
    result = {'status': 'FAIL', 'source': str(source), 'pdf': str(output), 'commands': []}
    try:
        build(source, output, args.timeout, result)
    except (OSError, ValueError, subprocess.TimeoutExpired) as exc:
        result['detail'] = str(exc)
    report.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(result, ensure_ascii=False))
    return 0 if result['status'] == 'PASS' else 1


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def build(source, output, timeout, result):
    if not source.is_file() or source.suffix != '.tex' or output.suffix != '.pdf':
        raise ValueError('需要真实 .tex 输入与 .pdf 输出')
    for command in ('xelatex', 'latexmk'):
        if not shutil.which(command):
            raise ValueError(f'缺少 {command}；请在运行环境准备 TeX Live、中文字体与所需宏包')
    build_dir = source.parent / '.latex-build' / source.stem
    build_dir.mkdir(parents=True, exist_ok=True)
    command = ['latexmk', '-norc', '-xelatex', '-g', '-interaction=nonstopmode', '-halt-on-error',
               '-file-line-error', '-no-shell-escape', '-recorder', f'-outdir={build_dir.relative_to(source.parent).as_posix()}', source.name]
    done = subprocess.run(command, cwd=source.parent, capture_output=True, timeout=timeout)
    result['commands'].append({'argv': command, 'exit_code': done.returncode})
    console = build_dir / 'compile.txt'
    console.write_bytes(done.stdout + b'\n' + done.stderr)
    log_path = build_dir / f'{source.stem}.log'
    result.update(console=str(console), log=str(log_path), source_sha256=digest(source))
    log = log_path.read_text(encoding='utf-8', errors='replace') if log_path.exists() else ''
    errors = [line for line in log.splitlines() if 'Missing character:' in line
              or 'undefined references' in line or 'undefined citations' in line
              or ('LaTeX Warning:' in line and ('undefined' in line or 'Rerun' in line))]
    result['warnings'] = [line for line in log.splitlines() if 'Overfull' in line or 'Underfull' in line]
    if done.returncode or errors:
        raise ValueError('编译未通过：' + ('；'.join(errors) or f'退出码 {done.returncode}，见编译日志'))
    built = build_dir / f'{source.stem}.pdf'
    if not built.is_file() or not built.read_bytes().startswith(b'%PDF-'):
        raise ValueError('编译没有产生有效 PDF')
    # Recorder identifies the actual project dependencies, including nested inputs and figures.
    inputs = {source}
    for extension in ('*.bib', '*.bst'):
        inputs.update(p for p in source.parent.rglob(extension) if not p.is_relative_to(build_dir))
    for line in (build_dir / f'{source.stem}.fls').read_text(encoding='utf-8', errors='replace').splitlines():
        if line.startswith('INPUT '):
            path = Path(line[6:])
            path = (source.parent / path).resolve() if not path.is_absolute() else path.resolve()
            if path.is_relative_to(source.parent) and not path.is_relative_to(build_dir) and path.is_file():
                inputs.add(path)
    output.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(built, output)
    archive = output.with_name(output.stem + '_source.zip')
    with zipfile.ZipFile(archive, 'w', zipfile.ZIP_DEFLATED) as bundle:
        for path in sorted(inputs):
            bundle.write(path, path.relative_to(source.parent).as_posix())
        provenance = source.parent / 'TEMPLATE_SOURCE.md'
        if provenance.is_file() and provenance not in inputs:
            bundle.write(provenance, provenance.name)
        bundle.writestr('COMPILE.txt', f'latexmk -xelatex -interaction=nonstopmode -halt-on-error {source.name}\n')
    result.update(status='PASS', pdf_sha256=digest(output), source_archive=str(archive),
                  inputs=[{'path': p.relative_to(source.parent).as_posix(), 'sha256': digest(p)} for p in sorted(inputs)],
                  visual_review='NOT_TESTED')


if __name__ == '__main__':
    sys.exit(main())
