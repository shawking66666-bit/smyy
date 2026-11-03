"""Prepare a local, reviewable rule update package without contacting any service."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import hashlib
import json
from difflib import unified_diff


def main():
    root = Path(__file__).resolve().parents[2]
    source = root / 'agent/数学建模解答助手'
    output = root / 'outputs/paper-acceptance-20261103'
    output.mkdir(parents=True, exist_ok=True)
    paths = ['AGENTS.md', 'subagents/论文生成智能体.md', 'subagents/质检智能体.md',
             'skills/mm-5-CUMCM论文模板/SKILL.md',
             'skills/mm-5-CUMCM论文模板/references/逐问写作与审核.md',
             'skills/mm-5-CUMCM论文模板/references/结构篇幅与图文编排.md',
             'skills/mm-5-CUMCM论文模板/references/来源与适用边界.md']
    manifest = []
    with ZipFile(output / 'S5-rule-update.zip', 'w', ZIP_DEFLATED) as archive:
        for relative in paths:
            content = (source / relative).read_bytes()
            manifest.append({'path': relative, 'bytes': len(content),
                             'sha256': hashlib.sha256(content).hexdigest()})
            archive.writestr('数学建模解答助手/' + relative, content)
    old = json.loads((root / 'outputs/p09-paper-consistency/verification.json').read_text(encoding='utf-8'))
    inputs = []
    for item in old['inputs']:
        p = Path(item['path'])
        actual = hashlib.sha256(p.read_bytes()).hexdigest() if p.is_file() else None
        inputs.append({'path': str(p), 'prior_sha256': item['sha256'],
                       'current_sha256': actual, 'matches_prior_audit': actual == item['sha256']})
    record = {'source_case_id': '20261030_E_7k2m9x',
              'source_session_id': 'main-11c2beb0-7584-40de-8cb0-7e1868523b4a',
              'definition_files': manifest, 'existing_local_inputs': inputs,
              'remote_state_changed': False, 'model_run_started': False,
              's4_evidence_verified': False,
              'note': 'Local SHA equality does not establish the remote run revision or S4 acceptance.'}
    (output / 'preflight.json').write_text(json.dumps(record, ensure_ascii=False, indent=2), encoding='utf-8')
    snapshot_root = root / '.artifacts/verify/paper-acceptance'
    readiness_path = snapshot_root / 'live-readiness.json'
    if readiness_path.is_file() and (snapshot_root / 'remote-definition/AGENTS.md').is_file():
        live = json.loads(readiness_path.read_text(encoding='utf-8'))
        statuses = {item['file']: item for item in live['ruleFiles']}
        changes, diffs = [], []
        with ZipFile(output / 'S5-targeted-update.zip', 'w', ZIP_DEFLATED) as update, ZipFile(output / 'S5-remote-backup.zip', 'w', ZIP_DEFLATED) as backup:
            for relative in paths:
                status = statuses[relative]['httpStatus']
                if status not in (200, 404):
                    raise RuntimeError('Unverified remote definition: ' + relative)
                old_path = snapshot_root / 'remote-definition' / relative
                old = old_path.read_text(encoding='utf-8').replace('\r\n', '\n') if status == 200 else ''
                new = (source / relative).read_text(encoding='utf-8').replace('\r\n', '\n')
                if relative == 'subagents/质检智能体.md':
                    old_s2 = next(line for line in old.splitlines() if line.startswith('- **S2**'))
                    new_s2 = next(line for line in new.splitlines() if line.startswith('- **S2**'))
                    new = new.replace(new_s2, old_s2)
                payload = output / 'payload' / relative
                payload.parent.mkdir(parents=True, exist_ok=True)
                payload.write_text(new, encoding='utf-8')
                update.writestr('数学建模解答助手/' + relative, new)
                if status == 200:
                    backup.writestr('数学建模解答助手/' + relative, old)
                changes.append({'path': relative, 'operation': 'update' if status == 200 else 'create',
                                'before_sha256_lf': hashlib.sha256(old.encode()).hexdigest() if old else None,
                                'after_sha256_lf': hashlib.sha256(new.encode()).hexdigest()})
                diffs.extend(unified_diff(old.splitlines(True), new.splitlines(True), fromfile='remote/' + relative if old else '/dev/null', tofile='proposed/' + relative))
        (output / 'S5-targeted-update.diff').write_text(''.join(diffs), encoding='utf-8')
        (output / 'sync-plan.json').write_text(json.dumps({'agent_id': live['agentId'], 'changes': changes,
                                                         'preserves_remote_s2_rule': True,
                                                         'applied': False}, ensure_ascii=False, indent=2), encoding='utf-8')
        (output / 'S5-remote-backup-manifest.json').write_text(json.dumps({'existing_files': [c['path'] for c in changes if c['operation'] == 'update'],
                                                                        'previously_absent': [c['path'] for c in changes if c['operation'] == 'create']}, ensure_ascii=False, indent=2), encoding='utf-8')
    with ZipFile(output / 'S5-rule-update.zip') as archive:
        for item in manifest:
            assert hashlib.sha256(archive.read('数学建模解答助手/' + item['path'])).hexdigest() == item['sha256']
    print(json.dumps({'package': str(output / 'S5-rule-update.zip'), 'definition_files': len(manifest),
                      'local_input_matches': sum(i['matches_prior_audit'] for i in inputs),
                      'local_inputs': len(inputs), 'remote_state_changed': False}, ensure_ascii=True))


if __name__ == '__main__':
    main()
