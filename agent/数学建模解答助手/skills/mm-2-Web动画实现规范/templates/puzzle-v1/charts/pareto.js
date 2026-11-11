// puzzle-v1 · charts/pareto.js
// 降序柱+累计百分比曲线，标 80%/90% 参考线
// 渲染函数只读 o.spec，不访问全局、不猜缺省值；字段契约见本文件 meta。

import { el, PALETTE, alpha, fmt, frame, readout, growBar, hoverRow } from './_kit.js';

export const meta = {
    id: "chart.pareto",
    label: "帕累托",
    family: "category",
    summary: "少数关键项贡献大部分总量",
    req: ["categories", "series"],
    opt: { "series[0].values": "与 categories 等长", y_label: "左轴名" },
    limits: {
      categories: [3, 16]
    },
    sizes: { sm: "刻度减为 3 档，点标记省略，图例压缩", md: "完整刻度与点标记，图例在上", lg: "点全显，刻度加密", xl: "同 lg，字号与线宽上调" },
    interact: ["hover-readout"],
    pitfalls: ["组件自动降序，传入顺序无所谓", "只用第一条 series"],
    example: {
      type: "chart.pareto",
      caption: "帕累托",
      y_label: "读数",
      categories: ["项甲", "项乙", "项丙", "项丁", "项戊"],
      series: [
        {
          values: [26, 21, 17, 12, 6]
        }
      ]
    }
  };

function drawPareto(g, o) {
  const s = o.spec;
  const se = (s.series || [])[0] || { values: [] };
  const items = (s.categories || []).map((c, i) => ({ label: c, v: se.values[i] || 0 })).sort((a, b) => b.v - a.v);
  const total = items.reduce((a, b) => a + b.v, 0) || 1;
  const yMax = Math.max(...items.map(i => i.v), 1) * 1.12;
  const { plot, ys, iw, ih } = frame(g, {
    w: o.w, h: o.h, size: o.size, xDomain: [0, items.length], yDomain: [0, yMax],
    labels: items.map(i => i.label), bandMode: true, yLabel: s.y_label,
  });
  const band = iw / Math.max(1, items.length);
  const bw = Math.min(36, band * 0.58);
  const ro = readout(o.host);
  items.forEach((it, i) => {
    const cx = band * (i + 0.5);
    const rect = el('rect', {
      class: 'pz-bar', x: cx - bw / 2, y: ys(it.v), width: bw, height: Math.max(1, ih - ys(it.v)),
      rx: 2.5, fill: alpha(PALETTE[1], .78),
    });
    growBar(rect, i * 45);
    rect.addEventListener('pointerenter', ev => {
      const rc = o.svg.getBoundingClientRect();
      ro.show(hoverRow(it.label, [[PALETTE[1], fmt(it.v)], [PALETTE[2], `${((it.v / total) * 100).toFixed(1)}%`]]), ev.clientX - rc.left, ev.clientY - rc.top);
    });
    rect.addEventListener('pointerleave', () => ro.hide());
    plot.append(rect);
  });
  let cum = 0;
  const cumPts = items.map((it, i) => {
    cum += it.v;
    return `${band * (i + 0.5)},${ih - (cum / total) * ih}`;
  });
  plot.append(el('path', {
    d: `M${cumPts.join('L')}`, fill: 'none', stroke: PALETTE[2], 'stroke-width': 2.2,
    style: 'animation:pz-fade-in .6s both .45s',
  }));
  cumPts.forEach(p => {
    const [x, y] = p.split(',');
    plot.append(el('circle', { cx: x, cy: y, r: 2.6, fill: '#fff', stroke: PALETTE[2], 'stroke-width': 1.8 }));
  });
  [80, 90].forEach(pct => {
    const y = ih - (pct / 100) * ih;
    plot.append(el('line', { x1: 0, x2: iw, y1: y, y2: y, stroke: PALETTE[2], 'stroke-dasharray': '4 4', opacity: .32 }));
    plot.append(el('text', { class: 'pz-tick', x: iw, y: y - 3, 'text-anchor': 'end', text: `${pct}%` }));
  });
}

export default drawPareto;
