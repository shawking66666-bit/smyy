export function computeModel(content, x) {
  const { a, b, c = 0 } = content.coefficients;
  return { x, y: content.compute_id === 'linear-v1' ? a * x + b : a * x * x + b * x + c };
}

export function createPlayer(spec, onChange = () => {}) {
  let sceneIndex = 0;
  let stepIndex = 0;
  let playing = false;
  let focus = [];
  const parameters = spec.scenes.map(s => s.template_id === 'question-parameter-effect' ? { x: s.content.variable.initial } : {});

  function applyStep() {
    const step = spec.scenes[sceneIndex].steps[stepIndex];
    focus = [...step.focus_ids];
    if (step.action?.type === 'set-parameter') parameters[sceneIndex].x = step.action.value;
    if (step.action?.type === 'select-object') focus = [step.action.object_id];
  }
  function snapshot() {
    const scene = spec.scenes[sceneIndex];
    return { protocol: spec.protocol, schema_version: spec.schema_version,
      scene_id: scene.id, step_id: scene.steps[stepIndex].id, time_index: 0,
      parameters: { ...parameters[sceneIndex] }, focus_ids: [...focus], playing };
  }
  function view() {
    const scene = spec.scenes[sceneIndex];
    const step = scene.steps[stepIndex];
    const isParameter = scene.template_id === 'question-parameter-effect';
    const model = isParameter ? computeModel(scene.content, parameters[sceneIndex].x) : {};
    const values = { 'model.x': model.x, 'model.y': model.y, 'state.step_number': stepIndex + 1 };
    const format = (binding) => {
      if (binding === 'model.x') return values[binding].toFixed(scene.content.variable.precision);
      if (binding === 'model.y') return values[binding].toFixed(scene.content.output.precision);
      return String(values[binding]);
    };
    const interpolate = text => text.replace(/\{\{(.*?)\}\}/g, (_, alias) => format(step.state_bindings[alias]));
    let feedback = '';
    if (step.feedback_rule_id === 'parameter-sign') {
      const sign = model.y > 0 ? '大于零' : model.y < 0 ? '小于零' : '等于零';
      feedback = `当前${scene.content.output.label}${sign} ${format('model.y')} ${scene.content.output.unit} 此读数仅反映当前公式关系`;
    }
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
      } else playing = false;
      emit();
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
    select(id) {
      if (!spec.scenes[sceneIndex].content.objects?.some(obj => obj.id === id)) return;
      playing = false; focus = [id]; emit();
    },
    reset() {
      playing = false;
      parameters.forEach((p, i) => { if ('x' in p) p.x = spec.scenes[i].content.variable.initial; });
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
  header.append(make('p', '交互讲解 / 单幕能力示例', 'eyebrow'), make('h1', spec.title));
  header.append(make('p', spec.scope === 'global' ? spec.context.objective : spec.context.task, 'task'));
  const status = spec.data_status === 'synthetic' ? '教学合成数据 · 正式结果待运行' : spec.result_status === 'verified' ? '引用已核验结果 · 交付仍需独立验收' : '输入事实 · 正式结果待运行';
  header.append(make('p', status, 'status'));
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
  const previous = button('上一拍', '回看上一拍', () => player.jump(player.view().stepIndex - 1));
  const next = button('下一拍', '跳到下一拍', () => { player.pause(); player.next(); });
  const reset = button('复位', '回到讲解示例并重置参数', () => player.reset());
  const exportButton = button('导出状态', '下载当前播放器状态', () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(player.snapshot(), null, 2)], { type: 'application/json' }));
    const link = make('a'); link.href = url; link.download = 'explanation-state.json'; link.click(); URL.revokeObjectURL(url);
  });
  const progress = make('span', '', 'progress');
  controls.append(previous, play, next, reset, exportButton, progress);
  root.append(header, sceneNav, stage, narration, sources, controls);

  function drawPanorama(scene) {
    const diagram = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    diagram.classList.add('panorama');
    diagram.setAttribute('role', 'group'); diagram.setAttribute('aria-label', '对象关系全景');
    const mobile = matchMedia('(max-width: 420px)');
    const positionsForViewport = () => Object.fromEntries(scene.content.objects.map((obj, i, all) => {
      const angle = -Math.PI / 2 + i * 2 * Math.PI / all.length;
      return [obj.id, mobile.matches ? { x: 190 + 120 * Math.cos(angle), y: 240 + 160 * Math.sin(angle) } : { x: 380 + 250 * Math.cos(angle), y: 195 + 125 * Math.sin(angle) }];
    }));
    let positions = positionsForViewport();
    const svg = (tag, attrs, parent = diagram) => {
      const el = document.createElementNS(diagram.namespaceURI, tag);
      Object.entries(attrs).forEach(([key, value]) => el.setAttribute(key, value)); parent.append(el); return el;
    };
    const defs = svg('defs', {}); const marker = svg('marker', { id: 'arrow', viewBox: '0 0 10 10', refX: 10, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' }, defs);
    svg('path', { d: 'M0 0L10 5L0 10Z', fill: '#9aafd0' }, marker);
    const edges = scene.content.relations.map(() => svg('line', { class: 'relation-line', 'marker-end': 'url(#arrow)' }));
    const description = make('p', '', 'object-note');
    const objects = scene.content.objects.map(obj => {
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
      positions = positionsForViewport(); diagram.setAttribute('viewBox', mobile.matches ? '0 0 380 480' : '0 0 760 390');
      objects.forEach(card => { const p = positions[card.dataset.objectId]; card.removeAttribute('transform'); card.style.transform = `translate(${p.x}px,${p.y}px)`; });
      edges.forEach((edge, i) => {
        const rel = scene.content.relations[i], from = positions[rel.from], to = positions[rel.to];
        const dx = to.x - from.x, dy = to.y - from.y, length = Math.hypot(dx, dy) || 1;
        Object.entries({ x1: from.x + dx / length * 52, y1: from.y + dy / length * 30, x2: to.x - dx / length * 66, y2: to.y - dy / length * 40 }).forEach(([key, value]) => edge.setAttribute(key, value));
      });
    }
    arrange(); mobile.addEventListener('change', arrange);
    addEventListener('pagehide', () => mobile.removeEventListener('change', arrange), { once: true });
    const relations = make('ul', '', 'relations');
    const labels = Object.fromEntries(scene.content.objects.map(obj => [obj.id, obj.label]));
    scene.content.relations.forEach(rel => relations.append(make('li', `${labels[rel.from]} → ${labels[rel.to]}  ${rel.label}`)));
    stage.append(diagram, description, relations);
    updateStage = view => {
      objects.forEach(card => { const active = view.state.focus_ids.includes(card.dataset.objectId); card.classList.toggle('active', active); card.setAttribute('aria-pressed', String(active)); });
      description.textContent = scene.content.objects.filter(obj => view.state.focus_ids.includes(obj.id)).map(obj => obj.description).join('  ');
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
      if (view.scene.template_id === 'global-panorama') drawPanorama(view.scene); else drawParameter(view.scene);
    }
    updateStage(view);
    caption.textContent = view.caption; explanation.textContent = view.explanation; feedback.textContent = view.feedback;
    progress.textContent = `${view.stepIndex + 1} / ${view.scene.steps.length}`;
    play.textContent = view.state.playing ? '暂停讲解' : '继续讲解';
    play.setAttribute('aria-pressed', String(view.state.playing));
    previous.disabled = view.stepIndex === 0; next.disabled = view.stepIndex === view.scene.steps.length - 1;
    [...sceneNav.children].forEach((el, i) => el.setAttribute('aria-current', String(i === view.sceneIndex)));
    sourceBody.replaceChildren(...view.step.source_refs.map(ref => {
      const source = spec.source_map[ref];
      return make('p', `${source.document_ref} · ${source.version} · ${source.locator}`);
    }));
  }
  player = createPlayer(spec, update);
  spec.scenes.forEach((scene, i) => sceneNav.append(button(`${i + 1} ${scene.template_id === 'global-panorama' ? '对象与关系' : '参数如何影响结果'}`, `切换到第${i + 1}幕`, () => player.scene(i))));
  update(player.view());
  addEventListener('pagehide', () => clearTimeout(timer), { once: true });
  addEventListener('keydown', event => {
    if (['INPUT', 'BUTTON', 'SUMMARY', 'TEXTAREA'].includes(event.target.tagName)) return;
    if (event.key === 'ArrowRight') { event.preventDefault(); player.pause(); player.next(); }
    if (event.key === 'ArrowLeft') { event.preventDefault(); player.jump(player.view().stepIndex - 1); }
    if (event.key === ' ') { event.preventDefault(); player.snapshot().playing ? player.pause() : player.play(); }
    if (event.key.toLowerCase() === 'r') player.reset();
  });
}

if (typeof document !== 'undefined') mountExplanation(JSON.parse(document.querySelector('#EXPLANATION_DATA').textContent));
