#!/usr/bin/env python3
"""Independently inspect a compiled electronic paper using Poppler; no Word conversion."""
import argparse
import hashlib
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path


def main():
    for _stream in (sys.stdout, sys.stderr):
        if hasattr(_stream, 'reconfigure'):
            _stream.reconfigure(encoding='utf-8', errors='replace')
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--pdf', required=True)
    parser.add_argument('--out', required=True)
    args = parser.parse_args()
    pdf, output = Path(args.pdf).resolve(), Path(args.out).resolve()
    result = {'status': 'FAIL', 'pdf': str(pdf), 'checks': [], 'visual_review': 'NOT_TESTED'}
    try:
        inspect(pdf, result)
    except (OSError, ValueError, subprocess.SubprocessError) as exc:
        result['detail'] = str(exc)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(result, ensure_ascii=False))
    return 0 if result['status'] == 'PASS' else 1


def inspect(pdf, result):
    if not shutil.which('pdftotext'):
        raise ValueError('缺少 Poppler pdftotext，PDF 版式检查未执行')
    if not pdf.is_file() or not pdf.read_bytes().startswith(b'%PDF-'):
        raise ValueError('PDF 不存在或文件头无效')
    done = subprocess.run(['pdftotext', '-layout', '-enc', 'UTF-8', str(pdf), '-'], capture_output=True, timeout=60, check=True)
    pages = done.stdout.decode('utf-8').split('\f')
    if pages[-1].strip() == '':
        pages.pop()
    normalized = [re.sub(r'\s+', '', p) for p in pages]
    checks = [
        ('abstract', bool(normalized) and '摘要' in normalized[0] and any(k in normalized[0] for k in ('关键词', '关键字'))),
        ('body_start', len(normalized) > 1 and '问题重述' in normalized[1] and '问题重述' not in normalized[0]),
        ('appendix', any(re.match(r'^(?:附录|[A-Z]附录)', p) for p in normalized[2:])),
        ('no_blank_pages', bool(pages) and all(re.sub(r'[\s\d]+', '', p) for p in pages)),
    ]
    result.update(checks=[{'id': key, 'status': 'PASS' if ok else 'FAIL'} for key, ok in checks],
                  page_count=len(pages), pdf_sha256=hashlib.sha256(pdf.read_bytes()).hexdigest(),
                  detail='电子版摘要/关键词首页、正文次页、附录另页；公式图表仍需逐页目视检查')
    result['status'] = 'PASS' if all(ok for _, ok in checks) else 'FAIL'


if __name__ == '__main__':
    sys.exit(main())
