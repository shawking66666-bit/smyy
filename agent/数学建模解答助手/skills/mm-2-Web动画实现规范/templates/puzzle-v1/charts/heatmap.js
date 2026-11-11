// puzzle-v1 · charts/heatmap.js
// 二维矩阵按值着色，右附色带
// 渲染函数只读 o.spec，不访问全局、不猜缺省值；字段契约见本文件 meta。

import { el, fmt, readout, hoverRow, heatRamp, TEAL_RAMP } from './_kit.js';

export const meta = {
    id: "chart.heatmap",
    label: "热力矩阵",
    family: "matrix",
    summary: "两个分类维度的强度分布，找出热点格",
    req: ["x_labels", "y_labels", "values"],
    opt: { values: "二维数组 [行][列]，行序对应 y_labels 自上而下", "x_labels / y_labels": "[string]" },
    limits: {
      rows: [1, 20],
      cols: [1, 20]
    },
    sizes: { sm: "格内数值省略", md: "格子够大时标数值", lg: "同 md", xl: "同 md" },
    interact: ["hover-readout"],
    pitfalls: ["values 行列数必须与 labels 对齐", "缺值用 null 占位，会画成浅灰空格"],
    example: {
      type: "chart.heatmap",
      caption: "热力矩阵",
      x_labels: ["列一", "列二", "列三", "列四"],
      y_labels: ["行一", "行二", "行三"],
      values: [[1, 3, 5, 7], [2, 4, 6, 8], [3, 6, 9, 12]]
    }
  };

function drawHeatmap(g, o) {
  const s = o.spec;
  const xl = s.x_labels || [], yl = s.y_labels || [], vals = s.values || [];
  const flat = vals.flat().filter(Number.isFinite);
  const lo = Math.min(...flat), hi = Math.max(...flat);
  const pl = o.size === 'sm' ? 34 : 46, pt = 10, pr = 48, pb = s.x_labels ? 26 : 10;
  const iw = Math.max(10, o.w - pl - pr), ih = Math.max(10, o.h - pt - pb);
  const cw = iw / Math.max(1, xl.length), ch = ih / Math.max(1, yl.length);
  const plot = el('g', { transform: `translate(${pl},${pt})` });
  g.append(plot);
  const ro = readout(o.host);

  yl.forEach((ylb, r) => {
    plot.append(el('text', { class: 'pz-tick', x: -8, y: r * ch + ch / 2 + 3.5, 'text-anchor': 'end', text: ylb }));
    xl.forEach((xlb, c) => {
      const v = vals[r]?.[c];
      const t = hi === lo ? .5 : (v - lo) / (hi - lo);
      const rect = el('rect', {
        x: c * cw + 1, y: r * ch + 1, width: Math.max(0, cw - 2), height: Math.max(0, ch - 2), rx: 3,
        fill: Number.isFinite(v) ? heatRamp(t, TEAL_RAMP) : '#f4f8f8',
        style: `animation:pz-fade-in .4s both ${(r * xl.length + c) * 6}ms`,
      });
      rect.addEventListener('pointerenter', ev => {
        const rc = o.svg.getBoundingClientRect();
        ro.show(hoverRow(`${ylb} · ${xlb}`, [[heatRamp(t, TEAL_RAMP), fmt(v, 3)]]), ev.clientX - rc.left, ev.clientY - rc.top);
      });
      rect.addEventListener('pointerleave', () => ro.hide());
      plot.append(rect);
      if (Number.isFinite(v) && cw > 36 && ch > 20) {
        plot.append(el('text', {
          x: c * cw + cw / 2, y: r * ch + ch / 2 + 3.5, 'text-anchor': 'middle',
          fill: t > .55 ? '#fff' : '#0b2e36', 'font-size': 10.5, text: fmt(v, 1),
        }));
      }
    });
  });
  xl.forEach((xlb, c) => plot.append(el('text', { class: 'pz-tick', x: c * cw + cw / 2, y: ih + 15, 'text-anchor': 'middle', text: xlb })));

  const bw = 8, bh = Math.min(ih, 96);
  const bar = el('g', { transform: `translate(${iw + 16},${(ih - bh) / 2})` });
  for (let i = 0; i < bh; i += 1) bar.append(el('rect', { x: 0, y: bh - i, width: bw, height: 1.2, fill: heatRamp(i / bh, TEAL_RAMP) }));
  bar.append(el('text', { class: 'pz-tick', x: bw + 5, y: 8, text: fmt(hi, 1) }));
  bar.append(el('text', { class: 'pz-tick', x: bw + 5, y: bh, text: fmt(lo, 1) }));
  plot.append(bar);
}

// ── 等值线场 ───────────────────────────────────────────

export default drawHeatmap;
