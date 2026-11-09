"""Build P4 catalog entries and teaching fixtures; no solver or network calls."""
import copy
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2] / 'agent/数学建模解答助手/skills/mm-2-Web动画实现规范/templates/explanation-v1'


def write(name, value):
    (ROOT / name).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


registry = json.loads((ROOT / 'registry.json').read_text(encoding='utf-8'))
if registry['registry_version'] == '1.0.0':
    registry['registry_version'] = '1.1.0'
registry['templates'] = [entry for entry in registry['templates'] if entry['id'] not in ('global-question-map', 'global-route')]
registry['templates'][0]['delivery_scopes'] = ['scene-demo', 'full']
for template_id, purpose, shape, schema, title, required in [
    ('global-question-map', 'question-dependencies', 'question-dag', 'question-map', '问题任务与实际依赖', ['context.question_map', 'content.question_ids']),
    ('global-route', 'analysis-route', 'three-stage-route', 'route', '输入到分析与验证的路线', ['context.direction', 'content.stages']),
]:
    registry['templates'].append({
        'id': template_id, 'version': '1.0.0', 'scope': 'global', 'status': 'local-prototype', 'render_available': True,
        'purpose': title, 'purposes': [purpose], 'data_shapes': [shape],
        'applicable': ['已审核分析的全局介绍'], 'not_applicable': ['求解或推导小问', '隐式按题号构造依赖'],
        'required_inputs': ['context', 'source_map', 'steps'] + required,
        'display_models': ['已审核任务及方向 不进行重算'],
        'modes': {'explain': {'conditions': ['实际分析与来源已提供'], 'limitations': ['不产生新求解结果']}},
        'compute_ids': [], 'layouts': [schema], 'editable_fields': ['title', 'context', 'scenes[].content', 'scenes[].steps'],
        'limits': {'questions': 8, 'dependency_edges': 12} if template_id == 'global-question-map' else {'stages': 3, 'items_per_stage': 4},
        'content_schema': f'schemas/{schema}.schema.json',
        'examples': [f'examples/{domain}-{schema}.json' for domain in ('allocation', 'forecast')],
        'acceptance_cases': ['two-domains', 'full-global', 'missing-source', 'keyboard-mobile'],
        'actions': ['select-object'], 'state_bindings': ['state.step_number'], 'feedback_rules': [],
        'state_schema': 'schemas/state.schema.json', 'data_bindings': [], 'delivery_scopes': ['scene-demo', 'full'],
    })
write('registry.json', registry)

for domain in ('allocation', 'forecast'):
    original = json.loads((ROOT / f'examples/{domain}-global.json').read_text(encoding='utf-8'))
    if domain == 'allocation':
        questions = [
            {'question_id': 'q03', 'task': '合并两条评估分支并列出验证边界', 'depends_on': ['q01', 'q02'], 'conditions': '使用两条分支的教学分析', 'deliverables': ['验证清单与局限']},
            {'question_id': 'q01', 'task': '解释容量如何影响教学服务量', 'depends_on': [], 'conditions': '容量作为独立输入', 'deliverables': ['容量机制讲解']},
            {'question_id': 'q02', 'task': '说明需求与资源的约束关系', 'depends_on': [], 'conditions': '需求分支独立评估', 'deliverables': ['约束口径说明']},
        ]
        direction = '先分别解释容量机制与需求条件 再核对共同验证边界'
    else:
        questions = [
            {'question_id': 'q01', 'task': '识别教学预测误差口径', 'depends_on': [], 'conditions': '先明确预测与观测的含义', 'deliverables': ['误差口径表']},
            {'question_id': 'q02', 'task': '解释偏差如何影响误差指标', 'depends_on': ['q01'], 'conditions': '在已明确的误差口径上继续', 'deliverables': ['偏差影响与验证计划']},
        ]
        direction = '先明确误差口径 再解释偏差与误差指标的关系 最后验证适用范围'
    for q in questions:
        q['source_refs'] = ['questions']
    text = (ROOT / f'examples/{domain}-analysis.md').read_text(encoding='utf-8')
    text += '\n## 问题地图\n' + '\n'.join(f"{q['question_id']} {q['task']} 条件 {q['conditions']} 交付 {' '.join(q['deliverables'])} 依赖 {','.join(q['depends_on']) or '无'}" for q in questions)
    text += '\n## 分析路线\n' + direction + '\n输入来自教学分析 所选方向仅解释已审核机制 其他候选方向仍待审核 正式结果仍待运行\n'
    source = ROOT / f'examples/{domain}-overview-analysis.md'
    source.write_text(text, encoding='utf-8')
    ref = f'examples/{domain}-overview-analysis.md'
    spec = copy.deepcopy(original)
    spec['delivery'] = 'full'
    spec['title'] += ' 全局分析'
    spec['source_map'] = {name: {'document_ref': ref, 'version': 'fixture-p4-1', 'locator': heading} for name, heading in [('analysis', '机制说明'), ('questions', '问题地图'), ('route', '分析路线')]}
    spec['context'].update(objects=[o['id'] for o in spec['scenes'][0]['content']['objects']], question_map=questions, direction=direction)
    mapping = {'id': 'questions', 'template_id': 'global-question-map', 'template_version': '1.0.0', 'mode': 'explain',
               'content': {'question_ids': [q['question_id'] for q in questions]},
               'steps': [{'id': q['question_id'], 'intent': 'explain', 'caption': q['task'], 'explanation': q['conditions'], 'source_refs': ['questions'], 'focus_ids': [q['question_id']]} for q in sorted(questions, key=lambda q: len(q['depends_on']))]}
    stages = [
        {'id': 'inputs', 'kind': 'inputs', 'label': '输入材料', 'description': '识别当前教学分析和输入口径', 'items': [{'label': '教学分析与变量定义', 'status': 'input', 'source_refs': ['analysis']}]},
        {'id': 'approach', 'kind': 'approach', 'label': '分析方向', 'description': direction, 'items': [{'label': '已审核机制说明', 'status': 'selected', 'source_refs': ['route']}, {'label': '其他方向待审核', 'status': 'candidate', 'source_refs': ['route']}]},
        {'id': 'verification', 'kind': 'verification', 'label': '验证与交付', 'description': '核对来源和适用范围 正式结果仍待运行', 'items': [{'label': '结果验证与正式交付', 'status': 'pending', 'source_refs': ['route']}]},
    ]
    for stage in stages:
        stage['source_refs'] = ['route']
    route = {'id': 'route', 'template_id': 'global-route', 'template_version': '1.0.0', 'mode': 'explain', 'content': {'stages': stages},
             'steps': [{'id': stage['id'], 'intent': 'explain', 'caption': stage['label'], 'explanation': stage['description'], 'source_refs': ['route'], 'focus_ids': [stage['id']]} for stage in stages]}
    spec['scenes'].extend([mapping, route])
    write(f'examples/{domain}-global-full.json', spec)
    for scene, suffix in [(mapping, 'question-map'), (route, 'route')]:
        demo = copy.deepcopy(spec)
        demo.update(delivery='scene-demo', scenes=[scene])
        write(f'examples/{domain}-{suffix}.json', demo)
    write(f'examples/{domain}-overview-inputs.json', {'protocol': 'explanation-v1', 'schema_version': '1.0.0', 'documents': {
        ref: {'path': source.name, 'version': 'fixture-p4-1', 'sha256': hashlib.sha256(source.read_bytes()).hexdigest()}}})
print('P4 catalog and two teaching fixture families generated')
