/* 状态、控件、双联动图表与整题自动讲解控制器 */
(() => {
  const D = JSON.parse(document.getElementById('model-data').textContent);
  const $ = id => document.getElementById(id);
  const state = {
    ...D.defaultState,
    lowMotion: typeof matchMedia === 'function'
      ? matchMedia('(prefers-reduced-motion: reduce)').matches
      : false,
  };

  function hydrateMeta() {
    const m = D.meta || {};
    $('contest').innerHTML = `${m.contest || ''} <span>${m.subtitle || ''}</span>`;
    $('headline').textContent = m.headline || '';
    $('subline').textContent = m.subline || '';
    $('note-source').textContent = m.noteSource || '题面事实';
    $('note-detail').textContent = m.noteDetail || '';
    $('scene-title').textContent = m.sceneTitle || '三维机制舞台';
    $('badge-tr-label').textContent = m.driverLabel || '驱动自变量';
    $('badge-bl-label').textContent = m.badgeBlLabel || '题面尺度';
    $('badge-bl-val').textContent = m.badgeBlVal || '—';
    $('badge-bl-sub').textContent = m.badgeBlSub || '';

    const [dMin, dMax, dStep] = m.driverRange || [0, 10, 0.1];
    $('driver-label').textContent = m.driverLabel || '主驱动量';
    Object.assign($('driver'), { min: dMin, max: dMax, step: dStep, value: state.axis });
    $('driver-min').textContent = String(dMin);
    $('driver-mid').textContent = String((dMin + dMax) / 2);
    $('driver-max').textContent = String(dMax);

    const [pMin, pMax, pStep] = m.param2Range || [0, 2, 0.05];
    $('param2-label').textContent = m.param2Label || '调节参数';
    Object.assign($('param2'), { min: pMin, max: pMax, step: pStep, value: state.param2 });
    $('param2-min').textContent = String(pMin);
    $('param2-max').textContent = String(pMax);

    $('toggle-title').textContent = m.toggleTitle || '附加机制';
    $('toggle-sub').textContent = m.toggleSub || '';
    $('left-title').textContent = m.leftTitle || '分项对比';
    $('left-unit').textContent = m.leftUnit || '';
    $('left-note').textContent = m.leftNote || '';
    $('right-title').textContent = m.rightTitle || '连续响应曲线';
    $('right-unit').textContent = m.rightUnit || '';
    $('right-note').textContent = m.rightNote || '';

    $('causal-chain').innerHTML = (D.causalChain || []).map((c, i) =>
      `<span class="chain-item${i === 0 ? ' active' : ''}" data-chain="${i}"><b>0${i + 1}</b>${c}</span>`
    ).join('<i>→</i>') + '<span class="chain-note">同一套状态 · 实时联动</span>';

    $('scenario-group').innerHTML = (D.scenarios || []).map(s =>
      `<button type="button" data-scenario="${s.id}"><span>${s.label}</span><small>${s.sub || ''}</small></button>`
    ).join('');

    $('dialog-intro').textContent = m.dialogIntro || '';
    $('dialog-table').innerHTML = (m.dialogRows || []).map(([k, v]) => `<tr><th>${k}</th><td>${v}</td></tr>`).join('');
    $('dialog-boundary').textContent = m.dialogBoundary || '';
  }

  hydrateMeta();
  const scene = CaseScene.mount($('scene'), $('labels'), D);

  function renderCurve(result) {
    const svg = $('right-chart');
    const w = svg.clientWidth || 560, h = 148, pad = { l: 34, r: 10, t: 12, b: 24 };
    const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
    const pts = result.curve;
    const x0 = pts[0].axis, x1 = pts[pts.length - 1].axis;
    const maxY = Math.max(10, Math.ceil(Math.max(...pts.map(p => Math.max(p.baseline, p.current))) / 5) * 5);
    const px = v => pad.l + (x1 === x0 ? 0 : (v - x0) / (x1 - x0)) * iw;
    const py = v => h - pad.b - (v / maxY) * ih;

    let html = '';
    for (let i = 0; i <= 3; i++) {
      const yVal = maxY * i / 3;
      html += `<line x1="${pad.l}" y1="${py(yVal)}" x2="${w - pad.r}" y2="${py(yVal)}" stroke="#d9f2ee"/>`;
      html += `<text x="${pad.l - 6}" y="${py(yVal) + 3}" text-anchor="end" font-size="9" fill="#82a09c">${yVal.toFixed(0)}</text>`;
    }
    const basePath = pts.map((p, i) => `${i ? 'L' : 'M'}${px(p.axis).toFixed(1)},${py(p.baseline).toFixed(1)}`).join(' ');
    const curPath = pts.map((p, i) => `${i ? 'L' : 'M'}${px(p.axis).toFixed(1)},${py(p.current).toFixed(1)}`).join(' ');
    html += `<path d="${basePath}" fill="none" stroke="#8ad5cb" stroke-width="1.8"/>`;
    html += `<path d="${curPath}" fill="none" stroke="#12a594" stroke-width="2.5"/>`;
    html += `<line x1="${px(state.axis)}" y1="${pad.t}" x2="${px(state.axis)}" y2="${h - pad.b}" stroke="#5ac3b5" stroke-dasharray="3 3"/>`;
    html += `<circle cx="${px(state.axis)}" cy="${py(result.point.current)}" r="4" fill="#12a594" stroke="#fff" stroke-width="2"/>`;
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    svg.innerHTML = html;
    $('right-caption').textContent = `当前值 ${result.point.current.toFixed(2)} ${D.meta.rightUnit || ''}`;
  }

  function render() {
    const result = CaseModel.derive(D, state);
    const m = D.meta || {};
    const [dMin, dMax] = m.driverRange || [0, 10];
    const [pMin, pMax] = m.param2Range || [0, 2];

    $('driver').value = state.axis;
    $('driver').style.setProperty('--fill', `${((state.axis - dMin) / Math.max(1e-9, dMax - dMin)) * 100}%`);
    $('driver-value').value = `${Number(state.axis).toFixed(2)} ${m.driverUnit || ''}`.trim();
    $('badge-tr-val').textContent = `${Number(state.axis).toFixed(2)} ${m.driverUnit || ''}`.trim();

    $('param2').value = state.param2;
    $('param2').style.setProperty('--fill', `${((state.param2 - pMin) / Math.max(1e-9, pMax - pMin)) * 100}%`);
    $('param2-value').value = `${Number(state.param2).toFixed(2)} ${m.param2Unit || ''}`.trim();

    document.querySelectorAll('[data-scenario]').forEach(btn => {
      const active = btn.dataset.scenario === state.scenario;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    $('toggle-extra').setAttribute('aria-pressed', String(Boolean(state.extra)));
    $('toggle-view').setAttribute('aria-pressed', String(Boolean(state.altView)));
    $('lowmotion').setAttribute('aria-pressed', String(Boolean(state.lowMotion)));

    const kpiBoxes = $('scene-summary').querySelectorAll('div');
    result.kpis.slice(0, 3).forEach((k, idx) => {
      if (!kpiBoxes[idx]) return;
      kpiBoxes[idx].querySelector('span').textContent = k.label;
      kpiBoxes[idx].querySelector('strong').innerHTML = `${k.value.toFixed(1)}<small>${k.unit}</small>`;
    });

    const maxBar = Math.max(1, ...result.items.map(it => Math.max(it.baseline, it.value)));
    $('left-bars').innerHTML = result.items.map(it => `
      <div class="bar-row">
        <span>${it.label}</span>
        <div class="bar-stage"><i style="width:${(it.baseline / maxBar * 100).toFixed(1)}%"></i><b style="width:${(it.value / maxBar * 100).toFixed(1)}%"></b></div>
        <output>${it.value.toFixed(1)}</output>
      </div>
    `).join('');

    renderCurve(result);

    $('insight-title').textContent = state.extra ? '附加机制已介入' : '主参数连续响应中';
    $('insight-text').textContent = `当前驱动量为 ${Number(state.axis).toFixed(2)}，核心响应为 ${result.point.current.toFixed(2)}，相对基准变化 ${((result.point.current / Math.max(1e-9, result.point.baseline) - 1) * 100).toFixed(1)}%。`;

    scene.setLowMotion(state.lowMotion);
    scene.update(state, result);
    window.caseDemo = { data: D, state: { ...state }, result, scene };
  }

  function set(patch) {
    Object.assign(state, patch);
    render();
  }

  const [dMin, dMax, dStep] = (D.meta && D.meta.driverRange) || [0, 10, 0.1];
  let drivePos = Number(state.axis);
  const drive = typeof S2Drive !== 'undefined' ? S2Drive.loop({
    speed: (dMax - dMin) / 14,
    get: () => drivePos,
    set: v => {
      drivePos = v > dMax ? dMin : v;
      const step = dStep || 0.1;
      state.axis = Math.min(dMax, Math.max(dMin, Math.round(drivePos / step) * step));
    },
    tick: () => render(),
  }) : null;

  function stopDrive() {
    if (drive && drive.running) drive.pause();
    const btn = $('drive-play');
    if (btn) {
      btn.setAttribute('aria-pressed', 'false');
      btn.textContent = '推进参数';
    }
  }

  const story = D.story || [];
  const playback = S2Story.create({
    steps: story,
    duration: 5600,
    onStep(step, index) {
      stopDrive();
      if (step.state) set(step.state);
      document.querySelectorAll('[data-chain]').forEach(el =>
        el.classList.toggle('active', Number(el.dataset.chain) === step.chain)
      );
      $('story-label').textContent = `${index + 1} / ${story.length} · ${step.label || ''}`;
      $('story-text').textContent = step.text || '';
      $('story-progress').style.width = `${((index + 1) / Math.max(1, story.length)) * 100}%`;
    },
    onStatus(status) {
      $('play').querySelector('span').textContent =
        status === 'playing' ? '暂停分析' : status === 'finished' ? '重播整题分析' : '继续分析';
      $('play').querySelector('path').setAttribute('d', status === 'playing' ? 'M8 5v14 M16 5v14' : 'm9 5 11 7-11 7Z');
    },
  });

  document.querySelectorAll('[data-scenario]').forEach(btn =>
    btn.addEventListener('click', () => { stopDrive(); playback.pause(); set({ scenario: btn.dataset.scenario }); })
  );
  $('driver').addEventListener('input', e => { stopDrive(); playback.pause(); set({ axis: Number(e.target.value) }); });
  $('param2').addEventListener('input', e => { stopDrive(); playback.pause(); set({ param2: Number(e.target.value) }); });
  $('toggle-extra').addEventListener('click', () => { stopDrive(); playback.pause(); set({ extra: !state.extra }); });
  $('toggle-view').addEventListener('click', () => set({ altView: !state.altView }));
  $('lowmotion').addEventListener('click', () => set({ lowMotion: !state.lowMotion }));
  $('drive-play')?.addEventListener('click', () => {
    if (!drive) return;
    if (drive.running) { stopDrive(); return; }
    playback.pause();
    drivePos = Number(state.axis);
    drive.play();
    $('drive-play').setAttribute('aria-pressed', 'true');
    $('drive-play').textContent = '暂停推进';
  });
  $('reset-camera').addEventListener('click', () => scene.reset());
  $('reset-state').addEventListener('click', () => { stopDrive(); playback.pause(); set({ ...D.defaultState }); });
  $('source-open').addEventListener('click', () => $('sources').showModal());
  $('source-close').addEventListener('click', () => $('sources').close());
  $('play').addEventListener('click', () => { stopDrive(); if (playback.status === 'playing') playback.pause(); else playback.play(); });
  $('replay').addEventListener('click', () => { stopDrive(); playback.replay(); });

  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(() => renderCurve(CaseModel.derive(D, state))).observe($('right-chart'));
  }

  render();
  window.addEventListener('beforeunload', () => { stopDrive(); playback.dispose(); scene.dispose(); });
})();
