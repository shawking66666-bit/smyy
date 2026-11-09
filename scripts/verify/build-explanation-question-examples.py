"""Maintain P5 registry metadata, recipes and teaching fixtures at their source."""
import copy
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2] / 'agent/数学建模解答助手/skills/mm-2-Web动画实现规范/templates/explanation-v1'


def write(name, value):
    path = ROOT / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


KINDS = {
    'constraint': ('条件怎样限制方案', 'interval-constraint', 'scalar-interval', ['explain', 'compute'], ['interval-v1'], ['set-parameter'], ['model.x', 'model.lower_violation', 'model.upper_violation', 'state.step_number'], ['interval-status'], {'dimensions': 1}, ['多变量可行域', '优化求解器']),
    'compare': ('两种方案的差异来自哪里', 'paired-comparison', 'paired-scalars', ['explain'], [], ['select-object'], ['state.step_number'], [], {'metrics': 6, 'components_per_metric': 6}, ['异单位直接相减', '全局最优判定']),
    'process': ('同一对象怎样经过处理形成输出', 'state-transfer', 'entity-frames', ['explain'], [], ['seek'], ['state.step_number', 'state.time_index', 'model.frame_label'], [], {'nodes': 6, 'entities': 8, 'frames': 8}, ['未提供状态的算法推演', '真实轨迹replay']),
    'timeline': ('何时获得信息与调整决策', 'information-timing', 'decision-windows', ['explain'], [], ['seek'], ['state.step_number', 'state.time_index', 'model.time_label'], [], {'times': 12, 'events': 8, 'decisions': 8}, ['未来信息提前可见', '未声明的时间推进']),
    'evidence': ('结论与核验和局限', 'evidence-review', 'claims-and-checks', ['explain'], [], ['select-object'], ['state.step_number'], [], {'claims': 4, 'checks': 6}, ['缺结果伪造数值', '自动证明数学正确']),
}
registry = json.loads((ROOT / 'registry.json').read_text(encoding='utf-8'))
registry['registry_version'] = '1.2.0'
registry['templates'] = [entry for entry in registry['templates'] if entry['id'] not in {f'question-{k}' for k in KINDS}]
for entry in registry['templates']:
    if entry['id'] == 'question-parameter-effect':
        entry['delivery_scopes'] = ['scene-demo', 'full']
for kind, (purpose, key, shape, modes, computes, actions, bindings, feedback, limits, excluded) in KINDS.items():
    registry['templates'].append({
        'id': f'question-{kind}', 'version': '1.0.0', 'scope': 'question', 'status': 'local-prototype', 'render_available': True,
        'purpose': purpose, 'purposes': [key], 'data_shapes': [shape],
        'applicable': ['已审核分析的有限机制说明'], 'not_applicable': excluded,
        'required_inputs': ['context.task', 'context.selected_model_id', 'context.model_reason', 'context.mechanism', 'source_map', 'content', 'steps'],
        'display_models': [shape], 'modes': {mode: {'conditions': ['实际来源已注入，标明教学/结果状态'], 'limitations': excluded} for mode in modes},
        'compute_ids': computes, 'layouts': [kind], 'editable_fields': ['title', 'context', 'scenes[].content', 'scenes[].steps'],
        'limits': {**limits, 'scalar_absolute_max': 1000000000000}, 'content_schema': f'schemas/{kind}.schema.json',
        'examples': [f'examples/{domain}-{kind}.json' for domain in ('allocation', 'forecast')],
        'acceptance_cases': ['two-domains', 'field-rejection', 'keyboard-mobile', 'pending-results', 'full-question'],
        'actions': actions, 'state_bindings': bindings, 'feedback_rules': feedback,
        'state_schema': 'schemas/state.schema.json', 'data_bindings': [], 'delivery_scopes': ['scene-demo', 'full'],
    })
write('registry.json', registry)


def step(id, caption, focus, action=None, bindings=None, feedback=None):
    result = {'id': id, 'intent': 'explain' if action else 'explore', 'caption': caption,
              'explanation': '观察当前教学状态 正式结果及适用范围仍需实际运行核验', 'source_refs': ['analysis'], 'focus_ids': focus}
    if action:
        result['action'] = action
    if bindings:
        result['state_bindings'] = bindings
    if feedback:
        result['feedback_rule_id'] = feedback
    return result


for domain in ('allocation', 'forecast'):
    base = json.loads((ROOT / f'examples/{domain}-question.json').read_text(encoding='utf-8'))
    allocation = domain == 'allocation'
    label = '容量' if allocation else '预测偏差'
    unit = '单位'
    variable = copy.deepcopy(base['scenes'][0]['content']['variable'])
    variable.update(min=-2 if allocation else -5, max=12 if allocation else 5, initial=4 if allocation else 0, step=1)
    lower, upper = (2, 8) if allocation else (-2, 2)
    constraint = {'compute_id': 'interval-v1', 'variable': variable, 'lower': lower, 'upper': upper, 'source_refs': ['analysis']}
    metrics = [
        {'id': 'primary', 'label': '资源使用量' if allocation else '误差指标', 'left': 10 if allocation else 6, 'right': 8 if allocation else 4,
         'unit': unit, 'precision': 1, 'criterion': 'lower', 'source_refs': ['analysis'],
         'components': [{'label': '第一项变化', 'delta': -3, 'source_refs': ['analysis']}, {'label': '第二项变化', 'delta': 1, 'source_refs': ['analysis']}]},
        {'id': 'secondary', 'label': '服务量' if allocation else '偏差量', 'left': 4 if allocation else -2, 'right': 6 if allocation else 1,
         'unit': unit, 'precision': 1, 'criterion': 'higher' if allocation else 'neutral', 'source_refs': ['analysis']},
    ]
    compare = {'left_label': '方案甲' if allocation else '基准口径', 'right_label': '方案乙' if allocation else '调整口径', 'metrics': metrics}
    nodes = [{'id': id, 'label': text, 'source_refs': ['analysis']} for id, text in [('input', '输入对象' if allocation else '观测样本'), ('a', '处理分支甲'), ('b', '处理分支乙'), ('output', '汇总交付')]]
    entities = [{'id': f'item{i}', 'label': f'对象{i}' if allocation else f'样本{i}', 'source_refs': ['analysis']} for i in range(1, 4)]
    process = {'nodes': nodes, 'entities': entities, 'initial_index': 0, 'frames': [
        {'label': title, 'positions': [{'entity_id': e['id'], 'node_id': positions[i]} for i, e in enumerate(entities)], 'source_refs': ['analysis']}
        for title, positions in [('输入登记', ['input'] * 3), ('对象分流', ['a', 'b', 'a']), ('合并交付', ['output'] * 3)]
    ]}
    timeline = {'initial_index': 0, 'times': [{'value': offset, 'label': f'{8+offset:02}:00', 'source_refs': ['analysis']} for offset in ([0, 4, 8, 12] if allocation else [0, 3, 8, 12])],
                'events': [{'id': 'first', 'label': '初始需求已知' if allocation else '首批观测可见', 'reveal_index': 0, 'source_refs': ['analysis']}, {'id': 'update', 'label': '更新需求发布' if allocation else '新增观测到达', 'reveal_index': 2, 'source_refs': ['analysis']}],
                'decisions': [{'id': 'early', 'label': '首轮分配' if allocation else '首轮预测', 'start_index': 0, 'end_index': 1, 'source_refs': ['analysis']}, {'id': 'later', 'label': '后续调整', 'start_index': 2, 'end_index': 3, 'source_refs': ['analysis']}]}
    evidence = {'claims': [{'id': 'result', 'label': '该方案能否满足资源边界' if allocation else '调整是否改善误差仍待验证', 'status': 'pending', 'source_refs': ['analysis']}, {'id': 'scope', 'label': '机制说明只覆盖已声明条件', 'status': 'limited', 'source_refs': ['analysis']}],
                'checks': [{'label': '实际结果与同口径输入对账', 'status': 'pending', 'source_refs': ['analysis']}, {'label': '边界与单位一致性复核', 'status': 'pending', 'source_refs': ['analysis']}],
                'limitations': ['当前为教学合成数据 不能替代正式结果', '未执行求解或实际方案效果评价']}
    scenes = {
        'parameter-effect': copy.deepcopy(base['scenes'][0]),
        'constraint': {'mode': 'compute', 'content': constraint, 'steps': [
            step('inspect', '{{x}} 位于声明区间内吗', ['x', 'lower', 'upper'], bindings={'x': 'model.x'}, feedback='interval-status'),
            step('below', '当前下界违反量 {{amount}} 单位', ['lower'], {'type': 'set-parameter', 'parameter_id': 'x', 'value': variable['min']}, {'amount': 'model.lower_violation'}, 'interval-status'),
            step('above', '当前上界违反量 {{amount}} 单位', ['upper'], {'type': 'set-parameter', 'parameter_id': 'x', 'value': variable['max']}, {'amount': 'model.upper_violation'}, 'interval-status') ]},
        'compare': {'mode': 'explain', 'content': compare, 'steps': [step(m['id'], f"对照 {m['label']}", [m['id']], {'type': 'select-object', 'object_id': m['id']}) for m in metrics]},
        'process': {'mode': 'explain', 'content': process, 'steps': [step(f'frame{i}', '当前阶段 {{phase}}', [nodes[0 if i == 0 else -1]['id']], {'type': 'seek', 'time_index': i}, {'phase': 'model.frame_label'}) for i, f in enumerate(process['frames'])] + [step('inspect', '拖动阶段 追踪同一对象', ['output'])]},
        'timeline': {'mode': 'explain', 'content': timeline, 'steps': [step(f'time{i}', '当前时刻 {{time}} 的信息边界', ['first', 'early'], {'type': 'seek', 'time_index': i}, {'time': 'model.time_label'}) for i, t in enumerate(timeline['times'])] + [step('inspect', '换讲解拍不会偷偷推进数据时刻', ['later'])]},
        'evidence': {'mode': 'explain', 'content': evidence, 'steps': [step(c['id'], c['label'], [c['id']], {'type': 'select-object', 'object_id': c['id']}) for c in evidence['claims']]},
    }
    ref = f'examples/{domain}-question-family-analysis.md'
    source = ROOT / ref
    contents = {kind: scene['content'] for kind, scene in scenes.items()}
    source.write_text('# 小问模板教学分析\n\n## 机制说明\n所有数字均为教学合成 不代表正式运行结果\n\n' + json.dumps(contents, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    inputs = {'protocol': 'explanation-v1', 'schema_version': '1.0.0', 'documents': {ref: {'path': source.name, 'version': 'fixture-p5-1', 'sha256': hashlib.sha256(source.read_bytes()).hexdigest()}}}
    write(f'examples/{domain}-question-family-inputs.json', inputs)
    for kind, scene in scenes.items():
        scene.update(id=kind, template_id=f'question-{kind}', template_version='1.0.0')
        spec = copy.deepcopy(base)
        title = {'parameter-effect': '参数联动', 'constraint': '约束边界', 'compare': '同尺度对照', 'process': '对象处理过程', 'timeline': '信息与决策时间线', 'evidence': '证据与检验'}[kind]
        spec.update(title=f"{'资源分配' if allocation else '预测偏差'} · {title}", source_map={'analysis': {'document_ref': ref, 'version': 'fixture-p5-1', 'locator': '机制说明'}}, scenes=[scene])
        spec['context'].update(model_reason='沿用当前已审核教学模型 只解释此类任务的有限关系', mechanism={'constraint': '一个变量受上下界约束', 'compare': '同单位差异为右值减左值', 'process': '稳定实体从输入分流再汇总', 'timeline': '信息按发布时间揭示 决策按执行窗口冻结', 'evidence': '待验证问题与来源和检验逐项关联'}.get(kind, base['context']['mechanism']), deliverables=['机制讲解与当前配置'], verification=['实际结果待运行后核对单位与边界'])
        spec['context']['task'] = {'parameter-effect': base['context']['task'], 'constraint': f'判断{label}是否满足声明边界并观察违反量', 'compare': '对齐两个方案的指标口径并解释差异来源', 'process': '跟踪同一批对象的输入 分流与汇总', 'timeline': '区分当前已知信息与仍可调整的决策', 'evidence': '明确哪些问题仍待验证以及怎样核对结果'}[kind]
        write(f'examples/{domain}-{kind}.json', spec)
    for name, kinds in [('bounded', ['constraint', 'evidence']), ('comparison', ['compare', 'evidence']), ('flow-time', ['process', 'timeline', 'evidence']), ('parameter', ['parameter-effect', 'evidence'])]:
        spec = json.loads((ROOT / f'examples/{domain}-{kinds[0]}.json').read_text(encoding='utf-8'))
        spec.update(delivery='full', title=f"{'资源分配' if allocation else '预测偏差'} · 小问完整讲解", scenes=[copy.deepcopy(scenes[k]) for k in kinds])
        if name == 'flow-time':
            spec['context'].update(task='解释对象处理过程 信息时序与结果核验方式', mechanism='稳定对象在节点之间迁移 信息随时刻揭示 决策按窗口冻结')
        write(f'examples/{domain}-question-{name}-full.json', spec)

for name, kinds in [('bounded', ['constraint', 'evidence']), ('comparison', ['compare', 'evidence']), ('flow-time', ['process', 'timeline', 'evidence']), ('parameter', ['parameter-effect', 'evidence'])]:
    write(f'recipes/question/{name}.json', {'protocol': 'explanation-v1', 'delivery': 'full', 'scope': 'question', 'template_ids': [f'question-{k}' for k in kinds], 'required_context': ['task', 'selected_model_id', 'model_reason', 'mechanism', 'deliverables', 'verification'], 'notice': '按当前审核分析填写每幕内容和来源 不自动改选模型或补造结果'})
print('P5 catalog, four recipes and two teaching fixture families generated')
