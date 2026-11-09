/* Offline platform enhancement; no runtime libraries or network requests. */
(function () {
  'use strict';
  const $ = (s, root = document) => root.querySelector(s);
  const $$ = (s, root = document) => Array.from(root.querySelectorAll(s));
  const reduced = () => document.body.classList.contains('reduce');
  const stories = [];

  $$('.explain-story[data-story]').forEach(root => {
    try { stories.push(buildStory(root, readStory(root.dataset.story))); }
    catch (error) { root.classList.add('story-error'); root.textContent = '过程舞台未生成：' + error.message; root.dataset.storyError = 'true'; }
  });

  const stage = $('#stage');
  let active = null;
  function syncScene() {
    const next = $('.scene.active');
    if (next === active) return;
    if (active) stories.filter(s => active.contains(s.root)).forEach(s => s.pause());
    active = next;
    if (!active) return;
    $$('.wrap > *', active).forEach((el, index) => {
      el.classList.remove('motion-enter');
      if (!reduced()) { el.style.animationDelay = Math.min(index * 65, 260) + 'ms'; void el.offsetWidth; el.classList.add('motion-enter'); }
    });
  }
  new MutationObserver(syncScene).observe(stage, {subtree:true, attributes:true, attributeFilter:['class']});
  syncScene();
  const btnReplay = $('#btnReplay');
  if (btnReplay) btnReplay.addEventListener('click', () => stories.filter(s => active && active.contains(s.root)).forEach(s => s.reset()));
  const btnAuto = $('#btnAuto');
  if (btnAuto) btnAuto.addEventListener('click', event => {
    const targets = stories.filter(s => active && active.contains(s.root));
    if (!targets.length) return;
    event.stopImmediatePropagation();
    const playing = targets.some(s => $('.story-play', s.root).getAttribute('aria-pressed') === 'true');
    targets.forEach(s => playing ? s.pause() : s.play());
  }, true);
  const btnFx = $('#btnFx');
  if (btnFx) btnFx.addEventListener('click', () => {
    if (reduced()) { stories.forEach(s => s.pause()); $$('.motion-enter').forEach(el => el.classList.remove('motion-enter')); }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stories.forEach(s => s.pause()); });
  // The imported player treats every horizontal swipe as navigation, including slider drags.
  stage.addEventListener('touchstart', event => { if (event.target.closest('.explain-story,input,button,.canvasbox')) event.stopImmediatePropagation(); }, true);
  stage.addEventListener('touchend', event => { if (event.target.closest('.explain-story,input,button,.canvasbox')) event.stopImmediatePropagation(); }, true);

  function syncAutoStatus() {
    const targets = stories.filter(s => s.root.closest('.scene.active'));
    const btn = $('#btnAuto');
    if (!targets.length || !btn) return;
    const playing = targets.some(s => $('.story-play', s.root).getAttribute('aria-pressed') === 'true');
    btn.classList.toggle('on', playing);
    btn.textContent = playing ? '自动讲解 · 开' : '自动讲解';
  }

  function readStory(text) {
    const data = JSON.parse(text);
    if (!data.title || !data.source || !Array.isArray(data.nodes) || data.nodes.length < 2 || data.nodes.length > 7 || !Array.isArray(data.beats) || data.beats.length < 2 || data.beats.length > 7) throw Error('需标题、来源、2–7 个对象及讲解步骤');
    if (data.lanes !== undefined && (!Array.isArray(data.lanes) || data.lanes.length < 2 || data.lanes.length > 4 || data.lanes.some(label => typeof label !== 'string'))) throw Error('分区需 2–4 个文字标签');
    const ids = new Set(data.nodes.map(n => n.id));
    if (ids.size !== data.nodes.length || data.nodes.some(n => !n.id || !n.label || typeof n.note !== 'string')) throw Error('对象需唯一 id、名称和解释');
    data.beats.forEach(beat => {
      if (!beat.title || !beat.caption || !beat.positions || !Array.isArray(beat.active) || !Array.isArray(beat.edges)) throw Error('每拍需标题、说明、坐标、焦点和连线');
      for (const [id, point] of Object.entries(beat.positions)) {
        if (!ids.has(id) || !Array.isArray(point) || point.length !== 2 || !point.every(Number.isFinite) || point[0] < 13 || point[0] > 87 || point[1] < 15 || point[1] > 85) throw Error('坐标需引用真实对象且位于舞台内');
      }
      if (beat.scales !== undefined && (!beat.scales || typeof beat.scales !== 'object' || Array.isArray(beat.scales)
        || Object.entries(beat.scales).some(([id, scale]) => !beat.positions[id] || !Number.isFinite(scale) || scale < .5 || scale > 1))) throw Error('缩放需引用可见对象，范围 0.5–1');
      if (beat.active.some(id => !beat.positions[id]) || beat.edges.some(edge => !Array.isArray(edge) || edge.length !== 2 || edge.some(id => !beat.positions[id]))) throw Error('焦点和连线需引用本拍可见对象');
    });
    return data;
  }

  function element(tag, cls, text, parent) {
    const node = document.createElement(tag); node.className = cls;
    if (text !== undefined) node.textContent = text;
    if (parent) parent.appendChild(node);
    return node;
  }

  function buildStory(root, data) {
    root.removeAttribute('data-story');
    const header = element('div', 'story-header', undefined, root);
    const headings = element('div', '', undefined, header);
    element('div', 'story-eyebrow', '机制演示 · 可交互', headings);
    element('h2', '', data.title, headings);
    const count = element('span', 'story-count', '', header);
    const board = element('div', 'story-board', undefined, root);
    if (data.lanes) {
      const lanes = element('div', 'story-lanes', undefined, board);
      data.lanes.forEach(label => element('span', '', label, lanes));
    }
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 1000 400'); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('aria-hidden', 'true'); svg.classList.add('story-links'); board.appendChild(svg);
    const nodes = Object.create(null);
    const note = element('div', 'story-object-note', '点选对象查看它在模型中的含义', root);
    data.nodes.forEach(n => {
      const el = element('button', 'story-object', undefined, board); el.type = 'button'; el.dataset.node = n.id;
      element('b', '', n.label, el); if (n.sub) element('small', '', n.sub, el);
      el.addEventListener('click', () => { Object.values(nodes).forEach(e => e.classList.remove('selected')); el.classList.add('selected'); note.textContent = n.note; });
      nodes[n.id] = el;
    });
    const caption = element('div', 'story-caption', undefined, root); caption.setAttribute('aria-live', 'polite');
    const title = element('h3', '', '', caption), text = element('p', '', '', caption);
    element('div', 'story-source', data.source, caption);
    const controls = element('div', 'story-controls', undefined, root);
    const prev = element('button', '', '上一步', controls), play = element('button', 'story-play', '播放', controls);
    const dots = element('div', 'story-beats', undefined, controls);
    const next = element('button', '', '下一步', controls);
    element('span', 'story-mode', '按拍探索', controls);
    let index = 0, timer = null, raf = null, current = Object.create(null), paths = [];
    data.nodes.forEach(n => { current[n.id] = [50,50,1]; });

    function pause() { clearTimeout(timer); timer = null; play.textContent = '播放'; play.setAttribute('aria-pressed', 'false'); syncAutoStatus(); }
    function show(i, instant = false) {
      cancelAnimationFrame(raf);
      index = i; root.dataset.beat = String(index);
      const beat = data.beats[index], from = Object.fromEntries(Object.entries(current).map(([id,p]) => [id,p.slice()]));
      Object.entries(nodes).forEach(([id,el]) => {
        const visible = Boolean(beat.positions[id]);
        el.style.opacity = visible ? '1' : '0'; el.disabled = !visible; el.style.pointerEvents = visible ? '' : 'none'; el.setAttribute('aria-hidden', String(!visible));
        el.classList.toggle('active', beat.active.includes(id)); el.classList.remove('selected');
      });
      note.textContent = '点选对象查看它在模型中的含义';
      svg.replaceChildren(); paths = beat.edges.map(() => { const p = document.createElementNS(svg.namespaceURI,'path'); svg.appendChild(p); return p; });
      title.textContent = beat.title; text.textContent = beat.caption;
      if (!instant && !reduced()) caption.animate([{opacity:0,transform:'translateY(6px)'},{opacity:1,transform:'translateY(0)'}],{duration:300});
      count.textContent = `${index+1} / ${data.beats.length}`;
      prev.disabled = index === 0; next.disabled = index === data.beats.length - 1;
      $$('.story-beats button',root).forEach((b,j) => b.setAttribute('aria-current',j===index?'step':'false'));
      const start = performance.now(), duration = instant || reduced() ? 0 : 720;
      function frame(now) {
        const t = duration ? Math.min(1,(now-start)/duration) : 1, eased = 1-Math.pow(1-t,3);
        for (const [id,to] of Object.entries(beat.positions)) {
          const target = [...to, beat.scales?.[id] ?? 1];
          current[id] = from[id].map((value, axis) => value + (target[axis] - value) * eased);
          nodes[id].style.left = current[id][0]+'%'; nodes[id].style.top = current[id][1]+'%';
          nodes[id].style.transform = `translate(-50%,-50%) scale(${current[id][2]})`;
        }
        beat.edges.forEach(([a,b],j) => {
          const [x1,y1] = current[a].map((v,k)=>v*(k?4:10)), [x2,y2] = current[b].map((v,k)=>v*(k?4:10)), mid = (x1+x2)/2;
          paths[j].setAttribute('d',`M${x1},${y1} C${mid},${y1} ${mid},${y2} ${x2},${y2}`);
        });
        if (t < 1) raf = requestAnimationFrame(frame);
      }
      frame(start);
    }
    function schedule() {
      timer = setTimeout(() => { if (!root.closest('.scene.active') || reduced()) return pause(); if (index < data.beats.length-1) {show(index+1);schedule();} else pause(); }, 3200);
    }
    function startPlay() { pause(); if (reduced()) return; if (index === data.beats.length-1) show(0); play.textContent = '暂停'; play.setAttribute('aria-pressed','true'); syncAutoStatus(); schedule(); }
    play.addEventListener('click', () => timer ? pause() : startPlay());
    prev.addEventListener('click', () => {pause();show(index-1);}); next.addEventListener('click', () => {pause();show(index+1);});
    data.beats.forEach((beat,i) => {const dot = element('button','','',dots);dot.setAttribute('aria-label',beat.title);dot.addEventListener('click',()=>{pause();show(i);});});
    root.addEventListener('keydown',event=>{
      if (!['ArrowLeft','ArrowRight',' '].includes(event.key)) return;
      event.stopPropagation();
      if (event.key === ' ' && event.target.closest('button')) return;
      event.preventDefault();
      if(event.key===' ') play.click();
      else {pause();show(Math.max(0,Math.min(data.beats.length-1,index+(event.key==='ArrowRight'?1:-1))));}
    });
    show(0,true);
    return {root,pause,play:startPlay,reset:()=>{pause();show(0);}};
  }

  /* =======================================================================
     平台增强（2026-11-04）：图表纵轴兜底 / 滑杆联动读数 / 跨页导航修正 /
     来源标注。全部基于已渲染 DOM 与 window.__deck，不引入外部依赖。
     ======================================================================= */
  const Deck = window.__deck || {};
  const CHARTS = Deck.CHARTS || {};
  const SPECS = Deck.CHART_SPECS || {};
  const DATA = Deck.DATA || {};
  const fmt = Deck.fmt || ((v) => String(v));

  function seriesValues(series) {
    if (!series || !Array.isArray(series.d)) return [];
    return series.d.filter((v) => typeof v === 'number' && isFinite(v));
  }
  function allSeries(spec) {
    if (!spec) return [];
    const out = [];
    (spec.series || []).forEach((s) => out.push(s));
    (spec.panels || []).forEach((p) => (p.series || []).forEach((s) => out.push(s)));
    return out.filter(Boolean);
  }
  function autoBounds(values) {
    const nums = (values || []).filter((v) => typeof v === 'number' && isFinite(v));
    if (!nums.length) return [0, 1];
    let lo = Math.min.apply(null, nums), hi = Math.max.apply(null, nums);
    if (lo === hi) { const pad = Math.abs(lo) * 0.1 || 1; return [lo - pad, hi + pad]; }
    const pad = (hi - lo) * 0.06;
    return [lo - pad < 0 && lo >= 0 ? 0 : lo - pad, hi + pad];
  }
  function fixPanel(panel) {
    if (!panel || typeof panel !== 'object') return;
    const values = (panel.series || []).filter((s) => s && s.ax !== 'y2').reduce((a, s) => a.concat(seriesValues(s)), []);
    const lo = +panel.yMin, hi = +panel.yMax;
    if (!isFinite(lo) || !isFinite(hi) || hi <= lo) {
      const b = autoBounds(values); panel.yMin = b[0]; panel.yMax = b[1];
    }
    const y2 = panel.y2;
    if (y2 && (!isFinite(+y2.min) || !isFinite(+y2.max) || +y2.max <= +y2.min)) {
      const b = autoBounds((panel.series || []).filter((s) => s && s.ax === 'y2').reduce((a, s) => a.concat(seriesValues(s)), []));
      y2.min = b[0]; y2.max = b[1];
    }
  }
  function fixSpec(spec) {
    if (!spec || typeof spec !== 'object') return;
    if (spec.type === 'stack') {
      (spec.panels || []).forEach(fixPanel);
    } else {
      const values = (spec.series || []).filter((s) => s && s.ax !== 'y2').reduce((a, s) => a.concat(seriesValues(s)), []);
      const lo = +spec.yMin, hi = +spec.yMax;
      if (!isFinite(lo) || !isFinite(hi) || hi <= lo) {
        const b = autoBounds(values); spec.yMin = b[0]; spec.yMax = b[1];
      }
      if (spec.y2 && (!isFinite(+spec.y2.min) || !isFinite(+spec.y2.max) || +spec.y2.max <= +spec.y2.min)) {
        const b = autoBounds((spec.series || []).filter((s) => s && s.ax === 'y2').reduce((a, s) => a.concat(seriesValues(s)), []));
        spec.y2.min = b[0]; spec.y2.max = b[1];
      }
    }
    const n = allSeries(spec).reduce((m, s) => Math.max(m, (s.d || []).length), 0);
    if (n > 1) spec.n = n;
  }
  Object.keys(CHARTS).forEach((id) => {
    const original = CHARTS[id];
    if (typeof original !== 'function' || original.__smyyWrapped) return;
    const wrapped = function (cv) { fixSpec(SPECS[id]); return original(cv); };
    wrapped.__smyyWrapped = true;
    CHARTS[id] = wrapped;
  });

  const sliderBlocks = {};
  (DATA.scenes || []).forEach((scene) => (scene.blocks || []).forEach((block) => {
    if (block && block.type === 'slider' && block.id) sliderBlocks[block.id] = block;
  }));

  function findSeries(block, name) {
    if (!name) return [];
    const ids = (block.chartIds || []).slice();
    Object.keys(SPECS).forEach((id) => { if (ids.indexOf(id) < 0) ids.push(id); });
    let fuzzy = null;
    for (const id of ids) {
      const spec = SPECS[id];
      for (const series of allSeries(spec)) {
        if (!series || !Array.isArray(series.d)) continue;
        if (series.name === name) return series.d;
        if (!fuzzy && series.name && (series.name.indexOf(name) >= 0 || name.indexOf(series.name) >= 0)) fuzzy = series.d;
      }
    }
    return fuzzy || [];
  }
  function operand(block, value, index) {
    if (typeof value === 'number') return value;
    if (!value) return NaN;
    const data = findSeries(block, String(value));
    return index >= 0 && index < data.length ? +data[index] : NaN;
  }
  function applyOp(op, a, b) {
    switch (op) {
      case 'add': return a + b;
      case 'sub': return a - b;
      case 'mul': return a * b;
      case 'div': return b ? a / b : 0;
      case 'min': return Math.min(a, b);
      case 'max': return Math.max(a, b);
      default: return NaN;
    }
  }
  function formatReadout(value, ro) {
    if (!isFinite(value)) return '—';
    const digits = typeof ro.digits === 'number' ? ro.digits : null;
    if (digits !== null) return (+value).toFixed(digits);
    const pattern = String(ro.fmt || '');
    const m = pattern.match(/^0(?:\.(0+))?$/);
    if (m && m[1]) return (+value).toFixed(m[1].length);
    if (pattern === 'x') return (+value).toFixed(2);
    if (pattern === 'k') return fmt(+value, 'k');
    if (pattern) return fmt(+value, pattern);
    return Math.abs(+value) >= 1000 ? Math.round(+value).toLocaleString('zh-CN') : (+value).toFixed(2);
  }
  function evalReadout(block, ro, index) {
    let value = NaN;
    const op = String(ro.op || '');
    if (ro.series) value = operand(block, ro.series, index);
    else if (op && (ro.a !== undefined || ro.b !== undefined)) {
      const a = operand(block, ro.a, index), b = operand(block, ro.b, index);
      value = applyOp(op, a, b);
    }
    if ((op === 'sum' || op === 'mean' || op === 'max' || op === 'min') && ro.a) {
      const data = findSeries(block, String(ro.a));
      if (data.length) {
        if (op === 'sum') value = data.reduce((s, v) => s + (+v || 0), 0);
        if (op === 'mean') value = data.reduce((s, v) => s + (+v || 0), 0) / data.length;
        if (op === 'max') value = Math.max.apply(null, data);
        if (op === 'min') value = Math.min.apply(null, data);
      }
    }
    if (typeof ro.scale === 'number') value *= ro.scale;
    if (typeof ro.offset === 'number') value += ro.offset;
    return { text: formatReadout(value, ro), unit: ro.unit || '' };
  }
  function enhanceSlider(block) {
    const input = document.getElementById(block.id);
    if (!input || !block.readouts || !block.readouts.length) return;
    const holder = input.closest('.slider');
    if (!holder || holder.nextElementSibling && holder.nextElementSibling.classList.contains('slider-readouts')) return;
    const box = document.createElement('div');
    box.className = 'slider-readouts';
    const cells = block.readouts.map((ro) => {
      const cell = document.createElement('div'); cell.className = 'ro';
      const k = document.createElement('span'); k.className = 'rok'; k.textContent = ro.label || '';
      const row = document.createElement('span'); row.className = 'rovwrap';
      const v = document.createElement('span'); v.className = 'rov'; v.textContent = '—';
      const u = document.createElement('span'); u.className = 'rou'; u.textContent = ro.unit || '';
      row.appendChild(v); row.appendChild(u); cell.appendChild(k); cell.appendChild(row); box.appendChild(cell);
      return { ro, v, u };
    });
    holder.insertAdjacentElement('afterend', box);
    function update() {
      const offset = typeof block.cursorOffset === 'number' ? block.cursorOffset : 0;
      const value = +input.value;
      let index = Math.round(value + offset);
      if (!isFinite(index)) index = 0;
      cells.forEach(({ ro, v, u }) => {
        const out = evalReadout(block, ro, index);
        v.textContent = out.text; u.textContent = out.unit;
      });
    }
    input.addEventListener('input', update);
    document.addEventListener('click', (event) => {
      if (event.target.closest('.pill,.dot,.story-beats button')) setTimeout(update, 60);
    });
    update();
  }
  Object.keys(sliderBlocks).forEach((id) => enhanceSlider(sliderBlocks[id]));

  /* =======================================================================
     动效增强：图表入场绘制、SVG 路径描边、KPI 数字滚动、逐行/逐节点入场。
     这些都挂在现有的 .stg.in 与 canvas[data-done] 上，不改变场景协议。
     ======================================================================= */
  function animateKpiNumbers(root) {
    if (reduced()) return;
    $$('.kpi .v', root).forEach((v) => {
      if (v.dataset.counted === '1') return;
      v.dataset.counted = '1';
      const walker = document.createTreeWalker(v, NodeFilter.SHOW_TEXT);
      let node = walker.nextNode();
      while (node) {
        const text = node.nodeValue || '';
        const matches = text.match(/-?\d[\d,]*(?:\.\d+)?/g) || [];
        if (matches.length === 1) {
          const token = matches[0];
          const target = parseFloat(token.replace(/,/g, ''));
          if (isFinite(target) && Math.abs(target) < 1e12) {
            const decimals = (token.split('.')[1] || '').length;
            const commas = token.includes(',');
            const before = text.slice(0, text.indexOf(token));
            const after = text.slice(text.indexOf(token) + token.length);
            const start = performance.now(), dur = 900;
            const frame = (ts) => {
              const p = Math.min(1, (ts - start) / dur);
              const eased = 1 - Math.pow(1 - p, 3);
              let shown = decimals ? (target * eased).toFixed(decimals) : String(Math.round(target * eased));
              if (commas) shown = Number(shown).toLocaleString('zh-CN');
              node.nodeValue = before + shown + after;
              if (p < 1) requestAnimationFrame(frame);
              else node.nodeValue = text;
            };
            requestAnimationFrame(frame);
            return;
          }
        }
        node = walker.nextNode();
      }
    });
  }

  function drawSvgPaths(root) {
    if (reduced()) return;
    $$('.canvasbox svg, .flexrow svg', root).forEach((svg) => {
      if (svg.closest('.story-links')) return;
      const shapes = Array.from(svg.querySelectorAll('path, line, polyline')).filter((shape) => {
        if (shape.closest('.story-links')) return false;
        if (shape.classList.contains('flowdot') || shape.classList.contains('anim')) return false;
        const stroke = getComputedStyle(shape).stroke;
        return stroke && stroke !== 'none' && stroke !== 'rgba(0, 0, 0, 0)';
      });
      shapes.slice(0, 18).forEach((shape, index) => {
        if (shape.dataset.motionDrawn === '1') return;
        shape.dataset.motionDrawn = '1';
        const originalDash = shape.style.strokeDasharray;
        const originalOffset = shape.style.strokeDashoffset;
        try { shape.setAttribute('pathLength', '1'); } catch (error) { /* line/polyline 可能不支持 */ }
        shape.style.strokeDasharray = '1';
        shape.style.strokeDashoffset = '1';
        shape.style.animation = 'smyy-svg-draw 1.05s cubic-bezier(.22,.8,.3,1) forwards';
        shape.style.animationDelay = Math.min(0.75, index * 0.06) + 's';
        setTimeout(() => {
          shape.style.animation = '';
          shape.style.animationDelay = '';
          shape.style.strokeDasharray = originalDash;
          shape.style.strokeDashoffset = originalOffset;
        }, 1150 + Math.min(750, index * 60));
      });
    });
  }

  function enhanceBlock(el) {
    if (!el || !el.classList || !el.classList.contains('in')) return;
    if (el.dataset.motion === '1') return;
    el.dataset.motion = '1';
    animateKpiNumbers(el);
    drawSvgPaths(el);
  }

  function revealCanvas(cv) {
    if (!cv || cv.classList.contains('chart-reveal')) return;
    cv.classList.add('chart-reveal');
  }

  const motionObserver = new MutationObserver((mutations) => {
    mutations.forEach((mutation) => {
      const el = mutation.target;
      if (!el || !el.classList) return;
      if (mutation.type === 'attributes' && mutation.attributeName === 'data-done' && el.tagName === 'CANVAS') {
        if (el.dataset.done === '1') revealCanvas(el);
      }
      if (mutation.type === 'attributes' && mutation.attributeName === 'class' && el.classList.contains('in')) {
        enhanceBlock(el);
      }
    });
  });
  motionObserver.observe(stage, {subtree: true, attributes: true, attributeFilter: ['class', 'data-done']});
  $$('.scene .stg.in').forEach(enhanceBlock);
  $$('canvas[data-done="1"]').forEach(revealCanvas);

  /* 重播时 resetScene 会移除 data-motion / chart-reveal，这里在每次 scene 激活后补一次。 */
  const sceneMotionObserver = new MutationObserver(() => {
    const active = document.querySelector('.scene.active');
    if (!active) return;
    $$('.stg.in', active).forEach(enhanceBlock);
    $$('canvas[data-done="1"]', active).forEach(revealCanvas);
  });
  sceneMotionObserver.observe(stage, {subtree: true, attributes: true, attributeFilter: ['class']});

  /* 图例点击 / pills 切换后，KPI 不重算；这里只补图表 reveal 标记。 */
  document.addEventListener('click', (event) => {
    if (event.target.closest('.pill, .legend span')) {
      setTimeout(() => {
        const active = document.querySelector('.scene.active');
        if (active) $$('canvas[data-done="1"]', active).forEach(revealCanvas);
      }, 80);
    }
  });

  /* 下载/另存为时浏览器会在文件名前后加装饰（如“可视化演示-”“ · d641cf17”）。
     按当前文件名推断同一装饰，让顶栏跨页链接仍能命中同名分档。 */
  (function fixDeckNav() {
    const nav = document.getElementById('splitnav');
    const deck = DATA.deck || {};
    const files = deck.files || [];
    if (!nav || !files.length) return;
    let here = '';
    try { here = decodeURIComponent((location.pathname.split('/').pop() || '')); }
    catch (error) { here = location.pathname.split('/').pop() || ''; }
    here = here.replace(/\.html$/i, '');
    if (!here) return;
    const own = files[deck.idx] || '';
    let stem = own.replace(/\.html$/i, '');
    let at = stem ? here.indexOf(stem) : -1;
    if (at < 0) {
      for (const file of files) {
        const candidate = file.replace(/\.html$/i, '');
        const hit = here.indexOf(candidate);
        if (hit >= 0) { at = hit; stem = candidate; break; }
      }
    }
    if (at < 0) return;
    const pre = here.slice(0, at), suf = here.slice(at + stem.length);
    nav.querySelectorAll('a').forEach((a, i) => {
      const target = files[i];
      if (!target) return;
      a.setAttribute('href', pre + target.replace(/\.html$/i, '') + suf + '.html');
    });
  })();

  /* 来源标注：场景 source_anchor + 图表数据来源（保留可追溯性）。 */
  (function annotateSources() {
    const scenes = $$('.scene');
    (DATA.scenes || []).forEach((scene, index) => {
      const root = scenes[index];
      if (!root) return;
      const anchor = scene.source_anchor || '';
      if (anchor) {
        const card = $('.takeaway-card', root);
        if (card && !$('.source-line', card)) {
          const p = document.createElement('p'); p.className = 'small source-line';
          p.textContent = '来源锚点：' + anchor; card.appendChild(p);
        }
      }
      (scene.blocks || []).forEach((block) => {
        if (!block || block.type !== 'chart' || !block.id) return;
        const cv = root.querySelector('canvas#' + (window.CSS && CSS.escape ? CSS.escape(block.id) : block.id));
        const box = cv && cv.closest('.canvasbox');
        if (!box || $('.chart-source', box)) return;
        const sources = [];
        if (block.source) sources.push(block.source);
        ((block.spec || {}).series || []).forEach((s) => { if (s && s.source) sources.push(s.source); });
        ((block.spec || {}).panels || []).forEach((p) => (p.series || []).forEach((s) => { if (s && s.source) sources.push(s.source); }));
        const unique = sources.filter((v, i) => v && sources.indexOf(v) === i);
        if (!unique.length) return;
        const note = document.createElement('div'); note.className = 'chart-source small';
        note.textContent = '数据来源：' + unique.slice(0, 3).join('；');
        box.appendChild(note);
      });
    });
  })();
})();
