/* 渲染层：只认 (state, result)，不自己算业务量。
   公开三类更新：
     render(svg, state, result, data)  结构变了才调用，走 S2Svg.update 保留过渡
     tick(svg, state, result)          每帧调用，只改会动的属性，禁止重建
     dispose()                         清理
   TODO_DEMO 把 render 里的占位图形换成本题的主对象。 */
globalThis.CaseScene = (() => {
  const W = 980, H = 520;
  const PAD = { l: 62, r: 26, t: 30, b: 48 };

  const num = (v, d = 2) => v.toLocaleString('zh-CN',
    { minimumFractionDigits: d, maximumFractionDigits: d });

  function scale(result) {
    const ts = result.curve.map(p => p.t), vs = result.curve.map(p => p.v);
    const t0 = Math.min(...ts), t1 = Math.max(...ts);
    const v0 = Math.min(...vs, 0), v1 = Math.max(...vs);
    const iw = W - PAD.l - PAD.r, ih = H - PAD.t - PAD.b;
    return {
      t0, t1, v0, v1,
      x: t => PAD.l + (t1 === t0 ? 0 : (t - t0) / (t1 - t0)) * iw,
      y: v => PAD.t + ih - (v1 === v0 ? 0 : (v - v0) / (v1 - v0)) * ih,
    };
  }

  function render(svg, state, result, data) {
    const S = scale(result);
    const parts = [];
    parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="#fbfefe" rx="10"/>`);

    /* 网格与刻度 */
    for (let i = 0; i <= 4; i++) {
      const v = S.v0 + (S.v1 - S.v0) * i / 4, y = S.y(v);
      parts.push(`<line x1="${PAD.l}" y1="${y.toFixed(1)}" x2="${W - PAD.r}" y2="${y.toFixed(1)}" stroke="#eef7f5"/>`);
      parts.push(`<text x="${PAD.l - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="#a3b8be">${num(v, 0)}</text>`);
    }
    for (let i = 0; i <= 4; i++) {
      const t = S.t0 + (S.t1 - S.t0) * i / 4;
      parts.push(`<text x="${S.x(t).toFixed(1)}" y="${H - PAD.b + 18}" text-anchor="middle" font-size="11" fill="#a3b8be">${num(t, 0)}</text>`);
    }
    parts.push(`<text x="${(PAD.l + W - PAD.r) / 2}" y="${H - 8}" text-anchor="middle" font-size="11.5" fill="#57727c">${data.axisLabel || '驱动量'}</text>`);

    /* 占位主对象：一条响应曲线 + 一个随驱动量移动的点。TODO_DEMO 换成题目主对象 */
    const path = result.curve.map((p, i) => `${i ? 'L' : 'M'}${S.x(p.t).toFixed(1)},${S.y(p.v).toFixed(1)}`).join(' ');
    parts.push(`<path data-s2-key="main-curve" data-scene-object="响应曲线" d="${path}" fill="none" stroke="#12a594" stroke-width="2.4" stroke-linejoin="round"/>`);
    parts.push(`<line data-s2-key="cursor" x1="${S.x(result.t).toFixed(1)}" y1="${PAD.t}" x2="${S.x(result.t).toFixed(1)}" y2="${H - PAD.b}" stroke="#0b6e68" stroke-width="1.2" stroke-dasharray="4 4" opacity=".55"/>`);
    parts.push(`<circle data-s2-key="marker" data-scene-object="当前点" cx="${S.x(result.t).toFixed(1)}" cy="${S.y(result.marker.v).toFixed(1)}" r="6" fill="#0b6e68" stroke="#fff" stroke-width="2"/>`);

    S2Svg.update(svg, parts.join(''), { duration: state.lowMotion ? 0 : 360 });
    return S;
  }

  /* 每帧只改位置类属性，不重建、不加 transition */
  function tick(svg, state, result) {
    const S = scale(result);
    const cursor = svg.querySelector('[data-s2-key="cursor"]');
    if (cursor) {
      const x = S.x(result.t).toFixed(1);
      cursor.setAttribute('x1', x);
      cursor.setAttribute('x2', x);
    }
    const marker = svg.querySelector('[data-s2-key="marker"]');
    if (marker) {
      marker.setAttribute('cx', S.x(result.t).toFixed(1));
      marker.setAttribute('cy', S.y(result.marker.v).toFixed(1));
    }
  }

  function dispose() {}

  return { render, tick, dispose, W, H };
})();
