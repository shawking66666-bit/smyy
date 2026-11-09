export function computeModel(content, x) {
  const { a, b, c = 0 } = content.coefficients;
  return { x, y: content.compute_id === 'linear-v1' ? a * x + b : a * x * x + b * x + c };
}

export function constraintState(content, x) {
  return { x, lower_violation: Math.max(0, content.lower - x), upper_violation: Math.max(0, x - content.upper), feasible: x >= content.lower && x <= content.upper };
}

export function compareState(metric) {
  const delta = metric.right - metric.left;
  return { ...metric, delta, preferred: delta === 0 || metric.criterion === 'neutral' ? 'neutral' : (delta > 0) === (metric.criterion === 'higher') ? 'right' : 'left' };
}

export function timelineState(content, index) {
  return { time: content.times[index], events: content.events.map(event => ({ ...event, revealed: event.reveal_index <= index })),
    decisions: content.decisions.map(decision => ({ ...decision, status: index > decision.end_index ? 'executed' : index < decision.start_index ? 'future' : 'adjustable' })) };
}

export function questionLayers(questions, ids) {
  const pending = new Set(ids), layers = [], placed = new Set();
  while (pending.size) {
    const layer = questions.filter(q => pending.has(q.question_id) && q.depends_on.every(id => placed.has(id))).map(q => q.question_id);
    layers.push(layer);
    layer.forEach(id => { pending.delete(id); placed.add(id); });
  }
  return layers;
}

export function createPlayer(spec, onChange = () => {}) {
  let sceneIndex = 0;
  let stepIndex = 0;
  let playing = false;
  let focus = [];
  const parameters = spec.scenes.map(s => s.content.variable ? { x: s.content.variable.initial } : {});
  const timeIndices = spec.scenes.map(s => s.content.initial_index ?? 0);

  function applyStep() {
    const step = spec.scenes[sceneIndex].steps[stepIndex];
    focus = [...step.focus_ids];
    if (step.action?.type === 'set-parameter') parameters[sceneIndex].x = step.action.value;
    if (step.action?.type === 'select-object') focus = [step.action.object_id];
    if (step.action?.type === 'seek') timeIndices[sceneIndex] = step.action.time_index;
  }
  function snapshot() {
    const scene = spec.scenes[sceneIndex];
    return { protocol: spec.protocol, schema_version: spec.schema_version,
      scene_id: scene.id, step_id: scene.steps[stepIndex].id, time_index: timeIndices[sceneIndex],
      parameters: { ...parameters[sceneIndex] }, focus_ids: [...focus], playing };
  }
  function view() {
    const scene = spec.scenes[sceneIndex];
    const step = scene.steps[stepIndex];
    const isParameter = scene.template_id === 'question-parameter-effect';
    const kind = scene.template_id, content = scene.content, timeIndex = timeIndices[sceneIndex];
    const model = isParameter ? computeModel(content, parameters[sceneIndex].x)
      : kind === 'question-constraint' ? constraintState(content, parameters[sceneIndex].x)
      : kind === 'question-compare' ? compareState(content.metrics.find(m => focus.includes(m.id)) || content.metrics[0])
      : kind === 'question-process' ? content.frames[timeIndex]
      : kind === 'question-timeline' ? timelineState(content, timeIndex) : {};
    const values = { 'model.x': model.x, 'model.y': model.y, 'model.lower_violation': model.lower_violation, 'model.upper_violation': model.upper_violation, 'model.frame_label': model.label, 'model.time_label': model.time?.label, 'state.step_number': stepIndex + 1, 'state.time_index': timeIndex };
    const format = (binding) => {
      if (binding === 'model.x') return values[binding].toFixed(scene.content.variable.precision);
      if (binding === 'model.y') return values[binding].toFixed(scene.content.output.precision);
      if (binding === 'model.lower_violation' || binding === 'model.upper_violation') return values[binding].toFixed(content.variable.precision);
      return String(values[binding]);
    };
    const interpolate = text => text.replace(/\{\{(.*?)\}\}/g, (_, alias) => format(step.state_bindings[alias]));
    let feedback = '';
    if (step.feedback_rule_id === 'parameter-sign') {
      const sign = model.y > 0 ? '大于零' : model.y < 0 ? '小于零' : '等于零';
      feedback = `当前${scene.content.output.label}${sign} ${format('model.y')} ${scene.content.output.unit} 此读数仅反映当前公式关系`;
    }
    if (step.feedback_rule_id === 'interval-status') feedback = model.feasible ? '当前值满足所声明的闭区间 这不代表其他约束已满足' : `下界违反量 ${format('model.lower_violation')} 上界违反量 ${format('model.upper_violation')} ${content.variable.unit}`;
    if (kind === 'question-compare') feedback = model.preferred === 'neutral' ? '当前指标不作优劣判断' : `仅按当前指标标准 ${model.preferred === 'right' ? content.right_label : content.left_label}占优 不代表方案整体更好`;
    return { sceneIndex, stepIndex, scene, step, model, state: snapshot(),
      caption: interpolate(step.caption), explanation: interpolate(step.explanation), feedback };
  }
  const emit = () => onChange(view());
  const player = {
    view, snapshot,
    play() { playing = true; emit(); },
    pause() { playing = false; emit(); },
    next() {
      if (stepIndex < spec.scenes[sceneIndex].steps.length - 1) {
        stepIndex++; applyStep();
      } else if (sceneIndex < spec.scenes.length - 1) {
        sceneIndex++; stepIndex = 0; applyStep();
      } else playing = false;
      emit();
    },
    previous() {
      playing = false;
      if (stepIndex > 0) stepIndex--;
      else if (sceneIndex > 0) { sceneIndex--; stepIndex = spec.scenes[sceneIndex].steps.length - 1; }
      applyStep(); emit();
    },
    jump(index) {
      if (!Number.isInteger(index) || index < 0 || index >= spec.scenes[sceneIndex].steps.length) return;
      playing = false; stepIndex = index; applyStep(); emit();
    },
    scene(index) {
      if (!Number.isInteger(index) || index < 0 || index >= spec.scenes.length) return;
      playing = false; sceneIndex = index; stepIndex = 0; applyStep(); emit();
    },
    explore(x) {
      const scene = spec.scenes[sceneIndex];
      if (scene.mode !== 'compute' || !Number.isFinite(x) || x < scene.content.variable.min || x > scene.content.variable.max) return;
      playing = false; parameters[sceneIndex].x = x; emit();
    },
    seek(index) {
      const content = spec.scenes[sceneIndex].content, sequence = content.frames || content.times;
      if (!sequence || !Number.isInteger(index) || index < 0 || index >= sequence.length) return;
      playing = false; timeIndices[sceneIndex] = index; emit();
    },
    select(id) {
      const content = spec.scenes[sceneIndex].content;
      const ids = content.objects?.map(obj => obj.id) || content.question_ids || content.stages?.map(s => s.id) || content.metrics?.map(m => m.id) || content.claims?.map(c => c.id) || [];
      if (!ids.includes(id)) return;
      if (content.question_ids || content.stages || content.metrics || content.claims) {
        const index = spec.scenes[sceneIndex].steps.findIndex(step => step.focus_ids.includes(id));
        if (index >= 0) stepIndex = index;
      }
      playing = false; focus = [id]; emit();
    },
    reset() {
      playing = false;
      parameters.forEach((p, i) => { if ('x' in p) p.x = spec.scenes[i].content.variable.initial; });
      timeIndices.forEach((_, i) => { timeIndices[i] = spec.scenes[i].content.initial_index ?? 0; });
      sceneIndex = 0; stepIndex = 0; applyStep(); emit();
    },
  };
  applyStep();
  return player;
}

function mountExplanation(spec) {
  const root = document.querySelector('#app');
  const make = (tag, text = '', cls = '') => {
    const el = document.createElement(tag); el.textContent = text; el.className = cls; return el;
  };
  const button = (text, label, handler) => {
    const el = make('button', text); el.type = 'button'; el.setAttribute('aria-label', label); el.onclick = handler; return el;
  };
  const header = make('header');
  header.append(make('p', spec.delivery === 'full' ? `交互讲解 / ${spec.scope === 'global' ? '全局分析' : '小问讲解'}` : '交互讲解 / 单幕能力示例', 'eyebrow'), make('h1', spec.title));
  header.append(make('p', spec.scope === 'global' ? spec.context.objective : spec.context.task, 'task'));
  const status = spec.data_status === 'synthetic' ? '教学合成数据 · 正式结果待运行' : spec.result_status === 'verified' ? '引用已核验结果 · 交付仍需独立验收' : '输入事实 · 正式结果待运行';
  header.append(make('p', status, 'status'));
  if (spec.scope === 'question') {
    const intro = make('details', '', 'question-context'); intro.open = true;
    intro.append(make('summary', '为什么采用当前模型'), make('p', spec.context.model_reason), make('p', spec.context.mechanism), make('p', `当前模型 ${spec.context.selected_model_id}`, 'status'));
    if (spec.delivery === 'full') intro.append(make('p', `交付 ${spec.context.deliverables.join(' / ')}`), make('p', `检验 ${spec.context.verification.join(' / ')}`));
    header.append(intro);
  }
  const sceneNav = make('nav', '', 'scenes'); sceneNav.setAttribute('aria-label', '讲解幕');
  const stage = make('section', '', 'stage'); stage.setAttribute('aria-label', '当前主视觉');
  const narration = make('section', '', 'narration');
  const caption = make('h2'); const explanation = make('p'); const feedback = make('p', '', 'feedback');
  narration.setAttribute('aria-live', 'polite'); narration.append(caption, explanation, feedback);
  const sources = make('details', '', 'sources'); sources.append(make('summary', '展开依据与来源'));
  const sourceBody = make('div'); sources.append(sourceBody);
  const controls = make('nav', '', 'controls'); controls.setAttribute('aria-label', '讲解播放');
  let stageScene = null;
  let updateStage = () => {};
  let player;
  let timer = 0;
  const play = button('播放讲解', '播放或暂停讲解', () => player.snapshot().playing ? player.pause() : player.play());
  const previous = button('上一拍', '回看上一拍', () => player.previous());
  const next = button('下一拍', '跳到下一拍', () => { player.pause(); player.next(); });
  const reset = button('复位', '回到讲解示例并重置参数', () => player.reset());
  const exportButton = button('导出状态', '下载当前播放器状态', () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(player.snapshot(), null, 2)], { type: 'application/json' }));
    const link = make('a'); link.href = url; link.download = 'explanation-state.json'; link.click(); URL.revokeObjectURL(url);
  });
  const progress = make('span', '', 'progress');
  controls.append(previous, play, next, reset, exportButton, progress);
  root.append(header, sceneNav, stage, narration, sources, controls);

  function drawGraph(scene) {
    const isMap = scene.template_id === 'global-question-map';
    const questions = isMap ? spec.context.question_map.filter(q => scene.content.question_ids.includes(q.question_id)) : [];
    const nodes = isMap ? questions.map(q => ({ id: q.question_id, label: q.question_id, description: q.task })) : scene.content.objects;
    const relations = isMap ? questions.flatMap(q => q.depends_on.map(id => ({ from: id, to: q.question_id, label: '依赖' }))) : scene.content.relations;
    const diagram = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    diagram.classList.add('panorama'); if (isMap) diagram.classList.add('question-map');
    diagram.setAttribute('role', 'group'); diagram.setAttribute('aria-label', isMap ? '问题任务与依赖地图' : '对象关系全景');
    const mobile = matchMedia('(max-width: 420px)');
    let graphHeight = 390;
    const positionsForViewport = () => {
      if (isMap) {
        const columns = mobile.matches ? 2 : 3, width = mobile.matches ? 380 : 760;
        let top = 65; const result = {};
        questionLayers(questions, scene.content.question_ids).forEach(layer => {
          layer.forEach((id, i) => { result[id] = { x: width * ((i % columns) + .5) / Math.min(columns, layer.length), y: top + Math.floor(i / columns) * 90 }; });
          top += Math.ceil(layer.length / columns) * 90 + 50;
        });
        graphHeight = Math.max(180, top - 75); return result;
      }
      return Object.fromEntries(nodes.map((obj, i, all) => {
      const angle = -Math.PI / 2 + i * 2 * Math.PI / all.length;
      return [obj.id, mobile.matches ? { x: 190 + 120 * Math.cos(angle), y: 240 + 160 * Math.sin(angle) } : { x: 380 + 250 * Math.cos(angle), y: 195 + 125 * Math.sin(angle) }];
      }));
    };
    let positions = positionsForViewport();
    const svg = (tag, attrs, parent = diagram) => {
      const el = document.createElementNS(diagram.namespaceURI, tag);
      Object.entries(attrs).forEach(([key, value]) => el.setAttribute(key, value)); parent.append(el); return el;
    };
    const defs = svg('defs', {}); const marker = svg('marker', { id: 'arrow', viewBox: '0 0 10 10', refX: 10, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' }, defs);
    svg('path', { d: 'M0 0L10 5L0 10Z', fill: '#9aafd0' }, marker);
    const edges = relations.map(() => svg('line', { class: 'relation-line', 'marker-end': 'url(#arrow)' }));
    const description = make('p', '', 'object-note');
    const objects = nodes.map(obj => {
      const position = positions[obj.id];
      const card = svg('g', { transform: `translate(${position.x},${position.y})`, role: 'button', tabindex: 0, 'aria-label': `查看${obj.label}`, class: 'object-node' });
      card.onclick = () => player.select(obj.id);
      card.onkeydown = event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); player.select(obj.id); } };
      svg('rect', { x: -65, y: -29, width: 130, height: 58, rx: 14 }, card);
      const label = svg('text', { 'text-anchor': 'middle' }, card);
      const chunks = Array.from(obj.label).join('').match(/.{1,8}/gu) || [];
      chunks.forEach((chunk, i) => { const span = svg('tspan', { x: 0, y: chunks.length > 1 ? -3 + i * 20 : 6 }, label); span.textContent = chunk; });
      card.dataset.objectId = obj.id; return card;
    });
    function arrange() {
      positions = positionsForViewport(); diagram.setAttribute('viewBox', isMap ? `0 0 ${mobile.matches ? 380 : 760} ${graphHeight}` : mobile.matches ? '0 0 380 480' : '0 0 760 390');
      objects.forEach(card => { const p = positions[card.dataset.objectId]; card.removeAttribute('transform'); card.style.transform = `translate(${p.x}px,${p.y}px)`; });
      edges.forEach((edge, i) => {
        const rel = relations[i], from = positions[rel.from], to = positions[rel.to];
        const dx = to.x - from.x, dy = to.y - from.y, length = Math.hypot(dx, dy) || 1;
        Object.entries({ x1: from.x + dx / length * 52, y1: from.y + dy / length * 30, x2: to.x - dx / length * 66, y2: to.y - dy / length * 40 }).forEach(([key, value]) => edge.setAttribute(key, value));
      });
    }
    arrange(); mobile.addEventListener('change', arrange);
    addEventListener('pagehide', () => mobile.removeEventListener('change', arrange), { once: true });
    const labels = Object.fromEntries(nodes.map(obj => [obj.id, obj.label]));
    const relationList = make('ul', '', 'relations');
    relations.forEach(rel => relationList.append(make('li', `${labels[rel.from]} → ${labels[rel.to]}  ${rel.label}`)));
    stage.append(diagram, description, relationList);
    const detail = make('section', '', 'question-detail'), task = make('h3'), conditions = make('p'), deliverables = make('ul');
    const entry = make('a', '进入小问讲解', 'question-entry'), pending = make('p', '该问讲解尚未提供', 'status');
    if (isMap) { detail.setAttribute('aria-live', 'polite'); detail.append(task, conditions, deliverables, entry, pending); stage.append(detail); }
    updateStage = view => {
      objects.forEach(card => { const active = view.state.focus_ids.includes(card.dataset.objectId); card.classList.toggle('active', active); card.setAttribute('aria-pressed', String(active)); });
      edges.forEach((edge, i) => edge.classList.toggle('active', view.state.focus_ids.includes(relations[i].from) || view.state.focus_ids.includes(relations[i].to)));
      description.textContent = nodes.filter(obj => view.state.focus_ids.includes(obj.id)).map(obj => obj.description).join('  ');
      if (isMap) {
        const question = questions.find(q => view.state.focus_ids.includes(q.question_id)) || questions[0];
        task.textContent = `${question.question_id}  ${question.task}`;
        conditions.textContent = `条件增量  ${question.conditions}`;
        deliverables.replaceChildren(...question.deliverables.map(text => make('li', text)));
        entry.hidden = !question.entry_file; pending.hidden = !!question.entry_file;
        if (question.entry_file) entry.href = question.entry_file; else entry.removeAttribute('href');
      }
    };
  }

  function drawRoute(scene) {
    const layout = make('div', '', 'route-layout');
    const track = make('div', '', 'route-track'), carrier = make('span', '', 'route-carrier'); track.append(carrier);
    track.setAttribute('aria-hidden', 'true');
    const stages = scene.content.stages;
    const statuses = { input: '输入', candidate: '候选', selected: '已选', pending: '待验证', verified: '已验证' };
    const cards = stages.map((item, i) => {
      const card = button(item.label, `查看${item.label}`, () => player.select(item.id)); card.classList.add('route-node');
      const description = make('p', item.description); card.append(description);
      item.items.forEach(part => { const row = make('span', '', 'route-item'); row.append(make('small', statuses[part.status], `evidence ${part.status}`), make('span', part.label)); card.append(row); });
      card.dataset.stageId = item.id; layout.append(card); return card;
    });
    stage.append(track, layout);
    updateStage = view => {
      const index = Math.max(0, stages.findIndex(s => view.state.focus_ids.includes(s.id)));
      cards.forEach((card, i) => { card.classList.toggle('active', i === index); card.setAttribute('aria-pressed', String(i === index)); });
      carrier.style.left = `${(index + .5) * 100 / stages.length}%`;
      track.style.setProperty('--route-progress', `${(index + .5) * 100 / stages.length}%`);
    };
  }

  function drawParameter(scene) {
    const content = scene.content;
    const layout = make('div', '', 'parameter-layout');
    const formula = make('div', '', 'formula'); formula.dataset.focusId = 'formula';
    const equation = make('h2');
    const term = text => { const span = make('span', text, 'formula-term'); span.dataset.focusId = 'x'; return span; };
    if (content.compute_id === 'linear-v1') equation.append('y = a × ', term('x'), ' + b');
    else equation.append('y = a × ', term('x²'), ' + b × ', term('x'), ' + c');
    formula.append(make('p', '变量关系', 'eyebrow'), equation);
    formula.append(make('p', Object.entries(content.coefficients).map(([key, value]) => `${key} = ${value}`).join('  ')));
    const reading = make('output', '', 'reading'); reading.dataset.focusId = 'y'; formula.append(reading);
    const graph = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); graph.setAttribute('viewBox', '0 0 600 320'); graph.setAttribute('role', 'img'); graph.setAttribute('aria-label', `${content.variable.label}与${content.output.label}的关系曲线`);
    const svg = (tag, attrs) => {
      const el = document.createElementNS(graph.namespaceURI, tag);
      Object.entries(attrs).forEach(([key, value]) => el.setAttribute(key, value)); graph.append(el); return el;
    };
    const variable = content.variable;
    const samples = Array.from({ length: 61 }, (_, i) => computeModel(content, variable.min + (variable.max - variable.min) * i / 60));
    const ys = samples.map(p => p.y); const low = Math.min(...ys); const high = Math.max(...ys);
    const span = high - low || 1;
    const xPixel = x => 50 + (x - variable.min) / (variable.max - variable.min) * 520;
    const yPixel = y => 270 - (y - low) / span * 230;
    svg('path', { d: 'M50 30V270H570', class: 'axis' });
    svg('path', { d: samples.map((p, i) => `${i ? 'L' : 'M'}${xPixel(p.x)},${yPixel(p.y)}`).join(' '), class: 'curve' });
    for (const [x, y, value] of [[50, 294, variable.min], [535, 294, variable.max], [5, 44, high], [5, 270, low]]) {
      const text = svg('text', { x, y, class: 'axis-label' }); text.textContent = String(Number(value.toFixed(2)));
    }
    const dot = svg('circle', { r: 7, class: 'cursor' });
    const graphBox = make('div', '', 'graph'); graphBox.append(graph, make('p', `横轴 ${variable.label} / ${variable.unit}   纵轴 ${content.output.label} / ${content.output.unit}`, 'axis-caption'));
    layout.append(formula, graphBox); stage.append(layout);
    const inputLabel = make('label', '', 'parameter-control'); inputLabel.textContent = `${variable.label} / ${variable.unit}`; inputLabel.dataset.focusId = 'x';
    const input = make('input'); input.type = 'range'; input.min = variable.min; input.max = variable.max; input.step = variable.step; input.setAttribute('aria-label', variable.label);
    input.oninput = () => player.explore(Number(input.value));
    const inputValue = make('output');
    input.disabled = scene.mode !== 'compute'; inputLabel.append(input, inputValue); stage.append(inputLabel);
    updateStage = view => {
      input.value = view.model.x; inputValue.textContent = view.model.x.toFixed(variable.precision);
      reading.textContent = `${content.output.label} ${view.model.y.toFixed(content.output.precision)} ${content.output.unit}`;
      dot.setAttribute('cx', xPixel(view.model.x)); dot.setAttribute('cy', yPixel(view.model.y));
      [formula, reading, inputLabel, ...equation.querySelectorAll('[data-focus-id]')].forEach(el => el.classList.toggle('active', view.state.focus_ids.includes(el.dataset.focusId)));
    };
  }

  function svgPart(parent, tag, attrs = {}, text = '') {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    Object.entries(attrs).forEach(([key, value]) => el.setAttribute(key, value)); el.textContent = text; parent.append(el); return el;
  }

  function seekControl(scene, label) {
    const control = make('label', label, 'parameter-control sequence-control'), input = make('input'), output = make('output');
    input.type = 'range'; input.min = 0; input.max = (scene.content.frames || scene.content.times).length - 1; input.step = 1;
    input.setAttribute('aria-label', label); input.oninput = () => player.seek(Number(input.value));
    control.append(input, output); stage.append(control);
    return (index, text) => { input.value = index; output.textContent = text; };
  }

  function drawConstraint(scene) {
    const c = scene.content, v = c.variable;
    const formula = make('div', '', 'constraint-formula'); formula.append(make('p', '只有声明的一维边界参与判断', 'eyebrow'), make('h2', `${c.lower} ≤ ${v.label} ≤ ${c.upper}`));
    const graph = svgPart(stage, 'svg', { viewBox: '0 0 600 200', role: 'img', 'aria-label': `${v.label}闭区间与当前位置`, class: 'constraint-graph' });
    const x = value => 45 + (value - v.min) * 510 / (v.max - v.min);
    svgPart(graph, 'line', { x1: 45, x2: 555, y1: 95, y2: 95, class: 'interval-axis' });
    svgPart(graph, 'rect', { x: x(c.lower), y: 66, width: Math.max(1, x(c.upper) - x(c.lower)), height: 58, rx: 12, class: 'feasible-band' });
    const lower = svgPart(graph, 'line', { x1: x(c.lower), x2: x(c.lower), y1: 50, y2: 140, class: 'boundary' });
    const upper = svgPart(graph, 'line', { x1: x(c.upper), x2: x(c.upper), y1: 50, y2: 140, class: 'boundary' });
    for (const [value, offset, anchor] of [[c.lower, -18, 'end'], [c.upper, 18, 'start']]) svgPart(graph, 'text', { x: x(value) + offset, y: 164, 'text-anchor': anchor }, String(value));
    const dot = svgPart(graph, 'circle', { cy: 95, r: 10, class: 'interval-dot' });
    const reading = make('output', '', 'constraint-reading'), violation = make('p', '', 'constraint-violation');
    stage.prepend(formula); stage.append(reading, violation);
    const control = make('label', `${v.label} / ${v.unit}`, 'parameter-control'), input = make('input'), output = make('output');
    input.type = 'range'; input.min = v.min; input.max = v.max; input.step = v.step; input.disabled = scene.mode !== 'compute';
    input.setAttribute('aria-label', v.label); input.oninput = () => player.explore(Number(input.value)); control.append(input, output); stage.append(control);
    updateStage = view => {
      const m = view.model; input.value = m.x; output.textContent = m.x.toFixed(v.precision);
      dot.setAttribute('cx', x(m.x)); dot.classList.toggle('violated', !m.feasible);
      lower.classList.toggle('violated', m.lower_violation > 0); upper.classList.toggle('violated', m.upper_violation > 0);
      reading.textContent = `${v.label} ${m.x.toFixed(v.precision)} ${v.unit} · ${m.feasible ? '满足当前边界' : '超出当前边界'}`;
      violation.textContent = `下界违反量 ${m.lower_violation.toFixed(v.precision)}  上界违反量 ${m.upper_violation.toFixed(v.precision)} ${v.unit}`;
    };
  }

  function drawCompare(scene) {
    const c = scene.content, tabs = make('nav', '', 'metric-tabs'); tabs.setAttribute('aria-label', '对照指标');
    const buttons = c.metrics.map(m => { const b = button(m.label, `对照${m.label}`, () => player.select(m.id)); tabs.append(b); return b; });
    const graph = svgPart(stage, 'svg', { viewBox: '0 0 600 270', role: 'img', 'aria-label': '两个方案共用零点与尺度的数值对照', class: 'compare-graph' });
    const axis = svgPart(graph, 'line', { y1: 35, y2: 225, class: 'boundary' });
    const bars = [80, 170].map(y => svgPart(graph, 'rect', { y, height: 26, rx: 5, class: 'compare-bar' }));
    const names = [c.left_label, c.right_label].map((text, i) => svgPart(graph, 'text', { x: 25, y: 65 + i * 90 }, text));
    const values = [80, 170].map(y => svgPart(graph, 'text', { y: y + 48, class: 'compare-value' }));
    const ticks = [25, 575].map(x => svgPart(graph, 'text', { x, y: 258, 'text-anchor': x === 25 ? 'start' : 'end' }));
    const delta = make('output', '', 'compare-delta'), parts = make('div', '', 'difference-parts');
    stage.prepend(tabs); stage.append(delta, parts);
    updateStage = view => {
      const m = view.model, low = Math.min(0, m.left, m.right), high = Math.max(0, m.left, m.right), span = high - low || 1;
      const x = value => 25 + (value - low) * 550 / span, zero = x(0);
      axis.setAttribute('x1', zero); axis.setAttribute('x2', zero);
      [m.left, m.right].forEach((value, i) => {
        bars[i].setAttribute('x', Math.min(zero, x(value))); bars[i].setAttribute('width', Math.abs(x(value) - zero));
        values[i].setAttribute('x', x(value)); values[i].setAttribute('text-anchor', x(value) > 300 ? 'end' : 'start'); values[i].textContent = `${value.toFixed(m.precision)} ${m.unit}`;
        names[i].textContent = `${i ? c.right_label : c.left_label} · ${m.label}`;
      });
      ticks[0].textContent = low.toFixed(m.precision); ticks[1].textContent = high.toFixed(m.precision);
      buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(c.metrics[i].id === m.id)));
      delta.textContent = `右减左 ${m.delta > 0 ? '+' : ''}${m.delta.toFixed(m.precision)} ${m.unit}`;
      if (parts.dataset.metricId !== m.id) {
        parts.dataset.metricId = m.id;
        parts.replaceChildren(...(m.components || []).map(part => {
          const row = make('div', '', 'difference-part'), bar = make('span', '', 'difference-bar');
          bar.style.setProperty('--part-size', `${Math.abs(part.delta) * 100 / Math.max(1, ...m.components.map(p => Math.abs(p.delta)))}%`);
          bar.classList.toggle('negative', part.delta < 0); row.append(make('span', part.label), bar, make('span', `${part.delta > 0 ? '+' : ''}${part.delta.toFixed(m.precision)} ${m.unit}`)); return row;
        }));
      }
    };
  }

  function drawProcess(scene) {
    const c = scene.content, columns = 2, height = Math.ceil(c.nodes.length / columns) * 165 + 20;
    const graph = svgPart(stage, 'svg', { viewBox: `0 0 400 ${height}`, role: 'img', 'aria-label': '同一批对象在处理节点之间迁移', class: 'process-graph' });
    const positions = Object.fromEntries(c.nodes.map((node, i) => [node.id, { x: 12 + i % columns * 200, y: 12 + Math.floor(i / columns) * 165 }]));
    for (const node of c.nodes) {
      const p = positions[node.id];
      svgPart(graph, 'rect', { x: p.x, y: p.y, width: 176, height: 135, rx: 14, class: 'process-node' });
      const label = svgPart(graph, 'text', { 'text-anchor': 'middle' });
      (node.label.match(/.{1,12}/gu) || []).forEach((text, i) => svgPart(label, 'tspan', { x: p.x + 88, y: p.y + 26 + i * 18 }, text));
    }
    const entities = c.entities.map((entity, i) => {
      const g = svgPart(graph, 'g', { class: 'stable-entity', 'data-entity-id': entity.id });
      svgPart(g, 'circle', { r: 12 }); svgPart(g, 'text', { y: 4, 'text-anchor': 'middle' }, String(i + 1)); return g;
    });
    const legend = make('p', c.entities.map((e, i) => `${i + 1} ${e.label}`).join(' / '), 'axis-caption'), output = make('p', '', 'process-state'); stage.append(legend, output);
    const updateControl = seekControl(scene, '过程阶段');
    updateStage = view => {
      const frame = view.model;
      entities.forEach((g, i) => {
        const nodeId = frame.positions.find(p => p.entity_id === c.entities[i].id).node_id;
        const siblings = c.entities.filter(e => frame.positions.find(p => p.entity_id === e.id).node_id === nodeId), slot = siblings.findIndex(e => e.id === c.entities[i].id), node = positions[nodeId];
        g.style.transform = `translate(${node.x + 32 + slot % 4 * 37}px,${node.y + 68 + Math.floor(slot / 4) * 36}px)`;
        g.setAttribute('aria-label', `${c.entities[i].label} 位于 ${c.nodes.find(n => n.id === nodeId).label}`);
      });
      output.textContent = frame.positions.map(p => `${c.entities.find(e => e.id === p.entity_id).label} → ${c.nodes.find(n => n.id === p.node_id).label}`).join(' / ');
      updateControl(view.state.time_index, frame.label);
    };
  }

  function drawTimeline(scene) {
    const c = scene.content, window = make('div', '', 'time-window'), axis = make('nav', '', 'time-axis'); axis.setAttribute('aria-label', '数据时刻');
    const timePosition = index => (c.times[index].value - c.times[0].value) * 100 / (c.times.at(-1).value - c.times[0].value);
    const points = c.times.map((time, i) => { const b = button(time.label, `查看时刻${time.label}`, () => player.seek(i)); axis.append(b); return b; });
    window.append(axis); stage.append(window);
    const current = make('output', '', 'current-time'), events = make('div', '', 'information-board'), decisions = make('div', '', 'decision-board'); stage.append(current, events, decisions);
    const eventRows = c.events.map(() => { const row = make('p', '', 'information-row'); events.append(row); return row; });
    const decisionRows = c.decisions.map(d => {
      const row = make('div', '', 'decision-row'), text = make('p'), track = make('div', '', 'decision-track'), bar = make('span', '', 'decision-bar'), cursor = make('span', '', 'decision-cursor');
      bar.style.left = `${timePosition(d.start_index)}%`; bar.style.width = `${timePosition(d.end_index) - timePosition(d.start_index)}%`; bar.style.minWidth = '3px'; track.append(bar, cursor); row.append(text, track); decisions.append(row); return { row, text, cursor };
    });
    stage.append(make('p', `${c.times[0].label} → ${c.times.at(-1).label} · 决策窗共用实际时间尺度`, 'axis-caption'));
    const updateControl = seekControl(scene, '数据时刻');
    let lastIndex = -1;
    updateStage = view => {
      const index = view.state.time_index, m = view.model; current.textContent = `当前 ${m.time.label}`;
      points.forEach((b, i) => b.setAttribute('aria-current', String(i === index)));
      if (lastIndex !== index) { axis.scrollLeft = Math.max(0, points[index].offsetLeft - axis.offsetLeft - axis.clientWidth / 2 + points[index].offsetWidth / 2); lastIndex = index; }
      m.events.forEach((e, i) => { eventRows[i].textContent = e.revealed ? `已知 ${e.label}` : '未揭示的信息'; eventRows[i].classList.toggle('revealed', e.revealed); });
      m.decisions.forEach((d, i) => {
        const labels = { future: '尚未开始', adjustable: '仍可调整', executed: '已经执行' };
        decisionRows[i].row.dataset.status = d.status; decisionRows[i].text.textContent = `${d.label} · ${labels[d.status]} · ${c.times[d.start_index].label}—${c.times[d.end_index].label}`;
        decisionRows[i].cursor.style.left = `${timePosition(index)}%`;
      });
      updateControl(index, m.time.label);
    };
  }

  function drawEvidence(scene) {
    const c = scene.content, layout = make('div', '', 'evidence-layout'), claims = make('div', '', 'evidence-claims'), review = make('aside', '', 'evidence-review');
    const labels = { pending: '待验证', supported: '引用已核验结果', limited: '条件与局限', verified: '已核验', failed: '未通过' };
    const cards = c.claims.map(claim => {
      const card = button('', `查看结论${claim.id}`, () => player.select(claim.id)); card.className = 'claim-card';
      card.append(make('small', labels[claim.status], `claim-status ${claim.status}`), make('h3', claim.label));
      const result = claim.result;
      card.append(make('output', result ? `${result.value.toFixed(result.precision)} ${result.unit}` : claim.status === 'pending' ? '结果待运行' : '仅说明适用条件', 'claim-value'));
      card.append(make('p', `来源 ${claim.source_refs.map(ref => spec.source_map[ref].locator).join(' / ')}`, 'status')); claims.append(card); return card;
    });
    review.append(make('h3', '怎样核验'));
    c.checks.forEach(check => review.append(make('p', `${labels[check.status]} · ${check.label}`, `check-row ${check.status}`)));
    review.append(make('h3', '适用局限'));
    c.limitations.forEach(text => review.append(make('p', text, 'limitation')));
    layout.append(claims, review); stage.append(layout);
    updateStage = view => cards.forEach((card, i) => { const active = view.state.focus_ids.includes(c.claims[i].id); card.classList.toggle('active', active); card.setAttribute('aria-pressed', String(active)); });
  }

  function update(view) {
    clearTimeout(timer);
    if (view.state.playing) timer = setTimeout(() => player.next(), 3500);
    if (stageScene !== view.scene.id) {
      stageScene = view.scene.id;
      const old = make('div', '', 'scene-layer');
      while (stage.firstChild) old.append(stage.firstChild);
      if (old.childNodes.length) {
        stage.append(old);
        if (matchMedia('(prefers-reduced-motion: reduce)').matches) old.remove();
        else old.animate([{ opacity: 1, transform: 'translateY(0)' }, { opacity: 0, transform: 'translateY(-8px)' }], { duration: 180 }).finished.then(() => old.remove());
      }
      if (['global-panorama', 'global-question-map'].includes(view.scene.template_id)) drawGraph(view.scene);
      else if (view.scene.template_id === 'global-route') drawRoute(view.scene);
      else ({ 'question-parameter-effect': drawParameter, 'question-constraint': drawConstraint, 'question-compare': drawCompare, 'question-process': drawProcess, 'question-timeline': drawTimeline, 'question-evidence': drawEvidence })[view.scene.template_id](view.scene);
    }
    updateStage(view);
    caption.textContent = view.caption; explanation.textContent = view.explanation; feedback.textContent = view.feedback;
    progress.textContent = `${view.stepIndex + 1} / ${view.scene.steps.length}`;
    play.textContent = view.state.playing ? '暂停讲解' : '继续讲解';
    play.setAttribute('aria-pressed', String(view.state.playing));
    previous.disabled = view.stepIndex === 0 && view.sceneIndex === 0;
    next.disabled = view.stepIndex === view.scene.steps.length - 1 && view.sceneIndex === spec.scenes.length - 1;
    [...sceneNav.children].forEach((el, i) => el.setAttribute('aria-current', String(i === view.sceneIndex)));
    sourceBody.replaceChildren(...view.step.source_refs.map(ref => {
      const source = spec.source_map[ref];
      return make('p', `${source.document_ref} · ${source.version} · ${source.locator}`);
    }));
  }
  player = createPlayer(spec, update);
  const sceneNames = { 'global-panorama': '对象与关系', 'global-question-map': '问题地图', 'global-route': '分析路线', 'question-parameter-effect': '参数如何影响结果', 'question-constraint': '条件与边界', 'question-compare': '同尺度对照', 'question-process': '对象处理过程', 'question-timeline': '信息与决策窗口', 'question-evidence': '证据与检验' };
  spec.scenes.forEach((scene, i) => sceneNav.append(button(`${i + 1} ${sceneNames[scene.template_id]}`, `切换到第${i + 1}幕`, () => player.scene(i))));
  update(player.view());
  addEventListener('pagehide', () => clearTimeout(timer), { once: true });
  addEventListener('keydown', event => {
    if (['INPUT', 'BUTTON', 'A', 'SUMMARY', 'TEXTAREA'].includes(event.target.tagName)) return;
    if (event.key === 'ArrowRight') { event.preventDefault(); player.pause(); player.next(); }
    if (event.key === 'ArrowLeft') { event.preventDefault(); player.previous(); }
    if (event.key === ' ') { event.preventDefault(); player.snapshot().playing ? player.pause() : player.play(); }
    if (event.key.toLowerCase() === 'r') player.reset();
  });
}

if (typeof document !== 'undefined') mountExplanation(JSON.parse(document.querySelector('#EXPLANATION_DATA').textContent));
