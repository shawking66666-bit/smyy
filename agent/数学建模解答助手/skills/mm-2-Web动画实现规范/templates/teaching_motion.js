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
    const nodes = {};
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
    let index = 0, timer = null, raf = null, current = {}, paths = [];
    data.nodes.forEach(n => { current[n.id] = [50,50]; });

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
          current[id] = [from[id][0]+(to[0]-from[id][0])*eased,from[id][1]+(to[1]-from[id][1])*eased];
          nodes[id].style.left = current[id][0]+'%'; nodes[id].style.top = current[id][1]+'%';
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
})();
