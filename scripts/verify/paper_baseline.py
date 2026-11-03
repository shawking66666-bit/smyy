"""Read-only baseline of a supplied Markdown paper and its DOCX conversion."""
import argparse
import hashlib
import json
import re
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import ZipFile


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--markdown', type=Path, required=True)
    parser.add_argument('--docx', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    paths = [args.markdown.resolve(strict=True), args.docx.resolve(strict=True)]
    before = [hashlib.sha256(p.read_bytes()).hexdigest() for p in paths]
    result = {'inputs': [{'path': str(p), 'bytes': p.stat().st_size, 'sha256': h}
                         for p, h in zip(paths, before)],
              'markdown': inspect_markdown(paths[0]), 'word': inspect_word(paths[1]),
              'pagination': {'status': 'NOT_TESTED', 'total_pages': None,
                             'body_pages': None, 'appendix_pages': None,
                             'abstract_pages': None,
                             'reason': 'Requires actual renderer output and visual review; XML and character counts do not establish pagination.'}}
    result['inputs_unchanged'] = before == [hashlib.sha256(p.read_bytes()).hexdigest() for p in paths]
    if not result['inputs_unchanged']:
        raise RuntimeError('Input changed during baseline inspection')
    args.out.mkdir(parents=True, exist_ok=True)
    (args.out / 'baseline.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
    (args.out / 'report.md').write_text(report(result), encoding='utf-8')
    print(json.dumps({'inputs_unchanged': True, 'output': str(args.out.resolve()),
                      'markdown': {k: v for k, v in result['markdown'].items() if k != 'sections'},
                      'word': result['word']}, ensure_ascii=True))


def inspect_markdown(path):
    text = path.read_text(encoding='utf-8-sig')
    lines = text.splitlines(keepends=True)
    headings, fences = [], []
    fence = None
    start = 0
    for i, line in enumerate(lines):
        mark = re.match(r'^\s*(`{3,}|~{3,})', line)
        if mark:
            token = mark[1]
            if fence is None:
                fence, start = token, i
            elif token[0] == fence[0] and len(token) >= len(fence):
                fences.append({'line': start + 1, 'end_line': i + 1,
                               'chars': len(''.join(lines[start:i+1]))})
                fence = None
            continue
        if fence is None:
            m = re.match(r'^(#{1,6})\s+(.+?)\s*$', line)
            if m:
                headings.append({'level': len(m[1]), 'title': m[2], 'line': i + 1})
    major = [h for h in headings if h['level'] == 2]
    sections = []
    for i, h in enumerate(major):
        end = major[i+1]['line'] - 1 if i+1 < len(major) else len(lines)
        sections.append({**h, 'end_line': end, 'chars': len(''.join(lines[h['line']-1:end]))})
    abstract = next((s for s in sections if s['title'] == '摘要'), None)
    abstract_text = '' if not abstract else re.split(r'^\s*关键词\s*[：:]', ''.join(lines[abstract['line']:abstract['end_line']]), maxsplit=1, flags=re.M)[0].strip()
    appendix = next((s['line'] for s in sections if s['title'].startswith('附录')), len(lines)+1)
    plain_lines = [line for i, line in enumerate(lines, 1)
                   if not any(f['line'] <= i <= f['end_line'] for f in fences)]
    return {'chars_including_whitespace': len(text), 'lines': len(lines),
            'heading_count_outside_fences': len(headings),
            'abstract_chars_including_internal_whitespace': len(abstract_text),
            'pre_appendix_chars': len(''.join(lines[:appendix-1])),
            'appendix_chars': len(''.join(lines[appendix-1:])),
            'image_references_outside_fences': len(re.findall(r'!\[[^\]]*\]\([^\n]+\)|<img\b', ''.join(plain_lines))),
            'table_separator_rows_outside_fences': sum(bool(re.match(r'^\s*\|?\s*:?-{3,}', l)) for l in plain_lines),
            'fenced_blocks': len(fences), 'fenced_chars': sum(f['chars'] for f in fences),
            'dollar_math_delimiters_outside_fences': ''.join(plain_lines).count('$$'),
            'unclosed_fence_line': start+1 if fence else None, 'sections': sections}


def inspect_word(path):
    ns = {'w': 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
          'm': 'http://schemas.openxmlformats.org/officeDocument/2006/math'}
    with ZipFile(path) as z:
        root = ET.fromstring(z.read('word/document.xml'))
        sect = root.find('.//w:sectPr', ns)
        size = sect.find('w:pgSz', ns) if sect is not None else None
        return {'tables': len(root.findall('.//w:tbl', ns)),
                'media_files': [n for n in z.namelist() if n.startswith('word/media/') and not n.endswith('/')],
                'drawings': len(root.findall('.//w:drawing', ns)),
                'native_math_objects': len(root.findall('.//m:oMath', ns)),
                'numbered_paragraphs': len(root.findall('.//w:pPr/w:numPr', ns)),
                'cached_page_breaks': len(root.findall('.//w:lastRenderedPageBreak', ns)),
                'page_size_twips': {k.rsplit('}', 1)[-1]: v for k, v in size.attrib.items()} if size is not None else None}


def report(result):
    md, word = result['markdown'], result['word']
    rows = '\n'.join(f"| {s['title']} | {s['line']}–{s['end_line']} | {s['chars']} |" for s in md['sections'])
    return f"""# SEM 论文修改前基线

本报告读取用户提供的原稿，不修改论文。字符量包含空白和 Markdown 标记，不是字数或页数；二级章节覆盖其下全部子节。正文前区统计截至附录开始，包含题目、摘要和参考文献。

## 输入

{chr(10).join('- ' + i['path'] + '；SHA256：' + i['sha256'] for i in result['inputs'])}

输入复核未改变：{result['inputs_unchanged']}。

## 结构量化

- 全文字符：{md['chars_including_whitespace']}；附录前：{md['pre_appendix_chars']}；附录：{md['appendix_chars']}。
- 摘要字符（去前后空白、保留内部空白，不含关键词）：{md['abstract_chars_including_internal_whitespace']}。
- 围栏外标题：{md['heading_count_outside_fences']}；Markdown 表格分隔行：{md['table_separator_rows_outside_fences']}；Word 表格：{word['tables']}。
- Markdown 图片引用：{md['image_references_outside_fences']}；Word 媒体文件：{len(word['media_files'])}；绘图对象：{word['drawings']}。
- 代码围栏块：{md['fenced_blocks']}，含围栏字符：{md['fenced_chars']}；Word 原生公式对象：{word['native_math_objects']}；原生编号段落：{word['numbered_paragraphs']}。

## 章节定位

| 章节 | 原稿行号 | 字符量 |
|---|---|---|
{rows}

## 问题及修订方向

1. 首页含案例、阶段、版本和交付说明；转入内部台账。摘要在真实 Word 环境压缩和检查，不能靠字符量判定一页。
2. “1.1 背景 / 1.2 数据条件 / 1.3 需要解决的问题”调整为“问题背景 / 问题提出”，必要数据条件保留于相关建模段。
3. 删除“5.1 附件盘点”及其盘点表，保留必要数据来源、粒度及限制；内部 facts/台账保留。
4. 逐问结果优先放回对应模型求解章；集中结果章只保留确有价值的跨问比较，不重复整张表。
5. 无图片引用：后续按真实模型制作总体思路/机制示意图，真实结果图需要已核验证据；单改转换器不会凭空补图。
6. 公式放在代码围栏中的情况应由作者改为数学块；没有 Word 原生公式只证明对象类型，不能直接断言全部公式不可读。
7. 默认初稿不含源码、待回填清单、证据等级及复现命令附录。题面/适用规则明确要求的附录仍须交付。
8. 稿中 E 级自检值不能因标注等级而成为正式论文结果；模型/阈值与实际代码不一致时回总控核对，不以排版修订掩盖。

## 尚未验证

分页状态 NOT_TESTED：总页数、正文页数、附录页数、摘要页数均为空。Word XML 无有效页面统计，需渲染后逐页判断；本报告不是数学正确性、导出保真或智能体端到端验收。渲染尝试见同目录 render.log。
"""


if __name__ == '__main__':
    main()
