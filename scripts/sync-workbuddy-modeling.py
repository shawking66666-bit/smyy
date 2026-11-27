"""Stage, then apply the five workflow changes to the local WorkBuddy expert."""
import argparse
import hashlib
import json
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'agent/数学建模解答助手'
OUT = ROOT / 'outputs/workbuddy-workflow-sync-20261126'
WB = Path('C:/Users/ASUS/.workbuddy/plugins')
TARGETS = {
    'installed': WB / 'cache/my-experts/smyy-modeling-agent/1.1.0',
    'marketplace': WB / 'marketplaces/my-experts/plugins/smyy-modeling-agent',
}
NOTE = '''

## 2026-11-26 流程提速与 WorkBuddy 执行口径

以下五项使用 WorkBuddy 原生工具执行，优先于阶段手册中的平台调度术语：

1. S1a 只交付题意、附件事实、问题依赖、题面约束及候选路线。完整数学五件套和可实施台账留到 S1b 选模后补齐；进入代码前仍须审核完整模型。用户跳过选模交互时沿用推荐路线补深度，不把轻量全局稿直接交给代码阶段。
2. S1a/S1b 不生成或补齐 animation_brief，缺分镜不是缺件。用户请求可视化后，S2 从已审分析直接在 demo.json 的 design/evidence/checks 中设计整题场景；旧分镜仅作可选建议。
3. 快速盘点到全局分析、同问初析到完整分析默认在当前会话连续推进；复用当前 case_id 和输入批次的 facts.json、input_digest.md、页码图及已有候选，不重复整备或全量探针。使用过 Agent 子任务时，仅在实际返回可续用句柄且原生工具支持时续用，绝不调用 agent_send/agent_spawn 或伪造 agent_key。新任务也从已有文件接续；新增附件或信息缺口按需补读，摘要不替代原文核验。
4. 验收通过后先展示实际文件与可用路径，按需交给用户确认。清理留到后续自然轮次的空闲维护，不启动专门子任务、不假装后台续跑；待清理或失败不改变已验收阶段状态。沿用 finalize_stage.py 的 QA、版本、哈希、依赖和显式文件清单校验，实际执行前核对当前引用；用户停止后不自行清理。
5. 机器负责结构、路径、哈希及静态检查；质检按题号和源码/正文位置核数学、实现和证据。总控核报告范围后推进，不重复整套语义审计。原有独立复算、S2 浏览器实测及 S5 明确要求独立执行的检查保留，自检不能替代独立质检。

平台手册中的 submit_result、artifact://、agent_send、timeout_seconds 等均按原生映射处理，不作为 WorkBuddy 可用工具或已执行动作。当前会话没有后台执行能力时如实登记待办。
'''


def digest(data):
    return hashlib.sha256(data).hexdigest()


def prepare():
    if (OUT / 'manifest.json').exists():
        raise SystemExit('Existing staging manifest; review before preparing again')
    installed = json.loads((WB / 'installed_plugins.json').read_text(encoding='utf-8-sig'))
    entry = installed['plugins']['smyy-modeling-agent@my-experts'][0]
    if Path(entry['installPath']).resolve() != TARGETS['installed'].resolve():
        raise SystemExit('Installed expert path changed')
    changed = [
        'mm-0-产物交接协议/SKILL.md',
        'mm-1-假设变量符号与单位/SKILL.md',
        'mm-1-分析覆盖与交接审核/SKILL.md',
        'mm-1-子问题契约与依赖图/SKILL.md',
        'mm-1-数据需求与质量评估/SKILL.md',
        'mm-1-机理识别与模型路线比较/SKILL.md',
        'mm-1-题目与附件盘点/SKILL.md',
        'mm-2-分析到场景映射/SKILL.md',
        'mm-2-分析到场景映射/references/差异化讲解与过程舞台.md',
        'mm-3-自检运行与结果核验/SKILL.md',
    ]
    records = []
    for label, target in TARGETS.items():
        metadata = json.loads((target / '.codebuddy-plugin/plugin.json').read_text(encoding='utf-8-sig'))
        if metadata['profession']['zh'] != '数学建模赛题解答总控':
            raise SystemExit('Wrong expert')
        files = {f'skills/{rel}': (SOURCE / 'skills' / rel).read_text(encoding='utf-8') for rel in changed}
        for name in ('题目解析智能体', '分析动画智能体', '质检智能体'):
            files[f'skills/mm-stages-阶段执行手册/references/{name}.md'] = (
                SOURCE / 'subagents' / f'{name}.md').read_text(encoding='utf-8')
        for rel in ('agents/smyy-modeling-agent.md', 'skills/mm-stages-阶段执行手册/SKILL.md'):
            content = (target / rel).read_text(encoding='utf-8-sig')
            content = content.replace('一段式必然撞回合上限，实测只落盘 `analysis_v1.0.md`，`truth/*` 与 `analysis_result.json` 全缺。',
                                      '保留盘点与全局分析两个逻辑步骤，在当前会话接续，不为分段重新启动任务。')
            content = content.replace('**第二段：完整分析**', '**第二段：全局概览（不提前逐问推导）**')
            files[rel] = content + NOTE
        for rel, content in files.items():
            destination = target / rel
            old = destination.read_bytes()
            # Preserve existing runtime adaptation notes in copied platform skills.
            if rel in {f'skills/{x}' for x in changed}:
                old_text = old.decode('utf-8-sig')
                notes = [line for line in old_text.splitlines() if line.startswith('> **WorkBuddy')]
                if notes:
                    end = content.index('\n---', 3) + len('\n---')
                    content = content[:end] + '\n\n' + '\n'.join(notes) + content[end:]
            data = content.encode('utf-8')
            staged = OUT / 'payload' / label / rel
            backup = OUT / 'backup' / label / rel
            staged.parent.mkdir(parents=True, exist_ok=True)
            backup.parent.mkdir(parents=True, exist_ok=True)
            staged.write_bytes(data)
            backup.write_bytes(old)
            records.append({'target': str(destination), 'payload': str(staged),
                            'backup': str(backup), 'before': digest(old), 'after': digest(data)})
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / 'manifest.json').write_text(json.dumps(records, ensure_ascii=False, indent=2), encoding='utf-8')
    print(f'Staged and backed up {len(records)} files across {len(TARGETS)} targets')


def apply():
    records = json.loads((OUT / 'manifest.json').read_text(encoding='utf-8'))
    allowed = [path.resolve() for path in TARGETS.values()]
    for item in records:
        path = Path(item['target']).resolve()
        if not any(path.is_relative_to(base) for base in allowed):
            raise SystemExit('Target outside expert directories')
        if digest(path.read_bytes()) != item['before']:
            raise SystemExit(f'Target changed since staging: {path}')
        if digest(Path(item['payload']).read_bytes()) != item['after']:
            raise SystemExit('Staged content changed')
    for item in records:
        Path(item['target']).write_bytes(Path(item['payload']).read_bytes())
    for item in records:
        if digest(Path(item['target']).read_bytes()) != item['after']:
            raise SystemExit('Post-write verification failed')
    report = {'time': datetime.now().isoformat(), 'verified_files': len(records),
              'targets': {key: str(value) for key, value in TARGETS.items()},
              'metadata_changed': False, 'runtime_e2e': 'NOT_TESTED'}
    (OUT / 'sync-result.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(report, ensure_ascii=False))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=['prepare', 'apply'])
    args = parser.parse_args()
    prepare() if args.action == 'prepare' else apply()
