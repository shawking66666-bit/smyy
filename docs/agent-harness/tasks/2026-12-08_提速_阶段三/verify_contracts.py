"""阶段三只读契约对照；依赖阶段三改前备份与已有PyYAML。"""
import hashlib
import json
from pathlib import Path
import re
import subprocess

import yaml

ROOT = Path(__file__).resolve().parents[4]
AGENT = Path('agent/数学建模解答助手')
BACKUP = ROOT/'.artifacts/backups/2026-12-08_提速_阶段三'


def main():
    checks = []
    manifest = json.loads((BACKUP/'manifest.json').read_text(encoding='utf-8-sig'))
    assert all(hashlib.sha256((BACKUP/e['path']).read_bytes()).hexdigest().lower() == e['sha256'].lower() for e in manifest)
    checks.append('156份改前源文件的备份SHA未变')
    frozen = {'check_analysis.py', 'run_selftest.py', 'verify_return.py', 'check_outline.py',
              'build_paper_latex.py', 'check_pdf_layout.py', 'check_paper_format.py', 'check_paper_evidence.py'}
    entries = [e for e in manifest if Path(e['path']).name in frozen]
    assert {Path(e['path']).name for e in entries} == frozen
    assert all(hashlib.sha256((ROOT/e['path']).read_bytes()).hexdigest().lower() == e['sha256'].lower() for e in entries)
    checks.append('8个原确定性检查/构建入口逐字未改，不放宽原判据')
    core = AGENT/'skills/mm-0-核心速查/SKILL.md'
    old, new = [(base/core).read_text(encoding='utf-8-sig') for base in (BACKUP, ROOT)]
    assert re.search(r'【TASK_RESULT】\n(.*?)```', old, re.S).group(1) == re.search(r'【TASK_RESULT】\n(.*?)```', new, re.S).group(1)
    for marker in ('[进度]', '[HITL_REQUIRED]', 'submit_result', 'accept_artifact'):
        assert old[old.index(marker):].splitlines()[0] == new[new.index(marker):].splitlines()[0]
    checks.append('TASK_RESULT块、进度/HITL及submit/accept调用行保持原值')
    gate = AGENT/'skills/mm-0-核心速查/references/闸门字段.md'
    old, new = [(base/gate).read_text(encoding='utf-8-sig') for base in (BACKUP, ROOT)]
    rows = [row for row in old.splitlines() if row.startswith('| `')]
    assert all(row in new.splitlines() for row in rows)
    checks.append(f'{len(rows)}条原字段行逐字保留，key/kind/label语义无改名')
    for original in (BACKUP/AGENT/'subagents').glob('*.md'):
        current = ROOT/AGENT/'subagents'/original.name
        a, b = [yaml.safe_load(p.read_text(encoding='utf-8-sig').split('---', 2)[1]) for p in (original, current)]
        assert all(a.get(k) == b.get(k) for k in ('mode', 'steps', 'workspace', 'tools'))
    role = yaml.safe_load((ROOT/AGENT/'subagents/逐问代码智能体.md').read_text(encoding='utf-8').split('---', 2)[1])
    assert role['steps'] == 40 and not {'agent_spawn', 'agent_send', 'ui_gate', 'ui_form_advanced'} & set(role['tools'])
    checks.append('原8角色工具/预算配置不变；新增逐问角色steps=40且无派发/闸门工具')
    for path, constant in [('src/api/analysisRun.ts', 'MAX_GATES'), ('src/stores/analysis.ts', 'ASK_MAX_GATES')]:
        text = (ROOT/path).read_text(encoding='utf-8-sig')
        assert re.search(r'const '+constant+r'\s*=\s*6\b', text)
    result = subprocess.run(['git', 'diff', '--exit-code', '--', 'src/api/analysisRun.ts', 'src/stores/analysis.ts'], cwd=ROOT, capture_output=True)
    assert result.returncode == 0
    checks.append('前端两文件无修改，MAX_GATES/ASK_MAX_GATES仍为6')
    assert (ROOT/AGENT/'AGENTS.md').stat().st_size < 20000
    assert (ROOT/core).stat().st_size < 5000
    print(json.dumps({'status': 'PASS', 'checks': checks,
                      'unresolved': ['analysisRun开题提示仍要求逐问初析/单问选择及停在S1a，与批量流程有语义冲突，未修改前端']}, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
