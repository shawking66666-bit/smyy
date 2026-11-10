import argparse
import hashlib
import json
import re
import sys
from pathlib import Path

repo = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(repo / 'agent/数学建模解答助手/skills/mm-2-Web动画实现规范/scripts'))
from render_animation import _normalize_parts, _render_htmls

names = ['01_全局问题分析', '02_问题一分析', '03_问题二分析', '04_问题三分析', '05_问题四分析']
parser = argparse.ArgumentParser()
parser.add_argument('--suffix', default=' (1)', help='下载文件名的版本后缀')
parser.add_argument('--out', type=Path)
parser.add_argument('--e-phase2', action='store_true', help='用已复核的 E 题问题三、四试点替换对应两档')
args = parser.parse_args()
if args.e_phase2 and args.suffix != ' (2)':
    parser.error('--e-phase2 使用 2026-11-10 验收的 (2) 五档分析动画')
default_out = '.artifacts/verify/s2-phase2/html' if args.e_phase2 else 'outputs/animation-visibility-fixed'
out = (args.out or repo / default_out).resolve()
out.mkdir(parents=True, exist_ok=True)
parts = []
sources = []
analysis_only = True
for name in names:
    source = Path.home() / 'Downloads' / f'可视化演示-{name}{args.suffix}.html'
    raw = source.read_text(encoding='utf-8')
    data = json.loads(re.search(r'<script[^>]*id="DATA"[^>]*>([\s\S]*?)</script>', raw).group(1))
    analysis_only = analysis_only and data['deck'].get('analysis_only') is True
    parts.append({'name': data['deck']['names'][data['deck']['idx']], 'scenes': data['scenes']})
    sources.append({'path': str(source), 'sha256': hashlib.sha256(source.read_bytes()).hexdigest(), 'keys': list(data)})
deck = {'title': '赛题分析动画', 'parts': parts, 'analysis_only': analysis_only}
(out / 'source-deck.json').write_text(json.dumps(deck, ensure_ascii=False, indent=2), encoding='utf-8')
if args.e_phase2:
    from e_animation_phase2 import pilot_parts

    if not analysis_only:
        parser.error('--e-phase2 需要五档均为分析模式')
    references = [
        repo.parent / '2026全国数模/E题/E题.pdf',
        Path.home() / 'Downloads/问题三分析.docx',
        Path.home() / 'Downloads/问题四分析.docx',
    ]
    for reference in references:
        sources.append({'path': str(reference), 'sha256': hashlib.sha256(reference.read_bytes()).hexdigest()})
    authored = pilot_parts()
    (out / 'scene_map.json').write_text(json.dumps({
        **deck, 'parts': [*parts[:3], *authored],
    }, ensure_ascii=False, indent=2), encoding='utf-8')
    deck['parts'] = [*parts[:3], *_normalize_parts({'parts': authored})]
pages = _render_htmls(deck)
outputs = []
for page in pages:
    target = out / page['file']
    target.write_text(page['html'], encoding='utf-8')
    outputs.append({'path': str(target), 'sha256': hashlib.sha256(target.read_bytes()).hexdigest()})
(out / 'regeneration.json').write_text(json.dumps({'sources': sources, 'outputs': outputs}, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps({'count': len(outputs), 'outputs': outputs}, ensure_ascii=True))
