// puzzle-v1 · player.js — 幕播放器
// 负责「幕之外」的一切：顶栏工具、进度、底栏页码、自动讲解与重播。
// 幕之内仍由 assemble.core 的画布承担，播放器只认两个口子：
// mountBoard(元素, spec) 和 board.select(值)。
//
// 自动讲解不是定时器乱点：脚本由本次动画配置给出「停在哪几个状态」，
// 播放器按时长依次 select，保证游标、读数、解释、表格行同步到位。

import { geometryTransform } from './assemble.core.js';
import { richText } from './texts/_kit.js';

const ICON = {
  prev: '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M10 2 4 8l6 6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  next: '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="m6 2 6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

export function createPlayer(opts) {
  const {
    host = document.body,
    mountBoard,
    acts = [],
    brand = '数模演易',
    brandNote = '赛题分析动画',
    title = '',
    fx = true,
    autoOnce = false,
    parts = [],
  } = opts;

  if (typeof mountBoard !== 'function') throw new Error('createPlayer 需要 mountBoard');
  if (!acts.length) throw new Error('createPlayer 至少需要一幕');

  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ── 骨架 ──
  const top = document.createElement('header');
  top.className = 'pz-top';
  top.innerHTML = `
    <div class="pz-brand">${brand} · <i>${brandNote}</i></div>
    <div class="pz-scene-title"></div>
    <button type="button" class="pz-tbtn pz-more" data-act="more" aria-expanded="false">更多</button>
    <div class="pz-tools">
      <button type="button" class="pz-tbtn" data-act="fx"></button>
      <button type="button" class="pz-tbtn" data-act="auto"></button>
      <button type="button" class="pz-tbtn" data-act="pause">暂停</button>
      <button type="button" class="pz-tbtn" data-act="replay">重播本幕</button>
    </div>`;

  const progWrap = document.createElement('div');
  progWrap.className = 'pz-prog';
  progWrap.innerHTML = '<i></i>';

  const stage = document.createElement('main');
  stage.className = 'pz-stage';
  const viewport = document.createElement('div');
  viewport.className = 'pz-viewport';
  const narration = document.createElement('p');
  narration.className = 'pz-narration';
  narration.setAttribute('role', 'status');
  narration.hidden = true;

  const foot = document.createElement('footer');
  foot.className = 'pz-foot';
  foot.innerHTML = `
    <button type="button" class="pz-nb" data-act="prev" aria-label="上一幕">${ICON.prev}</button>
    <div class="pz-dots" role="tablist"></div>
    <div class="pz-pageind"><b>1</b> / ${acts.length}</div>
    <button type="button" class="pz-nb" data-act="next" aria-label="下一幕">${ICON.next}</button>`;

  host.append(top, progWrap, stage, foot);
  stage.append(viewport, narration);
  if (parts.length) {
    top.classList.add('pz-top--parts');
    const nav = document.createElement('nav');
    nav.className = 'pz-partnav';
    nav.setAttribute('aria-label', '赛题分析分档');
    parts.forEach(part => {
      const a = document.createElement('a');
      a.href = part.href;
      a.textContent = part.label;
      if (part.current) a.setAttribute('aria-current', 'page');
      nav.append(a);
    });
    top.append(nav);
  }

  const $title = top.querySelector('.pz-scene-title');
  const $prog = progWrap.querySelector('i');
  const $page = foot.querySelector('.pz-pageind');
  const $dots = foot.querySelector('.pz-dots');
  const btn = act => top.querySelector(`[data-act="${act}"]`);

  // 单幕时不放翻幕按钮：按了没有下一幕，按钮就是装饰
  if (acts.length < 2) {
    foot.querySelector('[data-act="prev"]').remove();
    foot.querySelector('[data-act="next"]').remove();
  }

  const boards = new Map();
  const sections = acts.map((act, i) => {
    const sec = document.createElement('section');
    sec.className = 'pz-act';
    sec.dataset.id = act.id || `act${i}`;
    sec.setAttribute('aria-label', act.title || `第 ${i + 1} 幕`);
    const inner = document.createElement('div');
    inner.className = 'pz-act__inner';
    sec.append(inner);
    sec.__inner = inner;
    sec.inert = true;
    viewport.append(sec);

    const dot = document.createElement('button');
    dot.type = 'button';
    dot.className = 'pz-dot';
    dot.dataset.act = String(i);
    dot.setAttribute('role', 'tab');
    dot.setAttribute('aria-label', act.title || `第 ${i + 1} 幕`);
    dot.addEventListener('click', () => go(i, { user: true }));
    $dots.append(dot);
    return sec;
  });

  let cur = -1;
  let step = 0;
  let fxOn = fx && !reduced();
  let playing = false;
  let paused = false;
  let timer = 0;
  let playback = 0;
  let cancelMorph;

  // ── 顶栏按钮状态 ──
  const syncFx = () => {
    document.body.classList.toggle('pz-reduce', !fxOn);
    if (!fxOn) cancelMorph?.();
    const b = btn('fx');
    b.textContent = `动效 ${fxOn ? '开' : '关'}`;
    b.classList.toggle('is-on', fxOn);
    b.setAttribute('aria-pressed', String(fxOn));
  };
  const syncAuto = () => {
    const b = btn('auto');
    b.textContent = playing && !paused ? '讲解中' : '自动讲解';
    b.classList.toggle('is-on', playing && !paused);
    b.setAttribute('aria-pressed', String(playing && !paused));
    btn('pause').disabled = !playing;
    btn('pause').textContent = paused ? '继续' : '暂停';
    btn('pause').classList.toggle('is-on', paused);
  };

  const act = i => acts[i];
  const boardOf = i => boards.get(acts[i].id || `act${i}`);

  function ensureBoard(i) {
    const key = acts[i].id || `act${i}`;
    if (boards.has(key)) return boards.get(key);
    const boardHost = document.createElement('div');
    sections[i].__inner.append(boardHost);
    const b = mountBoard(boardHost, acts[i].spec, {
      onInteraction: () => { if (i === cur && playing) stop(); },
      onState: ({ value }) => { boardHost.dataset.condition = String(value); },
    });
    if (b.state !== undefined) boardHost.dataset.condition = String(b.state);
    boards.set(key, b);
    return b;
  }

  const scriptOf = i => (acts[i].script || []).filter(st => st && (st.value !== undefined || st.focus || st.caption));
  let focusAnimation;

  function showStep(s) {
    narration.hidden = !s.caption;
    narration.replaceChildren(richText(s.caption || ''));
    focusAnimation?.cancel();
    const target = [...sections[cur].querySelectorAll('.pz-slot')].find(slot => slot.dataset.slot === s.focus);
    if (!target) return;
    target.scrollIntoView({ block: 'nearest', behavior: fxOn ? 'smooth' : 'auto' });
    if (fxOn) {
      focusAnimation = target.animate(
        [{ boxShadow: '0 0 0 3px color-mix(in srgb, var(--teal) 30%, transparent)' }, { boxShadow: '0 0 0 0 transparent' }],
        { duration: 900, easing: 'ease-out' },
      );
    }
  }

  function paintProgress() {
    const n = acts.length;
    const steps = scriptOf(cur).length;
    const within = steps ? Math.min(1, step / steps) : 1;
    $prog.style.width = `${((cur + within) / n) * 100}%`;
  }

  function syncChrome() {
    $title.replaceChildren(richText(act(cur).title || title || ''));
    $page.innerHTML = `<b>${cur + 1}</b> / ${acts.length}`;
    [...$dots.children].forEach((d, i) => {
      d.classList.toggle('is-on', i === cur);
      d.setAttribute('aria-selected', String(i === cur));
    });
    const prev = foot.querySelector('[data-act="prev"]');
    const next = foot.querySelector('[data-act="next"]');
    if (prev) prev.disabled = cur === 0;
    if (next) next.disabled = cur === acts.length - 1;
    paintProgress();
  }

  function morphFigures(from, to) {
    const slot = i => [...sections[i].querySelectorAll('.pz-slot')]
      .find(node => node.dataset.slot === act(i).morph.slot && node.dataset.empty !== 'true');
    const outgoing = slot(from);
    const incoming = slot(to);
    if (!outgoing?.animate || !incoming) return;

    const pair = [sections[from], sections[to]];
    pair.forEach(section => section.classList.add('pz-act--morph'));
    const first = outgoing.getBoundingClientRect();
    const last = incoming.getBoundingClientRect();
    const frame = viewport.getBoundingClientRect();
    const visible = rect => rect.width > 0 && rect.height > 0 && rect.bottom > frame.top && rect.top < frame.bottom;
    if (!visible(first) || !visible(last)) {
      pair.forEach(section => section.classList.remove('pz-act--morph'));
      return;
    }

    const options = { duration: 460, easing: 'cubic-bezier(.22,.8,.3,1)', fill: 'both' };
    const origin = 'top left';
    const leave = outgoing.animate([
      { transform: 'none', transformOrigin: origin },
      { transform: geometryTransform(first, last), transformOrigin: origin },
    ], options);
    const enter = incoming.animate([
      { transform: geometryTransform(last, first), transformOrigin: origin },
      { transform: 'none', transformOrigin: origin },
    ], options);
    const cleanup = () => {
      if (cancelMorph !== cleanup) return;
      cancelMorph = undefined;
      leave.cancel();
      enter.cancel();
      pair.forEach(section => section.classList.remove('pz-act--morph'));
    };
    cancelMorph = cleanup;
    enter.onfinish = cleanup;
  }

  function go(i, { user = false } = {}) {
    const n = acts.length;
    const next = Math.max(0, Math.min(n - 1, i));
    if (next === cur) return;
    if (user) stop();
    cancelMorph?.();
    const shared = act(cur)?.morph?.id;
    if (fxOn && !reduced() && Math.abs(next - cur) === 1 && shared && shared === act(next).morph?.id) {
      ensureBoard(next);
      sections[next].scrollTop = 0;
      morphFigures(cur, next);
    }
    cur = next;
    sections.forEach((s, k) => {
      const on = k === cur;
      s.classList.toggle('is-active', on);
      s.inert = !on;
      s.setAttribute('aria-hidden', String(!on));
    });
    ensureBoard(cur);
    step = 0;
    syncChrome();
    syncAuto();
    if (sections[cur].scrollTop) sections[cur].scrollTop = 0;
  }

  function stop() {
    playback += 1;
    playing = false;
    paused = false;
    clearTimeout(timer);
    timer = 0;
    narration.hidden = true;
    focusAnimation?.cancel();
    syncAuto();
  }

  // 一步一停：select 完成后才计时，画面没跟上就不往下跳
  async function runStep() {
    if (!playing || paused) return;
    const run = playback;
    const steps = scriptOf(cur);
    const b = boardOf(cur);
    if (!steps.length) { stop(); return; }
    const s = steps[Math.min(step, steps.length - 1)];
    const initial = act(cur).spec.link;
    const value = s.value ?? (step === 0 ? initial?.value ?? initial?.options?.[0]?.value : undefined);
    if (value !== undefined && b?.select) {
      try {
        const result = await b.select(value);
        if (run !== playback) return;
        if (result?.ok === false) { stop(); return; }
      } catch {
        if (run === playback) stop();
        return;
      }
    }
    if (run !== playback || !playing || paused) return;
    showStep(s);
    paintProgress();
    syncAuto();
    timer = setTimeout(async () => {
      if (!playing || paused) return;
      step += 1;
      if (step >= steps.length) {
        paintProgress();
        stop();
        narration.textContent = '本幕讲解完毕';
        narration.hidden = false;
        return;
      }
      runStep();
    }, Math.max(600, s.hold ?? 2200));
  }

  function play() {
    if (!scriptOf(cur).length) return;
    stop();
    playing = true;
    paused = false;
    step = 0;
    paintProgress();
    syncAuto();
    runStep();
  }

  function pause() {
    if (!playing) return;
    paused = !paused;
    if (paused) {
      playback += 1;
      clearTimeout(timer);
      timer = 0;
    } else {
      syncAuto();
      runStep();
    }
    syncAuto();
  }

  function replay() {
    sections[cur].scrollTop = 0;
    play();
  }

  top.addEventListener('click', ev => {
    const t = ev.target.closest('[data-act]');
    if (!t) return;
    const k = t.dataset.act;
    if (k === 'more') {
      t.setAttribute('aria-expanded', String(t.getAttribute('aria-expanded') !== 'true'));
    } else if (k === 'fx') {
      fxOn = !fxOn;
      syncFx();
      if (!fxOn) {
        stage.getAnimations({ subtree: true }).forEach(a => { try { a.finish(); } catch { /* 已结束 */ } });
      }
    } else if (k === 'auto') {
      if (playing && !paused) { stop(); return; }
      if (paused) { paused = false; syncAuto(); runStep(); return; }
      play();
    } else if (k === 'pause') {
      pause();
    } else if (k === 'replay') {
      replay();
    }
  });

  foot.addEventListener('click', ev => {
    const t = ev.target.closest('[data-act]');
    if (!t) return;
    if (t.dataset.act === 'prev') go(cur - 1, { user: true });
    if (t.dataset.act === 'next') go(cur + 1, { user: true });
  });

  const onKey = ev => {
    const tag = ev.target?.tagName;
    const more = btn('more');
    if (ev.key === 'Escape' && more.getAttribute('aria-expanded') === 'true') {
      more.setAttribute('aria-expanded', 'false');
      more.focus();
      return;
    }
    if (tag === 'INPUT' || tag === 'TEXTAREA' || ev.target?.isContentEditable) return;
    if (ev.key === 'ArrowRight') { go(cur + 1, { user: true }); ev.preventDefault(); }
    else if (ev.key === 'ArrowLeft') { go(cur - 1, { user: true }); ev.preventDefault(); }
    else if (ev.key === ' ' && tag !== 'BUTTON' && tag !== 'A') {
      playing ? pause() : play();
      ev.preventDefault();
    }
    else if (ev.key === 'r' || ev.key === 'R') replay();
  };
  document.addEventListener('keydown', onKey);

  syncFx();
  go(0);
  if (autoOnce) setTimeout(play, 420);

  return {
    get act() { return cur; },
    get step() { return step; },
    get playing() { return playing; },
    boards,
    board: i => boardOf(i ?? cur),
    go,
    play,
    pause,
    replay,
    setFx(v) { fxOn = Boolean(v); syncFx(); },
    destroy() {
      cancelMorph?.();
      stop();
      document.removeEventListener('keydown', onKey);
      boards.forEach(b => b.destroy?.());
      top.remove(); progWrap.remove(); stage.remove(); foot.remove();
    },
  };
}

export default createPlayer;
