#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""国赛版式 LaTeX 论文确定性生成器（仅依赖 Python 3.10+ 标准库 + 本机 XeLaTeX）。

用法
  1) 生成参数骨架:
     python -B build_paper.py --init paper_spec.json --questions 3 [--no-common] [--case-root <案例目录>]
  2) 渲染并编译论文:
     python -B build_paper.py --spec paper_spec.json --out <论文目录> [--stem paper_v1.0] [--md-out paper_v1.0.md] [--allow-partial] [--references-mode verified_auto|empty] [--no-compile]

设计要点
  * 统一采用随包 CUMCM 国赛模板（assets/cumcm-latex/cumcmthesis.cls + cumcm2026.sty）。
  * 模型只填写 paper_spec.json，严禁手写导言/排版壳，避免耗时过长与格式漂移。
  * 支持同源输出 .tex 与审查稿 .md（--md-out），确保摘要、正文、公式、图表与参考文献完全一致。
  * 所有输出以 UTF-8 + LF 写出，图片统一收敛至 <out>/figures/ 并以相对 POSIX 路径引用。
  * 任一前置门禁失败即 exit 2 且不写盘：残留「【待填】」、存在未定义 \\cite/\\upcite 键或未核验参考文献、
    出现本机绝对路径、图片不存在、或单问 7 维度不全。
"""
import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from search_refs import reference_exclusion_reason
sys.path.pop(0)

ROOT = Path(__file__).resolve().parent.parent
TEMPLATE_DIR = ROOT / 'assets' / 'cumcm-latex'
PLACEHOLDER = '【待填】'
PARTIAL_MARKERS = ('【待用户回传运行结果】', '【待用户补充附录】')
CN_NUMS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十',
           '十一', '十二', '十三', '十四', '十五', '十六', '十七', '十八', '十九', '二十']

FORBIDDEN_CITE_RE = re.compile(
    r'\\(nocite|bibliography|bibliographystyle|printbibliography|addbibresource)\b'
    r'|\\begin\{thebibliography\}',
    re.IGNORECASE,
)
CITE_KEY_RE = re.compile(r'\\(?:cite|upcite|supercite)\{([^}]*)\}')
VALID_BIBKEY_RE = re.compile(r'^[A-Za-z0-9_.:-]+$')
ABS_PATH_RE = re.compile(r'(?:[A-Za-z]:\\|\\\\[A-Za-z0-9_.-]+\\|/(?:Users|home)/)')

# 保护数学块与显式引用/路径命令，不在其内部二次转义
PROTECTED_SPAN_RE = re.compile(
    r'(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\$(?:\\.|[^$\\])+\$|'
    r'\\(?:LaTeX|TeX)\{\}|'
    r'\\(?:ref|cref|Cref|eqref|label|cite|upcite|supercite|texttt|url|href|includegraphics(?:\[[^\]]*\])?)\{[^}]*\})'
)
BOLD_RE = re.compile(r'\*\*(.+?)\*\*')
CODE_RE = re.compile(r'`([^`]+)`')


def die(msg: str) -> None:
    sys.stderr.write(f'ABORT {msg}\n')
    sys.exit(2)


def cn_num(n: int) -> str:
    return CN_NUMS[n] if 1 <= n < len(CN_NUMS) else str(n)


def as_list(val) -> list:
    if val is None:
        return []
    if isinstance(val, list):
        return val
    return [val]


def escape_plain_segment(seg: str) -> str:
    """转义普通中文/英文正文中的 TeX 特殊字符，避免重复转义已有反斜杠序列。"""
    seg = re.sub(r'(?<!\\)%', r'\\%', seg)
    seg = re.sub(r'(?<!\\)#', r'\\#', seg)
    seg = re.sub(r'(?<!\\)&', r'\\&', seg)
    seg = re.sub(r'(?<!\\)_', r'\\_', seg)
    return seg


def escape_code_inline(code: str) -> str:
    """将反引号行内代码安全转换为 \\texttt{...}。"""
    escaped = (
        code.replace('\\', r'\textbackslash{}')
        .replace('{', r'\{')
        .replace('}', r'\}')
        .replace('%', r'\%')
        .replace('#', r'\#')
        .replace('&', r'\&')
        .replace('_', r'\_')
        .replace('^', r'\^{}')
        .replace('~', r'\~{}')
    )
    return r'\texttt{' + escaped + '}'


INLINE_CITE_PREFIX_RE = re.compile(r'(?:参考文献|文献|参见|详见)\s*$')


def normalize_citations(text: str) -> str:
    """统一上标引用：非句子成分的 \\cite 与 \\supercite 自动规范为 \\upcite。"""
    text = text.replace('\u00ad', '').replace('\u2010', '-').replace('\u2011', '-')
    text = re.sub(r'[ \t]*\\supercite\{([^}]*)\}', r'\\upcite{\1}', text)

    def _repl(match: re.Match) -> str:
        prefix = text[:match.start()]
        if INLINE_CITE_PREFIX_RE.search(prefix):
            return match.group(0)
        return r'\upcite{' + match.group(1) + '}'

    return re.sub(r'[ \t]*\\cite\{([^}]*)\}', _repl, text)



def format_prose(text: str) -> str:
    """保留数学公式与引用命令，安全转义正文与行内代码/加粗标记。"""
    text = str(text).strip()
    if not text:
        return ''
    text = normalize_citations(text)
    parts = PROTECTED_SPAN_RE.split(text)
    out = []
    for idx, part in enumerate(parts):
        if not part:
            continue
        if idx % 2 == 1:
            out.append(part)
        else:
            subparts = CODE_RE.split(part)
            for sidx, sub in enumerate(subparts):
                if not sub:
                    continue
                if sidx % 2 == 1:
                    out.append(escape_code_inline(sub))
                else:
                    bparts = BOLD_RE.split(sub)
                    for bidx, bseg in enumerate(bparts):
                        if not bseg:
                            continue
                        if bidx % 2 == 1:
                            out.append(r'\textbf{' + escape_plain_segment(bseg) + '}')
                        else:
                            out.append(escape_plain_segment(bseg))
    return ''.join(out)


def format_cell(cell) -> str:
    return format_prose(str(cell))


def check_no_placeholder_or_forbidden(obj, path: str = 'spec', allow_partial: bool = False) -> None:
    """递归校验 JSON：禁止【待填】、禁止引用文献命令、禁止本机绝对路径。"""
    if isinstance(obj, dict):
        for k, v in obj.items():
            check_no_placeholder_or_forbidden(v, f'{path}.{k}', allow_partial=allow_partial)
    elif isinstance(obj, list):
        for i, v in enumerate(obj):
            check_no_placeholder_or_forbidden(v, f'{path}[{i}]', allow_partial=allow_partial)
    elif isinstance(obj, str):
        if PLACEHOLDER in obj:
            die(f'存在未填写的占位符「{PLACEHOLDER}」：{path}')
        if not allow_partial:
            for marker in PARTIAL_MARKERS:
                if marker in obj:
                    die(f'存在待补标记「{marker}」（若允许半成品请加 --allow-partial）：{path}')
        if FORBIDDEN_CITE_RE.search(obj):
            die(f'禁止出现手动书目环境或外部 BibTeX 命令（请通过 spec.references 自动渲染）：{path}')
        if ABS_PATH_RE.search(obj):
            die(f'禁止在论文内容中写入本机绝对路径：{path} -> {obj[:80]}')


def _collect_cited_keys(obj, found: set[str], is_root: bool = False) -> None:
    if isinstance(obj, dict):
        for k, v in obj.items():
            if is_root and k == 'references':
                continue
            _collect_cited_keys(v, found, is_root=False)
    elif isinstance(obj, list):
        for v in obj:
            _collect_cited_keys(v, found, is_root=False)
    elif isinstance(obj, str):
        for m in CITE_KEY_RE.finditer(obj):
            for raw_k in m.group(1).split(','):
                k = raw_k.strip()
                if k:
                    found.add(k)


def validate_references(spec: dict, ref_mode: str) -> tuple[list[dict], set[str]]:
    """校验 spec.references 与正文 \\cite/\\upcite 引用一致性及核验状态。"""
    refs = spec.get('references')
    if refs is None:
        refs = []
    if not isinstance(refs, list):
        die('spec.references 必须为列表')

    cited_keys: set[str] = set()
    _collect_cited_keys(spec, cited_keys, is_root=True)

    if ref_mode == 'empty':
        if refs or cited_keys:
            die('references_mode=empty 时 spec.references 必须为空且正文不能含 \\cite/\\upcite 引用')
        return [], set()

    defined_keys: set[str] = set()
    for idx, ref in enumerate(refs):
        where = f'references[{idx}]'
        if not isinstance(ref, dict):
            die(f'{where} 必须为对象')
        rkey = str(ref.get('key', '')).strip()
        if not rkey:
            die(f'缺少必填字段 {where}.key')
        if not VALID_BIBKEY_RE.match(rkey):
            die(f'{where}.key 包含非法字符（仅允许字母/数字/_.:-）：{rkey}')
        if rkey in defined_keys:
            die(f'{where}.key 重复定义：{rkey}')
        defined_keys.add(rkey)

        rcite = str(ref.get('citation') or ref.get('text') or '').strip()
        if not rcite:
            die(f'缺少必填字段 {where}.citation')
        reason = reference_exclusion_reason(ref)
        if reason:
            die(f'参考文献类型不符合要求：{rkey}（{reason}）')
        if ref.get('verified') is not True:
            die(f'参考文献未通过真伪核验（verified 必须为 true）：{rkey}（请先运行 scripts/search_refs.py --verify）')

    missing = sorted(cited_keys - defined_keys)
    if missing:
        die(f'正文中存在未在 references 中定义的引用键：{", ".join(missing)}')
    unused = sorted(defined_keys - cited_keys)
    if unused:
        die(f'references 中存在列而未引的文献：{", ".join(unused)}')
    return refs, cited_keys


def require_nonempty(mapping: dict, key: str, where: str):
    if not isinstance(mapping, dict) or key not in mapping:
        die(f'缺少必填字段 {where}.{key}')
    val = mapping[key]
    if val is None or val == '' or val == [] or val == {}:
        die(f'必填字段不能为空 {where}.{key}')
    return val


def scan_case_root(case_root: Path) -> dict:
    """扫描案例目录冻结证据与源码，供 --init 提示与附录生成使用。"""
    info = {
        'results_files': [],
        'verification_file': None,
        'code_contract': None,
        'code_files': [],
        'figure_files': [],
    }
    if not case_root or not case_root.is_dir():
        return info

    for rel in ('results.json', 'output/results.json', 'output/paper_numbers.json'):
        p = case_root / rel
        if p.is_file():
            info['results_files'].append(rel)

    ver_path = case_root / 'verification.json'
    if ver_path.is_file():
        info['verification_file'] = 'verification.json'
        try:
            ver_data = json.loads(ver_path.read_text(encoding='utf-8'))
            info['code_contract'] = ver_data.get('code_contract') or ver_data.get('status')
        except Exception:
            info['code_contract'] = '读取失败'

    for code_sub in ('代码', 'code/src', 'src'):
        code_dir = case_root / code_sub
        if code_dir.is_dir():
            py_files = sorted(code_dir.glob('*.py'), key=lambda p: (0 if p.name in ('case_config.py', 'code1_data_prep.py') else 1, p.name))
            info['code_files'].extend(f'{code_sub}/{p.name}' for p in py_files)

    fig_exts = {'.pdf', '.png', '.jpg', '.jpeg'}
    for sub in ('论文/figures', 'paper/figures', 'output/figures', 'output', 'figures'):
        d = case_root / sub
        if d.is_dir():
            for f in sorted(d.iterdir()):
                if f.is_file() and f.suffix.lower() in fig_exts:
                    rel_f = f.relative_to(case_root).as_posix()
                    if rel_f not in info['figure_files']:
                        info['figure_files'].append(rel_f)
    return info


def build_skeleton(questions: int, include_common: bool, case_root: Path | None) -> dict:
    case_info = scan_case_root(case_root) if case_root else {'code_files': [], 'figure_files': []}
    q_list = []
    for i in range(1, questions + 1):
        q_list.append({
            'id': i,
            'title': f'问题{cn_num(i)}：{PLACEHOLDER}（简明研究目标）',
            'method_selection': [f'{PLACEHOLDER}（说明本题特征、核心难点与选型依据，含替代方案取舍）'],
            'math_model': {
                'paragraphs': [f'{PLACEHOLDER}（交代输入、决策变量/估计量、目标或判据与约束定义）'],
                'equations': [
                    {
                        'label': f'eq:q{i}_core',
                        'latex': f'x_{i} = {PLACEHOLDER}',
                    }
                ],
            },
            'solving_process': {
                'paragraphs': [f'{PLACEHOLDER}（说明算法步骤、参数设置、停止条件与收敛/规模特征）'],
                'tables': [],
            },
            'results': {
                'paragraphs': [f'{PLACEHOLDER}（给出冻结实算结果、基线对照、改善幅度与单位/分母）'],
                'tables': [],
                'figures': [],
            },
            'interpretation_tradeoffs': [f'{PLACEHOLDER}（解释关键规律、指标间代价权衡与可能误导点）'],
            'validation': [f'{PLACEHOLDER}（说明独立验算读入的数据、核对的关系/误差容差与结论）'],
            'limitations': [f'{PLACEHOLDER}（披露结果依赖的核心假设、适用边界及尚未测试的因素）'],
        })

    spec = {
        'title': f'{PLACEHOLDER}（论文中文标题）',
        'keywords': [f'{PLACEHOLDER}关键词1', f'{PLACEHOLDER}关键词2', f'{PLACEHOLDER}关键词3'],
        'abstract': [
            f'{PLACEHOLDER}（第1段：问题背景与总体建模思路）',
            f'{PLACEHOLDER}（第2段：逐问核心方法、经核实的主要实算数值与关键代价/适用边界；写完正文后再填）',
        ],
        'with_preface': False,
        'with_toc': False,
        'references_mode': 'verified_auto',
        'problem_analysis': {
            'restatement': [f'{PLACEHOLDER}（准确重述赛题背景与问题提出背景）'],
            'problem_statement': [f'{PLACEHOLDER}（逐问列出需要解决的具体问题、输入与交付要求）'],
            'analysis': [f'{PLACEHOLDER}（拆解各问输入输出依赖、数据特性与建模难点）'],
            'method_overview': [f'{PLACEHOLDER}（汇总整体技术路线与方法选型理由）'],
        },
        'assumptions': [
            {'statement': f'{PLACEHOLDER}（假设1内容，标明来自题设还是自定）', 'rationale': f'{PLACEHOLDER}（必要性与影响范围）'},
        ],
        'symbols': [
            {'symbol': '$x_i$', 'meaning': f'{PLACEHOLDER}（符号含义与索引说明）', 'unit': '-'},
        ],
    }

    if include_common:
        spec['common_model'] = {
            'title': '公共模型与数据处理',
            'paragraphs': [f'{PLACEHOLDER}（交代数据清洗、异常/缺失处理、计算口径及跨问共享关系）'],
            'equations': [],
            'tables': [],
            'figures': [],
        }

    spec['questions'] = q_list
    spec['validation_sensitivity'] = {
        'paragraphs': [f'{PLACEHOLDER}（汇总跨问一致性检验、实际运行的对照/敏感性实验及未测项）'],
        'tables': [],
        'figures': [],
    }
    spec['evaluation_improvement'] = {
        'strengths': [f'{PLACEHOLDER}（有正文/实算证据支撑的模型优势）'],
        'limitations': [f'{PLACEHOLDER}（诚实披露模型近似、假设局限与失败条件）'],
        'improvements': [f'{PLACEHOLDER}（针对已发现局限的可执行改进方向）'],
    }
    spec['ai_disclosure'] = {
        'used': True,
        'usage': f'{PLACEHOLDER}（如：辅助数学建模公式整理、Python求解代码结构生成与LaTeX论文排版，详细记录见支撑材料）',
    }
    spec['references'] = [
        {
            'key': 'ref1',
            'citation': f'{PLACEHOLDER}（按 GB/T 7714 格式填写经 scripts/search_refs.py 核验的真实文献）',
            'source': 'cnki',
            'doi_or_url': '',
            'verified': False,
        }
    ]
    spec['appendix'] = {
        'notes': ['【待用户补充附录】'],
        'repro_command': '',
        'source_files': case_info.get('code_files', []),
    }
    return spec


def resolve_figure_file(fig_path_str: str, out_dir: Path, case_root: Path | None) -> Path:
    """解析并校验图片路径，仅允许相对路径且必须能找到真实文件。"""
    raw = fig_path_str.strip().replace('\\', '/')
    if raw.startswith('/') or ABS_PATH_RE.match(fig_path_str):
        die(f'图片路径必须为相对路径，不能使用绝对路径：{fig_path_str}')
    rel = Path(raw)
    # 先查完整相对路径，避免已拷贝的同名图遮蔽另一目录的源图。
    candidates = [out_dir / rel]
    if case_root:
        candidates.extend([case_root / rel, case_root / 'output' / rel,
                           case_root / 'paper' / rel, case_root / '论文' / rel])
    candidates.append(out_dir / 'figures' / rel.name)
    if case_root:
        candidates.extend([case_root / base / rel.name for base in
                           ('output/figures', 'figures', 'paper/figures', '论文/figures')])
    for cand in candidates:
        if cand.is_file():
            return cand.resolve()
    die(f'找不到图片文件：{fig_path_str}（已查找 {out_dir} 与案例目录）')
    return out_dir


def render_equations(eqs: list) -> list[str]:
    lines = []
    for eq in eqs:
        if isinstance(eq, str):
            body = eq.strip()
            if not body:
                continue
            if body.startswith(r'\begin{'):
                lines.append(body)
            else:
                lines.extend([r'\begin{equation}', body, r'\end{equation}'])
        elif isinstance(eq, dict):
            body = str(eq.get('latex', '')).strip()
            if not body:
                continue
            label = str(eq.get('label', '')).strip()
            if body.startswith(r'\begin{'):
                lines.append(body)
            else:
                lines.append(r'\begin{equation}')
                if label:
                    lines.append(r'\label{' + label + '}')
                lines.append(body)
                lines.append(r'\end{equation}')
        lines.append('')
    return lines


def render_table(tbl: dict) -> list[str]:
    caption = format_prose(require_nonempty(tbl, 'caption', 'table'))
    headers = require_nonempty(tbl, 'headers', 'table')
    rows = require_nonempty(tbl, 'rows', 'table')
    label = str(tbl.get('label', '')).strip()
    ncols = len(headers)
    col_spec = str(tbl.get('col_spec', '')).strip()
    if not col_spec:
        col_spec = 'l' + 'Y' * (ncols - 1) if ncols > 1 else 'L'

    for ridx, row in enumerate(rows):
        if len(row) != ncols:
            die(f'表格「{caption}」第 {ridx + 1} 行列数({len(row)})与表头({ncols})不一致')

    lines = []
    if len(rows) > 25:
        # 超过 25 行自动使用 longtable 跨页
        raw_lt = str(tbl.get('col_spec', '')).strip()
        lt_spec = re.sub(r'[YLRX]', lambda m: {'Y': 'c', 'L': 'l', 'R': 'r', 'X': 'l'}[m.group(0)], raw_lt) if raw_lt else ('l' + 'c' * (ncols - 1))
        lines.append(r'\begin{longtable}{' + lt_spec + '}')
        cap_line = r'\caption{' + caption + '}'
        if label:
            cap_line += r'\label{' + label + '}'
        lines.append(cap_line + r' \\')
        lines.append(r'\toprule')
        lines.append(' & '.join(format_cell(h) for h in headers) + r' \\')
        lines.append(r'\midrule')
        lines.append(r'\endfirsthead')
        lines.append(r'\toprule')
        lines.append(' & '.join(format_cell(h) for h in headers) + r' \\')
        lines.append(r'\midrule')
        lines.append(r'\endhead')
        lines.append(r'\bottomrule')
        lines.append(r'\endfoot')
        for row in rows:
            lines.append(' & '.join(format_cell(c) for c in row) + r' \\')
        lines.append(r'\end{longtable}')
    else:
        lines.append(r'\begin{table}[htbp]')
        lines.append(r'\centering')
        lines.append(r'\caption{' + caption + '}')
        if label:
            lines.append(r'\label{' + label + '}')
        lines.append(r'\begin{tabularx}{\linewidth}{' + col_spec + '}')
        lines.append(r'\toprule')
        lines.append(' & '.join(format_cell(h) for h in headers) + r' \\')
        lines.append(r'\midrule')
        for row in rows:
            lines.append(' & '.join(format_cell(c) for c in row) + r' \\')
        lines.append(r'\bottomrule')
        lines.append(r'\end{tabularx}')
        lines.append(r'\end{table}')
    lines.append('')
    return lines


def copy_figure(raw_path: str, out_dir: Path, case_root: Path | None) -> str:
    src_path = resolve_figure_file(raw_path, out_dir, case_root)
    fig_dir = out_dir / 'figures'
    fig_dir.mkdir(parents=True, exist_ok=True)
    dst_name = src_path.name
    dst_path = fig_dir / dst_name
    if dst_path.exists() and src_path != dst_path.resolve() and dst_path.read_bytes() != src_path.read_bytes():
        short_h = hashlib.sha256(str(src_path).encode('utf-8')).hexdigest()[:6]
        dst_name = f'{src_path.stem}_{short_h}{src_path.suffix}'
        dst_path = fig_dir / dst_name
    if src_path != dst_path.resolve():
        shutil.copy2(src_path, dst_path)
    return f'figures/{dst_name}'


def render_figure(fig: dict, out_dir: Path, case_root: Path | None, copied_figs: list[str]) -> list[str]:
    raw_path = require_nonempty(fig, 'path', 'figure')
    caption = format_prose(require_nonempty(fig, 'caption', 'figure'))
    label = str(fig.get('label', '')).strip()
    width = str(fig.get('width', '0.82\\linewidth')).strip()

    rel_fig = copy_figure(raw_path, out_dir, case_root)
    copied_figs.append(rel_fig)

    lines = [
        r'\begin{figure}[htbp]',
        r'\centering',
        rf'\includegraphics[width={width}]{{{rel_fig}}}',
        r'\caption{' + caption + '}',
    ]
    if label:
        lines.append(r'\label{' + label + '}')
    lines.extend([r'\end{figure}', ''])
    return lines


def render_paragraphs(items) -> list[str]:
    lines = []
    for p in as_list(items):
        txt = format_prose(p)
        if txt:
            lines.append(txt)
            lines.append('')
    return lines


def ordered_references(refs: list[dict], text: str) -> list[dict]:
    by_key = {str(ref['key']).strip(): ref for ref in refs}
    keys = dict.fromkeys(key.strip() for match in CITE_KEY_RE.finditer(text)
                         for key in match.group(1).split(',') if key.strip())
    unused = by_key.keys() - keys.keys()
    if unused:
        die(f'references 中存在未在实际正文中引用的文献：{", ".join(sorted(unused))}')
    return [by_key[key] for key in keys if key in by_key]


def render_tex(spec: dict, out_dir: Path, case_root: Path | None, ref_mode: str) -> tuple[str, list[str]]:
    """根据校验通过的 spec 生成完整 .tex 源码，返回 (tex_text, copied_figures)。"""
    copied_figs: list[str] = []

    title = format_prose(require_nonempty(spec, 'title', 'spec'))
    keywords = require_nonempty(spec, 'keywords', 'spec')
    abstract_paras = as_list(require_nonempty(spec, 'abstract', 'spec'))

    with_preface = bool(spec.get('with_preface', False))
    with_toc = bool(spec.get('with_toc', False))
    doc_opts = 'bwprint' if with_preface else 'withoutpreface,bwprint'

    lines = [
        r'% 本文件由 mm-5-CUMCM论文模板/scripts/build_paper.py 确定性生成，请勿手改模板壳',
        rf'\documentclass[{doc_opts}]{{cumcmthesis}}',
        r'\usepackage{cumcm2026}',
        r'\ExplSyntaxOn',
        r'\cs_if_exist:NF \tl_trim_left_spaces:e {\cs_new:Npn \tl_trim_left_spaces:e #1 {\exp_args:Ne \tl_trim_spaces:n {#1}}}',
        r'\ExplSyntaxOff',
        r'\graphicspath{{figures/}}',
        r'\title{' + title + '}',
    ]

    if with_preface:
        preface = spec.get('preface') or {}
        for macro, key in [
            ('tihao', 'tihao'),
            ('baominghao', 'baominghao'),
            ('schoolname', 'schoolname'),
            ('membera', 'membera'),
            ('memberb', 'memberb'),
            ('memberc', 'memberc'),
            ('supervisor', 'supervisor'),
            ('yearinput', 'year'),
            ('monthinput', 'month'),
            ('dayinput', 'day'),
        ]:
            val = str(preface.get(key, '')).strip()
            if val:
                lines.append(rf'\{macro}{{{format_prose(val)}}}')

    lines.extend([
        '',
        r'\begin{document}',
        r'\maketitle',
        r'\begin{abstract}',
    ])
    lines.extend(render_paragraphs(abstract_paras))
    kw_str = '；'.join(format_prose(k) for k in as_list(keywords) if str(k).strip())
    lines.extend([
        r'\keywords{' + kw_str + '}',
        r'\end{abstract}',
        '',
    ])
    if with_toc:
        lines.extend([r'\tableofcontents', r'\newpage', ''])

    # 1. 问题重述与分析
    pa = require_nonempty(spec, 'problem_analysis', 'spec')
    lines.append(r'\section{问题重述}')
    lines.append(r'\subsection{问题背景}')
    lines.extend(render_paragraphs(require_nonempty(pa, 'restatement', 'problem_analysis')))
    lines.append(r'\subsection{问题提出}')
    ps = pa.get('problem_statement') or pa.get('restatement')
    lines.extend(render_paragraphs(ps))

    lines.append(r'\section{问题分析}')
    lines.extend(render_paragraphs(require_nonempty(pa, 'analysis', 'problem_analysis')))
    lines.append(r'\subsection{整体建模思路}')
    lines.extend(render_paragraphs(require_nonempty(pa, 'method_overview', 'problem_analysis')))

    # 3. 模型假设与 4. 符号说明
    assumptions = require_nonempty(spec, 'assumptions', 'spec')
    symbols = require_nonempty(spec, 'symbols', 'spec')
    lines.append(r'\section{模型假设}')
    lines.append(r'\begin{enumerate}')
    for idx, item in enumerate(assumptions):
        if isinstance(item, dict):
            stmt = format_prose(require_nonempty(item, 'statement', f'assumptions[{idx}]'))
            rat = format_prose(item.get('rationale', ''))
            if rat:
                lines.append(rf'  \item \textbf{{{stmt}}}：{rat}')
            else:
                lines.append(rf'  \item {stmt}')
        else:
            lines.append(rf'  \item {format_prose(item)}')
    lines.extend([r'\end{enumerate}', ''])

    lines.append(r'\section{符号说明}')
    lines.extend([
        r'\begin{table}[htbp]',
        r'\centering',
        r'\caption{主要符号说明}',
        r'\label{tab:symbols}',
        r'\begin{tabularx}{\linewidth}{lLc}',
        r'\toprule',
        r'符号 & 含义与索引说明 & 单位 \\',
        r'\midrule',
    ])
    for idx, sym in enumerate(symbols):
        s_sym = str(require_nonempty(sym, 'symbol', f'symbols[{idx}]')).strip()
        if not (s_sym.startswith('$') and s_sym.endswith('$')):
            s_sym = f'${s_sym}$'
        s_mean = format_prose(require_nonempty(sym, 'meaning', f'symbols[{idx}]'))
        s_unit = format_prose(sym.get('unit', '-')) or '-'
        lines.append(rf'{s_sym} & {s_mean} & {s_unit} \\')
    lines.extend([
        r'\bottomrule',
        r'\end{tabularx}',
        r'\end{table}',
        '',
    ])

    # 可选公共模型与数据处理
    common = spec.get('common_model')
    if isinstance(common, dict) and common:
        c_title = format_prose(common.get('title', '公共模型与数据处理'))
        lines.append(r'\section{' + c_title + '}')
        lines.extend(render_paragraphs(common.get('paragraphs', [])))
        lines.extend(render_equations(common.get('equations', [])))
        for tbl in common.get('tables', []):
            lines.extend(render_table(tbl))
        for fig in common.get('figures', []):
            lines.extend(render_figure(fig, out_dir, case_root, copied_figs))

    # 逐问建模与求解（每问独立章）
    questions = require_nonempty(spec, 'questions', 'spec')
    for idx, q in enumerate(questions):
        where = f'questions[{idx}]'
        qid = q.get('id', idx + 1)
        q_title = format_prose(q.get('title') or f'问题{cn_num(idx + 1)}')
        # 若标题不含前缀“问题”，直接用原标题；保留与 problem_chapters 兼容
        lines.append(r'\section{' + q_title + '}')

        ms = require_nonempty(q, 'method_selection', where)
        mm = require_nonempty(q, 'math_model', where)
        sp = require_nonempty(q, 'solving_process', where)
        res = require_nonempty(q, 'results', where)
        it = require_nonempty(q, 'interpretation_tradeoffs', where)
        val = require_nonempty(q, 'validation', where)
        lim = require_nonempty(q, 'limitations', where)

        lines.append(r'\subsection{问题特征与方法选择}')
        lines.extend(render_paragraphs(ms))

        lines.append(r'\subsection{模型建立与约束}')
        if isinstance(mm, dict):
            lines.extend(render_paragraphs(require_nonempty(mm, 'paragraphs', f'{where}.math_model')))
            lines.extend(render_equations(mm.get('equations', [])))
        else:
            lines.extend(render_paragraphs(mm))

        lines.append(r'\subsection{模型求解与参数}')
        if isinstance(sp, dict):
            lines.extend(render_paragraphs(require_nonempty(sp, 'paragraphs', f'{where}.solving_process')))
            lines.extend(render_equations(sp.get('equations', [])))
            for tbl in sp.get('tables', []):
                lines.extend(render_table(tbl))
        else:
            lines.extend(render_paragraphs(sp))

        lines.append(r'\subsection{结果分析与对照}')
        if isinstance(res, dict):
            lines.extend(render_paragraphs(require_nonempty(res, 'paragraphs', f'{where}.results')))
            for tbl in res.get('tables', []):
                lines.extend(render_table(tbl))
            for fig in res.get('figures', []):
                lines.extend(render_figure(fig, out_dir, case_root, copied_figs))
        else:
            lines.extend(render_paragraphs(res))

        lines.append(r'\subsection{结果解释与取舍}')
        lines.extend(render_paragraphs(it))

        lines.append(r'\subsection{模型检验与灵敏度分析}')
        lines.extend(render_paragraphs(val))

        lines.append(r'\subsection{适用范围与局限}')
        lines.extend(render_paragraphs(lim))

    # 检验、敏感性与局限
    vs = spec.get('validation_sensitivity')
    if isinstance(vs, dict) and vs.get('paragraphs'):
        lines.append(r'\section{检验、敏感性与局限}')
        lines.extend(render_paragraphs(vs.get('paragraphs', [])))
        for tbl in vs.get('tables', []):
            lines.extend(render_table(tbl))
        for fig in vs.get('figures', []):
            lines.extend(render_figure(fig, out_dir, case_root, copied_figs))

    # 模型评价与改进
    ei = require_nonempty(spec, 'evaluation_improvement', 'spec')
    lines.append(r'\section{模型的评价、改进与推广}')
    lines.append(r'\subsection{模型优势}')
    lines.append(r'\begin{enumerate}')
    for s in as_list(require_nonempty(ei, 'strengths', 'evaluation_improvement')):
        lines.append(rf'  \item {format_prose(s)}')
    lines.extend([r'\end{enumerate}', ''])

    lines.append(r'\subsection{局限性}')
    lines.append(r'\begin{enumerate}')
    for s in as_list(require_nonempty(ei, 'limitations', 'evaluation_improvement')):
        lines.append(rf'  \item {format_prose(s)}')
    lines.extend([r'\end{enumerate}', ''])

    lines.append(r'\subsection{改进方向}')
    lines.append(r'\begin{enumerate}')
    for s in as_list(require_nonempty(ei, 'improvements', 'evaluation_improvement')):
        lines.append(rf'  \item {format_prose(s)}')
    lines.extend([r'\end{enumerate}', ''])

    # AI 声明
    ai = spec.get('ai_disclosure') or {}
    if ai.get('used', True):
        usage = format_prose(require_nonempty(ai, 'usage', 'ai_disclosure'))
        lines.append(r'\CumcmAIUsed{' + usage + '}')
    else:
        lines.append(r'\CumcmAINotUsed')
    lines.append('')

    # 参考文献
    refs = spec.get('references') or []
    if refs and ref_mode != 'empty':
        refs = ordered_references(refs, '\n'.join(lines))
        bib_width = '99' if len(refs) >= 10 else '9'
        lines.append(r'% 参考文献')
        lines.append(rf'\begin{{thebibliography}}{{{bib_width}}}')
        for ref in refs:
            rkey = str(ref['key']).strip()
            rcite = format_prose(ref.get('citation') or ref.get('text', ''))
            lines.append(rf'  \bibitem{{{rkey}}}')
            lines.append(f'  {rcite}')
        lines.extend([r'\end{thebibliography}', ''])
    else:
        lines.extend([
            r'\section*{参考文献}',
            '',
        ])

    # 附录（电子版另起页）
    app = spec.get('appendix') or {}
    app_notes = as_list(app.get('notes')) or ['【待用户补充附录】']
    lines.extend([
        r'\clearpage',
        r'\appendix',
        r'\section*{附录}',
    ])
    lines.extend(render_paragraphs(app_notes))
    repro = str(app.get('repro_command', '')).strip()
    if repro:
        lines.append(f'一键复跑命令：{escape_code_inline(repro)}。')
        lines.append('')
    src_files = app.get('source_files') or []
    if src_files and app_notes != ['【待用户补充附录】']:
        lines.extend([
            r'\begin{table}[htbp]',
            r'\centering',
            r'\caption{交付源码文件索引}',
            r'\label{tab:appendix_sources}',
            r'\begin{tabularx}{\linewidth}{lL}',
            r'\toprule',
            r'相对路径 & 作用说明 \\',
            r'\midrule',
        ])
        for sf in src_files:
            if isinstance(sf, dict):
                fpath = str(sf.get('path', '')).strip()
                desc = format_prose(sf.get('desc', '求解或验算脚本'))
            else:
                fpath = str(sf).strip()
                desc = '案例求解/配置/验算模块'
            lines.append(rf'{escape_code_inline(fpath)} & {desc} \\')
        lines.extend([
            r'\bottomrule',
            r'\end{tabularx}',
            r'\end{table}',
            '',
        ])

    lines.append(r'\end{document}')
    return '\n'.join(lines) + '\n', sorted(set(copied_figs))


def _md_prose(text: str, key_to_num: dict[str, int]) -> str:
    """将 spec 中的文本渲染为 Markdown 审查稿段落，映射 \\cite/\\upcite 为 [n]。"""
    txt = str(text).strip()
    if not txt:
        return ''

    def _replace_cite(m: re.Match) -> str:
        nums = []
        for k in m.group(1).split(','):
            kk = k.strip()
            if kk in key_to_num:
                nums.append(str(key_to_num[kk]))
        return '[' + ','.join(nums) + ']' if nums else m.group(0)

    txt = CITE_KEY_RE.sub(_replace_cite, txt)
    return txt


def render_markdown(spec: dict, out_dir: Path, case_root: Path | None, ref_mode: str, is_draft: bool = False, tex_content: str | None = None) -> str:
    """从同一份 paper_spec.json 确定性同源渲染 Markdown 审查稿，满足 check_paper_format.py。"""
    refs = spec.get('references') or []
    if refs and ref_mode != 'empty':
        if tex_content is None:
            tex_content, _ = render_tex(spec, out_dir, case_root, ref_mode)
        refs = ordered_references(refs, tex_content.split(r'\begin{thebibliography}', 1)[0])
    key_to_num: dict[str, int] = {}
    if refs and ref_mode != 'empty':
        for i, ref in enumerate(refs, start=1):
            key_to_num[str(ref['key']).strip()] = i

    eq_counter = [0]
    fig_counter = [0]
    tab_counter = [0]

    def md_paras(items) -> list[str]:
        out = []
        for p in as_list(items):
            line = _md_prose(p, key_to_num)
            if line:
                out.append(line)
                out.append('')
        return out

    def md_eqs(eqs: list) -> list[str]:
        out = []
        for eq in eqs:
            body = eq.strip() if isinstance(eq, str) else str(eq.get('latex', '')).strip()
            if not body:
                continue
            eq_counter[0] += 1
            if r'\tag{' not in body:
                out.append(f'$$ {body} \\tag{{{eq_counter[0]}}} $$')
            else:
                out.append(f'$$ {body} $$')
            out.append('')
        return out

    def md_tbl(tbl: dict) -> list[str]:
        tab_counter[0] += 1
        num = tab_counter[0]
        caption = _md_prose(require_nonempty(tbl, 'caption', 'table'), key_to_num)
        headers = require_nonempty(tbl, 'headers', 'table')
        rows = require_nonempty(tbl, 'rows', 'table')
        out = [
            f'表 {num} 的具体统计结果如下：',
            '',
            f'表 {num}  {caption}',
            '',
            '| ' + ' | '.join(_md_prose(str(h), key_to_num) for h in headers) + ' |',
            '| ' + ' | '.join(['---'] * len(headers)) + ' |',
        ]
        for row in rows:
            out.append('| ' + ' | '.join(_md_prose(str(c), key_to_num) for c in row) + ' |')
        out.append('')
        explain = tbl.get('explanation') or f'由表 {num} 可见，各项指标与模型输出口径保持一致。'
        out.append(_md_prose(explain, key_to_num))
        out.append('')
        return out

    def md_fig(fig: dict) -> list[str]:
        fig_counter[0] += 1
        num = fig_counter[0]
        raw_path = require_nonempty(fig, 'path', 'figure')
        caption = _md_prose(require_nonempty(fig, 'caption', 'figure'), key_to_num)
        rel_fig = copy_figure(raw_path, out_dir, case_root)
        out = [
            f'如图 {num} 所示，展示了 {caption} 的结果分布：',
            '',
            f'![图 {num} {caption}]({rel_fig})',
            '',
        ]
        explain = fig.get('explanation') or f'由图 {num} 可以看出，相关变化趋势与模型机理推导一致。'
        out.append(_md_prose(explain, key_to_num))
        out.append('')
        return out

    lines: list[str] = []
    title = _md_prose(require_nonempty(spec, 'title', 'spec'), key_to_num)
    lines.extend([f'# {title}', '', '# 摘要', ''])
    lines.extend(md_paras(require_nonempty(spec, 'abstract', 'spec')))
    kw_str = '；'.join(_md_prose(k, key_to_num) for k in as_list(require_nonempty(spec, 'keywords', 'spec')) if str(k).strip())
    lines.extend([f'**关键词**：{kw_str}', ''])

    chap_idx = 0

    def next_chap(name: str) -> str:
        nonlocal chap_idx
        chap_idx += 1
        return f'# {cn_num(chap_idx)}、{name}'

    pa = require_nonempty(spec, 'problem_analysis', 'spec')
    lines.extend([next_chap('问题重述'), '', '## 1.1 问题背景', ''])
    lines.extend(md_paras(require_nonempty(pa, 'restatement', 'problem_analysis')))
    lines.extend(['## 1.2 问题提出', ''])
    lines.extend(md_paras(pa.get('problem_statement') or pa.get('restatement')))

    lines.extend([next_chap('问题分析'), ''])
    lines.extend(md_paras(require_nonempty(pa, 'analysis', 'problem_analysis')))
    lines.extend([f'## {chap_idx}.1 整体建模思路', ''])
    lines.extend(md_paras(require_nonempty(pa, 'method_overview', 'problem_analysis')))

    lines.extend([next_chap('模型假设'), ''])
    for i, item in enumerate(require_nonempty(spec, 'assumptions', 'spec'), start=1):
        if isinstance(item, dict):
            stmt = _md_prose(require_nonempty(item, 'statement', f'assumptions[{i-1}]'), key_to_num)
            rat = _md_prose(item.get('rationale', ''), key_to_num)
            lines.append(f'{i}. **{stmt}**：{rat}' if rat else f'{i}. {stmt}')
        else:
            lines.append(f'{i}. {_md_prose(item, key_to_num)}')
    lines.append('')

    lines.extend([next_chap('符号说明'), ''])
    tab_counter[0] += 1
    sym_tab_num = tab_counter[0]
    lines.extend([
        f'本文主要符号说明见表 {sym_tab_num}：',
        '',
        f'表 {sym_tab_num}  主要符号说明',
        '',
        '| 符号 | 含义与索引说明 | 单位 |',
        '| --- | --- | --- |',
    ])
    for idx, sym in enumerate(require_nonempty(spec, 'symbols', 'spec')):
        s_sym = str(require_nonempty(sym, 'symbol', f'symbols[{idx}]')).strip()
        if not (s_sym.startswith('$') and s_sym.endswith('$')):
            s_sym = f'${s_sym}$'
        s_mean = _md_prose(require_nonempty(sym, 'meaning', f'symbols[{idx}]'), key_to_num)
        s_unit = _md_prose(sym.get('unit', '-'), key_to_num) or '-'
        lines.append(f'| {s_sym} | {s_mean} | {s_unit} |')
    lines.extend(['', f'表 {sym_tab_num} 统一约定了后文所有模型变量与参数量纲。', ''])

    common = spec.get('common_model')
    if isinstance(common, dict) and common:
        lines.extend([next_chap(_md_prose(common.get('title', '公共模型与数据处理'), key_to_num)), ''])
        lines.extend(md_paras(common.get('paragraphs', [])))
        lines.extend(md_eqs(common.get('equations', [])))
        for tbl in common.get('tables', []):
            lines.extend(md_tbl(tbl))
        for fig in common.get('figures', []):
            lines.extend(md_fig(fig))

    for idx, q in enumerate(require_nonempty(spec, 'questions', 'spec'), start=1):
        lines.extend([next_chap(f'问题{cn_num(idx)}'), ''])
        cno = chap_idx
        lines.extend([f'## {cno}.1 问题特征与方法选择', ''])
        lines.extend(md_paras(q['method_selection']))

        lines.extend([f'## {cno}.2 模型建立与约束', ''])
        mm = q['math_model']
        if isinstance(mm, dict):
            lines.extend(md_paras(mm.get('paragraphs', [])))
            lines.extend(md_eqs(mm.get('equations', [])))
        else:
            lines.extend(md_paras(mm))

        lines.extend([f'## {cno}.3 模型求解与参数', ''])
        sp = q['solving_process']
        if isinstance(sp, dict):
            lines.extend(md_paras(sp.get('paragraphs', [])))
            lines.extend(md_eqs(sp.get('equations', [])))
            for tbl in sp.get('tables', []):
                lines.extend(md_tbl(tbl))
        else:
            lines.extend(md_paras(sp))

        lines.extend([f'## {cno}.4 结果分析与对照', ''])
        res = q['results']
        if isinstance(res, dict):
            lines.extend(md_paras(res.get('paragraphs', [])))
            for tbl in res.get('tables', []):
                lines.extend(md_tbl(tbl))
            for fig in res.get('figures', []):
                lines.extend(md_fig(fig))
        else:
            lines.extend(md_paras(res))

        lines.extend([f'## {cno}.5 结果解释与取舍', ''])
        lines.extend(md_paras(q['interpretation_tradeoffs']))

        lines.extend([f'## {cno}.6 模型检验与灵敏度分析', ''])
        lines.extend(md_paras(q['validation']))

        lines.extend([f'## {cno}.7 适用范围与局限', ''])
        lines.extend(md_paras(q['limitations']))

    vs = spec.get('validation_sensitivity')
    if isinstance(vs, dict) and vs.get('paragraphs'):
        lines.extend([next_chap('模型检验与灵敏度分析'), ''])
        lines.extend(md_paras(vs.get('paragraphs', [])))
        for tbl in vs.get('tables', []):
            lines.extend(md_tbl(tbl))
        for fig in vs.get('figures', []):
            lines.extend(md_fig(fig))

    ei = require_nonempty(spec, 'evaluation_improvement', 'spec')
    lines.extend([next_chap('模型的评价、改进与推广'), ''])
    cno = chap_idx
    lines.extend([f'## {cno}.1 模型优势', ''])
    for i, s in enumerate(as_list(ei['strengths']), start=1):
        lines.append(f'（{i}）{_md_prose(s, key_to_num)}')
    lines.extend(['', f'## {cno}.2 局限性', ''])
    for i, s in enumerate(as_list(ei['limitations']), start=1):
        lines.append(f'（{i}）{_md_prose(s, key_to_num)}')
    lines.extend(['', f'## {cno}.3 改进方向', ''])
    for i, s in enumerate(as_list(ei['improvements']), start=1):
        lines.append(f'（{i}）{_md_prose(s, key_to_num)}')
    lines.append('')

    lines.extend([next_chap('参考文献'), ''])
    if refs and ref_mode != 'empty':
        for i, ref in enumerate(refs, start=1):
            rcite = _md_prose(ref.get('citation') or ref.get('text', ''), key_to_num)
            lines.append(f'[{i}] {rcite}')
        lines.append('')

    if not is_draft:
        lines.extend(['# 附录', '', '【待用户补充附录】', ''])
    return '\n'.join(lines)


def parse_xelatex_log(log_path: Path) -> dict:
    diag = {
        'fatal_errors': [],
        'missing_chars': [],
        'undefined_refs': [],
        'overfull_hboxes': [],
        'pages': None,
    }
    if not log_path.is_file():
        return diag
    text = log_path.read_text(encoding='utf-8', errors='replace')
    for line in text.splitlines():
        if line.startswith('! ') or 'Fatal error occurred' in line or 'Emergency stop' in line:
            diag['fatal_errors'].append(line.strip())
        elif 'Missing character:' in line:
            diag['missing_chars'].append(line.strip())
        elif 'undefined' in line.lower() and ('reference' in line.lower() or 'citation' in line.lower()):
            diag['undefined_refs'].append(line.strip())
        elif 'Overfull \\hbox' in line:
            m = re.search(r'\(([0-9.]+)pt too wide\)', line)
            pt = float(m.group(1)) if m else 0.0
            if pt >= 10.0:
                diag['overfull_hboxes'].append((pt, line.strip()))
        elif 'Output written on' in line:
            m = re.search(r'\((\d+)\s+pages?', line)
            if m:
                diag['pages'] = int(m.group(1))
    return diag


def compile_xelatex(out_dir: Path, stem: str = 'main') -> dict:
    xelatex = shutil.which('xelatex')
    tex_name = f'{stem}.tex'
    cmd = ['xelatex', '-interaction=nonstopmode', '-halt-on-error', '-file-line-error', tex_name]
    if not xelatex:
        return {
            'available': False,
            'command': ' '.join(cmd),
            'exit_code': None,
            'diag': {},
            'pdf_sha256': None,
            'pdf_bytes': None,
        }

    exit_code = 0
    for _pass in (1, 2):
        proc = subprocess.run(
            [xelatex] + cmd[1:],
            cwd=str(out_dir),
            capture_output=True,
            text=True,
            encoding='utf-8',
            errors='replace',
        )
        exit_code = proc.returncode
        if exit_code != 0:
            break

    diag = parse_xelatex_log(out_dir / f'{stem}.log')
    pdf_path = out_dir / f'{stem}.pdf'
    pdf_sha = None
    pdf_bytes = None
    if pdf_path.is_file():
        data = pdf_path.read_bytes()
        pdf_sha = hashlib.sha256(data).hexdigest()
        pdf_bytes = len(data)

    return {
        'available': True,
        'command': ' '.join(cmd) + ' (x2)',
        'exit_code': exit_code,
        'diag': diag,
        'pdf_sha256': pdf_sha,
        'pdf_bytes': pdf_bytes,
    }


def write_check_report(
    out_dir: Path,
    spec: dict,
    compile_res: dict,
    copied_figs: list[str],
    case_root: Path | None,
    ref_mode: str,
) -> Path:
    case_info = scan_case_root(case_root) if case_root else {}
    diag = compile_res.get('diag') or {}
    pages = diag.get('pages')
    sha = compile_res.get('pdf_sha256') or '未生成'

    if not compile_res.get('available'):
        status_label = '草稿（当前环境未安装 XeLaTeX，仅完成 LaTeX 源码生成）'
    elif compile_res.get('exit_code') != 0 or diag.get('fatal_errors'):
        status_label = '编译失败（需修复错误后重编）'
    elif diag.get('missing_chars') or diag.get('undefined_refs'):
        status_label = '待修（存在缺字或未定义引用）'
    else:
        status_label = '源码与编译通过（待人工复核数学与参赛合规）'

    refs = spec.get('references') or []
    cited_keys: set[str] = set()
    _collect_cited_keys(spec, cited_keys, is_root=True)
    verified_cnt = sum(1 for r in refs if isinstance(r, dict) and r.get('verified') is True)
    if refs and ref_mode != 'empty':
        ref_summary = f'共 {len(refs)} 条（已核验 {verified_cnt} 条），正文实际引用 {len(cited_keys)} 个键，已按国赛 `thebibliography` 环境渲染。'
    else:
        ref_summary = '当前为留空模式（`references_mode=empty`），已保留 `参考文献` 留空标题；正式参赛前请用 `scripts/search_refs.py` 检索并核验补充。'

    lines = [
        '# 论文核对记录',
        '',
        '## 1. 交付与编译状态',
        '',
        f'- **状态**：{status_label}',
        '- **模板**：CUMCM 国赛统一版式（`cumcmthesis.cls` + `cumcm2026.sty`，跨平台字体优先 Fandol + TeX Gyre）',
        f'- **编译命令**：`{compile_res.get("command")}`',
        f'- **退出码**：`{compile_res.get("exit_code")}`',
        f'- **PDF 页数**：{pages if pages is not None else "未知"}',
        f'- **PDF SHA-256**：`{sha}`',
        f'- **参考文献核对**：{ref_summary}',
        '',
        '## 2. 上游事实与图片嵌入',
        '',
        f'- **结果文件**：{", ".join(case_info.get("results_files") or []) or "未传 --case-root 或未发现结果文件"}',
        f'- **代码契约 (`verification.json`)**：{case_info.get("code_contract") or "未检查"}',
        f'- **嵌入图表（相对路径 `figures/`）**：{len(copied_figs)} 项' + (f'（{", ".join(copied_figs)}）' if copied_figs else ''),
        '',
        '## 3. 日志诊断摘要',
        '',
        f'- **致命错误**：{len(diag.get("fatal_errors", []))} 条',
        f'- **缺字警告 (`Missing character`)**：{len(diag.get("missing_chars", []))} 条',
        f'- **未定义引用**：{len(diag.get("undefined_refs", []))} 条',
        f'- **严重行溢出 (`Overfull \\hbox >= 10pt`)**：{len(diag.get("overfull_hboxes", []))} 条',
        '',
        '## 4. 逐问论述深度核对（7 维度完整度）',
        '',
        '| 问题 | 特征与选型 | 数学模型 | 求解过程 | 实算对照 | 解释与取舍 | 独立检验 | 边界与局限 |',
        '|---|---|---|---|---|---|---|---|',
    ]
    for q in spec.get('questions', []):
        qid = q.get('id', '?')
        lines.append(f'| 问题 {qid} | 已填 | 已填 | 已填 | 已填 | 已填 | 已填 | 已填 |')

    lines.extend([
        '',
        '## 5. 核实范围声明',
        '',
        '- 本核对记录由 `build_paper.py` 在编译后自动生成；编译通过仅代表 LaTeX 语法与交叉引用就绪，**不代表数学推导正确、结果与实算完全一致或满足当届赛事参赛合规要求**。',
        '- 正式使用前请结合冻结结果与 PDF 页面逐页抽查图表排版与关键数值。',
        '',
    ])

    report_path = out_dir / '论文核对.md'
    report_path.write_text('\n'.join(lines), encoding='utf-8', newline='\n')
    return report_path


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--init', type=Path, help='输出 paper_spec.json 骨架路径')
    parser.add_argument('--questions', type=int, default=3, help='赛题总问数（配合 --init 使用）')
    parser.add_argument('--no-common', action='store_true', help='省略公共模型与数据处理章节（配合 --init）')
    parser.add_argument('--spec', type=Path, help='已填写的 paper_spec.json 路径')
    parser.add_argument('--out', type=Path, help='论文输出目录（通常为 paper/）')
    parser.add_argument('--stem', default='main', help='输出主文件名（不含扩展名，默认 main，如 paper_v1.0）')
    parser.add_argument('--md-out', type=Path, help='可选：同源生成 Markdown 审查稿路径')
    parser.add_argument('--case-root', type=Path, help='可选：案例根目录，用于自动扫描源码/图表与检查契约')
    parser.add_argument('--allow-partial', action='store_true', help='允许【待用户回传运行结果】与【待用户补充附录】标记')
    parser.add_argument('--references-mode', choices=('verified_auto', 'empty'), help='覆盖 spec 中的参考文献模式')
    parser.add_argument('--no-compile', action='store_true', help='仅生成 .tex（与可选 .md），不调用 XeLaTeX 编译')
    args = parser.parse_args()

    if args.init:
        if args.questions < 1:
            die('--questions 必须 >= 1')
        case_root = args.case_root.resolve() if args.case_root else None
        spec = build_skeleton(args.questions, not args.no_common, case_root)
        args.init.parent.mkdir(parents=True, exist_ok=True)
        args.init.write_text(json.dumps(spec, ensure_ascii=False, indent=2) + '\n', encoding='utf-8', newline='\n')
        print(f'PASS 已生成骨架：{args.init}（{args.questions} 问）')
        if case_root:
            info = scan_case_root(case_root)
            print(f'INFO 案例扫描：results={info["results_files"]} | contract={info["code_contract"]} | code={len(info["code_files"])}个 | figs={len(info["figure_files"])}个')
        return 0

    if args.spec:
        if not args.out:
            die('使用 --spec 时必须指定 --out <论文目录>')
        if not args.spec.is_file():
            die(f'找不到 spec 文件：{args.spec}')
        try:
            spec = json.loads(args.spec.read_text(encoding='utf-8-sig'))
        except json.JSONDecodeError as exc:
            die(f'JSON 解析失败：{exc}')

        ref_mode = args.references_mode or str(spec.get('references_mode') or 'verified_auto').strip().lower()
        if ref_mode not in ('verified_auto', 'empty', 'user_provided'):
            ref_mode = 'verified_auto'

        check_no_placeholder_or_forbidden(spec, allow_partial=args.allow_partial)
        validate_references(spec, ref_mode)
        out_dir = args.out.resolve()
        case_root = args.case_root.resolve() if args.case_root else None

        tex_content, copied_figs = render_tex(spec, out_dir, case_root, ref_mode)
        md_content = render_markdown(spec, out_dir, case_root, ref_mode, is_draft=False, tex_content=tex_content) if args.md_out else None

        out_dir.mkdir(parents=True, exist_ok=True)
        for cls_file in ('cumcmthesis.cls', 'cumcm2026.sty'):
            src = TEMPLATE_DIR / cls_file
            if not src.is_file():
                die(f'缺少随包模板文件：{src}')
            shutil.copy2(src, out_dir / cls_file)

        tex_path = out_dir / f'{args.stem}.tex'
        tex_path.write_text(tex_content, encoding='utf-8', newline='\n')
        if args.md_out and md_content is not None:
            args.md_out.parent.mkdir(parents=True, exist_ok=True)
            args.md_out.write_text(md_content, encoding='utf-8', newline='\n')

        if args.no_compile:
            compile_res = {'available': False, 'command': '已跳过 (--no-compile)', 'exit_code': None, 'diag': {}}
            report_path = write_check_report(out_dir, spec, compile_res, copied_figs, case_root, ref_mode)
            print(f'PASS 已生成源码（未编译）：{tex_path} · {report_path}')
            return 0

        compile_res = compile_xelatex(out_dir, stem=args.stem)
        report_path = write_check_report(out_dir, spec, compile_res, copied_figs, case_root, ref_mode)

        if not compile_res['available']:
            print(f'WARN 未找到 xelatex，已输出草稿源码与核对记录：{tex_path}')
            return 0

        diag = compile_res['diag']
        if compile_res['exit_code'] != 0 or diag.get('fatal_errors') or diag.get('missing_chars') or diag.get('undefined_refs'):
            print(
                f'FAIL 编译或日志检查未通过 (exit={compile_res["exit_code"]}, '
                f'errors={len(diag.get("fatal_errors", []))}, '
                f'missing_chars={len(diag.get("missing_chars", []))}, '
                f'undef_refs={len(diag.get("undefined_refs", []))})，详见 {report_path}'
            )
            return 1

        print(
            f'PASS 论文已编译：{out_dir / (args.stem + ".pdf")} '
            f'({diag.get("pages")} 页, SHA-256={compile_res["pdf_sha256"][:12]}...) · {report_path}'
        )
        return 0

    parser.print_help()
    return 2


if __name__ == '__main__':
    sys.exit(main())
