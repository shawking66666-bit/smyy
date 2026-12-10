#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""组合 A 参考文献检索与核验工具（仅依赖 Python 3.10+ 标准库）。

组合结构：
  * 中文主库：ExquisiteCore/CNKI-search (`cnki` CLI)，未安装时自动回退至 OpenAlex / Crossref。
  * 英文开放库：OpenAlex + Crossref REST API（自动按 DOI / 标题去重并生成 GB/T 7714 格式）。
  * 真伪核验：遵循防捏造、防嵌合体、防篡改原则的级联核验（DOI -> Crossref/OpenAlex；中文 -> CNKI/开放库）。

用法示例：
  python -B search_refs.py --cnki "电网负荷预测" --size 6 --out refs_cn.json
  python -B search_refs.py --en "transformer load forecasting" --size 6 --out refs_en.json
  python -B search_refs.py --verify paper_spec.json --write
"""
import argparse
import difflib
import json
import re
import shutil
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

USER_AGENT = 'mm-case-paper/2.1 (mailto:cumcm-paper@example.org)'
TIMEOUT_SEC = 15
DOI_RE = re.compile(r'10\.\d{4,9}/[^\s,;}\]]+', re.IGNORECASE)
YEAR_RE = re.compile(r'(?:19|20)\d{2}')
CJK_RE = re.compile(r'[\u4e00-\u9fff]')


def norm_text(s: str) -> str:
    s = re.sub(r'\\LaTeX\{\}', 'latex', s or '', flags=re.IGNORECASE)
    s = re.sub(r'\\[A-Za-z]+\{([^}]*)\}', r'\1', s)
    s = re.sub(r'[^0-9a-zA-Z\u4e00-\u9fff]+', ' ', s).lower().strip()
    return re.sub(r'\s+', ' ', s)


def similarity(a: str, b: str) -> float:
    na, nb = norm_text(a), norm_text(b)
    if not na or not nb:
        return 0.0
    return difflib.SequenceMatcher(None, na, nb).ratio()


def make_bibkey(first_author: str, year: str, title: str, used: set[str]) -> str:
    author_ascii = re.sub(r'[^a-zA-Z0-9]+', '', first_author or '').lower()[:12]
    if not author_ascii:
        author_ascii = 'ref'
    yr = year if re.fullmatch(r'\d{4}', str(year or '')) else 'nd'
    words = [w for w in re.findall(r'[a-zA-Z0-9]+', title or '') if len(w) >= 2]
    word = words[0].lower()[:10] if words else 'paper'
    base = f'{author_ascii}{yr}{word}'
    key = base
    idx = 2
    while key in used:
        key = f'{base}_{idx}'
        idx += 1
    used.add(key)
    return key


def http_get_json(url: str) -> dict | list | None:
    req = urllib.request.Request(url, headers={'User-Agent': USER_AGENT, 'Accept': 'application/json'})
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT_SEC) as resp:
            return json.loads(resp.read().decode('utf-8', errors='replace'))
    except (urllib.error.URLError, urllib.error.HTTPError, TimeoutError, json.JSONDecodeError) as exc:
        sys.stderr.write(f'WARN 请求失败 {url}: {exc}\n')
        return None


def format_authors_gbt(authors: list[str]) -> str:
    cleaned = [re.sub(r'\s+', ' ', str(a)).strip() for a in authors if str(a).strip()]
    if not cleaned:
        return '佚名'
    if len(cleaned) <= 3:
        return ', '.join(cleaned)
    is_cjk = any(CJK_RE.search(a) for a in cleaned[:3])
    return ', '.join(cleaned[:3]) + (', 等' if is_cjk else ', et al')


def format_gbt7714(
    authors: list[str],
    title: str,
    venue: str,
    year: str,
    volume: str = '',
    issue: str = '',
    pages: str = '',
    doc_type: str = 'J',
    doi: str = '',
) -> str:
    auth_str = format_authors_gbt(authors)
    title_clean = re.sub(r'\s+', ' ', (title or '未知题名')).strip().rstrip('.')
    venue_clean = re.sub(r'\s+', ' ', (venue or '')).strip().rstrip('.')
    yr_clean = str(year or '').strip()

    tail_parts = []
    if venue_clean:
        tail_parts.append(venue_clean)
    if yr_clean:
        vol_issue = ''
        if volume and issue:
            vol_issue = f'{volume}({issue})'
        elif volume:
            vol_issue = f'{volume}'
        elif issue:
            vol_issue = f'({issue})'
        yr_block = f'{yr_clean}, {vol_issue}' if vol_issue else yr_clean
        if pages:
            yr_block += f': {pages}'
        tail_parts.append(yr_block)
    elif pages:
        tail_parts.append(pages)

    tail = ', '.join(tail_parts)
    if tail:
        res = f'{auth_str}. {title_clean}[{doc_type}]. {tail}.'
    else:
        res = f'{auth_str}. {title_clean}[{doc_type}].'
    if doi and doc_type == 'EB/OL':
        res += f' DOI: {doi}.'
    return res


def reconstruct_openalex_abstract(inv_index: dict | None) -> str:
    if not isinstance(inv_index, dict) or not inv_index:
        return ''
    pos_map: dict[int, str] = {}
    for word, positions in inv_index.items():
        if isinstance(positions, list):
            for p in positions:
                if isinstance(p, int):
                    pos_map[p] = word
    return ' '.join(pos_map[i] for i in sorted(pos_map))[:300]


def search_openalex(query: str, size: int, fallback: bool = False) -> list[dict]:
    qs = urllib.parse.urlencode({'search': query, 'per-page': size})
    data = http_get_json(f'https://api.openalex.org/works?{qs}')
    if not isinstance(data, dict):
        return []
    out = []
    src = 'openalex_fallback' if fallback else 'openalex'
    for w in data.get('results') or []:
        title = (w.get('title') or w.get('display_name') or '').strip()
        if not title:
            continue
        authors = []
        for auth in w.get('authorships') or []:
            name = ((auth.get('author') or {}).get('display_name') or '').strip()
            if name:
                authors.append(name)
        loc = w.get('primary_location') or {}
        source_obj = loc.get('source') or {}
        venue = (source_obj.get('display_name') or '').strip()
        year = str(w.get('publication_year') or '')
        bib = w.get('biblio') or {}
        vol = str(bib.get('volume') or '')
        issue = str(bib.get('issue') or '')
        fp = str(bib.get('first_page') or '')
        lp = str(bib.get('last_page') or '')
        pages = f'{fp}-{lp}' if (fp and lp and fp != lp) else fp
        doi_raw = str(w.get('doi') or '').strip()
        doi = re.sub(r'^https?://(?:dx\.)?doi\.org/', '', doi_raw, flags=re.IGNORECASE)
        doc_type = 'J' if venue else 'Z'
        out.append({
            'title': title,
            'authors': authors,
            'year': year,
            'venue': venue,
            'doi_or_url': doi or str(loc.get('landing_page_url') or w.get('id') or ''),
            'citation': format_gbt7714(authors, title, venue, year, vol, issue, pages, doc_type, doi),
            'source': src,
            'verified': False,
        })
    return out


def search_crossref(query: str, size: int, fallback: bool = False, bibliographic: bool = False) -> list[dict]:
    param_key = 'query.bibliographic' if bibliographic else 'query'
    qs = urllib.parse.urlencode({param_key: query, 'rows': size})
    data = http_get_json(f'https://api.crossref.org/works?{qs}')
    if not isinstance(data, dict):
        return []
    items = (data.get('message') or {}).get('items') or []
    out = []
    src = 'crossref_fallback' if fallback else 'crossref'
    for it in items:
        titles = it.get('title') or []
        title = (titles[0] if titles else '').strip()
        if not title:
            continue
        authors = []
        for a in it.get('author') or []:
            given = (a.get('given') or '').strip()
            family = (a.get('family') or '').strip()
            full = f'{family} {given}'.strip() if (family and given) else (family or given)
            if full:
                authors.append(full)
        venues = it.get('container-title') or []
        venue = (venues[0] if venues else '').strip()
        year = ''
        for dk in ('published-print', 'published-online', 'issued', 'created'):
            parts = ((it.get(dk) or {}).get('date-parts') or [[]])[0]
            if parts:
                year = str(parts[0])
                break
        vol = str(it.get('volume') or '')
        issue = str(it.get('issue') or '')
        pages = str(it.get('page') or '')
        doi = str(it.get('DOI') or '').strip()
        cr_type = str(it.get('type') or '').lower()
        doc_type = 'C' if 'proceedings' in cr_type else ('M' if 'book' in cr_type else ('J' if venue else 'Z'))
        out.append({
            'title': title,
            'authors': authors,
            'year': year,
            'venue': venue,
            'doi_or_url': doi or str(it.get('URL') or ''),
            'citation': format_gbt7714(authors, title, venue, year, vol, issue, pages, doc_type, doi),
            'source': src,
            'verified': False,
        })
    return out


def parse_cnki_json_records(raw_data) -> list[dict]:
    if isinstance(raw_data, dict):
        for k in ('results', 'data', 'items', 'papers', 'records', 'list'):
            if isinstance(raw_data.get(k), list):
                raw_data = raw_data[k]
                break
        else:
            raw_data = [raw_data] if raw_data.get('title') or raw_data.get('Title') else []
    if not isinstance(raw_data, list):
        return []

    out = []
    for r in raw_data:
        if not isinstance(r, dict):
            continue
        title = str(r.get('title') or r.get('Title') or '').strip()
        if not title:
            continue
        raw_auth = r.get('authors') or r.get('author') or r.get('Author') or []
        if isinstance(raw_auth, str):
            authors = [x.strip() for x in re.split(r'[;,，、]+', raw_auth) if x.strip()]
        elif isinstance(raw_auth, list):
            authors = [str(x).strip() for x in raw_auth if str(x).strip()]
        else:
            authors = []
        venue = str(r.get('journal') or r.get('source') or r.get('venue') or r.get('pub') or r.get('Source') or '').strip()
        year_raw = str(r.get('year') or r.get('Year') or r.get('pub_year') or r.get('date') or r.get('Date') or '')
        ym = YEAR_RE.search(year_raw)
        year = ym.group(0) if ym else ''
        vol = str(r.get('volume') or r.get('vol') or '')
        issue = str(r.get('issue') or r.get('no') or '')
        pages = str(r.get('pages') or r.get('page') or '')
        doi = str(r.get('doi') or r.get('DOI') or '').strip()
        url = str(r.get('url') or r.get('link') or '').strip()
        raw_type = str(r.get('type') or r.get('doc_type') or r.get('ResourceType') or '').lower()
        doc_type = 'D' if ('学位' in raw_type or 'thesis' in raw_type or '硕' in raw_type or '博' in raw_type) else ('C' if '会议' in raw_type else 'J')
        out.append({
            'title': title,
            'authors': authors,
            'year': year,
            'venue': venue,
            'doi_or_url': doi or url,
            'citation': format_gbt7714(authors, title, venue, year, vol, issue, pages, doc_type, doi),
            'source': 'cnki',
            'verified': False,
        })
    return out


def run_cnki_cli(query: str, size: int, year_from: str = '', year_to: str = '', sort: str = '', field: str = '') -> list[dict] | None:
    cnki_bin = shutil.which('cnki')
    if not cnki_bin:
        return None
    cmd = [cnki_bin, 'search', query, f'--size={size}', '--format=json']
    if year_from:
        cmd.append(f'--from={year_from}')
    if year_to:
        cmd.append(f'--to={year_to}')
    if sort:
        cmd.append(f'--sort={sort}')
    if field:
        cmd.append(f'--field={field}')
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=95)
    except (OSError, subprocess.TimeoutExpired) as exc:
        sys.stderr.write(f'WARN cnki CLI 执行失败: {exc}\n')
        return None
    if proc.returncode != 0:
        sys.stderr.write(f'WARN cnki CLI 返回非零 ({proc.returncode}): {proc.stderr.strip()[:200]}\n')
        return None
    try:
        parsed = json.loads(proc.stdout)
    except json.JSONDecodeError:
        sys.stderr.write('WARN cnki CLI 输出不是合法 JSON\n')
        return None
    return parse_cnki_json_records(parsed)


def dedup_and_contract(records: list[dict], limit: int) -> list[dict]:
    seen_doi: set[str] = set()
    seen_title: set[str] = set()
    used_keys: set[str] = set()
    final: list[dict] = []
    for rec in records:
        reason = reference_exclusion_reason(rec)
        if reason:
            sys.stderr.write(f'INFO 已排除：{rec.get("title", "")}（{reason}）\n')
            continue
        doi_norm = re.sub(r'^https?://(?:dx\.)?doi\.org/', '', str(rec.get('doi_or_url') or ''), flags=re.IGNORECASE).lower().strip()
        title_norm = norm_text(rec.get('title', ''))
        if doi_norm and doi_norm.startswith('10.'):
            if doi_norm in seen_doi:
                continue
            seen_doi.add(doi_norm)
        if title_norm:
            if title_norm in seen_title:
                continue
            seen_title.add(title_norm)
        authors = rec.get('authors') or []
        first_auth = authors[0] if authors else 'ref'
        key = make_bibkey(first_auth, rec.get('year', ''), rec.get('title', ''), used_keys)
        final.append({
            'key': key,
            'citation': rec['citation'],
            'source': rec['source'],
            'doi_or_url': rec.get('doi_or_url', ''),
            'verified': False,
        })
        if len(final) >= limit:
            break
    return final


def lookup_doi(doi: str) -> dict | None:
    clean_doi = re.sub(r'^https?://(?:dx\.)?doi\.org/', '', doi.strip(), flags=re.IGNORECASE).rstrip('.')
    enc = urllib.parse.quote(clean_doi, safe='/')
    cr = http_get_json(f'https://api.crossref.org/works/{enc}')
    if isinstance(cr, dict) and isinstance(cr.get('message'), dict):
        msg = cr['message']
        titles = msg.get('title') or []
        year = ''
        for dk in ('published-print', 'published-online', 'issued', 'created'):
            parts = ((msg.get(dk) or {}).get('date-parts') or [[]])[0]
            if parts:
                year = str(parts[0])
                break
        if titles:
            return {'title': titles[0], 'year': year, 'provider': 'crossref'}

    oa = http_get_json(f'https://api.openalex.org/works/https://doi.org/{enc}')
    if isinstance(oa, dict) and (oa.get('title') or oa.get('display_name')):
        return {
            'title': oa.get('title') or oa.get('display_name') or '',
            'year': str(oa.get('publication_year') or ''),
            'provider': 'openalex',
        }
    return None


def extract_title_guess(citation: str) -> str:
    text = re.sub(r'\\url\{[^}]*\}', '', citation or '').strip()
    text = re.sub(r'^\[\d+\]\s*', '', text)
    tag_m = re.search(r'\[(?:J|M|C|D|R|S|P|N|G|Z|EB|DB|CP)(?:/[A-Z]+)?\]', text)
    head = text[:tag_m.start()].strip() if tag_m else text

    # 优先按 et al. / 等. 切分作者与题名
    etal_m = re.search(r'(?:et\s+al\.|等\s*[.。])\s*', head, re.I)
    if etal_m:
        rest = head[etal_m.end():].strip()
        if not tag_m:
            rest = re.split(r'(?<![A-Z])\.\s+|。', rest, maxsplit=1)[0].strip()
        if len(rest) >= 4:
            return rest

    # 多作者中的姓名缩写不能截断作者列表；只有无完整分隔点时回退到末个缩写点。
    last_initial = ''
    for m in re.finditer(r'(?:\.\s+|。)', head):
        before = head[:m.start()]
        rest = head[m.end():].strip()
        if m.group(0).startswith('.') and re.search(r'(?:^|[\s,.-])[A-Za-z]$', before):
            last_initial = rest
            continue
        if not tag_m:
            rest = re.split(r'(?<![A-Z])\.\s+|。', rest, maxsplit=1)[0].strip()
        if len(rest) >= 4:
            return rest
    return last_initial if len(last_initial) >= 4 else head[:160]


def reference_exclusion_reason(entry: dict) -> str:
    """识别常见排版与赛事事务材料，正文相关性仍需人工核对。"""
    citation = str(entry.get('citation') or entry.get('text') or '')
    title = str(entry.get('title') or extract_title_guess(citation)).lower()
    if re.search(
        r'(?:论文|投稿|写作).{0,8}(?:格式|排版).{0,8}(?:规范|要求|指南|说明|模板)'
        r'|(?:latex|排版).{0,6}(?:入门|教程|指南)'
        r'|(?:竞赛|大赛|赛事|参赛).{0,12}(?:章程|通知|指南|手册|须知|规则|格式|排版)',
        re.sub(r'\s+', '', title),
    ) or re.search(
        r'\b(?:paper|manuscript|submission)\b.{0,30}\b(?:format(?:ting)?|templates?|guidelines?)\b'
        r'|\b(?:competition|contest)\b.{0,30}\b(?:rules?|handbooks?|notices?|guidelines?)\b',
        title,
    ):
        return '论文格式/排版或赛事事务材料不得列入研究参考文献，请移至版式核对或支撑材料'
    return ''


def verify_entry(entry: dict) -> tuple[bool, str]:
    citation = str(entry.get('citation') or entry.get('text') or '').strip()
    source = str(entry.get('source') or '').strip().lower()
    doi_or_url = str(entry.get('doi_or_url') or '').strip()

    if not citation:
        return False, '空引文条目'

    reason = reference_exclusion_reason(entry)
    if reason:
        return False, reason

    if source == 'official_manual':
        has_url = bool(re.search(r'\\url\{https?://', citation) or re.match(r'https?://', doi_or_url))
        note = '研究相关官方资料，沿用人工核验标记，仍需人工核对内容、链接与版本' if has_url else '官方资料缺少来源链接，不能通过核验'
        return has_url and entry.get('verified') is True, note

    doi_match = DOI_RE.search(doi_or_url) or DOI_RE.search(citation)
    cit_years = set(YEAR_RE.findall(citation))

    if doi_match:
        doi_str = doi_match.group(0).rstrip('.)],;')
        meta = lookup_doi(doi_str)
        if not meta:
            return False, f'DOI 无法解析（Crossref/OpenAlex 均未命中）：{doi_str}'
        title_guess = extract_title_guess(citation)
        sim = similarity(title_guess, meta['title'])
        year_ok = (not meta['year']) or (not cit_years) or (meta['year'] in cit_years)
        if sim >= 0.72 and year_ok:
            return True, f'DOI 核验通过 ({meta["provider"]}, 标题相似度={sim:.2f})'
        return False, f'DOI 与题名/年份不匹配（疑似嵌合体或篡改，相似度={sim:.2f}, 元数据年份={meta["year"]}）'

    title_guess = extract_title_guess(citation)
    is_cjk = bool(CJK_RE.search(title_guess))

    if is_cjk:
        cnki_hits = run_cnki_cli(title_guess, size=5, field='title')
        if cnki_hits is not None:
            for hit in cnki_hits:
                sim = similarity(title_guess, hit['title'])
                year_ok = (not hit['year']) or (not cit_years) or (hit['year'] in cit_years)
                if sim >= 0.75 and year_ok:
                    return True, f'CNKI 标题核验通过 (相似度={sim:.2f})'
            return False, 'CNKI 未找到匹配题名与年份的文献'

    candidates = search_crossref(title_guess, size=3, bibliographic=True) + search_openalex(title_guess, size=3)
    best_sim = 0.0
    best_note = ''
    for cand in candidates:
        sim = similarity(title_guess, cand['title'])
        year_ok = (not cand['year']) or (not cit_years) or (cand['year'] in cit_years)
        if sim > best_sim:
            best_sim = sim
            best_note = f'{cand["source"]} 相似度={sim:.2f}, 年份={cand["year"]}'
        if sim >= 0.75 and year_ok:
            return True, f'开放库核验通过 ({cand["source"]}, 相似度={sim:.2f})'

    if is_cjk and shutil.which('cnki') is None:
        return False, f'未安装 cnki CLI 且开放库未命中（最高：{best_note or "无结果"}）'
    return False, f'Crossref/OpenAlex 未命中高匹配条目（最高：{best_note or "无结果"}）'


def cmd_verify(path: Path, write_back: bool) -> int:
    if not path.is_file():
        sys.stderr.write(f'ABORT 找不到待核验文件：{path}\n')
        return 2
    data = json.loads(path.read_text(encoding='utf-8'))
    is_spec = isinstance(data, dict)
    refs = data.get('references') if is_spec else data
    if not isinstance(refs, list):
        sys.stderr.write('ABORT JSON 格式错误：需要 references 数组或含 references 键的 paper_spec.json\n')
        return 2

    passed = 0
    for idx, entry in enumerate(refs):
        if not isinstance(entry, dict):
            continue
        ok, note = verify_entry(entry)
        entry['verified'] = ok
        entry['verify_note'] = note
        if ok:
            passed += 1
        key = entry.get('key', f'#{idx + 1}')
        status = 'PASS' if ok else 'FAIL'
        print(f'[{status}] {key}: {note}')

    if write_back:
        path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8', newline='\n')
        print(f'已回写核验结果至：{path}')

    print(f'核验汇总：{passed}/{len(refs)} 条通过')
    return 0 if passed == len(refs) else 1


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--cnki', type=str, help='中文文献检索关键词（优先调用 cnki CLI，未安装时回退开放库）')
    mode.add_argument('--en', type=str, help='英文文献检索关键词（OpenAlex + Crossref 聚合去重）')
    mode.add_argument('--verify', type=Path, help='核验 references 数组 JSON 或 paper_spec.json')

    parser.add_argument('--size', type=int, default=8, help='返回最大条目数（默认 8）')
    parser.add_argument('--from', dest='year_from', type=str, default='', help='CNKI 起始年份（如 2020）')
    parser.add_argument('--to', dest='year_to', type=str, default='', help='CNKI 结束年份（如 2026）')
    parser.add_argument('--sort', type=str, default='', help='CNKI 排序方式（如 cited）')
    parser.add_argument('--field', type=str, default='', help='CNKI 检索字段（如 title / keyword / author）')
    parser.add_argument('--out', type=Path, help='可选：将结果写入 JSON 文件（UTF-8 + LF）')
    parser.add_argument('--write', action='store_true', help='配合 --verify 使用，将核验状态写回原 JSON')
    args = parser.parse_args()

    if args.verify:
        return cmd_verify(args.verify, args.write)

    records: list[dict] = []
    if args.cnki:
        cnki_res = run_cnki_cli(args.cnki, args.size, args.year_from, args.year_to, args.sort, args.field)
        if cnki_res is None:
            sys.stderr.write(
                'INFO `cnki` CLI 不可用或调用失败（ExquisiteCore/CNKI-search），已自动回退到 OpenAlex + Crossref 检索中文/双语文献；\n'
                'INFO 如需完整知网检索，请安装 ExquisiteCore/CNKI-search 并确保 `cnki` 在 PATH 中。\n'
            )
            records = search_openalex(args.cnki, args.size, fallback=True) + search_crossref(args.cnki, args.size, fallback=True)
        else:
            records = cnki_res
    elif args.en:
        records = search_openalex(args.en, args.size) + search_crossref(args.en, args.size)

    final = dedup_and_contract(records, args.size)
    payload = json.dumps(final, ensure_ascii=False, indent=2) + '\n'
    if args.out:
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(payload, encoding='utf-8', newline='\n')
        print(f'PASS 已写入 {len(final)} 条参考文献至 {args.out}')
    else:
        sys.stdout.write(payload)
    return 0


if __name__ == '__main__':
    sys.exit(main())
