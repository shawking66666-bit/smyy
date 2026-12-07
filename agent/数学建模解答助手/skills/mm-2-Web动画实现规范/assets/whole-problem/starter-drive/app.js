/* 状态与控件层：唯一改状态的地方。
   set(patch) → derive → render / tick → 同步读数。
   控件只调 set()，不直接动图形。
   TODO_DEMO 补本题的阶段、讲解文本与读数。 */
(() => {
  const D = JSON.parse(document.getElementById('model-data').textContent);
  const $ = id => document.getElementById(id);
  const svg = $('scene');
  const num = (v, d = 2) => v.toLocaleString('zh-CN',
    { minimumFractionDigits: d, maximumFractionDigits: d });

  const span = D.span || [0, 1];
  const state = {
    axis: D.startAxis != null ? D.startAxis : span[0],
    lowMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
  };
  let result = CaseModel.derive(D, state);
  let view = null;

  function paint() {
    result = CaseModel.derive(D, state);
    view = CaseScene.render(svg, state, result, D);
    $('driver').value = String(state.axis);
    $('driver-out').textContent = num(state.axis, 1);
    $('scene-title').textContent = D.title || '主图';
    $('scene-summary').innerHTML = (D.readouts || []).map(r => {
      const v = result.readout[r.key];
      return `<div><span>${r.label}</span><strong data-readout="${r.key}">${num(v == null ? 0 : v, r.digits || 2)}</strong></div>`;
    }).join('');
    $('insight-title').textContent = D.insightTitle || '';
    $('insight-text').textContent = D.insightText || '';
    $('scene-note').textContent = D.note || '';
  }

  function set(patch) {
    Object.assign(state, patch);
    paint();
  }

  /* 连续推进：S2Drive 只管把 axis 往前推，渲染在 tick 里 */
  let drive = null;
  function buildDrive() {
    drive = S2Drive.loop({
      speed: (span[1] - span[0]) / (D.sweepSeconds || 20),
      get: () => state.axis,
      set: v => { state.axis = v > span[1] ? span[0] : v; },
      reduced: () => state.lowMotion,
      tick: () => {
        result = CaseModel.derive(D, state);
        CaseScene.tick(svg, state, result);
        $('driver').value = String(state.axis);
        $('driver-out').textContent = num(state.axis, 1);
      },
    });
  }

  $('driver').min = String(span[0]);
  $('driver').max = String(span[1]);
  $('driver').addEventListener('input', e => { stop(); set({ axis: Number(e.target.value) }); });

  function stop() {
    if (drive && drive.running) {
      drive.pause();
      $('drive-play').setAttribute('aria-pressed', 'false');
      $('drive-play').textContent = '推进';
    }
  }

  $('drive-play').addEventListener('click', () => {
    if (!drive) buildDrive();
    if (drive.running) { stop(); return; }
    playback.pause();
    drive.play();
    $('drive-play').setAttribute('aria-pressed', 'true');
    $('drive-play').textContent = '暂停';
  });

  $('lowmotion').addEventListener('click', e => {
    set({ lowMotion: !state.lowMotion });
    e.currentTarget.setAttribute('aria-pressed', String(state.lowMotion));
  });

  $('reset-state').addEventListener('click', () => {
    stop(); playback.pause();
    set({ axis: D.startAxis != null ? D.startAxis : span[0] });
  });

  /* 自动讲解：每步只给状态，画面由渲染层重算 */
  const story = D.story || [];
  const playback = S2Story.create({
    steps: story,
    duration: D.storyDuration || 5600,
    onStep(step, index) {
      stop();
      set(step.state || {});
      $('story-label').textContent = step.label || '';
      $('story-text').textContent = step.text || '';
      $('story-progress').style.width = ((index + 1) / Math.max(1, story.length) * 100).toFixed(1) + '%';
    },
    onStatus(status) {
      $('play').querySelector('span').textContent =
        status === 'playing' ? '暂停讲解' : status === 'finished' ? '重播讲解' : '继续讲解';
    },
  });
  $('play').addEventListener('click', () => {
    stop();
    if (playback.status === 'playing') playback.pause(); else playback.play();
  });
  $('replay').addEventListener('click', () => playback.replay());

  paint();
  window.addEventListener('beforeunload', () => { stop(); playback.dispose(); });
})();
