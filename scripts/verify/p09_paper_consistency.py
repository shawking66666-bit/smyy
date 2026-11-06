"""Read original inputs and run the existing q02 implementation without writing its result files."""
from __future__ import annotations
import ast
from pathlib import Path
import hashlib
import json
import sys
from types import ModuleType

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[2]
SOURCE = Path('E:/调查演易/outputs/20261029_E题_跑结果')
OUT = ROOT / 'outputs/p09-paper-consistency'
LABELS = ['黄金词', '重点词', '潜力词', '问题词', '无效词']


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    sys.path.insert(0, str(SOURCE / 'src'))
    from common.io_data import load_attach1
    metrics = load_source_functions(SOURCE / 'src/common/metrics.py',
                                    ['_wraplike', 'safe_div', 'unit_efficiency'], {'np': np, 'pd': pd})
    q02 = load_source_functions(SOURCE / '问题二代码.py', ['classify', 'build_result2'],
                                {'np': np, 'pd': pd, 'metrics': metrics, 'Q02_QUANTILE_SCOPE': 'valid', 'LABELS': LABELS,
                                 'RESULT2_COLUMNS': ['方案ID', '推广单元', '序号', *LABELS]})
    attachment = Path('E:/调查演易/2026全国数模/E题/附件1.xlsx')
    loaded = load_attach1(str(attachment))
    data = loaded['sheet3']
    classified = q02.classify(data, 0.60, 'valid')
    details = pd.read_csv(SOURCE / 'out/q02_keyword_labels.csv')
    result2 = pd.read_excel(SOURCE / 'out/result2.xlsx', engine='openpyxl')
    keys = ['方案ID', '推广单元ID', '关键词']
    left = classified.set_index(keys)['类别'].sort_index()
    right = details.set_index(keys)['类别'].sort_index()
    assert left.index.is_unique and right.index.is_unique
    assert left.equals(right), 'per-key classification mismatch'
    rebuilt = q02.build_result2(classified)
    members = lambda cell: [] if str(cell) == '无' else sorted(str(cell).split('、'))
    unit_keys = ['方案ID', '推广单元']
    actual = result2.set_index(unit_keys)
    expected = rebuilt.set_index(unit_keys)
    assert actual.index.is_unique and expected.index.is_unique
    assert set(actual.index) == set(expected.index)
    for unit in expected.index:
        for label in LABELS:
            assert members(actual.loc[unit, label]) == members(expected.loc[unit, label]), (unit, label)
    joint = []
    fixed = []
    efficiency = classified['效益']
    benefit_cut = classified.attrs['eff_cut']
    previous_low = set()
    invalid = classified['无效词']
    for quantile in [0.4, 0.5, 0.6, 0.75]:
        current = q02.classify(data, quantile, 'valid')
        joint.append({'quantile': quantile, 'cost_cut': current.attrs['cost_cut'],
                      'benefit_cut': current.attrs['eff_cut'], **current['类别'].value_counts().to_dict()})
        low_cost = (~invalid) & (classified['消费额'] < current.attrs['cost_cut'])
        low_set = set(classified.index[low_cost])
        assert previous_low <= low_set, 'cost-only low-cost set must not shrink'
        previous_low = low_set
        high_benefit = efficiency >= benefit_cut
        masks = {'黄金词': low_cost & high_benefit, '重点词': (~invalid) & (~low_cost) & high_benefit,
                 '潜力词': low_cost & (~high_benefit), '问题词': (~invalid) & (~low_cost) & (~high_benefit), '无效词': invalid}
        fixed.append({'cost_quantile': quantile, 'benefit_quantile': 0.6,
                      'cost_cut': current.attrs['cost_cut'], 'benefit_cut': benefit_cut,
                      **{label: int(mask.sum()) for label, mask in masks.items()}})
    for before, after in zip(fixed, fixed[1:]):
        assert all(after[k] >= before[k] for k in ['黄金词', '潜力词'])
        assert all(after[k] <= before[k] for k in ['重点词', '问题词'])
    assert all(sum(row[k] for k in LABELS) == len(data) for row in joint + fixed)
    assert all(row['无效词'] == int(invalid.sum()) for row in joint + fixed)
    records = []
    for label in LABELS:
        selected = classified.loc[classified['类别'] == label]
        spend = float(selected['消费额'].sum())
        records.append({'类别': label, '词数': len(selected), '消费额': spend,
                        '消费占比': spend / float(classified['消费额'].sum())})
    inputs = [attachment, SOURCE / '问题二代码.py', SOURCE / 'src/common/io_data.py',
              SOURCE / 'src/common/metrics.py', SOURCE / 'out/q02_keyword_labels.csv',
              SOURCE / 'out/q02_summary.json', SOURCE / 'out/q02_threshold_sensitivity.csv', SOURCE / 'out/result2.xlsx',
              Path('C:/Users/ASUS/Downloads/论文初稿.md'), Path('C:/Users/ASUS/Downloads/问题二代码.py'),
              ROOT / '.artifacts/verify/task-investigation-20261102/backfill_list_v1.0.preview.md']
    audit = {'rows': len(data), 'valid_rows': int((~invalid).sum()), 'units': len(result2),
             'per_keyword_match': True, 'per_unit_members_match': True,
             'quantile_scope': 'valid', 'base_quantile': 0.6,
             'cost_cut': classified.attrs['cost_cut'], 'benefit_cut': benefit_cut,
             'sheet1_spend': float(loaded['sheet1']['消费额'].sum()),
             'sheet3_spend': float(data['消费额'].sum()),
             'baseline': records, 'joint_axis_sensitivity': joint, 'cost_only_sensitivity': fixed,
             'legacy_selftest_source_available': False, 'remote_revision_verified': False,
             'inputs': [{'path': str(p), 'sha256': hashlib.sha256(p.read_bytes()).hexdigest()} for p in inputs]}
    (OUT / 'verification.json').write_text(json.dumps(audit, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps({k: audit[k] for k in ['rows', 'valid_rows', 'units', 'cost_cut', 'benefit_cut', 'baseline', 'joint_axis_sensitivity']}, ensure_ascii=False, indent=2))


def load_source_functions(path, names, namespace):
    # 执行原函数 AST，不复制分类实现；不加载问题二未使用的 SciPy 检验依赖或写文件入口。
    tree = ast.parse(path.read_text(encoding='utf-8-sig'), filename=str(path))
    definitions = [node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name in names]
    assert {node.name for node in definitions} == set(names)
    module = ModuleType(path.stem)
    module.__dict__.update(namespace)
    exec(compile(ast.Module(body=definitions, type_ignores=[]), str(path), 'exec'), module.__dict__)
    return module


if __name__ == '__main__':
    main()
