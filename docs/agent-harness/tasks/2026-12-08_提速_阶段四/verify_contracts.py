"""阶段四静态契约复核；与本阶段改前备份逐项比较。"""
import hashlib
import json
from pathlib import Path
import subprocess

import yaml

ROOT = Path(__file__).resolve().parents[4]
AGENT = Path('agent/数学建模解答助手')
BACKUP = ROOT/'.artifacts/backups/2026-12-08_提速_阶段四'


def main():
    checks = []
    rows = json.loads((BACKUP/'manifest.json').read_text(encoding='utf-8'))
    assert len(rows) == 162
    assert all(hashlib.sha256((BACKUP/r['path']).read_bytes()).hexdigest() == r['sha256'] for r in rows)
    checks.append('162份备份SHA保持不变')
    frozen = {'check_analysis.py', 'run_selftest.py', 'verify_return.py', 'check_outline.py',
              'build_paper_latex.py', 'check_pdf_layout.py', 'check_paper_format.py', 'check_paper_evidence.py',
              'whole_demo.py', 'whole_demo_browser.py', 'check_embedded_framework.py'}
    selected = [r for r in rows if Path(r['path']).name in frozen]
    assert {Path(r['path']).name for r in selected} == frozen
    assert all(hashlib.sha256((ROOT/r['path']).read_bytes()).hexdigest() == r['sha256'] for r in selected)
    checks.append('11个原检查/构建/浏览器入口逐字未改')
    core = AGENT/'skills/mm-0-核心速查/SKILL.md'
    old, new = [(base/core).read_text(encoding='utf-8-sig') for base in (BACKUP, ROOT)]
    assert old[old.index('## 最小输出与交付'):] == new[new.index('## 最小输出与交付'):]
    checks.append('submit/accept、TASK_RESULT、进度/HITL及清理规则逐字不变')
    gates = AGENT/'skills/mm-0-核心速查/references/闸门字段.md'
    assert (BACKUP/gates).read_bytes() == (ROOT/gates).read_bytes()
    checks.append('闸门字段表逐字不变')
    for original in (BACKUP/AGENT/'subagents').glob('*.md'):
        current = ROOT/AGENT/'subagents'/original.name
        a, b = [yaml.safe_load(p.read_text(encoding='utf-8-sig').split('---', 2)[1]) for p in (original, current)]
        assert all(a.get(k) == b.get(k) for k in ('mode', 'workspace', 'tools'))
        assert b['steps'] == (45 if original.name == '质检智能体.md' else a['steps'])
    checks.append('9角色工具/工作区未改，仅质检预算60→45')
    paper = AGENT/'skills/mm-5-CUMCM论文模板/references/逐问写作与审核.md'
    def severities(path):
        return {line.split('|')[1].strip(): line.split('|')[-2].strip() for line in path.read_text(encoding='utf-8').splitlines()
                if line.startswith('| S5')}
    assert severities(BACKUP/paper) == severities(ROOT/paper)
    checks.append('S5A/S5B原检查ID及严重度不变')
    result = subprocess.run(['git', '-c', 'core.quotepath=false', 'diff', '--name-only', '--',
                             'src/api/analysisRun.ts', 'src/stores/analysis.ts'], cwd=ROOT, capture_output=True)
    assert result.returncode == 0
    concurrent_frontend_changes = result.stdout.decode('utf-8').splitlines()
    for path, constant in [('src/api/analysisRun.ts', 'MAX_GATES'), ('src/stores/analysis.ts', 'ASK_MAX_GATES')]:
        assert f'const {constant} = 6' in (ROOT/path).read_text(encoding='utf-8')
    assert (ROOT/AGENT/'AGENTS.md').stat().st_size < 20000
    assert (ROOT/core).stat().st_size < 5000
    checks.append('两处前端闸门上限仍6、总控/速查体积达标；前端其他并行修改单独报告')
    print(json.dumps({'status': 'PASS', 'checks': checks,
                      'concurrent_frontend_changes': concurrent_frontend_changes,
                      'unverified': ['未部署；真实平台续派/45步预算及端到端提速尚未实测，前端旧启动提示冲突仍在']}, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
