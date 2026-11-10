import argparse
import hashlib
import json
import re
import sys
from pathlib import Path

repo = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(repo / 'agent/数学建模解答助手/skills/mm-2-Web动画实现规范/scripts'))
from render_animation import _render_htmls

names = ['01_全局问题分析', '02_问题一分析', '03_问题二分析', '04_问题三分析', '05_问题四分析']
parser = argparse.ArgumentParser()
parser.add_argument('--suffix', default=' (1)', help='下载文件名的版本后缀')
parser.add_argument('--out', type=Path, default=repo / 'outputs/animation-visibility-fixed')
args = parser.parse_args()
out = args.out.resolve()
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
pages = _render_htmls(deck)
outputs = []
for page in pages:
    target = out / page['file']
    target.write_text(page['html'], encoding='utf-8')
    outputs.append({'path': str(target), 'sha256': hashlib.sha256(target.read_bytes()).hexdigest()})
(out / 'regeneration.json').write_text(json.dumps({'sources': sources, 'outputs': outputs}, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps({'count': len(outputs), 'outputs': outputs}, ensure_ascii=True))
