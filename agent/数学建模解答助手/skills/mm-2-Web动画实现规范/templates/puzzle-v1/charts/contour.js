// puzzle-v1 · charts/contour.js
// 规则网格标量场，色块+等值线叠加
// 渲染函数只读 o.spec，不访问全局、不猜缺省值；字段契约见本文件 meta。

import { el, fmt, heatRamp, FIELD_RAMP, readout, hoverRow } from './_kit.js';

export const meta = {
    id: "chart.contour",
    label: "等值线场",
    family: "grid",
    summary: "二维标量场的峰谷与走向",
    req: ["nx", "ny", "values"],
    opt: { values: "一维数组，行主序，长度 = nx × ny", levels: "等值线条数，默认 5", "x_label / y_label": "轴名" },
    limits: {
      nx: [3, 80],
      ny: [3, 80]
    },
    sizes: { sm: "等值线减少", md: "默认", lg: "同 md", xl: "同 md" },
    interact: ["hover-readout"],
    pitfalls: ["values 长度须正好 nx×ny，否则错行", "nx 与 ny 差太多时格子会是长条"],
    example: {
      type: "chart.contour",
      caption: "等值线场",
      nx: 6,
      ny: 6,
      levels: 4,
      x_label: "维度一",
      y_label: "维度二",
      values: [
        -2.5,
        1.5,
        3.5,
        3.5,
        1.5,
        -2.5,
        1.5,
        5.5,
        7.5,
        7.5,
        5.5,
        1.5,
        3.5,
        7.5,
        9.5,
        9.5,
        7.5,
        3.5,
        3.5,
        7.5,
        9.5,
        9.5,
        7.5,
        3.5,
        1.5,
        5.5,
        7.5,
        7.5,
        5.5,
        1.5,
        -2.5,
        1.5,
        3.5,
        3.5,
        1.5,
        -2.5
      ]
    }
  };

function drawContour(g, o) {
  const s = o.spec;
  const vals = s.values || [];
  const nx = s.nx || Math.round(Math.sqrt(vals.length)) || 1;
  const ny = s.ny || Math.ceil(vals.length / nx);
  const flat = vals.filter(Number.isFinite);
  const lo = Math.min(...flat), hi = Math.max(...flat);
  const pl = 38, pt = 14, pr = 52, pb = 28;
  const iw = Math.max(10, o.w - pl - pr), ih = Math.max(10, o.h - pt - pb);
  const plot = el('g', { transform: `translate(${pl},${pt})` });
  g.append(plot);
  const cw = iw / nx, ch = ih / ny;

  for (let r = 0; r < ny; r++) {
    for (let c = 0; c < nx; c++) {
      const v = vals[r * nx + c];
      const t = hi === lo ? .5 : (v - lo) / (hi - lo);
      plot.append(el('rect', {
        x: c * cw, y: (ny - 1 - r) * ch, width: cw + .6, height: ch + .6,
        fill: Number.isFinite(v) ? heatRamp(t, FIELD_RAMP) : '#f4f8f8',
      }));
    }
  }

  const levels = s.levels || 5;
  for (let L = 1; L <= levels; L++) {
    const target = lo + ((hi - lo) * L) / (levels + 1);
    const seg = [];
    for (let c = 0; c < nx; c++) {
      for (let r = 0; r < ny - 1; r++) {
        const a = vals[r * nx + c], b = vals[(r + 1) * nx + c];
        if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
        if ((a - target) * (b - target) <= 0) {
          const k = (target - a) / (b - a || 1);
          seg.push(`${c * cw + cw / 2},${(ny - 1 - (r + k)) * ch}`);
        }
      }
    }
    if (seg.length > 3) plot.append(el('path', { d: `M${seg.join('L')}`, fill: 'none', stroke: 'rgba(255,255,255,.7)', 'stroke-width': 1.2 }));
  }

  if (s.x_label) plot.append(el('text', { class: 'pz-tick', x: iw / 2, y: ih + 20, 'text-anchor': 'middle', text: s.x_label }));
  if (s.y_label) plot.append(el('text', { class: 'pz-tick', x: -6, y: 0, 'text-anchor': 'end', text: s.y_label }));

  const bw = 8, bh = Math.min(ih, 104);
  const bar = el('g', { transform: `translate(${iw + 12},${(ih - bh) / 2})` });
  for (let i = 0; i < bh; i += 1) bar.append(el('rect', { x: 0, y: bh - i, width: bw, height: 1.2, fill: heatRamp(i / bh, FIELD_RAMP) }));
  bar.append(el('text', { class: 'pz-tick', x: bw + 5, y: 8, text: fmt(hi, 1) }));
  bar.append(el('text', { class: 'pz-tick', x: bw + 5, y: bh, text: fmt(lo, 1) }));
  plot.append(bar);

  // 格子多，逐个挂监听太贵：整块命中层按坐标反推所在格
  const ro = readout(o.host);
  const hit = el('rect', { x: 0, y: 0, width: iw, height: ih, fill: 'transparent' });
  hit.addEventListener('pointermove', ev => {
    const rc = o.svg.getBoundingClientRect();
    const px = (ev.clientX - rc.left) * (o.w / rc.width) - pl;
    const py = (ev.clientY - rc.top) * (o.h / rc.height) - pt;
    const c = Math.min(nx - 1, Math.max(0, Math.floor(px / cw)));
    const r = Math.min(ny - 1, Math.max(0, ny - 1 - Math.floor(py / ch)));
    const v = vals[r * nx + c];
    ro.show(hoverRow(`第 ${r + 1} 行 · 第 ${c + 1} 列`,
      [[heatRamp(hi === lo ? .5 : (v - lo) / (hi - lo), FIELD_RAMP), Number.isFinite(v) ? fmt(v) : '空值']]),
      ev.clientX - rc.left, ev.clientY - rc.top);
  });
  hit.addEventListener('pointerleave', () => ro.hide());
  plot.append(hit);
}

// ── 等距曲面 ───────────────────────────────────────────

export default drawContour;
